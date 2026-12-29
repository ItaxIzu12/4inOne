"""Wartung → Planner (Home Phase 08, docs/home/HOME_CONNECTION_LIFECYCLE.md § 5).

Nutzerentscheidung 13.12.2026: echte Termine statt abgeleiteter Einträge. Eine erwachsene Person trägt eine anstehende
Wartung eines Inventargegenstands als ganztägigen Termin in IHREN Kalender ein (je Person und Wartungsplan einer).
Danach hält dieser Dienst Termin und Wartung zusammen – nachvollziehbar und ohne still etwas zu löschen:

| Ereignis an der Wartung            | Termin                                                    | Status          |
|------------------------------------|-----------------------------------------------------------|-----------------|
| verschoben, erledigt (nächster Termin), Erledigung zurückgenommen | wird auf das neue Fälligkeitsdatum gelegt – nur, wenn er noch auf dem zuletzt eingetragenen Tag steht | ACTIVE |
| Termin im Planner von Hand verschoben | bleibt, wie er ist; „Angleichen“ legt ihn auf die Wartung | DIVERGED |
| einmalige Wartung erledigt (kein nächster Termin) | bleibt als Termin der erledigten Wartung | DONE |
| Plan oder Gegenstand archiviert    | bleibt; die Oberfläche bietet „Termin löschen“ an          | SOURCE_ARCHIVED |
| wiederhergestellt                  | wird wieder nachgezogen                                    | ACTIVE          |
| Plan/Gegenstand gelöscht           | bleibt; die Verbindung entfällt                            | –               |
| Termin im Planner gelöscht         | –; „Neu eintragen“ legt ihn wieder an                      | EVENT_DELETED   |
| Nachziehen schlägt fehl            | unverändert; „Erneut abgleichen“                          | FAILED          |

Das Nachziehen läuft synchron in der Transaktion der Wartungsänderung (Signal `post_save`), je Termin in einem
eigenen Sicherungspunkt: ein Fehler beim Termin macht die Wartung nie rückgängig. Keine Zyklen: ein Termin ändert nie
die Wartung, nur umgekehrt. Jede Änderung steht in `HomeLinkEvent` (ohne Inhalte).
"""

from __future__ import annotations

import logging

from django.db import IntegrityError, transaction

from connections import services
from connections.models import (
    Connection, HomeLinkAction, HomeLinkEvent, HomeLinkKind, MaintenanceEventLink, MaintenanceEventStatus as Status,
    ObjectType, Origin, RelationType,
)
from connections.registry import KINDS
from haushalt.models import FolderEntry, MaintenancePlan
from organisation import public as planner

logger = logging.getLogger(__name__)
KIND = HomeLinkKind.MAINTENANCE_PLANNER


class MaintenancePlannerError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def _log(owner, plan_id: int, action: str, event_id: int | None = None) -> None:
    HomeLinkEvent.objects.create(owner=owner, kind=KIND, source_id=plan_id, target_id=event_id, action=action)


def _title(entry: FolderEntry, plan: MaintenancePlan) -> str:
    return f'Wartung: {entry.name} – {plan.title}'


def _description(entry: FolderEntry, plan: MaintenancePlan) -> str:
    return f'Aus Lumiknot Home › Inventar › {entry.name}. Wird nachgezogen, wenn sich die Wartung verschiebt.'


def _visible_entry(user, entry_id: int) -> FolderEntry:
    entry = KINDS[ObjectType.DEVICE].visible(user).filter(pk=entry_id).first()
    if entry is None:
        raise MaintenancePlannerError(services.OBJECT_NOT_FOUND, 404)
    return entry


def _visible_plan(user, plan_id: int) -> MaintenancePlan:
    plan = MaintenancePlan.objects.filter(pk=plan_id, entry__in=KINDS[ObjectType.DEVICE].visible(user)).select_related('entry').first()
    if plan is None:
        raise MaintenancePlannerError(services.OBJECT_NOT_FOUND, 404)
    return plan


def _link_dict(user, link: MaintenanceEventLink | None, plan: MaintenancePlan) -> dict | None:
    if link is None:
        return None
    event = planner.own_event(user, link.event_id)
    day = planner.event_day(event) if event else None
    status = link.status
    # Von Hand verschoben, aber noch nicht durch eine Wartungsänderung bemerkt: schon jetzt anzeigen.
    if status == Status.ACTIVE and event is not None and link.synced_due and day != link.synced_due:
        status = Status.DIVERGED
    if status in (Status.ACTIVE, Status.DIVERGED, Status.DONE, Status.SOURCE_ARCHIVED) and event is None and link.event_id:
        status = Status.EVENT_DELETED
    return {
        'status': status,
        'status_label': Status(status).label,
        'event': {'id': event.pk, 'title': event.title, 'date': day.isoformat() if day else None} if event else None,
        'synced_due': link.synced_due.isoformat() if link.synced_due else None,
        'created_at': link.created_at.isoformat(),
        'updated_at': link.updated_at.isoformat(),
        'can_align': event is not None and plan.next_due is not None and day != plan.next_due and status != Status.SOURCE_ARCHIVED,
        'can_recreate': status in (Status.EVENT_DELETED, Status.FAILED) and plan.next_due is not None and plan.archived_at is None,
    }


def entry_state(user, entry_id: int) -> dict:
    """Je Wartungsplan des Gegenstands: ob er in MEINEM Kalender steht und in welchem Zustand."""
    entry = _visible_entry(user, entry_id)
    plans = list(MaintenancePlan.objects.filter(entry=entry).order_by('archived_at', 'next_due', 'id'))
    links = {link.plan_id: link for link in MaintenanceEventLink.objects.filter(owner=user, plan_id__in=[p.pk for p in plans])}
    rows = []
    for plan in plans:
        link = links.get(plan.pk)
        rows.append({
            'plan': plan.pk,
            'next_due': plan.next_due.isoformat() if plan.next_due else None,
            'archived': plan.archived_at is not None,
            'can_create': link is None and plan.next_due is not None and plan.archived_at is None and entry.archived_at is None,
            'link': _link_dict(user, link, plan),
            'history': [{'action': e.action, 'label': HomeLinkAction(e.action).label, 'at': e.at.isoformat()}
                        for e in HomeLinkEvent.objects.filter(owner=user, kind=KIND, source_id=plan.pk)[:5]],
        })
    return {'entry': entry.pk, 'plans': rows}


def planned_on(user, day) -> set[str]:
    """Wartungen, die an diesem Tag schon als eigener Termin im Kalender stehen (`ref` der Frist, haushalt/inventory.py).
    Gefragt wird der Termin selbst: Wer ihn von Hand verschoben oder gelöscht hat, sieht die Frist weiter."""
    links = MaintenanceEventLink.objects.filter(owner=user, synced_due=day, event_id__isnull=False)
    events = {link.plan_id: planner.own_event(user, link.event_id) for link in links}
    return {f'p{plan_id}' for plan_id, event in events.items() if event is not None and planner.event_day(event) == day}


def planned_entries(user, start, end) -> set[tuple[int, str]]:
    """(Gegenstand, Tag) im Zeitraum, an dem jede fällige Wartung schon als eigener Termin steht – für „Plan“, wo die Frist
    des Gegenstands sonst ein zweites Mal erschiene. Fehlt der Termin für eine davon, bleibt die Frist."""
    links = list(MaintenanceEventLink.objects.filter(owner=user, synced_due__gte=start, synced_due__lte=end, event_id__isnull=False))
    if not links:
        return set()
    events = planner.own_events(user, [link.event_id for link in links])
    in_calendar = {link.plan_id for link in links if link.event_id in events and planner.event_day(events[link.event_id]) == link.synced_due}
    due: dict[tuple[int, str], bool] = {}
    for pk, entry_id, day in MaintenancePlan.objects.filter(
        entry_id__in={link.entry_id for link in links}, archived_at__isnull=True, next_due__gte=start, next_due__lte=end
    ).values_list('pk', 'entry_id', 'next_due'):
        key = (entry_id, day.isoformat())
        due[key] = due.get(key, True) and pk in in_calendar
    return {key for key, complete in due.items() if complete}


def _connect(user, entry_id: int, event_id: int) -> None:
    services.ensure_automated_connection(user, ObjectType.DEVICE, entry_id, ObjectType.CALENDAR_EVENT, event_id, RelationType.SCHEDULED_AS)


def _disconnect(entry_id: int, event_id: int | None) -> None:
    if event_id is None:
        return
    Connection.objects.filter(
        source_type=ObjectType.DEVICE, source_id=entry_id, target_type=ObjectType.CALENDAR_EVENT, target_id=event_id,
        origin=Origin.AUTOMATED,
    ).delete()


def create(user, plan_id: int) -> tuple[dict, bool]:
    """Termin anlegen. Idempotent: steht er schon (ACTIVE/DIVERGED/DONE), kommt der Zustand zurück (False). Nach
    gelöschtem Termin oder Fehler legt derselbe Aufruf ihn neu an (kontrollierte Wiederholung)."""
    plan = _visible_plan(user, plan_id)
    entry = plan.entry
    if plan.archived_at is not None or entry.archived_at is not None:
        raise MaintenancePlannerError('Archivierte Wartungen lassen sich nicht eintragen.')
    if plan.next_due is None:
        raise MaintenancePlannerError('Diese Wartung hat noch keinen Termin.')
    with transaction.atomic():
        MaintenancePlan.objects.select_for_update().filter(pk=plan.pk).first()
        link = MaintenanceEventLink.objects.select_for_update().filter(owner=user, plan_id=plan.pk).first()
        existing = planner.own_event(user, link.event_id) if link is not None else None
        if existing is not None:
            if link.status == Status.FAILED:  # erneut abgleichen statt einen zweiten Termin anzulegen
                planner.move_all_day_event(existing, plan.next_due)
                link.synced_due, link.status = plan.next_due, Status.ACTIVE
                link.save(update_fields=['synced_due', 'status', 'updated_at'])
                _log(user, plan.pk, HomeLinkAction.UPDATE, existing.pk)
            return entry_state(user, entry.pk), False
        event = planner.create_all_day_event(user, _title(entry, plan), plan.next_due, _description(entry, plan))
        if link is None:
            try:
                with transaction.atomic():
                    link = MaintenanceEventLink.objects.create(owner=user, plan_id=plan.pk, entry_id=entry.pk, event_id=event.pk,
                                                               synced_due=plan.next_due, status=Status.ACTIVE)
            except IntegrityError:  # gleichzeitig angelegt → der andere Aufruf war schneller
                raise MaintenancePlannerError('Diese Wartung steht schon in deinem Kalender.', 409) from None
            action = HomeLinkAction.CREATE
        else:
            link.event_id, link.synced_due, link.status = event.pk, plan.next_due, Status.ACTIVE
            link.save(update_fields=['event_id', 'synced_due', 'status', 'updated_at'])
            action = HomeLinkAction.CREATE
        _connect(user, entry.pk, event.pk)
        _log(user, plan.pk, action, event.pk)
    return entry_state(user, entry.pk), True


def align(user, plan_id: int) -> dict:
    """„Angleichen“ / „Erneut abgleichen“: Termin auf das aktuelle Fälligkeitsdatum legen, auch nach Handänderung."""
    plan = _visible_plan(user, plan_id)
    with transaction.atomic():
        link = MaintenanceEventLink.objects.select_for_update().filter(owner=user, plan_id=plan.pk).first()
        if link is None:
            raise MaintenancePlannerError('Diese Wartung steht nicht in deinem Kalender.', 404)
        event = planner.own_event(user, link.event_id)
        if event is None:
            raise MaintenancePlannerError('Der Termin wurde im Kalender gelöscht. Trag ihn neu ein.', 409)
        if plan.archived_at is not None or plan.entry.archived_at is not None:
            raise MaintenancePlannerError('Die Wartung ist archiviert.', 409)
        if plan.next_due is None:
            raise MaintenancePlannerError('Diese Wartung hat keinen weiteren Termin.', 409)
        planner.move_all_day_event(event, plan.next_due)
        link.synced_due, link.status = plan.next_due, Status.ACTIVE
        link.save(update_fields=['synced_due', 'status', 'updated_at'])
        _log(user, plan.pk, HomeLinkAction.UPDATE, event.pk)
    return entry_state(user, plan.entry_id)


def unlink(user, plan_id: int, delete_event: bool) -> dict:
    """Trennen. Der Termin bleibt, außer die Person wählt ausdrücklich „Termin auch löschen“."""
    plan = _visible_plan(user, plan_id)
    with transaction.atomic():
        link = MaintenanceEventLink.objects.select_for_update().filter(owner=user, plan_id=plan.pk).first()
        if link is None:
            raise MaintenancePlannerError('Diese Wartung steht nicht in deinem Kalender.', 404)
        _disconnect(link.entry_id, link.event_id)
        if delete_event:
            planner.delete_own_event(user, link.event_id)
        _log(user, plan.pk, HomeLinkAction.UNLINK, link.event_id)
        link.delete()
    return entry_state(user, plan.entry_id)


# --------------------------------------------------------------------------- Nachziehen (Signale)


def _set(link: MaintenanceEventLink, status: str, action: str | None, **fields) -> None:
    changed = link.status != status or any(getattr(link, k) != v for k, v in fields.items())
    if not changed:
        return
    link.status = status
    for key, value in fields.items():
        setattr(link, key, value)
    link.save(update_fields=['status', 'updated_at', *fields.keys()])
    if action:
        _log(link.owner, link.plan_id, action, link.event_id)


def sync_link(link: MaintenanceEventLink, plan: MaintenancePlan) -> None:
    previous = link.status
    archived = plan.archived_at is not None or plan.entry.archived_at is not None
    if archived:
        _set(link, Status.SOURCE_ARCHIVED, HomeLinkAction.SOURCE_ARCHIVED)
        return
    event = planner.own_event(link.owner, link.event_id)
    if event is None:
        _set(link, Status.EVENT_DELETED, None)
        return
    restored = previous == Status.SOURCE_ARCHIVED
    if plan.next_due is None:
        _set(link, Status.DONE, HomeLinkAction.DONE)
        return
    day = planner.event_day(event)
    if day == plan.next_due:
        _set(link, Status.ACTIVE, HomeLinkAction.SOURCE_RESTORED if restored else None, synced_due=plan.next_due)
        return
    untouched = link.synced_due is None or day == link.synced_due
    if untouched:
        planner.move_all_day_event(event, plan.next_due)
        link.synced_due, link.status = plan.next_due, Status.ACTIVE
        link.save(update_fields=['synced_due', 'status', 'updated_at'])
        _log(link.owner, link.plan_id, HomeLinkAction.SOURCE_RESTORED if restored else HomeLinkAction.UPDATE, event.pk)
    else:
        _set(link, Status.DIVERGED, HomeLinkAction.DIVERGED)


def plan_changed(plan: MaintenancePlan) -> None:
    """post_save einer Wartung: alle verbundenen Termine (aller Personen) nachziehen – je Termin ein Sicherungspunkt."""
    for link in MaintenanceEventLink.objects.filter(plan_id=plan.pk).select_related('owner'):
        try:
            with transaction.atomic():
                sync_link(link, plan)
        except Exception:
            logger.exception('Wartung → Planner: Nachziehen fehlgeschlagen (Plan %s, Verbindung %s)', plan.pk, link.pk)
            MaintenanceEventLink.objects.filter(pk=link.pk).update(status=Status.FAILED)
            _log(link.owner, link.plan_id, HomeLinkAction.FAILED, link.event_id)


def entry_changed(entry: FolderEntry) -> None:
    """post_save eines Gegenstands (Archivieren/Wiederherstellen): seine Wartungen nachziehen."""
    plan_ids = MaintenanceEventLink.objects.filter(entry_id=entry.pk).values_list('plan_id', flat=True).distinct()
    for plan in MaintenancePlan.objects.filter(pk__in=list(plan_ids)).select_related('entry'):
        plan_changed(plan)


def plan_deleted(plan_id: int) -> None:
    for link in MaintenanceEventLink.objects.filter(plan_id=plan_id).select_related('owner'):
        _disconnect(link.entry_id, link.event_id)
        _log(link.owner, plan_id, HomeLinkAction.SOURCE_GONE, link.event_id)
        link.delete()


def event_deleted(event_id: int) -> None:
    for link in MaintenanceEventLink.objects.filter(event_id=event_id).select_related('owner'):
        _set(link, Status.EVENT_DELETED, HomeLinkAction.TARGET_GONE)
