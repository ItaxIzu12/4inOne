"""Reise- und Abo-Termine eines Zeitraums – eine Quelle für „Heute“ (today.py), „Plan“ (plan.py) und die
Erinnerungs-E-Mail (reminders.py). So steht ein Termin überall am selben Tag und mit derselben Uhrzeit.

- Programmpunkte und Buchungen zählen in der Ortszeit; `local` sagt, dass sie von der eigenen Zeitzone abweicht.
- Ohne Uhrzeit (`untimed`, Buchung nur mit Tag, Ganztägiges) ist `time` leer – nie der gespeicherte Platzhalter 12:00.
- `at` ist der Zeitpunkt selbst: danach entscheidet die App, ob etwas schon vorbei ist.

Wer welche Reise sieht, entscheidet der Aufrufer: Er reicht nur sichtbare Reisen herein.
"""

from datetime import date, datetime, time, timedelta

from django.db.models import Q
from django.utils import timezone

from connections import auto_links
from organisation import services as organisation_services, subscriptions
from reisen.booking_moments import moments, visible_bookings
from reisen.due_rules import own_reminders_between
from reisen.models import Trip, TripEvent


def span(starts, ends, all_day, tz) -> dict:
    """Tag(e) und Uhrzeit in `tz`. Endet etwas um Mitternacht, gehört der neue Tag nicht mehr dazu."""
    first = starts.astimezone(tz)
    last = ends.astimezone(tz) if ends else first
    if not all_day and last > first and last.time() == time.min:
        last -= timedelta(microseconds=1)
    return {
        'date': first.date().isoformat(),
        'end_date': last.date().isoformat() if last.date() > first.date() else None,
        'time': None if all_day else first.strftime('%H:%M'),
    }


def in_period(row, start: date, end: date) -> bool:
    return row['date'] <= end.isoformat() and (row['end_date'] or row['date']) >= start.isoformat()


def on_day(rows, day: date) -> list[dict]:
    """Die Zeilen, die `day` berühren, mit Uhrzeit zuerst. Die Uhrzeit gilt nur am ersten Tag."""
    hits = [{**row, 'time': row['time'] if row['date'] == day.isoformat() else None} for row in rows if in_period(row, day, day)]
    return sorted(hits, key=lambda r: (r['time'] is None, r['at'], r['title'].casefold()))


def subscribed_events(user, start: date, end: date, tz) -> list[dict]:
    """Termine aus abonnierten Kalendern. Abos gehören nur der Person selbst; ihr Name sagt, woher der Termin kommt."""
    return [
        {'id': event.pk, 'title': event.title, 'context': event.subscription.name, 'at': event.starts_at,
         **span(event.starts_at, event.ends_at, event.all_day, tz)}
        for event in subscriptions.events_between(user, start, end, tz)
    ]


def trip_events(user, trips, start: date, end: date, tz) -> list[dict]:
    """Programmpunkte, Buchungen und eigene Erinnerungen der Reisen `trips`, die den Zeitraum berühren.

    `key` ist je Zeile eindeutig (eine Buchung hat mehrere Momente), `id` die Nummer des Eintrags in der Reise,
    `private` heißt: Mitreisende sehen den Eintrag nicht."""
    trips = {t.pk: t for t in trips}
    if not trips:
        return []
    # Ein Tag Rand für Ortszeiten jenseits der Datumsgrenze; `in_period` schneidet genau zu
    edge = timedelta(days=1)
    lower = datetime.combine(start - edge, time.min, tzinfo=tz)
    upper = datetime.combine(end + 2 * edge, time.min, tzinfo=tz)
    # Als eigener Termin verknüpfte Programmpunkte stehen schon unter Organisation
    linked = auto_links._linked_event_keys(user, list(trips))

    def row(kind, key, pk, trip_id, title, at, days, local, location='', private=False):
        return {'kind': kind, 'key': key, 'id': pk, 'trip_id': trip_id, 'title': title, 'context': trips[trip_id].title,
                'location': location, 'at': at, **days, 'local': local, 'private': private}

    def place(name):
        zone = organisation_services.zone_or_default(name) if name else tz
        return zone, zone.key != tz.key

    rows = []
    events = TripEvent.objects.filter(trip_id__in=trips, starts_at__lt=upper).filter(Q(starts_at__gte=lower) | Q(ends_at__gte=lower))
    for event in events.order_by('starts_at', 'id'):
        zone, local = place(event.timezone)
        days = span(event.starts_at, event.ends_at, False, zone)
        if event.untimed:  # nur der Tag zählt
            days['time'], local = None, False
        if (event.trip_id, event.title.strip().casefold(), timezone.localtime(event.starts_at).date()) not in linked:
            rows.append(row('event', event.pk, event.pk, event.trip_id, event.title, event.starts_at, days, local, event.location))
    window = Q()
    for field in ('starts_at', 'ends_at', 'checkin_opens_at'):
        window |= Q(**{f'{field}__gte': lower, f'{field}__lt': upper})
    # Lange Aufenthalte und Fahrten beginnen womöglich vorher und enden später
    window |= Q(starts_at__lt=lower, ends_at__gte=upper)
    for booking in visible_bookings(user, list(trips)).filter(window):
        for m in moments(booking):
            if m.starts_at:
                zone, local = place(m.timezone)
                at, days = m.starts_at, span(m.starts_at, m.ends_at, False, zone)
            else:
                at, local = datetime.combine(m.day, time(12), tzinfo=tz), False
                days = {'date': m.day.isoformat(), 'end_date': None, 'time': None}
            rows.append(row('booking', m.key, booking.pk, booking.trip_id, m.title, at, days, local, m.location,
                            private=booking.visibility == booking.Visibility.PRIVATE))
    # Erinnerungen in meiner Zeit – Titel ja, die Notiz nie (wie in der Glocke)
    for r in own_reminders_between(user, Trip.objects.filter(pk__in=trips), lower, upper):
        rows.append(row('reminder', r.pk, r.pk, r.trip_id, r.title, r.remind_at, span(r.remind_at, None, False, tz), False, private=True))
    return [r for r in rows if in_period(r, start, end)]
