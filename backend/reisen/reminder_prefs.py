"""Travel R4 (18.12.2026): Einstellungen für Reise-Erinnerungen – je Art Glocke und Push getrennt ein/aus.

Gespeichert in `core.UserPreference.travel_reminders` (JSON, Entscheidung R-E2) als `{art: {"inapp": bool, "push":
bool}}`; nur abweichende Werte stehen darin. Ohne Eintrag gilt der Standard aus TRAVEL_NOTIFICATION_RULES.md § 2.
Ausnahme: Push für Check-in, Abfahrt und Abreise liegt weiter in den bestehenden Feldern `push_checkin`,
`push_departure`, `push_trip_start` (E8), damit es für jeden Wert genau eine Quelle gibt.

Empfänger (`members`) gelten für Glocke und Push gleich: alle der Reise mit Konto, „Nur ich“ nur die Person,
Vorbereitung ohne Zuständigkeit nur, wer die Reise bearbeiten darf."""

from __future__ import annotations

from core.models import UserPreference

from .models import Trip, TripParticipant

INAPP, PUSH = 'inapp', 'push'
CHANNELS = (INAPP, PUSH)

# Art (Schlüssel aus den Regeln § 2) → Bezeichnung, Hinweis, Standard Glocke, Standard Push
KINDS: dict[str, tuple[str, str, bool, bool]] = {
    'tripstart': ('Morgen geht’s los', 'Am Abend vor dem ersten Reisetag, 18 Uhr.', True, True),
    'checkin': ('Online-Check-in ist offen', 'Sobald der Check-in für einen Flug öffnet (wenn bei der Buchung hinterlegt).', True, True),
    'departure': ('Abflug oder Abfahrt', 'Flug und Zug 3 Stunden vorher, Bus, Fähre und Transfer 1 Stunde vorher.', True, True),
    'stayin': ('Check-in in der Unterkunft', '3 Stunden vorher, ohne Uhrzeit am Vorabend um 18 Uhr.', True, False),
    'stayout': ('Check-out aus der Unterkunft', '2 Stunden vorher, ohne Uhrzeit um 8 Uhr am Abreisetag.', True, False),
    'car': ('Mietwagen', '1 Stunde vor Abholung und Rückgabe.', True, False),
    'event': ('Programmpunkte', '1 Stunde vorher; bei „Reservierung nötig“ auch am Vorabend.', True, False),
    'preptask': ('Reisevorbereitung', 'Offene Aufgaben am Fälligkeitstag, an die zuständige Person.', True, False),
    'document': ('Reisedokumente', 'Wenn ein Dokument vor dem Ende der Reise abläuft. Im Push ohne Details.', True, False),
    # Travel R5: was die Person sich selbst in Reise › Vorbereitung einträgt; im Push ohne ihren Text
    'custom': ('Eigene Erinnerungen', 'Zu dem Zeitpunkt, den du in der Reise unter „Vorbereitung“ einträgst.', True, True),
}

TOPIC_KIND = {
    'TRIP_START': 'tripstart', 'CHECKIN': 'checkin', 'DEPARTURE': 'departure',
    'STAY_IN': 'stayin', 'STAY_OUT': 'stayout', 'CAR_PICKUP': 'car', 'CAR_DROPOFF': 'car',
    'EVENT': 'event', 'EVENT_RESERVATION': 'event', 'PREP_TASK': 'preptask', 'DOCUMENT': 'document',
    'CUSTOM': 'custom',
}

# Push dieser Arten steht in den bestehenden Feldern (E8, auch über /push/preferences/ schaltbar)
LEGACY_PUSH_FIELD = {'checkin': 'push_checkin', 'departure': 'push_departure', 'tripstart': 'push_trip_start'}


def _stored(pref: UserPreference | None) -> dict:
    raw = pref.travel_reminders if pref else {}
    return raw if isinstance(raw, dict) else {}


def _value(pref: UserPreference | None, kind: str, channel: str) -> bool:
    if channel == PUSH and kind in LEGACY_PUSH_FIELD:
        return getattr(pref, LEGACY_PUSH_FIELD[kind]) if pref else True
    entry = _stored(pref).get(kind)
    if isinstance(entry, dict) and isinstance(entry.get(channel), bool):
        return entry[channel]
    _, _, inapp, push = KINDS[kind]
    return inapp if channel == INAPP else push


def settings_for(user) -> dict[str, dict[str, bool]]:
    pref = UserPreference.objects.filter(user=user).first()
    return {kind: {channel: _value(pref, kind, channel) for channel in CHANNELS} for kind in KINDS}


def validate(body) -> dict[str, dict[str, bool]]:
    """Nur bekannte Arten und Kanäle, nur true/false. Wirft ValueError mit deutscher Meldung."""
    if not isinstance(body, dict) or not body:
        raise ValueError('Keine Einstellung angegeben.')
    changes: dict[str, dict[str, bool]] = {}
    for kind, entry in body.items():
        if kind not in KINDS:
            raise ValueError(f'Unbekannte Art: {str(kind)[:30]}.')
        if not isinstance(entry, dict) or not entry or set(entry) - set(CHANNELS):
            raise ValueError(f'{kind}: nur „inapp“ und „push“.')
        if not all(isinstance(v, bool) for v in entry.values()):
            raise ValueError(f'{kind}: Bitte true oder false.')
        changes[kind] = dict(entry)
    return changes


def update(user, changes: dict[str, dict[str, bool]]) -> dict[str, dict[str, bool]]:
    pref, _ = UserPreference.objects.get_or_create(user=user)
    stored = {k: dict(v) for k, v in _stored(pref).items() if k in KINDS and isinstance(v, dict)}
    fields = []
    for kind, entry in changes.items():
        for channel, value in entry.items():
            if channel == PUSH and kind in LEGACY_PUSH_FIELD:
                setattr(pref, LEGACY_PUSH_FIELD[kind], value)
                fields.append(LEGACY_PUSH_FIELD[kind])
                continue
            default = KINDS[kind][2] if channel == INAPP else KINDS[kind][3]
            slot = stored.setdefault(kind, {})
            if value == default:
                slot.pop(channel, None)  # nur Abweichungen speichern
            else:
                slot[channel] = value
            if not slot:
                stored.pop(kind)
    pref.travel_reminders = stored
    pref.save(update_fields=[*set(fields), 'travel_reminders'])
    return settings_for(user)


def members(trip_id: int, only_user: int | None, editors_only: bool = False) -> set[int]:
    trip = Trip.objects.filter(pk=trip_id).only('owner_id').first()
    if trip is None:
        return set()
    people = TripParticipant.objects.filter(trip_id=trip_id, user__isnull=False)
    if editors_only:  # R3: Aufgabe ohne Zuständigkeit – nur, wer die Reise bearbeiten darf
        people = people.filter(role__in=(TripParticipant.Role.OWNER, TripParticipant.Role.EDITOR))
    found = set(people.values_list('user_id', flat=True))
    found.add(trip.owner_id)
    if only_user is not None:
        found &= {only_user}
    return found


def allowed(user_ids: set[int], topic: str, channel: str) -> set[int]:
    """Wer diese Art auf diesem Kanal bekommen will (ohne Einstellung: Standard)."""
    kind = TOPIC_KIND.get(topic)
    if kind is None or not user_ids:
        return set()
    prefs = {p.user_id: p for p in UserPreference.objects.filter(user_id__in=user_ids)}
    return {uid for uid in user_ids if _value(prefs.get(uid), kind, channel)}
