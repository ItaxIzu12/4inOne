"""Planner Phase 05 (09.12.2026): Termin-Erinnerungen über die bestehende Push-Architektur (core/webpush.py,
core/push_delivery.py, core.PushDelivery). Läuft im selben 5-Minuten-Lauf wie die Reise-Erinnerungen
(`manage.py send_push_notifications`) und schickt, was im Fenster der letzten 30 Minuten fällig wurde.

Regeln:
- Fällig ist eine Erinnerung zum Beginn des Vorkommens minus Vorlauf. Ganztägige Termine haben keinen Beginn mit
  Uhrzeit – sie erinnern um 09:00 in der Zone des Termins am ersten Tag (minus Vorlauf, „1 Tag vorher“ = Vortag 09:00).
- Serien: jedes Vorkommen einzeln, mit Ausnahmen (abgesagt = keine Erinnerung, verschoben = neuer Zeitpunkt, geänderter
  Titel = neuer Titel).
- Genau einmal je Person und Vorkommen: Schlüssel `cal:<Erinnerung>:<Zeitpunkt>` in core.PushDelivery (eindeutig, auch
  bei doppeltem oder gleichzeitigem Lauf). Wird der Termin verschoben, ist der Zeitpunkt ein anderer – die Erinnerung
  kommt zum neuen Zeitpunkt. Gelöschte Termine nehmen ihre Erinnerungen mit (CASCADE), also kommt nichts mehr.
- Nur an die Person, die die Erinnerung gesetzt hat, nur solange sie den Termin noch sehen darf (gemeinsamer Kalender
  verlassen = keine Erinnerung), nur mit mindestens einem Gerät und eingeschaltetem Thema „Kalender“.
- Inhalt knapp: Titel, Uhrzeit (bzw. „ganztägig“), Ort. Keine Beschreibung.

Seit Planner Phase 06 (10.12.2026) auch Aufgaben: fällig zur Fälligkeit minus Vorlauf (ohne Uhrzeit 09:00 in der Zone
der Aufgabe), nur offene, nicht archivierte Aufgaben, eigenes Thema „Aufgaben“ (`push_tasks`), Schlüssel
`task:<Erinnerung>:<Zeitpunkt>`. Wiederkehrende Aufgaben erinnern an ihre jeweils aktuelle Fälligkeit (nach dem
Erledigen rückt sie weiter, die nächste Erinnerung kommt zum neuen Zeitpunkt)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from core import webpush
from core.models import PushDelivery, PushSubscription, UserPreference
from core.push_delivery import deliver

from . import calendars, services
from .models import PersonalEvent, PersonalTask, Reminder

WINDOW = timedelta(minutes=30)
TOPIC_FIELD = 'push_calendar'
TASK_TOPIC_FIELD = 'push_tasks'


@dataclass(frozen=True)
class DueReminder:
    reminder_id: int
    user_id: int
    event_id: int  # Termin bzw. Aufgabe, je nach `kind`
    key: str
    title: str
    body: str
    url: str
    kind: str = 'event'


def _when(event: PersonalEvent, start: datetime, now: datetime) -> str:
    tz = services.event_zone(event)
    local = start.astimezone(tz)
    today = now.astimezone(tz).date()
    day = 'heute' if local.date() == today else 'morgen' if local.date() == today + timedelta(days=1) else local.strftime('%d.%m.')
    return f'{day}, ganztägig' if event.all_day else f'{day} um {local.strftime("%H:%M")} Uhr'


def _recipients(field: str = TOPIC_FIELD) -> set[int]:
    with_devices = set(PushSubscription.objects.values_list('user_id', flat=True))
    off = set(UserPreference.objects.filter(user_id__in=with_devices, **{field: False}).values_list('user_id', flat=True))
    return with_devices - off


def due_task_reminders(now: datetime) -> list[DueReminder]:
    since = now - WINDOW
    users = _recipients(TASK_TOPIC_FIELD)
    if not users:
        return []
    window = (now - timedelta(days=2)).date(), (now + timedelta(minutes=Reminder.MAX_MINUTES, days=2)).date()
    reminders = Reminder.objects.filter(
        task__isnull=False, owner_id__in=users, task__owner_id__in=users, task__status__in=PersonalTask.ACTIVE_STATUSES,
        task__archived_at__isnull=True, task__due_date__range=window,
    ).select_related('task')
    out: list[DueReminder] = []
    for reminder in reminders:
        task = reminder.task
        if reminder.owner_id != task.owner_id:
            continue
        moment = services.reminder_moment_for_task(task, reminder.minutes_before)
        if not (since < moment <= now):
            continue
        tz = services.zone_or_default(task.timezone)
        today = now.astimezone(tz).date()
        day = 'heute' if task.due_date == today else 'morgen' if task.due_date == today + timedelta(days=1) else task.due_date.strftime('%d.%m.')
        body = f'Fällig {day}' + (f' um {task.due_time.strftime("%H:%M")} Uhr' if task.due_time else '')
        out.append(DueReminder(reminder.pk, reminder.owner_id, task.pk, f'task:{reminder.pk}:{int(moment.timestamp())}',
                               task.title, body, f'/organisation?kind=task&id={task.pk}', 'task'))
    return out


def due_reminders(now: datetime) -> list[DueReminder]:
    since = now - WINDOW
    users = _recipients()
    if not users:
        return due_task_reminders(now)
    out: list[DueReminder] = []
    # Einzeltermine nur, wenn ihr Beginn überhaupt in Reichweite liegt (Vorlauf höchstens vier Wochen); Serien immer
    horizon = Q(event__starts_at__gte=since - timedelta(days=2), event__starts_at__lte=now + timedelta(minutes=Reminder.MAX_MINUTES, days=2))
    reminders = (Reminder.objects.filter(event__isnull=False, owner_id__in=users).filter(horizon | ~Q(event__recurrence=''))
                 .select_related('event').prefetch_related('event__exceptions'))
    for reminder in reminders:
        event = reminder.event
        lead = timedelta(minutes=reminder.minutes_before)
        tz = services.event_zone(event)
        # Vorkommen, deren Erinnerung ins Fenster fällt: Beginn in (since + Vorlauf, now + Vorlauf], ganztägig ±1 Tag
        lower = (since + lead - timedelta(days=1)).astimezone(tz).date()
        upper = (now + lead + timedelta(days=1)).astimezone(tz).date()
        for occ in services.occurrences_for_event(event, lower, upper, tz):
            moment = services.event_reminder_moment(event, occ.starts_at, reminder.minutes_before)
            if not (since < moment <= now):
                continue
            title = occ.exception.title if occ.exception is not None and occ.exception.title is not None else event.title
            location = occ.exception.location if occ.exception is not None and occ.exception.location is not None else event.location
            body = _when(event, occ.starts_at, now) + (f' · {location}' if location else '')
            out.append(DueReminder(
                reminder.pk, reminder.owner_id, event.pk, f'cal:{reminder.pk}:{int(moment.timestamp())}', title, body,
                f'/organisation?kind=event&id={event.pk}',
            ))
    # Sichtbarkeit erst für die Fälligen prüfen (gemeinsamen Kalender verlassen, Freigabe entzogen → nichts mehr)
    allowed: dict[int, set[int]] = {}
    for user in get_user_model().objects.filter(pk__in={d.user_id for d in out}):
        wanted = [d.event_id for d in out if d.user_id == user.pk]
        allowed[user.pk] = set(calendars.visible_events(user).filter(pk__in=wanted).values_list('pk', flat=True))
    return [d for d in out if d.event_id in allowed.get(d.user_id, set())] + due_task_reminders(now)


def send_due(now: datetime | None = None, dry_run: bool = False) -> dict:
    now = now or timezone.now()
    stats = {'due': 0, 'sent': 0, 'skipped': 0, 'failed': 0}
    if not webpush.enabled():
        return stats
    for due in due_reminders(now):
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
        tag = f'cal:{due.event_id}' if due.kind == 'event' else f'task:{due.event_id}'
        payload = webpush.notification_payload(due.title, due.body, due.url, tag)
        results = [deliver(sub, payload) for sub in PushSubscription.objects.filter(user_id=due.user_id)]
        stats['sent' if any(results) else 'failed'] += 1
    return stats
