"""Planner Phase 05 (09.12.2026): eigene Termine als ICS-Datei (RFC 5545) – datenschutzfreundlich, ohne Konto bei Google
oder Microsoft. Gegenstück zum Import (organisation/views.py `import`, Frontend calendar/org-import.ts).

Umfang: nur Termine, die die Person selbst angelegt hat (privat und in gemeinsamen Kalendern) – nie Termine anderer,
nie abgeleitete Einträge, Abos oder Freigaben. Keine Personen, keine Freigaben, keine Erinnerungen in der Datei.

Zeiten:
- Einzeltermine mit Uhrzeit in UTC (`…Z`) – jede App zeigt sie in ihrer Zone richtig.
- Serien mit Uhrzeit mit `TZID=<IANA-Zone>` und lokaler Uhrzeit, damit die Uhrzeit über die Sommerzeit hinweg gleich
  bleibt. Ein VTIMEZONE-Block fehlt bewusst (Apple Kalender, Google Kalender und Thunderbird lösen IANA-Namen selbst auf;
  ältere Outlook-Versionen nicht – siehe docs/planner/05-calendar.md).
- Ganztägig als `VALUE=DATE` mit exklusivem Ende (RFC 5545 § 3.6.1) – verschiebt sich in keiner Zone.
- Ausnahmen: abgesagt = EXDATE, geändert = eigener VEVENT mit RECURRENCE-ID.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone as dt_timezone

from django.utils import timezone

from . import services
from .models import PersonalEvent

PRODID = '-//Lumiknot//Planner//DE'
MAX_EVENTS = 5000


def _escape(value: str) -> str:
    return value.replace('\\', '\\\\').replace(';', '\\;').replace(',', '\\,').replace('\r\n', '\n').replace('\n', '\\n')


def _fold(line: str) -> list[str]:
    """Zeilen über 75 Oktette umbrechen (RFC 5545 § 3.1), ohne ein UTF-8-Zeichen zu teilen."""
    out, current = [], ''
    for ch in line:
        if len((current + ch).encode('utf-8')) > (75 if not out else 74):
            out.append(current)
            current = ch
        else:
            current += ch
    out.append(current)
    return [out[0]] + [' ' + part for part in out[1:]]


def _utc(moment: datetime) -> str:
    return moment.astimezone(dt_timezone.utc).strftime('%Y%m%dT%H%M%SZ')


def _local(moment: datetime, zone) -> str:
    return moment.astimezone(zone).strftime('%Y%m%dT%H%M%S')


def _day(value: date) -> str:
    return value.strftime('%Y%m%d')


def _uid(event: PersonalEvent) -> str:
    return f'event-{event.pk}@lumiknot'


def _rule_text(event: PersonalEvent) -> str:
    rule = services.series_rule(event) or {}
    return ';'.join(f'{k}={v}' for k, v in rule.items())


def _when(event: PersonalEvent, start: datetime, end: datetime | None, series: bool) -> list[str]:
    zone = services.event_zone(event)
    if event.all_day:
        first = start.astimezone(zone).date()
        last = end.astimezone(zone).date() if end else first
        return [f'DTSTART;VALUE=DATE:{_day(first)}', f'DTEND;VALUE=DATE:{_day(last + timedelta(days=1))}']
    if series:
        lines = [f'DTSTART;TZID={event.timezone}:{_local(start, zone)}']
        if end:
            lines.append(f'DTEND;TZID={event.timezone}:{_local(end, zone)}')
        return lines
    lines = [f'DTSTART:{_utc(start)}']
    if end:
        lines.append(f'DTEND:{_utc(end)}')
    return lines


def _recurrence_id(event: PersonalEvent, original: datetime) -> str:
    zone = services.event_zone(event)
    if event.all_day:
        return f'RECURRENCE-ID;VALUE=DATE:{_day(original.astimezone(zone).date())}'
    return f'RECURRENCE-ID;TZID={event.timezone}:{_local(original, zone)}'


def _event_start_end(event: PersonalEvent) -> tuple[datetime, datetime | None]:
    if event.all_day and event.start_date:
        zone = services.event_zone(event)
        start = datetime.combine(event.start_date, time.min, tzinfo=zone)
        end = datetime.combine(event.end_date, time.min, tzinfo=zone) if event.end_date else None
        return start, end
    return event.starts_at, event.ends_at


def _vevent(event: PersonalEvent, stamp: str) -> list[str]:
    start, end = _event_start_end(event)
    series = bool(event.recurrence)
    lines = ['BEGIN:VEVENT', f'UID:{_uid(event)}', f'DTSTAMP:{stamp}', f'SUMMARY:{_escape(event.title)}']
    lines += _when(event, start, end, series)
    if event.location:
        lines.append(f'LOCATION:{_escape(event.location)}')
    if event.description:
        lines.append(f'DESCRIPTION:{_escape(event.description)}')
    if event.category:
        lines.append(f'CATEGORIES:{_escape(event.category)}')
    if series:
        lines.append(f'RRULE:{_rule_text(event)}')
        zone = services.event_zone(event)
        for exception in event.exceptions.all():
            if exception.cancelled:
                if event.all_day:
                    lines.append(f'EXDATE;VALUE=DATE:{_day(exception.original_start.astimezone(zone).date())}')
                else:
                    lines.append(f'EXDATE;TZID={event.timezone}:{_local(exception.original_start, zone)}')
    lines.append('END:VEVENT')
    return lines


def _override(event: PersonalEvent, exception, stamp: str) -> list[str]:
    """Geändertes Vorkommen einer Serie als eigener VEVENT mit RECURRENCE-ID."""
    occ = services._occurrence(event, exception.original_start, services.event_zone(event), original=exception.original_start,
                               exception=exception)
    title = exception.title if exception.title is not None else event.title
    location = exception.location if exception.location is not None else event.location
    description = exception.description if exception.description is not None else event.description
    lines = ['BEGIN:VEVENT', f'UID:{_uid(event)}', f'DTSTAMP:{stamp}', _recurrence_id(event, exception.original_start),
             f'SUMMARY:{_escape(title)}']
    lines += _when(event, occ.starts_at, occ.ends_at, True)
    if location:
        lines.append(f'LOCATION:{_escape(location)}')
    if description:
        lines.append(f'DESCRIPTION:{_escape(description)}')
    lines.append('END:VEVENT')
    return lines


def export(user) -> str:
    stamp = _utc(timezone.now())
    events = PersonalEvent.objects.filter(owner=user).prefetch_related('exceptions').order_by('starts_at', 'pk')[:MAX_EVENTS]
    lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', f'PRODID:{PRODID}', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Lumiknot']
    for event in events:
        lines += _vevent(event, stamp)
        if event.recurrence:
            for exception in event.exceptions.all():
                if not exception.cancelled:
                    lines += _override(event, exception, stamp)
    lines.append('END:VCALENDAR')
    return '\r\n'.join(folded for line in lines for folded in _fold(line)) + '\r\n'
