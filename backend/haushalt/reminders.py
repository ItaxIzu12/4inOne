"""Home Phase 04 (12.12.2026): Erinnerungen an Haushaltsaufgaben über die bestehende Web-Push-Architektur
(core/webpush.py, core/push_delivery.py, core.PushDelivery). Verbindlich: docs/home/HOME_REMINDER_BEHAVIOR.md.

Läuft im 5-Minuten-Lauf `manage.py send_push_notifications` (systemd-Timer bzw. Task „push“ im Docker-Betrieb) und
schickt, was im Fenster der letzten 30 Minuten fällig wurde. Ohne VAPID-Schlüssel oder ohne Lauf kommt nichts – das
wird in der App nicht anders behauptet.

Regeln:
- Fällig zur Fälligkeit (Datum + Uhrzeit, ohne Uhrzeit 09:00) minus Vorlauf, in der Zone der App (settings.TIME_ZONE);
  Sommerzeit über zoneinfo (Lücke → Versatz davor, doppelte Stunde → erstes Vorkommen).
- Empfänger: die zuständige Person (folgt der Rotation); ohne Zuständige, wer die Erinnerung gesetzt hat. Nur aktuelle
  Mitglieder des Haushalts, nur mit mindestens einem Gerät und eingeschaltetem Thema „Haushalt“ (`push_household`).
- Nur offene, nicht pausierte, nicht archivierte Aufgaben mit Fälligkeit.
- Genau einmal je Person und Vorkommen: Schlüssel `hh:<Aufgabe>:<Zeitpunkt>` in core.PushDelivery (eindeutig, auch bei
  doppeltem oder gleichzeitigem Lauf). Rückt eine Routine weiter oder wird verschoben, ist der Zeitpunkt ein anderer.
- Inhalt knapp: Titel und „Fällig heute/morgen/am …“, kein Raum, keine Beschreibung.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone

from core import webpush
from core.models import HouseholdMembership, PushDelivery, PushSubscription, UserPreference
from core.push_delivery import deliver

from . import recurrence
from .models import FolderEntry, MaintenancePlan, Task

WINDOW = timedelta(minutes=30)
TOPIC_FIELD = 'push_household'
DEFAULT_TIME = time(9, 0)
MAX_OFFSET_MINUTES = 7 * 24 * 60  # höchstens eine Woche vorher
OFFSETS = (0, 15, 60, 180, 24 * 60, 2 * 24 * 60, MAX_OFFSET_MINUTES)


@dataclass(frozen=True)
class DueReminder:
    task_id: int
    user_id: int
    key: str
    title: str
    body: str
    url: str


def moment(task: Task) -> datetime | None:
    """Zeitpunkt der Erinnerung (aware) oder None ohne Erinnerung/Fälligkeit."""
    if task.reminder_offset_minutes is None or task.due_date is None:
        return None
    local = datetime.combine(task.due_date, task.due_time or DEFAULT_TIME).replace(tzinfo=recurrence.zone())
    return local - timedelta(minutes=task.reminder_offset_minutes)


def recipient_id(task: Task, members: set[int]) -> int | None:
    """Zuständige Person, sonst wer die Erinnerung gesetzt hat – jeweils nur als aktuelles Mitglied."""
    for candidate in (task.assigned_to_id, task.reminder_set_by_id):
        if candidate is not None and candidate in members:
            return candidate
    return None


def _when(due: date, today: date) -> str:
    if due == today:
        return 'heute'
    if due == today + timedelta(days=1):
        return 'morgen'
    return f'am {due.strftime("%d.%m.")}'


def due_reminders(now: datetime) -> list[DueReminder]:
    since = now - WINDOW
    tz = recurrence.zone()
    today = now.astimezone(tz).date()
    lower = (since - timedelta(days=1)).astimezone(tz).date()
    upper = (now + timedelta(minutes=MAX_OFFSET_MINUTES, days=1)).astimezone(tz).date()
    tasks = Task.objects.filter(
        reminder_offset_minutes__isnull=False, due_date__range=(lower, upper), is_done=False, is_paused=False,
        archived_at__isnull=True,
    ).only('id', 'title', 'household_id', 'due_date', 'due_time', 'reminder_offset_minutes', 'assigned_to_id', 'reminder_set_by_id')
    tasks = list(tasks)
    if not tasks:
        return []
    members: dict[int, set[int]] = {}
    for household_id, user_id in HouseholdMembership.objects.filter(household_id__in={t.household_id for t in tasks}).values_list('household_id', 'user_id'):
        members.setdefault(household_id, set()).add(user_id)
    out: list[DueReminder] = []
    for task in tasks:
        at = moment(task)
        if at is None or not (since < at <= now):
            continue
        user_id = recipient_id(task, members.get(task.household_id, set()))
        if user_id is None:
            continue
        body = f'Fällig {_when(task.due_date, today)}' + (f' um {task.due_time.strftime("%H:%M")} Uhr' if task.due_time else '')
        out.append(DueReminder(task.pk, user_id, f'hh:{task.pk}:{int(at.timestamp())}', task.title, body,
                               f'/haushalt?tab=aufgaben&aufgabe={task.pk}'))
    if not out:
        return []
    return _reachable(out)


def _reachable(out: list[DueReminder]) -> list[DueReminder]:
    """Nur Personen mit mindestens einem Gerät und eingeschaltetem Thema „Haushalt“."""
    if not out:
        return []
    with_devices = set(PushSubscription.objects.filter(user_id__in={d.user_id for d in out}).values_list('user_id', flat=True))
    muted = set(UserPreference.objects.filter(user_id__in=with_devices, **{TOPIC_FIELD: False}).values_list('user_id', flat=True))
    return [d for d in out if d.user_id in with_devices and d.user_id not in muted]


MAX_MAINTENANCE_LEAD_DAYS = 60


def maintenance_moment(plan: MaintenancePlan) -> datetime | None:
    """Home Phase 07: Wartung um 09:00 am Fälligkeitstag minus Vorlauf in Tagen (docs/home/HOME_MAINTENANCE_MANAGEMENT.md)."""
    if plan.reminder_days is None or plan.next_due is None:
        return None
    return datetime.combine(plan.next_due - timedelta(days=plan.reminder_days), DEFAULT_TIME).replace(tzinfo=recurrence.zone())


def maintenance_reminders(now: datetime) -> list[DueReminder]:
    """Wartungen erinnern alle Erwachsenen des Haushalts (der Ordner ist für Kind-Konten gesperrt), genau einmal je
    Person und Termin (`hhw:<Plan>:<Zeitpunkt>`). Archivierte Pläne, archivierte oder außer Betrieb gesetzte
    Gegenstände erinnern nicht."""
    since = now - WINDOW
    tz = recurrence.zone()
    today = now.astimezone(tz).date()
    lower = (since - timedelta(days=1)).astimezone(tz).date()
    upper = (now + timedelta(days=MAX_MAINTENANCE_LEAD_DAYS + 1)).astimezone(tz).date()
    plans = list(
        MaintenancePlan.objects.filter(
            reminder_days__isnull=False, next_due__range=(lower, upper), archived_at__isnull=True,
            entry__archived_at__isnull=True, entry__kind=FolderEntry.Kind.DEVICE,
        ).exclude(entry__status=FolderEntry.Status.RETIRED).select_related('entry')
    )
    if not plans:
        return []
    adults: dict[int, list[int]] = {}
    for household_id, user_id in (HouseholdMembership.objects.filter(household_id__in={p.entry.household_id for p in plans})
                                  .exclude(role=HouseholdMembership.Role.CHILD_ACCOUNT).values_list('household_id', 'user_id')):
        adults.setdefault(household_id, []).append(user_id)
    out: list[DueReminder] = []
    for plan in plans:
        at = maintenance_moment(plan)
        if at is None or not (since < at <= now):
            continue
        body = f'{plan.entry.name} · fällig {_when(plan.next_due, today)}'
        for user_id in adults.get(plan.entry.household_id, []):
            out.append(DueReminder(plan.pk, user_id, f'hhw:{plan.pk}:{int(at.timestamp())}', plan.title, body,
                                   f'/haushalt?tab=inventar&gegenstand={plan.entry_id}'))
    return _reachable(out)


def send_due(now: datetime | None = None, dry_run: bool = False) -> dict:
    now = now or timezone.now()
    stats = {'due': 0, 'sent': 0, 'skipped': 0, 'failed': 0}
    if not webpush.enabled():
        return stats
    for due in [*due_reminders(now), *maintenance_reminders(now)]:
        stats['due'] += 1
        if dry_run:
            stats['sent'] += 1
            continue
        try:
            with transaction.atomic():
                PushDelivery.objects.create(user_id=due.user_id, key=due.key[:120])
        except IntegrityError:
            stats['skipped'] += 1  # schon verschickt (auch bei gleichzeitigem Lauf)
            continue
        payload = webpush.notification_payload(due.title, due.body, due.url, due.key.rsplit(':', 1)[0])
        results = [deliver(sub, payload) for sub in PushSubscription.objects.filter(user_id=due.user_id)]
        stats['sent' if any(results) else 'failed'] += 1
    return stats
