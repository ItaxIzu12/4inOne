"""Import von Original-Bordkarten (docs/travel/TRAVEL_BOARDING_PASS_IMPORT.md, TRAVEL_DOCUMENT_IMPORT_FLOW.md).

Lokal und deterministisch, ohne KI und ohne externe Dienste: Die Datei wird am Inhalt geprüft (Größe, Typ, Struktur,
aktive PDF-Inhalte, Archiv-Regeln), der echte Code der Airline gelesen (IATA-BCBP, auch mehrere Segmente), jede Angabe
mit ihrer Herkunft gekennzeichnet und ein Flug der Reise vorgeschlagen. `analyse()` speichert nichts; erst wenn die
Person die Vorschau bestätigt, legt `store()` das Original unverändert und verschlüsselt ab.

Kein Text, Name oder Code aus der Datei landet in Logs.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date
from types import SimpleNamespace

from django.utils.crypto import salted_hmac

from . import boarding
from .boarding_match import candidates, flight_no, match_for

PDF = 'application/pdf'
PKPASS = 'application/vnd.apple.pkpass'
MAX_ORIGINAL_BYTES = boarding.MAX_SCAN_BYTES  # 10 MB, wie alle Uploads (core/files.MAX_FILE_SIZE)

# Felder, die die Person in der Vorschau sieht und korrigieren darf (Buchungscode nie: nur gekürzt angezeigt)
EDITABLE = ('passenger_name', 'airline_name', 'flight_number', 'from_code', 'to_code', 'flight_date', 'boarding_time',
            'departure_time', 'gate', 'seat', 'group')
MAX_LENGTH = {'passenger_name': 60, 'airline_name': 60, 'flight_number': 12, 'from_code': 3, 'to_code': 3,
              'boarding_time': 20, 'departure_time': 20, 'gate': 10, 'seat': 6, 'group': 10}
# Zum Zuordnen nötig – fehlen sie, wird es in der Vorschau deutlich gesagt
NEEDED = ('flight_number', 'from_code', 'to_code', 'flight_date')
# Anzeigefelder einer Wallet-Datei werden über Stichwörter gefunden und ändern sich oft (Gate, Zeiten) → unsicher
WALLET_UNCERTAIN = {'gate', 'boarding_time', 'departure_time', 'group', 'seat', 'flight_number', 'passenger_name',
                    'from_code', 'to_code'}

# Unterscheidung Buchungsbestätigung ↔ Bordkarte, nur wenn KEIN IATA-Bordkarten-Code gefunden wurde (Stichwörter im
# PDF-Text, mehrsprachig, Kleinschreibung)
CONFIRMATION_WORDS = (
    'buchungsbestätigung', 'buchungsbestaetigung', 'reservierungsbestätigung', 'booking confirmation',
    'reservation confirmation', 'flight confirmation', 'flugbestätigung', 'e-ticket', 'eticket', 'electronic ticket',
    'itinerary', 'reiseplan', 'reiseverlauf', 'rechnung', 'invoice', 'receipt', 'quittung',
    'confirmation de réservation', 'confirmación de reserva',
)
BOARDING_WORDS = ('bordkarte', 'boarding pass', 'boardingpass', 'boarding-pass', "carte d'embarquement",
                  'tarjeta de embarque', "carta d'imbarco", 'instapkaart')


class ImportRejected(Exception):
    """Datei wird nicht übernommen; `kind` für die Oberfläche, Text für die Person."""

    def __init__(self, message: str, kind: str = 'invalid'):
        super().__init__(message)
        self.kind = kind


@dataclass
class Segment:
    leg: int
    data: boarding.PassData
    sources: dict[str, str]  # Feld → code | wallet | derived | missing
    message: str = ''


@dataclass
class Analysis:
    content_type: str
    name: str
    size: int
    file_hash: str
    kind: str  # boarding_pass | unreadable
    barcode_format: str = ''
    message: str = ''
    segments: list[Segment] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    raw: bytes = field(default=b'', repr=False)  # nur im Speicher, für store()


def file_hash(raw: bytes) -> str:
    return salted_hmac('lumiknot.boarding.original', raw, algorithm='sha256').hexdigest()


def code_hash(message: str, leg: int) -> str:
    return salted_hmac('lumiknot.boarding.code', f'{leg}:{message}', algorithm='sha256').hexdigest() if message else ''


def pass_code_hash(bp) -> str:
    """Gespeicherter Hash – oder für Bordkarten aus der Zeit vor dem Original-Import aus dem Code berechnet."""
    if bp.code_hash:
        return bp.code_hash
    message = boarding.decrypt(bp.barcode_ciphertext) if bp.barcode_ciphertext else ''
    return code_hash(message or '', bp.leg)


def _sources_from_code(leg: boarding.PassData) -> dict[str, str]:
    sources = {}
    for name in ('passenger_name', 'flight_number', 'from_code', 'to_code', 'seat'):
        if getattr(leg, name):
            sources[name] = 'code'
    if leg.flight_date:
        sources['flight_date'] = 'derived'  # Tag im Jahr steht im Code, das Jahr nicht
    return sources


def _content_type(raw: bytes, name: str) -> str:
    lower = name.lower()
    if raw[:5] == b'%PDF-':
        if not lower.endswith('.pdf'):
            raise ImportRejected('Dateiname und Inhalt passen nicht zusammen. Erlaubt sind PDF- und Wallet-Dateien (.pkpass).', 'type')
        return PDF
    if raw[:4] == b'PK\x03\x04':
        if not lower.endswith('.pkpass'):
            raise ImportRejected('Dateiname und Inhalt passen nicht zusammen. Erlaubt sind PDF- und Wallet-Dateien (.pkpass).', 'type')
        return PKPASS
    raise ImportRejected('Dieser Dateityp wird nicht unterstützt. Erlaubt sind PDF- und Wallet-Dateien (.pkpass); '
                         'Screenshots gehen über „Bordkarte hinzufügen“ (gespeichert wird dann nur der Code).', 'type')


def analyse(upload, today: date | None = None) -> Analysis:
    """Datei prüfen und lesen. Wirft ImportRejected für alles, was keine (Flug-)Bordkarte ist oder unsicher wäre."""
    from core.files import clean_name, pdf_has_active_content

    if upload is None:
        raise ImportRejected('Bitte eine Datei auswählen.')
    if upload.size > MAX_ORIGINAL_BYTES:
        raise ImportRejected('Die Datei ist zu groß (höchstens 10 MB).', 'size')
    raw = upload.read(MAX_ORIGINAL_BYTES + 1)
    if len(raw) > MAX_ORIGINAL_BYTES:
        raise ImportRejected('Die Datei ist zu groß (höchstens 10 MB).', 'size')
    if not raw:
        raise ImportRejected('Die Datei ist leer.')
    name = clean_name(upload.name or '')
    content_type = _content_type(raw, name)
    result = Analysis(content_type=content_type, name=name, size=len(raw), file_hash=file_hash(raw), kind='unreadable')
    try:
        if content_type == PKPASS:
            _analyse_pkpass(raw, result, today)
        else:
            if pdf_has_active_content(raw):
                raise ImportRejected('Dieses PDF enthält aktive Inhalte (Skripte, eingebettete Dateien oder Formular-Aktionen) '
                                     'und wird aus Sicherheitsgründen nicht übernommen.', 'active')
            _analyse_pdf(raw, result, today)
    except boarding.BoardingPassError as error:
        raise ImportRejected(str(error), 'damaged')
    result.raw = raw
    return result


def _analyse_pkpass(raw: bytes, result: Analysis, today) -> None:
    payload = boarding.pkpass_payload(raw)
    style = payload.get('boardingPass')
    if not isinstance(style, dict):
        raise ImportRejected('Diese Wallet-Datei ist keine Bordkarte (sondern z. B. ein Ticket oder eine Kundenkarte).', 'not_boarding_pass')
    transit = style.get('transitType', 'PKTransitTypeAir')
    if transit != 'PKTransitTypeAir':
        raise ImportRejected('Diese Wallet-Datei ist keine Flug-Bordkarte (Bahn, Bus oder Schiff).', 'not_boarding_pass')
    fmt, message, merged = boarding.parse_pkpass(raw, today)
    legs = boarding.parse_bcbp_legs(message, today)
    result.kind, result.barcode_format, result.message = 'boarding_pass', fmt, message
    if not legs:
        # Code ohne IATA-Inhalt: Angaben nur aus den Anzeigefeldern der Wallet-Datei, alle als unsicher
        sources = {n: 'wallet' for n in EDITABLE if getattr(merged, n, None)}
        result.segments = [Segment(1, merged, sources, message)]
        result.notes.append('Der Code enthält keine IATA-Angaben; die Felder stammen aus der Wallet-Datei.')
        return
    for index, leg in enumerate(legs, start=1):
        sources = _sources_from_code(leg)
        if index == 1:
            # Wallet-Anzeigefelder ergänzen nur das erste Segment (eine Wallet-Datei zeigt einen Flug)
            for name in ('airline_name', 'boarding_time', 'departure_time', 'gate', 'group', 'seat', 'flight_number', 'passenger_name'):
                if not sources.get(name) and getattr(merged, name):
                    setattr(leg, name, getattr(merged, name))
                    sources[name] = 'wallet'
            leg.from_name, leg.to_name = merged.from_name, merged.to_name
        result.segments.append(Segment(index, leg, sources, message))


def _analyse_pdf(raw: bytes, result: Analysis, today) -> None:
    codes = boarding.read_codes(raw)
    for fmt, message in codes:
        legs = boarding.parse_bcbp_legs(message, today)
        if not legs:
            continue
        if not result.message:
            result.barcode_format, result.message = fmt, message
        start = len(result.segments)
        for offset, leg in enumerate(legs, start=1):
            # Mehrere Codes (eine Seite je Flug) oder ein Code mit mehreren Segmenten – Segment zählt über alle
            result.segments.append(Segment(start + offset, leg, _sources_from_code(leg), message))
    if result.segments:
        result.kind = 'boarding_pass'
        if len({s.message for s in result.segments}) > 1:
            result.notes.append('Die Datei enthält mehrere Bordkarten-Codes; jedes Segment behält seinen eigenen Code.')
        return
    text = boarding.pdf_text(raw).lower()
    is_confirmation = any(w in text for w in CONFIRMATION_WORDS) and not any(w in text for w in BOARDING_WORDS)
    if is_confirmation:
        raise ImportRejected('Das sieht nach einer Buchungsbestätigung aus, nicht nach einer Bordkarte. Lege sie unter '
                             '„Dokumente“ ab; die Bordkarte bekommst du nach dem Online-Check-in.', 'booking_confirmation')
    # Kein lesbarer Code: Original bleibt möglich, Zuordnung von Hand
    result.kind = 'unreadable'
    result.segments = [Segment(1, boarding.PassData(), {})]
    result.notes.append('In der Datei wurde kein Bordkarten-Code gefunden. Du kannst sie trotzdem als Original '
                        'speichern und von Hand einem Flug zuordnen.' if not codes else
                        'Die Datei enthält einen Code, aber keinen IATA-Bordkarten-Code. Du kannst sie als Original '
                        'speichern und von Hand einem Flug zuordnen.')


# --------------------------------------------------------------------------- Vorschau


def _field_rows(segment: Segment, trip) -> dict:
    rows = {}
    for name in EDITABLE:
        value = getattr(segment.data, name, '') or ''
        if isinstance(value, date):
            value = value.isoformat()
        source = segment.sources.get(name, 'missing') if value else 'missing'
        uncertain = source == 'wallet' and name in WALLET_UNCERTAIN
        if name == 'flight_date' and value:
            # Jahr ergänzt: sicher genug nur, wenn der Tag in die Reise fällt
            day = segment.data.flight_date
            uncertain = not (trip.start_date and trip.end_date and trip.start_date <= day <= trip.end_date)
        rows[name] = {'value': value, 'source': source, 'uncertain': uncertain or (source == 'missing' and name in NEEDED)}
    return rows


def stand_in(trip, data) -> SimpleNamespace:
    """Was boarding_match braucht, ohne Datensatz."""
    return SimpleNamespace(trip_id=trip.pk, flight_number=data.flight_number, flight_date=data.flight_date,
                           from_code=data.from_code, to_code=data.to_code)


def active_passes(owner, trip):
    from .models import BoardingPass

    return list(BoardingPass.objects.filter(owner=owner, trip=trip, superseded_by__isnull=True))


def preview(analysis: Analysis, owner, trip, flights) -> dict:
    """Prüfbare Vorschau: Angaben mit Herkunft, Flugvorschlag, Dubletten und mögliche neue Versionen."""
    from .models import BoardingPassFile

    duplicate_file = BoardingPassFile.objects.filter(owner=owner, trip=trip, file_hash=analysis.file_hash).first()
    existing = active_passes(owner, trip)
    hashes = {pass_code_hash(bp): bp for bp in existing}
    open_flights = [f for f in flights if f.status != 'CANCELLED']
    segments = []
    for segment in analysis.segments:
        probe = stand_in(trip, segment.data)
        found = candidates(probe, open_flights) if analysis.kind == 'boarding_pass' else []
        suggested = match_for(probe, open_flights) if analysis.kind == 'boarding_pass' else None
        same_code = hashes.get(code_hash(segment.message, segment.leg)) if segment.message else None
        versions = [bp.pk for bp in existing if bp is not same_code and _same_flight(bp, segment.data)]
        row = {
            'leg': segment.leg, 'fields': _field_rows(segment, trip), 'pnr_hint': boarding.masked_pnr(segment.data.pnr),
            'from_name': segment.data.from_name, 'to_name': segment.data.to_name,
            'suggested_booking': suggested, 'ambiguous': suggested is None and len(found) > 1,
            'duplicate_of': same_code.pk if same_code else None, 'replaceable': versions,
        }
        data = segment.data
        if suggested is None and not row['ambiguous'] and data.from_code and data.to_code and data.flight_date:
            row['suggestion'] = {'kind': 'FLIGHT', 'from_place': data.from_code, 'to_place': data.to_code,
                                 'start_date': data.flight_date.isoformat(), 'airline': data.airline_name,
                                 'flight_number': data.flight_number, 'seat': data.seat, 'status': 'BOOKED'}
        segments.append(row)
    return {
        'kind': analysis.kind, 'file': {'name': analysis.name, 'content_type': analysis.content_type, 'size': analysis.size},
        'format': analysis.barcode_format, 'duplicate_file': duplicate_file is not None,
        'duplicate_passes': sorted({p.pk for p in duplicate_file.passes.all()}) if duplicate_file else [],
        'segments': segments, 'notes': analysis.notes,
        'flights': [{'id': f.pk, 'from_place': f.from_place, 'to_place': f.to_place, 'start_date': f.start_date.isoformat() if f.start_date else None,
                     'start_time': f.start_time.strftime('%H:%M') if f.start_time else '', 'flight_number': f.flight_number,
                     'title': f.title} for f in open_flights],
    }


def _same_flight(bp, data) -> bool:
    """Gleiche Person, gleicher Flug, anderer Code → neue Version (z. B. geänderter Sitz). Name, Flugnummer und Tag
    müssen alle passen – eine Bordkarte für Mitreisende auf demselben Flug ist keine neue Version."""
    if not (bp.flight_number and data.flight_number and bp.flight_date and data.flight_date):
        return False
    if not (bp.passenger_name and data.passenger_name) or _person(bp.passenger_name) != _person(data.passenger_name):
        return False
    return flight_no(bp.flight_number) == flight_no(data.flight_number) and bp.flight_date == data.flight_date


def _person(name: str) -> str:
    return ' '.join(sorted(re.sub(r'[^a-zäöüß ]', '', name.lower()).split()))


# --------------------------------------------------------------------------- Bestätigte Angaben


IATA = re.compile(r'[A-Z]{3}')


def clean_fields(raw: dict | None) -> tuple[dict, dict]:
    """Korrigierte Angaben prüfen → (Werte, Fehler je Feld). Unbekannte Felder werden ignoriert."""
    values, errors = {}, {}
    for name in EDITABLE:
        if not isinstance(raw, dict) or name not in raw:
            continue
        value = raw.get(name)
        value = '' if value is None else boarding.clean_text(value)
        if name == 'flight_date':
            if not value:
                values[name] = None
                continue
            try:
                values[name] = date.fromisoformat(value)
            except ValueError:
                errors[name] = 'Bitte ein Datum wählen.'
            continue
        if name in ('from_code', 'to_code'):
            value = value.upper()
            if value and not IATA.fullmatch(value):
                errors[name] = 'Drei Buchstaben (IATA), z. B. FRA.'
                continue
        if len(value) > MAX_LENGTH[name]:
            errors[name] = f'Höchstens {MAX_LENGTH[name]} Zeichen.'
            continue
        values[name] = value
    return values, errors
