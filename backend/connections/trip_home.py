"""Reise → Haushaltsvorbereitung (Home Phase 08, docs/home/HOME_CONNECTION_LIFECYCLE.md § 6).

Für eine bevorstehende Reise legt die Person freiwillig Vorbereitungsaufgaben im Haushalt an – aus fünf festen
Vorlagen (Nutzerentscheidung 13.12.2026, keine KI): Titel und Fälligkeit lassen sich beim Anlegen ändern. Einfache
Regeln: fällig so viele Tage vor der Abreise wie die Vorlage sagt (nie vor heute); „empfohlen“ hängt an der
Reisedauer (Pflanzen ab 3 Tagen, Lebensmittel ab 2). Angeboten nur für Reisen mit Beginn heute oder später, nicht
abgesagt.

Nie doppelt: je Reise, Haushalt und Vorlage höchstens eine Aufgabe (`TripHomeTask`, Datenbank-Constraint) – auch
wenn dieselbe Reise mehrmals geändert oder der Knopf zweimal gedrückt wird. Die Aufgabe gehört dem Haushalt
(gemeinsam sichtbar); eine automatische Verbindung Reise → Haushaltsaufgabe („Betrifft“) zeigt den Zusammenhang
auf beiden Seiten.

Lebenszyklus:
* Reise verschoben → offene Aufgaben, deren Fälligkeit noch so steht wie eingetragen, wandern um dieselbe Spanne
  (nie vor heute); von Hand geänderte bleiben.
* Reise abgesagt → Aufgaben bleiben (Haushaltsdaten werden nie still gelöscht); die Reise zeigt sie mit
  „Vorbereitung entfernen“ (archiviert nur offene Aufgaben).
* Reise gelöscht → Aufgaben bleiben, die Zuordnung entfällt. Aufgabe gelöscht → Zuordnung entfällt; die Vorlage
  lässt sich neu anlegen.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date, timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone

from connections import services
from connections.models import HomeLinkAction, HomeLinkEvent, HomeLinkKind, ObjectType, RelationType, TripHomeTask
from connections.registry import KINDS
from core.models import HouseholdMembership
from haushalt import services as home_services
from haushalt.models import Task

logger = logging.getLogger(__name__)
KIND = HomeLinkKind.TRIP_HOME
MAX_TITLE = 120
CANCELLED = 'CANCELLED'


@dataclass(frozen=True)
class Template:
    key: str
    title: str
    description: str
    days_before: int
    min_trip_days: int = 0


TEMPLATES: tuple[Template, ...] = (
    Template('muell', 'Müll entsorgen', 'Restmüll, Bio und Papier vor der Abreise rausbringen.', 1),
    Template('lebensmittel', 'Verderbliche Lebensmittel verbrauchen', 'Kühlschrank durchsehen: was bis zur Rückkehr '
             'verdirbt, aufbrauchen, einfrieren oder verschenken.', 2, 2),
    Template('waesche', 'Wäsche erledigen', 'Waschen und trocknen, damit nichts feucht liegen bleibt.', 3),
    Template('pflanzen', 'Pflanzenversorgung vorbereiten', 'Gießen organisieren oder Pflanzen gut versorgen.', 4, 3),
    Template('fenster', 'Fenster schließen', 'Vor dem Losfahren alle Fenster schließen.', 0),
)
BY_KEY = {t.key: t for t in TEMPLATES}


class TripHomeError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def _log(user, trip_id: int, action: str, task_id: int | None) -> None:
    HomeLinkEvent.objects.create(owner=user, kind=KIND, source_id=trip_id, target_id=task_id, action=action)


def _trip(user, trip_id: int, *, edit: bool):
    queryset = KINDS[ObjectType.TRIP].editable(user) if edit else KINDS[ObjectType.TRIP].visible(user)
    trip = queryset.filter(pk=trip_id).first()
    if trip is None:
        if edit and KINDS[ObjectType.TRIP].visible(user).filter(pk=trip_id).exists():
            raise TripHomeError('Nur wer die Reise bearbeiten darf, kann Haushaltsaufgaben dafür anlegen.', 403)
        raise TripHomeError(services.OBJECT_NOT_FOUND, 404)
    return trip


NO_HOUSEHOLD = 'Du bist in keinem Haushalt – lege erst einen an, dann gibt es hier Vorbereitungsaufgaben.'
CHILD = 'Vorbereitungsaufgaben legen Erwachsene an.'


def _household(user):
    membership = home_services.membership_for(user)
    if membership is None:
        return None, NO_HOUSEHOLD
    if membership.role == HouseholdMembership.Role.CHILD_ACCOUNT:
        return None, CHILD
    return membership.household_id, ''


def due_for(template: Template, start: date, today: date) -> date:
    return max(start - timedelta(days=template.days_before), today)


def _trip_days(trip) -> int:
    if trip.start_date and trip.end_date:
        return (trip.end_date - trip.start_date).days + 1
    return 1


def _problem(trip, today: date) -> str:
    if trip.status == CANCELLED:
        return 'Die Reise ist abgesagt.'
    if trip.start_date is None:
        return 'Die Reise hat noch kein Startdatum.'
    if trip.start_date < today:
        return 'Die Reise hat schon begonnen.'
    return ''


def state(user, trip_id: int, today: date | None = None) -> dict:
    today = today or timezone.localdate()
    trip = _trip(user, trip_id, edit=False)
    household_id, household_problem = _household(user)
    can_edit = KINDS[ObjectType.TRIP].editable(user).filter(pk=trip.pk).exists()
    records = {r.template: r for r in TripHomeTask.objects.filter(trip_id=trip.pk, household_id=household_id or 0)}
    tasks = {t.pk: t for t in Task.objects.filter(pk__in=[r.task_id for r in records.values()], household_id=household_id or 0)}
    problem = household_problem or _problem(trip, today)
    rows = []
    for template in TEMPLATES:
        record = records.get(template.key)
        task = tasks.get(record.task_id) if record else None
        rows.append({
            'key': template.key,
            'title': template.title,
            'description': template.description,
            'days_before': template.days_before,
            'recommended': _trip_days(trip) >= template.min_trip_days,
            'due': due_for(template, trip.start_date, today).isoformat() if trip.start_date else None,
            'task': {
                'id': task.pk, 'title': task.title, 'due_date': task.due_date.isoformat() if task.due_date else None,
                'is_done': task.is_done, 'archived': task.archived_at is not None,
                'moved_by_hand': bool(record.planned_due and task.due_date != record.planned_due),
                'created_at': record.created_at.isoformat(),
            } if task else None,
        })
    open_count = sum(1 for r in rows if r['task'] and not r['task']['is_done'] and not r['task']['archived'])
    return {
        'trip': trip.pk,
        'available': not problem and can_edit,
        'problem': problem or ('' if can_edit else 'Nur wer die Reise bearbeiten darf, kann Haushaltsaufgaben dafür anlegen.'),
        'cancelled': trip.status == CANCELLED,
        'templates': rows,
        'open_tasks': open_count,
        'history': [{'action': e.action, 'label': HomeLinkAction(e.action).label, 'at': e.at.isoformat()}
                    for e in HomeLinkEvent.objects.filter(owner=user, kind=KIND, source_id=trip.pk)[:10]],
    }


PREPARATION_LIMIT = 3


def household_preparations(user, today: date | None = None) -> list[dict]:
    """Haushalt › Übersicht (Home Phase 09): Reisevorbereitungen des eigenen Haushalts, für die es Aufgaben gibt –
    nur Reisen, die die Person sehen darf, die noch nicht vorbei und nicht abgesagt sind; bald beginnende zuerst.
    Zwei Abfragen für Zuordnungen und Aufgaben, eine für die Reisen – nie je Reise."""
    today = today or timezone.localdate()
    membership = home_services.membership_for(user)
    if membership is None:
        return []
    records = list(TripHomeTask.objects.filter(household_id=membership.household_id))
    if not records:
        return []
    trips = {
        t.pk: t for t in KINDS[ObjectType.TRIP].visible(user).filter(pk__in={r.trip_id for r in records})
        if t.status != CANCELLED and (t.end_date or t.start_date) is not None and (t.end_date or t.start_date) >= today
    }
    tasks = {t.pk: t for t in Task.objects.filter(pk__in=[r.task_id for r in records], household_id=membership.household_id,
                                                   archived_at__isnull=True)}
    rows: dict[int, dict] = {}
    for record in records:
        trip, task = trips.get(record.trip_id), tasks.get(record.task_id)
        if trip is None or task is None:
            continue
        row = rows.setdefault(trip.pk, {'trip_id': trip.pk, 'title': trip.title, 'start_date': trip.start_date.isoformat() if trip.start_date else None,
                                        'open': 0, 'done': 0, 'next_due': None, 'next_title': None})
        if task.is_done:
            row['done'] += 1
            continue
        row['open'] += 1
        due = task.due_date.isoformat() if task.due_date else None
        if due and (row['next_due'] is None or due < row['next_due']):
            row['next_due'], row['next_title'] = due, task.title
    return sorted(rows.values(), key=lambda r: (r['start_date'] or '9999', r['trip_id']))[:PREPARATION_LIMIT]


def _parse_choice(raw: dict, start: date, today: date) -> tuple[Template, str, date]:
    template = BY_KEY.get(str(raw.get('key') or ''))
    if template is None:
        raise TripHomeError('Unbekannte Vorlage.')
    title = str(raw.get('title') or template.title).strip()
    if not title or len(title) > MAX_TITLE:
        raise TripHomeError(f'Der Titel braucht 1 bis {MAX_TITLE} Zeichen.')
    due_raw = raw.get('due_date')
    if due_raw in (None, ''):
        due = due_for(template, start, today)
    else:
        try:
            due = date.fromisoformat(str(due_raw))
        except ValueError:
            raise TripHomeError('Bitte ein gültiges Datum angeben.') from None
        if due < today:
            raise TripHomeError('Die Fälligkeit darf nicht in der Vergangenheit liegen.')
        if due > start:
            raise TripHomeError('Die Vorbereitung sollte spätestens am Abreisetag fällig sein.')
    return template, title, due


def create(user, trip_id: int, choices: list[dict], today: date | None = None) -> tuple[dict, list[dict]]:
    """Ausgewählte Vorlagen anlegen. Ergebnis je Vorlage: created · exists (schon vorhanden, nichts geändert) ·
    failed (mit Meldung). Jede Vorlage in einem eigenen Sicherungspunkt."""
    today = today or timezone.localdate()
    trip = _trip(user, trip_id, edit=True)
    household_id, household_problem = _household(user)
    if household_problem:
        raise TripHomeError(household_problem, 403 if household_problem == CHILD else 400)
    problem = _problem(trip, today)
    if problem:
        raise TripHomeError(problem)
    if not choices or not isinstance(choices, list):
        raise TripHomeError('Bitte wähle mindestens eine Aufgabe.')
    if len(choices) > len(TEMPLATES):
        raise TripHomeError('Zu viele Aufgaben auf einmal.')
    parsed = []
    for raw in choices:
        if not isinstance(raw, dict):
            raise TripHomeError('Ungültige Auswahl.')
        parsed.append(_parse_choice(raw, trip.start_date, today))
    if len({t.key for t, _, _ in parsed}) != len(parsed):
        raise TripHomeError('Eine Vorlage ist doppelt ausgewählt.')
    results = []
    for template, title, due in parsed:
        results.append({'key': template.key, **_create_one(user, trip, household_id, template, title, due)})
    return state(user, trip.pk, today), results


def _create_one(user, trip, household_id: int, template: Template, title: str, due: date) -> dict:
    try:
        with transaction.atomic():
            existing = TripHomeTask.objects.select_for_update().filter(trip_id=trip.pk, household_id=household_id, template=template.key).first()
            if existing is not None and Task.objects.filter(pk=existing.task_id).exists():
                return {'status': 'exists', 'task': existing.task_id}
            if existing is not None:
                existing.delete()
            task = Task.objects.create(
                household_id=household_id, title=title, description=f'{template.description} Vor der Reise „{trip.title}“.'[:500],
                due_date=due, created_by=user,
            )
            TripHomeTask.objects.create(trip_id=trip.pk, household_id=household_id, template=template.key, task_id=task.pk,
                                        planned_due=due, trip_start=trip.start_date, created_by=user)
            services.ensure_automated_connection(user, ObjectType.TRIP, trip.pk, ObjectType.HOUSEHOLD_TASK, task.pk, RelationType.AFFECTS)
            _log(user, trip.pk, HomeLinkAction.CREATE, task.pk)
            return {'status': 'created', 'task': task.pk}
    except IntegrityError:  # gleichzeitig dieselbe Vorlage
        record = TripHomeTask.objects.filter(trip_id=trip.pk, household_id=household_id, template=template.key).first()
        return {'status': 'exists', 'task': record.task_id if record else None}


def remove(user, trip_id: int, key: str | None) -> dict:
    """„Vorbereitung entfernen“: die Zuordnung lösen und OFFENE Aufgaben archivieren (wiederherstellbar). Erledigte
    bleiben als Historie. Ohne `key` alle Vorlagen der Reise."""
    trip = _trip(user, trip_id, edit=True)
    household_id, household_problem = _household(user)
    if household_problem:
        raise TripHomeError(household_problem, 403 if household_problem == CHILD else 400)
    records = TripHomeTask.objects.filter(trip_id=trip.pk, household_id=household_id)
    if key is not None:
        records = records.filter(template=key)
    with transaction.atomic():
        found = list(records.select_for_update())
        if not found:
            raise TripHomeError('Dafür gibt es keine Vorbereitungsaufgabe.', 404)
        for record in found:
            task = Task.objects.filter(pk=record.task_id, household_id=household_id).first()
            if task is not None and not task.is_done and task.archived_at is None:
                task.archived_at = timezone.now()
                task.save(update_fields=['archived_at', 'updated_at'])
            _log(user, trip.pk, HomeLinkAction.UNLINK, record.task_id)
            record.delete()
    return state(user, trip.pk)


# --------------------------------------------------------------------------- Nachziehen (Signale)


def trip_changed(trip, today: date | None = None) -> None:
    """post_save einer Reise: offene, unveränderte Aufgaben um die Verschiebung mitwandern lassen."""
    if trip.start_date is None:
        return
    today = today or timezone.localdate()
    for record in TripHomeTask.objects.filter(trip_id=trip.pk).exclude(trip_start=trip.start_date):
        try:
            with transaction.atomic():
                task = Task.objects.select_for_update().filter(pk=record.task_id).first()
                if task is None:
                    record.delete()
                    continue
                shift = (trip.start_date - record.trip_start).days if record.trip_start else 0
                untouched = record.planned_due is not None and task.due_date == record.planned_due
                if task.is_done or task.archived_at is not None or not untouched or trip.status == CANCELLED:
                    record.trip_start = trip.start_date
                    record.save(update_fields=['trip_start', 'updated_at'])
                    continue
                new_due = max(record.planned_due + timedelta(days=shift), today)
                task.due_date = new_due
                task.save(update_fields=['due_date', 'updated_at'])
                record.planned_due, record.trip_start = new_due, trip.start_date
                record.save(update_fields=['planned_due', 'trip_start', 'updated_at'])
                _log(record.created_by, trip.pk, HomeLinkAction.UPDATE, task.pk)
        except Exception:
            logger.exception('Reise → Haushalt: Nachziehen fehlgeschlagen (Reise %s, Aufgabe %s)', trip.pk, record.task_id)
            _log(record.created_by, trip.pk, HomeLinkAction.FAILED, record.task_id)


def trip_deleted(trip_id: int) -> None:
    for record in TripHomeTask.objects.filter(trip_id=trip_id):
        _log(record.created_by, trip_id, HomeLinkAction.SOURCE_GONE, record.task_id)
        record.delete()


def task_deleted(task_id: int) -> None:
    for record in TripHomeTask.objects.filter(task_id=task_id):
        _log(record.created_by, record.trip_id, HomeLinkAction.TARGET_GONE, task_id)
        record.delete()
