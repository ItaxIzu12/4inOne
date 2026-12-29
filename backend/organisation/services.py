"""Fachlogik der Organisation: Termine eines Zeitraums (mit Wiederholungen),
das Erledigen wiederkehrender Aufgaben und die Kennzahlen für das Dashboard.
Alles nur für die eigene Person — der Eigentümer wird immer mitgegeben."""

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers

from core import rrule
from core.recurrence import next_after
from .models import DEFAULT_TIMEZONE, EventException, EventShare, PersonalEvent, PersonalProject, PersonalTask, Recurrence, Reminder

# Höchstens so viele Tage auf einmal — der Kalender lädt nie Jahre.
MAX_RANGE_DAYS = 400
# Höchstens so viele Vorkommen einer Serie pro Abfrage (z. B. täglich über 400 Tage).
MAX_OCCURRENCES_PER_SERIES = 1000


def zone_or_default(tz_name: str | None) -> ZoneInfo:
    """Gespeicherte Zone; ungültig oder leer = DEFAULT_TIMEZONE (für Daten, die schon in der Datenbank stehen)."""
    try:
        return ZoneInfo(tz_name or DEFAULT_TIMEZONE)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo(DEFAULT_TIMEZONE)


def zone(tz_name: str) -> ZoneInfo:
    try:
        return ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, ValueError, TypeError):
        raise serializers.ValidationError({'timezone': 'Unbekannte Zeitzone.'})


@dataclass
class Occurrence:
    """Ein Vorkommen eines Termins im angefragten Zeitraum. Bei Serien ist `original_start` der berechnete Beginn
    (Schlüssel für Ausnahmen); `exception` ist eine geänderte Ausnahme, deren Felder Vorrang haben."""

    event: PersonalEvent
    starts_at: datetime
    ends_at: datetime | None
    original_start: datetime | None = None
    exception: EventException | None = None

    # Ein einzeln geändertes Vorkommen heißt so, wie es geändert wurde
    @property
    def title(self) -> str:
        return self.exception.title if self.exception and self.exception.title is not None else self.event.title

    @property
    def location(self) -> str:
        return self.exception.location if self.exception and self.exception.location is not None else self.event.location


def event_zone(event: PersonalEvent) -> ZoneInfo:
    return zone_or_default(event.timezone)


def sync_all_day(event: PersonalEvent) -> None:
    """Ganztägig: lokale Daten sind die Quelle. Fehlen sie (alter Vertrag mit starts_at = Mitternacht), werden sie aus
    starts_at/ends_at in der Zone des Termins gelesen; danach wird starts_at/ends_at wieder Mitternacht dieser Tage.
    Mit Uhrzeit: keine Daten (sie würden sonst veralten)."""
    if not event.all_day:
        event.start_date = None
        event.end_date = None
        return
    tz = event_zone(event)
    if event.start_date is None and event.starts_at is not None:
        event.start_date = event.starts_at.astimezone(tz).date()
        if event.end_date is None and event.ends_at is not None:
            event.end_date = event.ends_at.astimezone(tz).date()
    if event.start_date is None:
        return
    if event.end_date is not None and event.end_date <= event.start_date:
        event.end_date = None
    event.starts_at = datetime.combine(event.start_date, time.min, tzinfo=tz)
    event.ends_at = datetime.combine(event.end_date, time.min, tzinfo=tz) if event.end_date else None


def series_rule(event: PersonalEvent) -> dict[str, str] | None:
    """Regel einer Serie als dict – einfache Rhythmen über core.rrule.simple_rule, eigene aus `rrule`."""
    if not event.recurrence:
        return None
    if event.recurrence == Recurrence.CUSTOM:
        return rrule.parse(event.rrule)
    first = event.start_date if event.all_day and event.start_date else event.starts_at.astimezone(event_zone(event)).date()
    return rrule.simple_rule(event.recurrence, first)


def _series_starts(event: PersonalEvent, lower: datetime, upper: datetime) -> list[datetime]:
    """Berechnete Beginne (aware, in der Zone des Termins) bis `upper`; nie unbegrenzt (core.rrule.expand)."""
    tz = event_zone(event)
    first = event.starts_at.astimezone(tz)
    if event.all_day and event.start_date:
        first = datetime.combine(event.start_date, time.min, tzinfo=tz)
    rule = series_rule(event)
    starts = rrule.expand(first, rule, upper, MAX_OCCURRENCES_PER_SERIES, window_start=lower) if rule else None
    return starts if starts is not None else [first]


def occurrences_between(user, start: date, end: date, tz: ZoneInfo) -> list[Occurrence]:
    """Alle für `user` sichtbaren Termine (eigene private + gemeinsame Kalender + Freigaben, organisation/calendars.py),
    die den Bereich [start, end] (Tage, einschließlich, in `tz`) berühren. Serien einmal pro Vorkommen, mit Ausnahmen
    (abgesagt = entfällt, geändert = eigene Felder, auch wenn es in den Zeitraum hinein oder heraus verschoben wurde).
    Ganztägige Vorkommen beginnen um Mitternacht des lokalen Datums in `tz` (so zeigt jede Zone denselben Tag)."""
    from organisation.calendars import visible_events

    lower = datetime.combine(start, time.min, tzinfo=tz)
    upper = datetime.combine(end + timedelta(days=1), time.min, tzinfo=tz)
    rows: list[Occurrence] = []
    visible = visible_events(user).select_related('calendar', 'owner').prefetch_related('shares')
    single = visible.filter(recurrence='', starts_at__lt=upper + timedelta(days=1)).filter(
        Q(starts_at__gte=lower - timedelta(days=1)) | Q(ends_at__gte=lower - timedelta(days=1))
    )
    for event in single:
        occ = _occurrence(event, event.starts_at, tz)
        if _touches(occ, lower, upper):
            rows.append(occ)
    series = list(visible.filter(starts_at__lt=upper + timedelta(days=1)).exclude(recurrence='').prefetch_related('exceptions'))
    for event in series:
        exceptions = {e.original_start: e for e in event.exceptions.all()}
        length_days = ((event.end_date - event.start_date).days if event.all_day and event.end_date and event.start_date else 0)
        length = (event.ends_at - event.starts_at) if event.ends_at and not event.all_day else None
        reach = timedelta(days=max(length_days, length.days if length else 0) + 1)
        for begin in _series_starts(event, lower - reach, upper + timedelta(days=1)):
            key = begin.astimezone(dt_timezone.utc)
            exception = exceptions.pop(key, None)
            if exception is not None and exception.cancelled:
                continue
            occ = _occurrence(event, begin, tz, original=key, exception=exception)
            if _touches(occ, lower, upper):
                rows.append(occ)
        # Verschobene Vorkommen, deren ursprünglicher Beginn außerhalb des berechneten Fensters liegt
        for key, exception in exceptions.items():
            if exception.cancelled or exception.starts_at is None:
                continue
            occ = _occurrence(event, key, tz, original=key, exception=exception)
            if _touches(occ, lower, upper):
                rows.append(occ)
    rows.sort(key=lambda row: (row.starts_at, row.event.pk))
    return rows


def _occurrence(event: PersonalEvent, begin: datetime, tz: ZoneInfo, original: datetime | None = None,
                exception: EventException | None = None) -> Occurrence:
    if event.all_day:
        local_day = begin.astimezone(event_zone(event)).date()
        days = (event.end_date - event.start_date).days if event.end_date and event.start_date else 0
        starts = datetime.combine(local_day, time.min, tzinfo=tz)
        ends = datetime.combine(local_day + timedelta(days=days), time.min, tzinfo=tz) if days else None
    else:
        length = (event.ends_at - event.starts_at) if event.ends_at else None
        starts = begin
        ends = begin + length if length else None
    if exception is not None and exception.starts_at is not None:
        shift = exception.starts_at - (original or begin)
        starts = starts + shift
        ends = exception.ends_at if exception.ends_at is not None else (ends + shift if ends else None)
    elif exception is not None and exception.ends_at is not None:
        ends = exception.ends_at
    return Occurrence(event, starts, ends, original, exception)


def _touches(occ: Occurrence, lower: datetime, upper: datetime) -> bool:
    return occ.starts_at < upper and (occ.starts_at >= lower or (occ.ends_at is not None and occ.ends_at >= lower))


def events_between(user, start: date, end: date, tz: ZoneInfo) -> list[tuple]:
    """Bisheriger Vertrag (Today, Summary, Erinnerungs-E-Mail): (event, occ_start, occ_end) je Vorkommen."""
    return [(o.event, o.starts_at, o.ends_at) for o in occurrences_between(user, start, end, tz)]


SERIES_FIELDS = ('starts_at', 'timezone', 'all_day', 'start_date', 'recurrence', 'rrule')


def series_snapshot(event: PersonalEvent) -> dict:
    """Die Felder, die bestimmen, wann die Vorkommen einer Serie liegen (vor einer Änderung merken)."""
    return {field: getattr(event, field) for field in SERIES_FIELDS}


def _is_occurrence(event: PersonalEvent, moment: datetime) -> bool:
    starts = _series_starts(event, moment - timedelta(days=1), moment + timedelta(days=1))
    return any(start.astimezone(dt_timezone.utc) == moment for start in starts)


@transaction.atomic
def realign_exceptions(event: PersonalEvent, before: dict) -> int:
    """Nach einer Änderung an der Serie: Ausnahmen wandern mit. Verschiebt sich die Serie (andere Uhrzeit, anderes
    Startdatum, andere Zone), verschiebt sich der Schlüssel jeder Ausnahme um dieselbe Ortszeit-Spanne. Passt er danach
    nicht zu einem Vorkommen, bleibt der alte Schlüssel, wenn der noch ein Vorkommen ist (z. B. „wöchentlich“ →
    „täglich“). Sonst gibt es das Vorkommen nicht mehr: die Ausnahme wird entfernt. Ohne Wiederholung entfallen alle.
    Eine ausdrücklich verschobene Zeit (starts_at/ends_at der Ausnahme) bleibt, wie sie ist. Gibt die Zahl der
    entfernten Ausnahmen zurück."""
    if all(getattr(event, field) == before[field] for field in SERIES_FIELDS):
        return 0
    exceptions = sorted(event.exceptions.all(), key=lambda e: (e.original_start, e.pk))
    if not exceptions:
        return 0
    if not event.recurrence:
        event.exceptions.all().delete()
        return len(exceptions)
    old_tz, new_tz = zone_or_default(before['timezone']), event_zone(event)
    shift = event.starts_at.astimezone(new_tz).replace(tzinfo=None) - before['starts_at'].astimezone(old_tz).replace(tzinfo=None)
    taken: set[datetime] = set()
    moved: list[EventException] = []
    dropped: list[int] = []
    for exception in exceptions:
        local = exception.original_start.astimezone(old_tz).replace(tzinfo=None) + shift
        shifted = local.replace(tzinfo=new_tz).astimezone(dt_timezone.utc)  # fold=0 wie bei der Serie
        candidates = [shifted, exception.original_start] if shift else [exception.original_start, shifted]
        target = next((c for c in candidates if c not in taken and _is_occurrence(event, c)), None)
        if target is None:
            dropped.append(exception.pk)
            continue
        taken.add(target)
        if target != exception.original_start:
            exception.original_start = target
            moved.append(exception)
    # Löschen und mit derselben ID neu anlegen: so stört der eindeutige Schlüssel (event, original_start) nie,
    # auch wenn zwei Ausnahmen ihre Plätze tauschen.
    EventException.objects.filter(pk__in=dropped + [e.pk for e in moved]).delete()
    EventException.objects.bulk_create(moved)
    return len(dropped)


@transaction.atomic
def split_series(event: PersonalEvent, original_start: datetime) -> PersonalEvent:
    """„Dieses und alle folgenden“: die alte Serie endet vor `original_start` (UNTIL), eine neue Serie mit denselben
    Feldern beginnt dort. Ausnahmen ab diesem Vorkommen gehören zur neuen Serie und werden übernommen. Gibt die neue
    Serie zurück; Änderungen an ihr setzt der Aufrufer."""
    if not event.recurrence:
        raise serializers.ValidationError({'original_start': 'Der Termin wiederholt sich nicht.'})
    tz = event_zone(event)
    first = event.starts_at.astimezone(tz)
    if original_start <= first.astimezone(dt_timezone.utc):
        raise serializers.ValidationError({'original_start': 'Für das erste Vorkommen die ganze Serie ändern.'})
    starts = _series_starts(event, original_start - timedelta(days=1), original_start + timedelta(days=1))
    if not any(s.astimezone(dt_timezone.utc) == original_start for s in starts):
        raise serializers.ValidationError({'original_start': 'Zu diesem Zeitpunkt gibt es kein Vorkommen.'})
    rule = series_rule(event)
    old_rule = dict(rule)
    old_rule.pop('COUNT', None)
    old_rule['UNTIL'] = rrule.format_until(original_start - timedelta(seconds=1))
    new_rule = dict(rule)
    if 'COUNT' in rule:
        done = len([s for s in rrule.expand(first, rule, original_start - timedelta(seconds=1), rrule.MAX_COUNT) or []])
        new_rule['COUNT'] = str(max(1, int(rule['COUNT']) - done))
    successor = PersonalEvent.objects.get(pk=event.pk)
    successor.pk = None
    successor.id = None
    successor.version = 1
    local_start = original_start.astimezone(tz)
    if event.all_day:
        days = (event.end_date - event.start_date).days if event.end_date else 0
        successor.start_date = local_start.date()
        successor.end_date = successor.start_date + timedelta(days=days) if days else None
    else:
        length = (event.ends_at - event.starts_at) if event.ends_at else None
        successor.starts_at = original_start
        successor.ends_at = original_start + length if length else None
    successor.recurrence = Recurrence.CUSTOM
    successor.rrule = rrule.validate(';'.join(f'{k}={v}' for k, v in new_rule.items()))
    successor.save()
    EventShare.objects.bulk_create([EventShare(event=successor, user_id=share.user_id) for share in event.shares.all()])
    event.exceptions.filter(original_start__gte=original_start).update(event=successor)
    # Planner Phase 05: Erinnerungen gelten auch für den neuen Teil der Serie (jede Person behält ihre eigenen)
    Reminder.objects.bulk_create([
        Reminder(owner_id=r.owner_id, event=successor, minutes_before=r.minutes_before) for r in event.reminders.all()
    ])
    event.recurrence = Recurrence.CUSTOM
    event.rrule = rrule.validate(';'.join(f'{k}={v}' for k, v in old_rule.items()))
    event.version += 1
    event.save()
    return successor


ALL_DAY_REMINDER_AT = time(9, 0)


def event_reminder_moment(event: PersonalEvent, occurrence_start: datetime, minutes_before: int) -> datetime:
    """Wann an ein Vorkommen erinnert wird (Planner Phase 05). Ganztägig gibt es keine Uhrzeit: 09:00 am ersten Tag in
    der Zone des Termins, „1 Tag vorher“ also am Vortag um 09:00 – unabhängig davon, wo die Person gerade ist."""
    if event.all_day:
        day = occurrence_start.astimezone(event_zone(event)).date()
        occurrence_start = datetime.combine(day, ALL_DAY_REMINDER_AT, tzinfo=event_zone(event))
    return occurrence_start - timedelta(minutes=minutes_before)


def reminder_moment_for_task(task: PersonalTask, minutes_before: int) -> datetime:
    """Fälligkeit (ohne Uhrzeit 09:00 in der Zone der Aufgabe) minus Vorlauf."""
    due = datetime.combine(task.due_date, task.due_time or ALL_DAY_REMINDER_AT, tzinfo=zone_or_default(task.timezone))
    return due - timedelta(minutes=minutes_before)


def reminder_due_at(reminder, now: datetime | None = None) -> datetime | None:
    """Nächster Erinnerungszeitpunkt (UTC) ab `now`: Termin = nächstes Vorkommen (mit Ausnahmen) minus Vorlauf,
    Aufgabe = Fälligkeit (ohne Uhrzeit 09:00 in der Zone der Aufgabe) minus Vorlauf. None = nichts mehr fällig."""
    now = now or timezone.now()
    lead = timedelta(minutes=reminder.minutes_before)
    if reminder.task_id:
        task = reminder.task
        if task.due_date is None or task.status not in PersonalTask.ACTIVE_STATUSES or task.archived_at:
            return None
        due = reminder_moment_for_task(task, reminder.minutes_before)
        return due if due >= now else None
    event = reminder.event
    if not event.recurrence:
        moment = event_reminder_moment(event, event.starts_at, reminder.minutes_before)
        return moment if moment >= now else None
    tz = event_zone(event)
    # Suche ab dem späteren von „jetzt“ und Serienbeginn – so findet sie auch Serien, die erst in Jahren beginnen.
    local = (max(now + lead, event.starts_at).astimezone(tz) - timedelta(days=1)).date()
    for days in (31, 400):
        for occ in occurrences_for_event(event, local, local + timedelta(days=days), tz):
            moment = event_reminder_moment(event, occ.starts_at, reminder.minutes_before)
            if moment >= now:
                return moment
    return None


def occurrences_for_event(event: PersonalEvent, start: date, end: date, tz: ZoneInfo) -> list[Occurrence]:
    """Vorkommen eines einzelnen Termins (ohne Sichtbarkeitsfilter – der Aufrufer hat ihn bereits geprüft)."""
    lower = datetime.combine(start, time.min, tzinfo=tz)
    upper = datetime.combine(end + timedelta(days=1), time.min, tzinfo=tz)
    if not event.recurrence:
        occ = _occurrence(event, event.starts_at, tz)
        return [occ] if _touches(occ, lower, upper) else []
    exceptions = {e.original_start: e for e in event.exceptions.all()}
    rows = []
    for begin in _series_starts(event, lower - timedelta(days=1), upper):
        key = begin.astimezone(dt_timezone.utc)
        exception = exceptions.get(key)
        if exception is not None and exception.cancelled:
            continue
        occ = _occurrence(event, begin, tz, original=key, exception=exception)
        if _touches(occ, lower, upper):
            rows.append(occ)
    return rows


# ---------------------------------------------------------------------------- Status und Fortschritt

_S = PersonalTask.Status
# Planner Phase 06 (docs/planner/06-tasks.md › Statusmodell). ARCHIVED verlässt man nur über tasks/{id}/restore/,
# DONE → OPEN schicken ältere Clients beim „Wieder öffnen“ – der Serializer macht daraus REOPENED.
TASK_TRANSITIONS = {
    _S.OPEN: {_S.IN_PROGRESS, _S.DONE, _S.ARCHIVED},
    _S.IN_PROGRESS: {_S.OPEN, _S.DONE, _S.ARCHIVED},
    _S.DONE: {_S.REOPENED, _S.ARCHIVED},
    _S.REOPENED: {_S.IN_PROGRESS, _S.DONE, _S.ARCHIVED},
    _S.ARCHIVED: set(),
}

PROJECT_TRANSITIONS = {
    # Planner Phase 08 (Ausbau): „Geplant“ = noch nicht begonnen. Ein Zieldatum schließt nie selbst ab – Abschließen ist
    # immer eine Entscheidung der Person. Archivieren ist kein Status, sondern eine eigene Aktion aus jedem Status
    # (`archived_at`, nur lesbar bis „Wiederherstellen“). Doku: docs/planner/08-projects.md › Status.
    PersonalProject.Status.PLANNED: {PersonalProject.Status.ACTIVE, PersonalProject.Status.CANCELLED},
    PersonalProject.Status.ACTIVE: {PersonalProject.Status.PLANNED, PersonalProject.Status.PAUSED, PersonalProject.Status.COMPLETED, PersonalProject.Status.CANCELLED},
    PersonalProject.Status.PAUSED: {PersonalProject.Status.ACTIVE, PersonalProject.Status.COMPLETED, PersonalProject.Status.CANCELLED},
    PersonalProject.Status.COMPLETED: {PersonalProject.Status.ACTIVE},
    PersonalProject.Status.CANCELLED: {PersonalProject.Status.ACTIVE, PersonalProject.Status.PLANNED},
}


def check_transition(table: dict, current: str, new: str) -> None:
    if new != current and new not in table.get(current, set()):
        labels = {**dict(PersonalTask.Status.choices), **dict(PersonalProject.Status.choices)}
        raise serializers.ValidationError({'status': f'Vom Status „{labels.get(current, current)}“ geht es nicht direkt zu „{labels.get(new, new)}“.'})


def _metric_percent(project: PersonalProject) -> int | None:
    """Messwert: Weg vom Startwert zum Zielwert (auch abwärts, z. B. 80 → 72 kg). Ohne Ziel, ohne aktuellen Wert oder
    wenn Start = Ziel: kein Fortschritt. Begrenzt auf 0–100."""
    start = project.metric_start if project.metric_start is not None else 0
    target, current = project.metric_target, project.metric_current
    if target is None or current is None or target == start:
        return None
    share = (current - start) / (target - start)
    return max(0, min(100, round(share * 100)))


def project_progress(project: PersonalProject) -> dict:
    """Fortschritt nach der gewählten Art – genau eine Quelle, nie Meilensteine und Aufgaben zusammen. Ohne passende
    Grundlage `progress = None` (die Oberfläche zeigt „noch nicht messbar“ statt einer erfundenen Zahl). Nur gezählt,
    nie gespeichert – so kann er nicht veralten; nur der selbst eingeschätzte Wert ist gespeichert und als solcher
    gekennzeichnet (`basis = MANUAL`). Beispiele: docs/planner/08-projects.md › Fortschritt."""
    Mode = PersonalProject.ProgressMode
    milestones = list(project.milestones.all())
    tasks = [t for t in project.tasks.all() if t.parent_id is None and t.archived_at is None]
    done_milestones = [m for m in milestones if m.done_at]
    done_tasks = sum(1 for t in tasks if t.status == PersonalTask.Status.DONE)  # archivierte sind oben schon raus
    total_weight = sum(m.weight for m in milestones)
    done_weight = sum(m.weight for m in done_milestones)
    mode = project.progress_mode
    if mode == Mode.WEIGHTED:
        progress = round(done_weight * 100 / total_weight) if total_weight else None
    elif mode == Mode.METRIC:
        progress = _metric_percent(project)
    elif mode == Mode.TASKS:
        progress = round(done_tasks * 100 / len(tasks)) if tasks else None
    elif mode == Mode.MANUAL:
        progress = project.manual_progress
    else:
        progress = round(len(done_milestones) * 100 / len(milestones)) if milestones else None
    return {
        'basis': mode, 'progress': progress,
        'milestone_count': len(milestones), 'milestones_done': len(done_milestones),
        'weight_total': total_weight, 'weight_done': done_weight,
        'task_count': len(tasks), 'tasks_done': done_tasks,
        'manual_at': project.manual_progress_at.isoformat() if mode == Mode.MANUAL and project.manual_progress_at else None,
    }


def project_deadlines(user, start: date, end: date) -> list[dict]:
    """Fristen aus Projekten & Zielen im Zeitraum (Planner Phase 09): Zieldaten laufender Projekte und Ziele und offene
    Meilensteine darin. Nur berechnet, nie als Termin gespeichert – so gibt es keine Kopie, die veralten oder doppelt
    erscheinen kann; geändert wird am Projekt. Pausierte, abgeschlossene, abgebrochene und archivierte Projekte bringen
    keine Fristen. Nach Datum, dann Zieldatum vor Meilenstein, dann Projekt, dann Position."""
    from .models import Milestone

    projects = PersonalProject.objects.filter(owner=user, status=PersonalProject.Status.ACTIVE, archived_at__isnull=True)

    def head(project: PersonalProject) -> dict:
        return {'project_id': project.pk, 'project_title': project.title, 'project_kind': project.kind, 'project_color': project.color}

    rows = [
        {'key': f'p{p.pk}', 'kind': 'PROJECT_TARGET', 'date': p.target_date.isoformat(), 'title': p.title, 'milestone_id': None, **head(p)}
        for p in projects.filter(target_date__gte=start, target_date__lte=end)
    ]
    milestones = (
        Milestone.objects.filter(project__in=projects, done_at__isnull=True, due_date__gte=start, due_date__lte=end)
        .select_related('project').order_by('due_date', 'position', 'pk')
    )
    rows += [
        {'key': f'm{m.pk}', 'kind': 'MILESTONE', 'date': m.due_date.isoformat(), 'title': m.title, 'milestone_id': m.pk, **head(m.project)}
        for m in milestones
    ]
    rows.sort(key=lambda r: (r['date'], r['kind'] != 'PROJECT_TARGET', r['project_id']))  # stabil: Meilensteine nach Position
    return rows


def is_recurring(task: PersonalTask) -> bool:
    return bool(task.recurrence_days or task.recurrence_months)


def complete_task(task: PersonalTask, now: datetime | None = None) -> PersonalTask:
    """Erledigen (Planner Phase 06). Einmalig: Status DONE mit completed_at. Wiederkehrend: dieses Vorkommen wird als
    TaskCompletion vermerkt, die Fälligkeit rückt im Rhythmus weiter, die Aufgabe bleibt offen und ihre Unteraufgaben
    gelten für das nächste Vorkommen wieder als offen. Der Stand davor wird gemerkt (uncomplete_task)."""
    from .models import TaskCompletion

    now = now or timezone.now()
    with transaction.atomic():
        TaskCompletion.objects.create(owner_id=task.owner_id, task=task, occurrence_date=task.due_date, completed_at=now,
                                      previous_status=task.status, previous_due_date=task.due_date,
                                      previous_last_done_at=task.last_done_at)
        task.last_done_at = now
        if is_recurring(task):
            today = now.astimezone(zone_or_default(task.timezone)).date()
            task.due_date = next_after(task.due_date or today, task.recurrence_days, task.recurrence_months, today)
            task.status = PersonalTask.Status.OPEN
            task.completed_at = None
            task.subtasks.filter(status=PersonalTask.Status.DONE).update(status=PersonalTask.Status.OPEN, completed_at=None)
        else:
            task.status = PersonalTask.Status.DONE
            task.completed_at = now
        task.save()
    return task


def uncomplete_task(task: PersonalTask) -> PersonalTask:
    """Rückgängig für die letzte Erledigung: Status, Fälligkeit und „zuletzt erledigt“ wie vorher. Einmalige Aufgaben
    nur, solange sie erledigt sind; danach gilt „Wieder öffnen“ (REOPENED)."""
    if not is_recurring(task) and task.status != PersonalTask.Status.DONE:
        raise serializers.ValidationError({'status': 'Die Aufgabe ist nicht erledigt.'})
    last = task.completions.order_by('-completed_at', '-id').first()
    if last is None:
        raise serializers.ValidationError({'status': 'Es gibt keine Erledigung zum Rückgängigmachen.'})
    with transaction.atomic():
        task.status = last.previous_status if last.previous_status != PersonalTask.Status.ARCHIVED else PersonalTask.Status.OPEN
        task.due_date = last.previous_due_date
        if task.due_date is None:
            task.due_time = None
        task.last_done_at = last.previous_last_done_at
        task.completed_at = None
        last.delete()
        task.save()
    return task


def archive_task(task: PersonalTask, now: datetime | None = None) -> None:
    """Archivieren: aus allen Listen, ohne zu löschen. Unteraufgaben gehen mit."""
    now = now or timezone.now()
    task.status = PersonalTask.Status.ARCHIVED
    task.archived_at = now
    PersonalTask.objects.filter(parent=task, archived_at__isnull=True).update(status=PersonalTask.Status.ARCHIVED, archived_at=now)


def restore_task(task: PersonalTask) -> None:
    """Wiederherstellen: erledigt, wenn sie es vor dem Archivieren war (completed_at), sonst offen."""
    when = task.archived_at
    for item in [task, *PersonalTask.objects.filter(parent=task, archived_at=when)] if when else [task]:
        item.status = PersonalTask.Status.DONE if item.completed_at else PersonalTask.Status.OPEN
        item.archived_at = None
        if item is not task:
            item.save(update_fields=['status', 'archived_at', 'updated_at'])


TASK_VIEWS = ('inbox', 'today', 'upcoming', 'overdue', 'all', 'done', 'archive')


def filter_task_view(queryset, view: str, today: date):
    """Die Ansichten der Aufgaben-Seite (gleich im Frontend, shared/task-logic.ts). Unteraufgaben erscheinen nur unter
    ihrer Hauptaufgabe, nicht als eigene Zeile."""
    active = Q(status__in=PersonalTask.ACTIVE_STATUSES, archived_at__isnull=True)
    top = queryset.filter(parent__isnull=True)
    if view == 'inbox':
        return top.filter(active, task_list__isnull=True, project_ref__isnull=True)
    if view == 'today':
        return top.filter(active, due_date__lte=today)
    if view == 'upcoming':
        return top.filter(active, due_date__gt=today)
    if view == 'overdue':
        return top.filter(active, due_date__lt=today)
    if view == 'all':
        return top.filter(active)
    if view == 'done':
        return top.filter(status=PersonalTask.Status.DONE, archived_at__isnull=True)
    if view == 'archive':
        return top.filter(archived_at__isnull=False)
    raise serializers.ValidationError({'view': f'Unbekannte Ansicht. Erlaubt: {", ".join(TASK_VIEWS)}.'})


def summary(user, tz_name: str) -> dict:
    """Kennzahlen für das Dashboard in einer Antwort."""
    tz = zone(tz_name)
    today = timezone.now().astimezone(tz).date()
    open_tasks = PersonalTask.objects.filter(owner=user, status__in=PersonalTask.ACTIVE_STATUSES, archived_at__isnull=True)
    return {
        'date': today.isoformat(),
        'events_today': len(events_between(user, today, today, tz)),
        'tasks_today': open_tasks.filter(due_date=today).count(),
        'overdue_tasks': open_tasks.filter(due_date__lt=today).count(),
    }
