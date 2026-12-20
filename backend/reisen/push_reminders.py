"""Push-Erinnerungen aus Reisen (Reisen V2 E8, docs/DECISIONS.md D36). Läuft alle 5 Minuten
(`manage.py send_push_notifications`) und schickt, was im Fenster der letzten 30 Minuten fällig wurde:

- CHECKIN    „Online-Check-in ist offen“ – wenn `checkin_opens_at` eines Flugs erreicht ist;
- DEPARTURE  „Abflug/Abfahrt in 3 Stunden“ – Flug und Zug mit Uhrzeit;
- TRIP_START „Morgen geht's los“ – am Vortag um 18 Uhr in der Zone der Reise (`Trip.timezone`), sonst der Zone des
  ersten Flugs, sonst der des Servers (Travel R2, 18.12.2026).

Travel R3 (18.12.2026) ergänzt Arten nur für die Glocke (Push-Standard „aus“, TRAVEL_NOTIFICATION_RULES.md § 2):
Hotel-Check-in/-out, Mietwagen abholen/zurückgeben, Programmpunkte (und „Reservierung nötig“), offene
Vorbereitungsaufgaben und ablaufende Dokumente. Abfahrt gilt jetzt auch für Bus, Fähre und Transfer (1 Stunde vorher,
Push wie bisher unter DEPARTURE).

Nachholen (Travel R2): Glocke und Push schauen `LOOKBACK` zurück und stellen nur zu, was noch gilt (`valid_until`).
Kommt eine Erinnerung später als `LATE_AFTER`, nennt der Text die Uhrzeit statt „in 3 Stunden“.

Empfänger: alle, die mitreisen und die Buchung sehen dürfen („Nur ich“ nur die Person selbst), mit eingeschaltetem
Thema und mindestens einem Gerät. Jede Mitteilung je Person genau einmal (core.PushDelivery); ändert sich die Zeit,
gilt sie als neue Mitteilung. Abgesagte Reisen, stornierte Buchungen und Entwürfe lösen nichts aus. Inhalt so knapp
wie möglich: was, wann – keine Buchungsnummern, keine Dokumente."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from config.brand import PRODUCT_NAME
from core import webpush
from core.models import PushDelivery, PushSubscription
from core.push_delivery import deliver

from . import lifecycle
from . import reminder_prefs
from .booking_moments import route
from .models import Trip, TripBooking, TripEvent, TripReminder, TripTask, TravelDocument

WINDOW = timedelta(minutes=30)
# Travel R2: wie weit ein Lauf zurückschaut; was darin fällig wurde und noch gilt, wird nachgeholt.
LOOKBACK = timedelta(hours=24)
# Ab wann eine Zustellung als verspätet gilt (mehr als zwei Läufe zu spät).
LATE_AFTER = timedelta(minutes=15)
DEPARTURE_LEAD = timedelta(hours=3)
# Travel R3: Bus, Fähre, Transfer (Zug bleibt bei 3 Stunden wie bisher)
SHORT_DEPARTURE_LEAD = timedelta(hours=1)
SHORT_DEPARTURE_KINDS = ('BUS', 'FERRY', 'TRANSFER')
STAY_IN_LEAD, STAY_OUT_LEAD = timedelta(hours=3), timedelta(hours=2)
CAR_LEAD = EVENT_LEAD = timedelta(hours=1)
STAY_OUT_HOUR, TASK_HOUR, DOCUMENT_HOUR = time(8, 0), time(9, 0), time(9, 0)
DOCUMENT_DAYS_BEFORE_TRIP = 30
TRIP_START_HOUR = time(18, 0)
# Travel R5: eigene Erinnerungen gelten nach einem Ausfall noch 24 Stunden (Regeln § 2)
CUSTOM_VALID = timedelta(hours=24)
KEEP_DELIVERIES = timedelta(days=60)
# Travel R4: Push je Art schaltbar (reisen/reminder_prefs.py); die R3-Arten stehen standardmäßig auf „Push aus“.


@dataclass(frozen=True)
class Reminder:
    topic: str
    key: str
    title: str
    body: str
    url: str
    trip_id: int
    only_user: int | None = None  # „Nur ich“-Buchung: nur diese Person
    # Travel R1: Fälligkeit und Quelle (Buchung bzw. Reise) für die Glocke (reisen/reminders.py)
    due_at: datetime | None = None
    source_id: int | None = None
    valid_until: datetime | None = None  # bis wann die Glocke sie nach einem Ausfall noch nachholt
    # Travel R3: Vorbereitungsaufgabe ohne Zuständigkeit – nur, wer die Reise bearbeiten darf
    editors_only: bool = False


def _zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name) if name else ZoneInfo(settings.TIME_ZONE)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo(settings.TIME_ZONE)


def _clock(at: datetime, tz_name: str) -> str:
    return at.astimezone(_zone(tz_name)).strftime('%H:%M')


def _trip_url(trip_id: int, tab: str = '') -> str:
    return f'/reisen/meine-reisen?trip={trip_id}' + (f'&tab={tab}' if tab else '')


def trip_zone(trip: Trip) -> ZoneInfo:
    """Zone, in der „Vortag 18:00“ gilt: Zone der Reise, sonst die Abflugzone des ersten Flugs, sonst der Server."""
    if trip.timezone:
        return _zone(trip.timezone)
    first = (TripBooking.objects.filter(trip=trip, kind=TripBooking.Kind.FLIGHT).exclude(status=TripBooking.Status.CANCELLED)
             .exclude(start_tz='').order_by('starts_at').values_list('start_tz', flat=True).first())
    return _zone(first or '')


def trip_start_due(trip: Trip) -> tuple[datetime, datetime]:
    """(fällig, gültig bis) für „Morgen geht's los“: Vortag 18:00 bzw. Reisebeginn 00:00, beides in `trip_zone`."""
    zone = trip_zone(trip)
    return (datetime.combine(trip.start_date - timedelta(days=1), TRIP_START_HOUR, tzinfo=zone),
            datetime.combine(trip.start_date, time(0), tzinfo=zone))


def departure_lead(b: TripBooking) -> timedelta:
    return SHORT_DEPARTURE_LEAD if b.kind in SHORT_DEPARTURE_KINDS else DEPARTURE_LEAD


def departure_title(b: TripBooking, late: bool) -> str:
    what = 'Abflug' if b.kind == TripBooking.Kind.FLIGHT else 'Abfahrt'
    if late:
        return f'{what} um {_clock(b.starts_at, b.start_tz)} Uhr'
    return f'{what} in 1 Stunde' if departure_lead(b) == SHORT_DEPARTURE_LEAD else f'{what} in 3 Stunden'


def at_local(day, clock: time, zone: ZoneInfo) -> datetime:
    return datetime.combine(day, clock, tzinfo=zone)


def stay_in_due(b: TripBooking) -> tuple[datetime, datetime]:
    """Hotel-Check-in: mit Uhrzeit 3 Stunden vorher, sonst Vortag 18:00 am Ort; gültig bis Beginn."""
    if b.start_time:
        return b.starts_at - STAY_IN_LEAD, b.starts_at
    zone = _zone(b.start_tz)
    return at_local(b.start_date - timedelta(days=1), TRIP_START_HOUR, zone), at_local(b.start_date, time(0), zone)


def stay_out_due(b: TripBooking) -> tuple[datetime, datetime] | None:
    """Hotel-Check-out: mit Uhrzeit 2 Stunden vorher, sonst 08:00 am Abreisetag; gültig bis Ende (ohne Uhrzeit:
    Ende des Abreisetags)."""
    if not b.end_date:
        return None
    if b.end_time and b.ends_at:
        return b.ends_at - STAY_OUT_LEAD, b.ends_at
    zone = _zone(b.end_tz or b.start_tz)
    return at_local(b.end_date, STAY_OUT_HOUR, zone), at_local(b.end_date + timedelta(days=1), time(0), zone)


def event_zone(e: TripEvent) -> ZoneInfo:
    return _zone(e.timezone) if e.timezone else trip_zone(e.trip)


def event_reservation_due(e: TripEvent) -> tuple[datetime, datetime]:
    """„Reservierung nötig“: zusätzlich Vortag 18:00 in der Zone des Programmpunkts; gültig bis Beginn."""
    day = e.starts_at.astimezone(event_zone(e)).date()
    return at_local(day - timedelta(days=1), TRIP_START_HOUR, event_zone(e)), e.starts_at


def task_due(t: TripTask) -> tuple[datetime, datetime]:
    """Vorbereitung: zur Fälligkeit, ohne Uhrzeit 09:00 – in der Zone der Reise; gültig bis Ende des Tages."""
    zone = trip_zone(t.trip)
    return at_local(t.due_date, t.due_time or TASK_HOUR, zone), at_local(t.due_date + timedelta(days=1), time(0), zone)


def document_due(d: TravelDocument) -> tuple[datetime, datetime] | None:
    """Dokument: `remind_days_before` vor Ablauf, sonst 30 Tage vor Reisebeginn, wenn es vor Reiseende abläuft;
    09:00 in der Zone des Servers (Zone der Person); gültig bis Reiseende. None = keine Erinnerung."""
    trip = d.trip
    if not (d.valid_until and trip and trip.start_date and trip.end_date):
        return None
    zone = _zone('')
    if d.remind_days_before is not None:
        day = d.valid_until - timedelta(days=d.remind_days_before)
    elif d.valid_until < trip.end_date:
        day = trip.start_date - timedelta(days=DOCUMENT_DAYS_BEFORE_TRIP)
    else:
        return None
    return at_local(day, DOCUMENT_HOUR, zone), at_local(trip.end_date + timedelta(days=1), time(0), zone)


PUSH_TITLE = {
    'STAY_IN': 'Check-in in der Unterkunft', 'STAY_OUT': 'Check-out aus der Unterkunft',
    'CAR_PICKUP': 'Mietwagen abholen', 'CAR_DROPOFF': 'Mietwagen zurückgeben',
    'EVENT': 'Gleich im Programm', 'EVENT_RESERVATION': 'Reservierung noch offen',
    'PREP_TASK': 'Reisevorbereitung fällig', 'DOCUMENT': 'Ein Reisedokument läuft bald ab',
    'CUSTOM': 'Deine Reiseerinnerung',
}


def push_text(topic: str, trip: Trip | None, at: datetime | None, tz: str) -> tuple[str, str]:
    """Travel R4: Push für die R3-Arten – nur Art, Reisetitel und Ortszeit (Regeln § 3). Kein Hotelname, keine Adresse,
    kein Titel von Programmpunkt, Aufgabe oder Dokument."""
    title = PUSH_TITLE.get(topic, '')
    if topic == 'DOCUMENT':
        return title, f'Details nach dem Anmelden in {PRODUCT_NAME}.'
    name = trip.title if trip else 'Deine Reise'
    if at is None:
        return title, f'{name}.'
    local = at.astimezone(_zone(tz) if tz else trip_zone(trip) if trip else _zone(''))
    return title, f'{name} – am {local.strftime("%d.%m.")} um {local.strftime("%H:%M")} Uhr Ortszeit.'


def _bookings():
    return (
        TripBooking.objects.exclude(status=TripBooking.Status.CANCELLED)
        .filter(trip__status__in=lifecycle.REMINDER_STATUSES)
        .select_related('trip')
    )


def _private_to(b: TripBooking) -> int | None:
    return b.created_by_id if b.visibility == TripBooking.Visibility.PRIVATE else None


def due_reminders(now: datetime, window: timedelta = WINDOW) -> list[Reminder]:
    """Alles, was in (now - window, now] fällig wurde. Push nimmt 30 Minuten, die Glocke einen Tag und filtert dann
    nach `valid_until` (reisen/reminders.py, TRAVEL_NOTIFICATION_RULES.md § 1 Regel 9)."""
    since = now - window
    out: list[Reminder] = []

    for b in _bookings().filter(kind=TripBooking.Kind.FLIGHT, checked_in_at__isnull=True, checkin_opens_at__gt=since, checkin_opens_at__lte=now):
        # R-E5: keine Flugnummer auf dem Sperrbildschirm, nur die Strecke
        out.append(Reminder('CHECKIN', f'checkin:{b.pk}:{int(b.checkin_opens_at.timestamp())}', 'Online-Check-in ist offen',
                            f'Flug {route(b)} am {b.starts_at.astimezone(_zone(b.start_tz)).strftime("%d.%m.")} um {_clock(b.starts_at, b.start_tz)}.',
                            _trip_url(b.trip_id, 'buchungen'), b.trip_id, _private_to(b), b.checkin_opens_at, b.pk,
                            b.checkin_closes_at or b.starts_at))

    for kinds, lead in (((TripBooking.Kind.FLIGHT, TripBooking.Kind.TRAIN), DEPARTURE_LEAD), (SHORT_DEPARTURE_KINDS, SHORT_DEPARTURE_LEAD)):
        for b in _bookings().filter(kind__in=kinds, start_time__isnull=False, starts_at__gt=since + lead, starts_at__lte=now + lead):
            late = now - (b.starts_at - lead) > LATE_AFTER
            out.append(Reminder('DEPARTURE', f'departure:{b.pk}:{int(b.starts_at.timestamp())}', departure_title(b, late),
                                f'{route(b)} um {_clock(b.starts_at, b.start_tz)} Uhr Ortszeit.', _trip_url(b.trip_id, 'buchungen'),
                                b.trip_id, _private_to(b), b.starts_at - lead, b.pk, b.starts_at))

    out += _r3_reminders(since, now)

    # Zonen liegen bis zu 26 Stunden auseinander: Kandidaten großzügig nach Datum wählen, dann je Reise genau prüfen.
    first, last = since.date(), now.date() + timedelta(days=2)
    trips = Trip.objects.filter(start_date__gte=first, start_date__lte=last, status__in=lifecycle.REMINDER_STATUSES)
    for trip in trips:
        due, valid_until = trip_start_due(trip)
        if since < due <= now:
            out.append(Reminder('TRIP_START', f'tripstart:{trip.pk}:{trip.start_date.isoformat()}', 'Morgen geht’s los',
                                f'{trip.title} – ein Blick in Packliste und Ablauf lohnt sich.', _trip_url(trip.pk), trip.pk,
                                None, due, trip.pk, valid_until))
    return out


def _in(since: datetime, due: datetime, now: datetime) -> bool:
    return since < due <= now


def _r3_reminders(since: datetime, now: datetime) -> list[Reminder]:
    """Travel R3: Arten nur für die Glocke (Texte baut reisen/reminders.py, deshalb hier leer). Tagesbezogene Arten
    wählen Kandidaten großzügig nach Datum (Zonen bis 26 Stunden auseinander) und prüfen dann genau."""
    out: list[Reminder] = []
    first, last = since.date() - timedelta(days=1), now.date() + timedelta(days=2)
    booked = (TripBooking.Status.BOOKED, TripBooking.Status.CONFIRMED)
    stays = _bookings().filter(kind=TripBooking.Kind.STAY, status__in=booked)

    def add(topic, prefix, source, trip_id, due, valid, tab, only=None, editors=False, trip=None, at=None, tz=''):
        # Glocke baut eigene Texte (reisen/reminders.py); Titel/Text hier nur für Push, ohne Details (Regeln § 3)
        title, body = push_text(topic, trip, at, tz)
        out.append(Reminder(topic, f'{prefix}:{source}:{int(due.timestamp())}', title, body, _trip_url(trip_id, tab), trip_id,
                            only, due, source, valid, editors))

    for b in stays.filter(start_date__gte=first, start_date__lte=last):
        due, valid = stay_in_due(b)
        if _in(since, due, now):
            add('STAY_IN', 'stayin', b.pk, b.trip_id, due, valid, 'buchungen', _private_to(b),
                trip=b.trip, at=b.starts_at if b.start_time else None, tz=b.start_tz)
    for b in stays.filter(end_date__gte=first, end_date__lte=last):
        moment = stay_out_due(b)
        if moment and _in(since, moment[0], now):
            add('STAY_OUT', 'stayout', b.pk, b.trip_id, *moment, 'buchungen', _private_to(b),
                trip=b.trip, at=b.ends_at if b.end_time else None, tz=b.end_tz or b.start_tz)

    cars = _bookings().filter(kind=TripBooking.Kind.CAR_RENTAL)
    for b in cars.filter(start_time__isnull=False, starts_at__gt=since + CAR_LEAD, starts_at__lte=now + CAR_LEAD):
        add('CAR_PICKUP', 'carpick', b.pk, b.trip_id, b.starts_at - CAR_LEAD, b.starts_at, 'buchungen', _private_to(b),
            trip=b.trip, at=b.starts_at, tz=b.start_tz)
    for b in cars.filter(end_time__isnull=False, ends_at__gt=since + CAR_LEAD, ends_at__lte=now + CAR_LEAD):
        add('CAR_DROPOFF', 'cardrop', b.pk, b.trip_id, b.ends_at - CAR_LEAD, b.ends_at, 'buchungen', _private_to(b),
            trip=b.trip, at=b.ends_at, tz=b.end_tz or b.start_tz)

    events = TripEvent.objects.filter(trip__status__in=lifecycle.REMINDER_STATUSES, untimed=False).select_related('trip')
    for e in events.filter(starts_at__gt=since + EVENT_LEAD, starts_at__lte=now + EVENT_LEAD):
        add('EVENT', 'event', e.pk, e.trip_id, e.starts_at - EVENT_LEAD, e.starts_at, 'ablauf',
            trip=e.trip, at=e.starts_at, tz=e.timezone)
    for e in events.filter(reservation=TripEvent.Reservation.NEEDED, starts_at__gt=since, starts_at__lte=now + timedelta(days=3)):
        due, valid = event_reservation_due(e)
        if _in(since, due, now):
            add('EVENT_RESERVATION', 'eventres', e.pk, e.trip_id, due, valid, 'ablauf',
                trip=e.trip, at=e.starts_at, tz=e.timezone)

    tasks = TripTask.objects.filter(trip__status__in=lifecycle.REMINDER_STATUSES, status=TripTask.Status.OPEN,
                                    due_date__gte=first, due_date__lte=last).select_related('trip')
    for t in tasks:
        due, valid = task_due(t)
        if _in(since, due, now):
            add('PREP_TASK', 'preptask', t.pk, t.trip_id, due, valid, 'planung', t.assignee_id, t.assignee_id is None,
                trip=t.trip)

    docs = TravelDocument.objects.filter(valid_until__isnull=False, trip__status__in=lifecycle.REMINDER_STATUSES,
                                         trip__start_date__isnull=False, trip__end_date__gte=first).select_related('trip')
    for d in docs:
        moment = document_due(d)
        if moment and _in(since, moment[0], now):
            add('DOCUMENT', 'document', d.pk, d.trip_id, *moment, 'dokumente', d.owner_id, trip=d.trip)

    # Travel R5: eigene Erinnerungen, nur an die Person selbst; Push nennt ihren Text nicht (Regeln § 3)
    own = TripReminder.objects.filter(trip__status__in=lifecycle.REMINDER_STATUSES, remind_at__gt=since,
                                      remind_at__lte=now).select_related('trip')
    for r in own:
        add('CUSTOM', 'custom', r.pk, r.trip_id, r.remind_at, r.remind_at + CUSTOM_VALID, 'planung', r.owner_id,
            trip=r.trip, at=r.remind_at, tz=r.timezone)
    return out


def still_valid(now: datetime, window: timedelta = LOOKBACK, topics: frozenset[str] | None = None) -> tuple[list[Reminder], int]:
    """Fällige Vorkommen der letzten `window`, die noch gelten, und die Zahl der verfallenen (Regel 9). `topics` grenzt
    auf bestimmte Arten ein."""
    valid, expired = [], 0
    for reminder in due_reminders(now, window):
        if topics is not None and reminder.topic not in topics:
            continue
        if reminder.valid_until is not None and reminder.valid_until <= now:
            expired += 1
        else:
            valid.append(reminder)
    return valid, expired


def _recipients(reminder: Reminder) -> set[int]:
    """Dieselben Empfänger wie die Glocke (R4: auch „nur Schreibrecht“ bei Aufgaben), mit Gerät und Push für die Art an."""
    members = reminder_prefs.members(reminder.trip_id, reminder.only_user, reminder.editors_only)
    if not members:
        return set()
    with_devices = set(PushSubscription.objects.filter(user_id__in=members).values_list('user_id', flat=True))
    return reminder_prefs.allowed(with_devices, reminder.topic, reminder_prefs.PUSH)


def send_due(now: datetime | None = None, dry_run: bool = False) -> dict:
    now = now or timezone.now()
    stats = {'due': 0, 'sent': 0, 'skipped': 0, 'failed': 0, 'expired': 0}
    if not webpush.enabled():
        return stats
    # R4: alle Arten; wer Push für eine Art aus hat (Standard der R3-Arten), bekommt sie nicht (_recipients)
    reminders, stats['expired'] = still_valid(now)
    for reminder in reminders:
        stats['due'] += 1
        payload = webpush.notification_payload(reminder.title, reminder.body, reminder.url, reminder.key.rsplit(':', 1)[0])
        for user_id in _recipients(reminder):
            if dry_run:
                stats['sent'] += 1
                continue
            try:
                with transaction.atomic():
                    PushDelivery.objects.create(user_id=user_id, key=reminder.key[:120])
            except IntegrityError:
                stats['skipped'] += 1  # schon verschickt (auch bei gleichzeitigem Lauf)
                continue
            urgency = 'high' if reminder.topic == 'DEPARTURE' else 'normal'
            results = [deliver(sub, payload, urgency=urgency) for sub in PushSubscription.objects.filter(user_id=user_id)]
            stats['sent' if any(results) else 'failed'] += 1
    if not dry_run:
        PushDelivery.objects.filter(sent_at__lt=timezone.now() - KEEP_DELIVERIES).delete()
    return stats
