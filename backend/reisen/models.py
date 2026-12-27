from django.conf import settings
from django.db import models

from core.currencies import CURRENCY_CHOICES


class DatedTripManager(models.Manager):
    """Nur Reisen mit Zeitraum – Entwürfe (E5) fallen heraus, damit Kalender, Heute, Haushalt, Finanzen, Flüge und
    Offline nie mit einem fehlenden Datum rechnen. Entwürfe: Trip.with_drafts."""

    def get_queryset(self):
        return super().get_queryset().exclude(status='DRAFT')


def _private_storage():
    from core.files import private_storage

    return private_storage()


def trip_cover_path(instance, filename):
    import uuid

    return f'reisen/{instance.owner_id}/titelbilder/{uuid.uuid4().hex}'


class Trip(models.Model):
    """Eine regulär angelegte, konkrete Reise.

    owner/created_by (das Feld owner) ist strikt von Teilnahme getrennt: wer eine Reise anlegt, muss nicht
    selbst mitreisen (z. B. jemand organisiert eine Reise für andere) — siehe TripParticipant. Bewusst KEINE
    Kopplung an core.Household: ADR-001s Vorschlag, Household zu einem allgemeinen "Bereich" (kind=trip) zu
    verallgemeinern, ist noch nicht entschieden ("Status: Vorschlag"), und eine Reise darf nicht exklusiv an
    GENAU einen Haushalt hängen — ein Nutzer kann mehreren Haushalten/Gruppen angehören, eine Reisegruppe ist
    meist eine andere Personenmenge als jeder bestehende Haushalt. TripParticipant ist deshalb ein eigenständiges,
    schlankes Modell nur für Reisen, das den bereits existierenden Contact (core/models.py) zur Auswahl nutzt,
    statt eine zweite Einladungs-Infrastruktur per E-Mail nachzubauen.

    Zeitraum: Pflicht für jede Reise außer dem Entwurf (Status DRAFT, Reisen V2 E5, docs/DECISIONS.md D36). Ein
    Entwurf hat nie ein Datum, gehört nur seinem Ersteller und hat keine Teilnehmer, Buchungen oder Ausgaben; mit
    „Zeitraum festlegen“ wird er zur Reise (PLANNED). Damit kein Teil der App versehentlich mit einem fehlenden Datum
    rechnet, liefert `Trip.objects` nur Reisen mit Zeitraum; Entwürfe gibt es ausschließlich über
    `Trip.with_drafts` (Entwurfs-Endpunkte, Datenexport, Admin). "Reiseideen" ohne Bezug bleiben TripIdea.
    """

    class Status(models.TextChoices):
        # Reisen V1: vier Zustände, kein Entwurf. „Unterwegs“ ist kein gespeicherter Status, sondern ergibt sich aus
        # dem Zeitraum (siehe Frontend travel-logic.ts). Frühere Werte IDEA/ACTIVE migriert 0009 (IDEA → PLANNED,
        # ACTIVE → CONFIRMED), damit keine Reise verloren geht.
        PLANNED = 'PLANNED', 'In Planung'
        # E5 (03.12.2026): Entwurf ohne Zeitraum – nur über Trip.with_drafts sichtbar, siehe Docstring
        DRAFT = 'DRAFT', 'Entwurf'
        CONFIRMED = 'CONFIRMED', 'Bestätigt'
        DONE = 'DONE', 'Abgeschlossen'
        CANCELLED = 'CANCELLED', 'Abgesagt'

    class TravelType(models.TextChoices):
        CITY_TRIP = 'CITY_TRIP', 'Städtereise'
        BEACH = 'BEACH', 'Strandurlaub'
        BUSINESS = 'BUSINESS', 'Geschäftsreise'
        ROAD_TRIP = 'ROAD_TRIP', 'Roadtrip'
        ACTIVE = 'ACTIVE', 'Aktivurlaub'
        WINTER = 'WINTER', 'Wintersport'
        FAMILY = 'FAMILY', 'Familienreise'
        GENERAL = 'GENERAL', 'Allgemein'

    class TransportType(models.TextChoices):
        FLIGHT = 'FLIGHT', 'Flugzeug'
        TRAIN = 'TRAIN', 'Zug'
        CAR = 'CAR', 'Auto'
        BUS = 'BUS', 'Bus'
        OTHER = 'OTHER', 'Sonstiges'

    class BaggageType(models.TextChoices):
        # Kombinierbar (Trip.baggage ist eine Liste): Handgepäck UND Koffer ist der Normalfall. Keine Angabe = leer.
        HAND_LUGGAGE = 'HAND_LUGGAGE', 'Handgepäck'
        CHECKED_BAGGAGE = 'CHECKED_BAGGAGE', 'Aufgabegepäck'
        CAR_LUGGAGE = 'CAR_LUGGAGE', 'Gepäck im Auto'

    class Climate(models.TextChoices):
        # Vom Nutzer gewählt (das Formular schlägt nur nach Reisemonat vor) — kein Wetterdienst: das Ziel ist Freitext,
        # und es verlässt Lumiknot nicht.
        WARM = 'WARM', 'Warm'
        MILD = 'MILD', 'Mild'
        COLD = 'COLD', 'Kalt'
        SNOW = 'SNOW', 'Schnee'

    # Reisewährung: alle Währungen mit EZB-Referenzkurs (core/currencies.py). Budget und Kategorie-Budgets gelten in
    # ihr; Ausgaben tragen ihre eigene Originalwährung (TripExpense.currency).
    Currency = models.TextChoices('Currency', [(code, (code, label)) for code, label in CURRENCY_CHOICES])

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='trips')
    title = models.CharField(max_length=120)
    destination = models.CharField(max_length=160, blank=True)
    # Optionaler Abreiseort („Düsseldorf“ oder „DUS“) — reine Reiseinformation, keine Flughafen-/Flug-API.
    departure = models.CharField(max_length=120, blank=True, default='')
    # Leer nur beim Entwurf (Constraint trip_dates_unless_draft)
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    notes = models.TextField(blank=True, max_length=5000)
    status = models.CharField(max_length=9, choices=Status.choices, default=Status.PLANNED)
    # Alle drei optional und ohne Default-Wahl (blank statt einer erzwungenen Erstoption): sie dienen nur dazu, die
    # Smart-Setup-Vorschläge (siehe frontend trip-suggestions.ts) sinnvoller zu wählen — Reisen funktioniert auch
    # ganz ohne sie, siehe Trip-Docstring/AGENTS.md "nicht alles erzwingen".
    travel_type = models.CharField(max_length=10, choices=TravelType.choices, blank=True, default='')
    transport_type = models.CharField(max_length=6, choices=TransportType.choices, blank=True, default='')
    # Liste von BaggageType-Werten, ohne Doppelungen, in fester Reihenfolge (siehe TripSerializer.validate_baggage).
    baggage = models.JSONField(default=list, blank=True)
    climate = models.CharField(max_length=4, choices=Climate.choices, blank=True, default='')
    # Das geplante Reisebudget bleibt ein eigenständiger, einfacher Wert je Reise — bewusst kein zweites
    # vollständiges Finanzsystem und keine Verbindung zu core/finanzen (siehe TripExpense-Docstring). Currency
    # ist explizit (kein Float, kein impliziter Euro-Zwang), Decimal wie überall bei Geldbeträgen im Projekt.
    budget_amount = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.EUR)
    # Optionale Eckdaten für die Reisedetails („Unterkunft: Hotel Central, 2 Nächte · Berlin Mitte“, „Transport: Zug,
    # Hin- und Rückfahrt gebucht“). Die Nächte ergeben sich aus dem Zeitraum und werden nicht gespeichert.
    accommodation = models.CharField(max_length=160, blank=True, default='')
    accommodation_area = models.CharField(max_length=120, blank=True, default='')
    transport_note = models.CharField(max_length=160, blank=True, default='')
    # Bis wann sich die Unterkunft kostenlos stornieren lässt (steht in der Buchungsbestätigung). Nur ein Datum, keine
    # Buchungsdaten von außen; das Frontend zeigt die Frist in der Übersicht und auf der Bordkarte.
    free_cancellation_until = models.DateField(null=True, blank=True)
    # Zeitzone am Ziel (IANA, z. B. „Asia/Tokyo“), Reisen V2 Stufe 2: Standard für neue Programmpunkte und Buchungen;
    # leer = keine Angabe (dann gilt wie bisher die Zeit des Geräts). Validiert gegen zoneinfo.available_timezones().
    timezone = models.CharField(max_length=64, blank=True, default='')
    # Meine Reisen (04.12.2026, docs/travel/TRAVEL_MY_TRIPS.md): weitere Reiseorte neben dem Hauptziel (Rundreise),
    # Archiv für erledigte Reisen und ein optionales eigenes Titelbild (privat, wie die Fotos der Ideen).
    places = models.JSONField(default=list, blank=True)
    archived_at = models.DateTimeField(null=True, blank=True)
    cover = models.FileField(storage=_private_storage, upload_to=trip_cover_path, max_length=200, blank=True)
    cover_type = models.CharField(max_length=40, blank=True, default='')
    cover_size = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = DatedTripManager()
    with_drafts = models.Manager()

    class Meta:
        ordering = ['start_date', 'id']
        # Verknüpfte Objekte (z. B. idea.trip) laden auch Entwürfe; nur Abfragen über Trip.objects blenden sie aus
        base_manager_name = 'with_drafts'
        indexes = [models.Index(fields=['owner', 'start_date'])]
        constraints = [
            models.CheckConstraint(
                condition=(models.Q(status='DRAFT', start_date__isnull=True, end_date__isnull=True)
                           | (~models.Q(status='DRAFT') & models.Q(start_date__isnull=False, end_date__isnull=False,
                                                                   end_date__gte=models.F('start_date')))),
                name='trip_dates_unless_draft',
            ),
            models.CheckConstraint(
                condition=models.Q(budget_amount__isnull=True) | models.Q(budget_amount__gte=0),
                name='trip_budget_not_negative',
            ),
            # ISO-4217-Code (drei Großbuchstaben); welche Codes erlaubt sind, prüft die API über CURRENCY_CHOICES
            models.CheckConstraint(condition=models.Q(currency__regex=r'^[A-Z]{3}$'), name='trip_currency_iso'),
        ]

    def __str__(self) -> str:
        return self.title


class TripScopedModel(models.Model):
    """Gemeinsame Basis für alles, was zu genau einer Reise gehört. Der Besitz läuft
    ausschließlich über trip.owner — kein eigenes owner-Feld, damit nichts aus dem
    Gleichgewicht geraten kann (siehe OwnedViewSet-Analogon in views.py)."""

    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name='%(class)ss')
    created_at = models.DateTimeField(auto_now_add=True)
    # Seit 04.12.2026 (Migration 0022): jede Änderung nachvollziehbar; ältere Zeilen übernehmen created_at
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class PackingItem(TripScopedModel):
    class Category(models.TextChoices):
        DOKUMENTE = 'DOKUMENTE', 'Wichtige Dokumente'
        KLEIDUNG = 'KLEIDUNG', 'Kleidung'
        TECHNIK = 'TECHNIK', 'Technik'
        GESUNDHEIT = 'GESUNDHEIT', 'Reiseapotheke'  # Wert bleibt, Bezeichnung seit 05.12.2026
        HYGIENE = 'HYGIENE', 'Hygiene'
        UNTERWEGS = 'UNTERWEGS', 'Unterwegs'
        SONSTIGES = 'SONSTIGES', 'Sonstiges'

    title = models.CharField(max_length=120)
    is_packed = models.BooleanField(default=False)
    quantity = models.PositiveSmallIntegerField(default=1)
    # Anders als Trip.travel_type/... (bewusst leer = "keine Angabe"): jeder Artikel gehört konzeptionell zu
    # GENAU einer Kategorie, damit die Liste danach gruppiert werden kann — "Sonstiges" statt eines leeren Werts.
    category = models.CharField(max_length=10, choices=Category.choices, default=Category.SONSTIGES)
    note = models.CharField(max_length=240, blank=True, default='')
    # Wann zuletzt abgehakt („Erledigt am 10. März“) — vom Serializer gesetzt, beim Zurücknehmen wieder leer.
    packed_at = models.DateTimeField(null=True, blank=True)
    # Travel TC5: „Muss ich noch kaufen“ – Grundlage für „Auf Einkaufsliste“ (connections/trip_shopping.py).
    to_buy = models.BooleanField(default=False)

    class Meta:
        ordering = ['is_packed', 'id']
        indexes = [models.Index(fields=['trip', 'is_packed'])]


class TripTask(TripScopedModel):
    class Status(models.TextChoices):
        OPEN = 'OPEN', 'Offen'
        DONE = 'DONE', 'Erledigt'

    title = models.CharField(max_length=120)
    due_date = models.DateField(null=True, blank=True)
    # Optional, nur mit Datum sinnvoll („Online Check-in öffnen, Mi 18:00“) — steht in Reise › Planung bei der Aufgabe.
    due_time = models.TimeField(null=True, blank=True)
    status = models.CharField(max_length=4, choices=Status.choices, default=Status.OPEN)
    note = models.CharField(max_length=240, blank=True, default='')
    # Wer sich kümmert — nur der Ersteller oder ein Teilnehmer dieser Reise (siehe TripTaskSerializer). Verlässt die
    # Person die Reise, bleibt die Aufgabe ohne Zuständigkeit bestehen.
    assignee = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='assigned_trip_tasks'
    )

    class Meta:
        ordering = ['status', 'due_date', 'id']
        indexes = [models.Index(fields=['trip', 'status'])]


class TripEvent(TripScopedModel):
    """Ein Punkt im Tagesablauf einer Reise (Zugfahrt, Check-in, Führung, Restaurant). Nur Uhrzeit und Ort, keine
    Buchungs-APIs: die Angaben trägt man selbst aus der Bestätigung ein."""

    class Kind(models.TextChoices):
        TRANSPORT = 'TRANSPORT', 'Unterwegs'
        STAY = 'STAY', 'Unterkunft'
        ACTIVITY = 'ACTIVITY', 'Programm'
        FOOD = 'FOOD', 'Essen'
        OTHER = 'OTHER', 'Sonstiges'

    class Reservation(models.TextChoices):
        NEEDED = 'NEEDED', 'Reservierung nötig'
        RESERVED = 'RESERVED', 'Reserviert'

    title = models.CharField(max_length=120)
    kind = models.CharField(max_length=9, choices=Kind.choices, default=Kind.ACTIVITY)
    # z. B. Gleis, Sitzplatz, Treffpunkt (Planung 05.12.2026: 500 statt 240 Zeichen)
    note = models.CharField(max_length=500, blank=True, default='')
    # Planung (docs/travel/TRAVEL_PLANNING_SYSTEM.md): ohne feste Uhrzeit – dann gilt nur der Tag (starts_at = 12:00
    # Ortszeit, nur zum Sortieren), kein Ende. `position` ordnet Einträge ohne Uhrzeit innerhalb eines Tages.
    untimed = models.BooleanField(default=False)
    position = models.PositiveSmallIntegerField(default=0)
    address = models.CharField(max_length=240, blank=True, default='')
    reservation = models.CharField(max_length=8, choices=Reservation.choices, blank=True, default='')
    cost_amount = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    cost_currency = models.CharField(max_length=3, choices=CURRENCY_CHOICES, blank=True, default='')
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField(null=True, blank=True)
    location = models.CharField(max_length=240, blank=True)
    # Ortszeitzone (IANA), Reisen V2 Stufe 2: gesetzt, wenn die Uhrzeit als Ortszeit eingegeben wurde; starts_at bleibt
    # der Zeitpunkt (UTC). Leer bei älteren Einträgen – die werden nie still umgerechnet.
    timezone = models.CharField(max_length=64, blank=True, default='')
    # Herkunft (Entdecken, 05.12.2026): aus welcher Reiseidee der Punkt übernommen wurde. Die Idee bleibt privat –
    # Mitreisende sehen nur „aus Entdecken“ (serializers.TripEventSerializer.from_idea), nie die Idee selbst.
    source_idea = models.ForeignKey('TripIdea', on_delete=models.SET_NULL, null=True, blank=True, related_name='adopted_events')

    class Meta:
        ordering = ['starts_at', 'id']
        indexes = [models.Index(fields=['trip', 'starts_at'])]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(ends_at__isnull=True) | models.Q(ends_at__gte=models.F('starts_at')),
                name='trip_event_end_after_start',
            ),
            models.CheckConstraint(
                condition=models.Q(cost_amount__isnull=True) | models.Q(cost_amount__gte=0), name='trip_event_cost_not_negative'
            ),
            models.CheckConstraint(
                condition=models.Q(cost_amount__isnull=True) | ~models.Q(cost_currency=''), name='trip_event_cost_has_currency'
            ),
            models.CheckConstraint(condition=models.Q(untimed=False) | models.Q(ends_at__isnull=True), name='trip_event_untimed_no_end'),
        ]


class TripBooking(TripScopedModel):
    """Eine Buchung der Reise (Reisen V2 Stufe 2, docs/reisen/REISEN_PRODUCT_SPECIFICATION.md § 4.3): Unterkunft, Flug,
    Zug, Mietwagen, Transfer, Aktivität. Selbst eingetragen – keine Buchungs-APIs. Zeiten als Ortszeit (Datum, optional
    Uhrzeit) plus IANA-Zeitzone des Ortes; `starts_at`/`ends_at` sind daraus berechnete Zeitpunkte (UTC) zum Sortieren
    und für Erinnerungen. Die Buchungsnummer liegt nur verschlüsselt vor (wie Bordkarten-Codes, reisen/boarding.py)
    und ist nur für die Person lesbar, die sie eingetragen hat. Sichtbarkeit: für Mitreisende oder nur für mich."""

    class Kind(models.TextChoices):
        STAY = 'STAY', 'Unterkunft'
        FLIGHT = 'FLIGHT', 'Flug'
        TRAIN = 'TRAIN', 'Zugfahrt'
        CAR_RENTAL = 'CAR_RENTAL', 'Mietwagen'
        BUS = 'BUS', 'Busfahrt'
        FERRY = 'FERRY', 'Fähre'
        TRANSFER = 'TRANSFER', 'Transfer'
        ACTIVITY = 'ACTIVITY', 'Aktivität'
        OTHER = 'OTHER', 'Sonstiges'

    class Status(models.TextChoices):
        PLANNED = 'PLANNED', 'Geplant'
        BOOKED = 'BOOKED', 'Gebucht'
        CONFIRMED = 'CONFIRMED', 'Bestätigt'
        CANCELLED = 'CANCELLED', 'Storniert'

    class Visibility(models.TextChoices):
        TRIP = 'TRIP', 'Für Mitreisende'
        PRIVATE = 'PRIVATE', 'Nur ich'

    class StayType(models.TextChoices):
        HOTEL = 'HOTEL', 'Hotel'
        APARTMENT = 'APARTMENT', 'Ferienwohnung'
        HOSTEL = 'HOSTEL', 'Hostel'
        RYOKAN = 'RYOKAN', 'Ryokan'
        PRIVATE = 'PRIVATE', 'Privat'
        OTHER = 'OTHER', 'Sonstige'

    kind = models.CharField(max_length=10, choices=Kind.choices)
    # Unterkunft (docs/travel/TRAVEL_ACCOMMODATION_SYSTEM.md): Art nur bei STAY; Kontakt bei jeder Buchung möglich
    stay_type = models.CharField(max_length=9, choices=StayType.choices, blank=True, default='')
    contact_phone = models.CharField(max_length=40, blank=True, default='')
    contact_email = models.EmailField(max_length=254, blank=True, default='')
    title = models.CharField(max_length=120, blank=True, default='')
    status = models.CharField(max_length=9, choices=Status.choices, default=Status.PLANNED)
    provider = models.CharField(max_length=120, blank=True, default='')
    start_date = models.DateField()
    start_time = models.TimeField(null=True, blank=True)
    start_tz = models.CharField(max_length=64, blank=True, default='')
    end_date = models.DateField(null=True, blank=True)
    end_time = models.TimeField(null=True, blank=True)
    end_tz = models.CharField(max_length=64, blank=True, default='')
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField(null=True, blank=True)
    from_place = models.CharField(max_length=160, blank=True, default='')
    to_place = models.CharField(max_length=160, blank=True, default='')
    address = models.CharField(max_length=240, blank=True, default='')
    reference_ciphertext = models.TextField(blank=True, default='')
    reference_hint = models.CharField(max_length=12, blank=True, default='')
    free_cancellation_until = models.DateField(null=True, blank=True)
    cost_amount = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    cost_currency = models.CharField(max_length=3, choices=CURRENCY_CHOICES, blank=True, default='')
    # Stornokosten (07.12.2026, docs/travel/TRAVEL_BUDGET_SYSTEM.md § 4): was eine stornierte Buchung trotzdem kostet,
    # in der Währung der Kosten. Zählt nur bei Status „Storniert“ als offene Kosten.
    cancellation_fee = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    note = models.CharField(max_length=500, blank=True, default='')
    visibility = models.CharField(max_length=7, choices=Visibility.choices, default=Visibility.TRIP)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    # Herkunft (Entdecken, 05.12.2026): siehe TripEvent.source_idea
    source_idea = models.ForeignKey('TripIdea', on_delete=models.SET_NULL, null=True, blank=True, related_name='adopted_bookings')

    # Flugangaben (Reisen V2 Stufe 3): direkt an der Buchung statt eines eigenen 1:1-Modells – nur bei Art Flug genutzt.
    # Abflug-/Zielflughafen stehen in from_place/to_place (IATA). Gate meist leer („folgt“). Check-in-Fristen trägt die
    # Person selbst ein; Lumiknot errechnet sie nie.
    class Cabin(models.TextChoices):
        ECONOMY = 'ECONOMY', 'Economy'
        PREMIUM_ECONOMY = 'PREMIUM_ECONOMY', 'Premium Economy'
        BUSINESS = 'BUSINESS', 'Business'
        FIRST = 'FIRST', 'First'

    airline = models.CharField(max_length=60, blank=True, default='')
    flight_number = models.CharField(max_length=12, blank=True, default='')
    terminal = models.CharField(max_length=10, blank=True, default='')
    gate = models.CharField(max_length=10, blank=True, default='')
    cabin = models.CharField(max_length=15, choices=Cabin.choices, blank=True, default='')
    seat = models.CharField(max_length=6, blank=True, default='')
    checkin_opens_at = models.DateTimeField(null=True, blank=True)
    checkin_closes_at = models.DateTimeField(null=True, blank=True)

    # Flight Management (05.12.2026, docs/travel/TRAVEL_FLIGHT_SYSTEM.md): nur was die Person angibt – nichts ergänzt.
    class FlightLeg(models.TextChoices):
        OUTBOUND = 'OUTBOUND', 'Hinflug'
        RETURN = 'RETURN', 'Rückflug'

    class CheckinSource(models.TextChoices):
        AIRLINE = 'AIRLINE', 'Laut Airline'
        OWN = 'OWN', 'Eigene Erinnerung'

    # Abschnitt der Reise; Anschlüsse werden aus den Segmenten abgeleitet, nicht gespeichert
    flight_leg = models.CharField(max_length=8, choices=FlightLeg.choices, blank=True, default='')
    baggage = models.CharField(max_length=80, blank=True, default='')
    # Woher die Check-in-Frist stammt (nachvollziehbar); leer, solange keine Frist eingetragen ist
    checkin_source = models.CharField(max_length=7, choices=CheckinSource.choices, blank=True, default='')
    checked_in_at = models.DateTimeField(null=True, blank=True)
    # Doppelte Ortszeit (Ende der Sommerzeit): True = das zweite Vorkommen (TRAVEL_FLIGHT_TIMEZONE_RULES.md § 3)
    start_fold = models.BooleanField(default=False)
    end_fold = models.BooleanField(default=False)

    class Meta:
        ordering = ['starts_at', 'id']
        indexes = [models.Index(fields=['trip', 'starts_at'])]
        constraints = [
            models.CheckConstraint(
                # Flüge über die Datumsgrenze kommen am Vortag an; dann zählt der Zeitpunkt (27.12.2026)
                condition=models.Q(end_date__isnull=True) | models.Q(end_date__gte=models.F('start_date'))
                | models.Q(kind='FLIGHT', ends_at__gte=models.F('starts_at')),
                name='trip_booking_end_after_start',
            ),
            models.CheckConstraint(
                condition=models.Q(cost_amount__isnull=True) | models.Q(cost_amount__gte=0), name='trip_booking_cost_not_negative'
            ),
            models.CheckConstraint(condition=models.Q(cost_currency__regex=r'^([A-Z]{3})?$'), name='trip_booking_currency_iso'),
            # Ein Betrag ohne Währung ist nicht auswertbar (die API verlangt sie seit Stufe 2)
            models.CheckConstraint(
                condition=models.Q(cost_amount__isnull=True) | ~models.Q(cost_currency=''), name='trip_booking_cost_has_currency'
            ),
            models.CheckConstraint(
                condition=models.Q(cancellation_fee__isnull=True) | (models.Q(cancellation_fee__gt=0) & ~models.Q(cost_currency='')),
                name='trip_booking_fee_positive_with_currency',
            ),
            models.CheckConstraint(
                condition=models.Q(checkin_opens_at__isnull=True) | models.Q(checkin_closes_at__isnull=True)
                | models.Q(checkin_closes_at__gte=models.F('checkin_opens_at')),
                name='trip_booking_checkin_order',
            ),
        ]


class BudgetCategory(models.TextChoices):
    """Kategorien des Reisebudgets — gemeinsam für die Planung (TripBudgetCategory) und die Ausgaben (TripExpense),
    damit sich „geplant“ und „ausgegeben“ je Kategorie gegenüberstellen lassen."""

    TRANSPORT = 'TRANSPORT', 'Transport'
    # Budget & Finanzen (07.12.2026, docs/travel/TRAVEL_BUDGET_SYSTEM.md): Flüge getrennt von Transport, Versicherung
    FLUEGE = 'FLUEGE', 'Flüge'
    VERSICHERUNG = 'VERSICHERUNG', 'Versicherung'
    UNTERKUNFT = 'UNTERKUNFT', 'Unterkunft'
    ESSEN = 'ESSEN', 'Essen'
    AKTIVITAETEN = 'AKTIVITAETEN', 'Aktivitäten'
    SHOPPING = 'SHOPPING', 'Shopping'
    SONSTIGES = 'SONSTIGES', 'Sonstiges'
    RESERVE = 'RESERVE', 'Reserve'


class TripExpense(TripScopedModel):
    """Eigenständige Ausgabenerfassung je Reise — bewusst NICHT mit Finanzen/Transaction
    verbunden (AGENTS.md: Finanzen bleibt stabil, Cross-Domain nur über explizite
    Connections). Jede Ausgabe gehört zu einer Budget-Kategorie (Standard „Sonstiges“).

    Art (07.12.2026, docs/travel/TRAVEL_BUDGET_SYSTEM.md): eine Ausgabe oder eine Erstattung. Beträge sind immer
    positiv; eine Erstattung zählt im Budget und in der Aufteilung mit umgekehrtem Vorzeichen."""

    class Kind(models.TextChoices):
        EXPENSE = 'EXPENSE', 'Ausgabe'
        REFUND = 'REFUND', 'Erstattung'

    class RateSource(models.TextChoices):
        """Woher der Kurs in die Reisewährung stammt (docs/travel/TRAVEL_CURRENCY_RULES.md)."""

        NONE = '', 'Kein Kurs'
        SAME = 'SAME', 'Gleiche Währung'
        ECB = 'ECB', 'EZB-Referenzkurs'
        MANUAL = 'MANUAL', 'Eigener Kurs'

    title = models.CharField(max_length=120)
    # Originalbetrag in Originalwährung = die tatsächliche Zahlung. Wird nie umgerechnet überschrieben.
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    currency = models.CharField(max_length=3, choices=CURRENCY_CHOICES)
    date = models.DateField()
    category = models.CharField(max_length=12, choices=BudgetCategory.choices, default=BudgetCategory.SONSTIGES)
    note = models.CharField(max_length=240, blank=True, default='')
    # Umrechnungs-Schnappschuss beim Speichern (reisen/expense_fx.py) — vom Backend berechnet, nie vom Client:
    # - in die Reisewährung (für „Ausgegeben“/„Verbleibend“; gleiche Währung = Kurs 1),
    # - in die Heimatwährung dessen, der die Ausgabe erfasst hat (Vergleichswert).
    # Leer (null), wenn zum Zeitpunkt kein Kurs verfügbar war — dann wird nichts geraten.
    amount_trip = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    rate_to_trip = models.DecimalField(max_digits=20, decimal_places=10, null=True, blank=True)
    home_currency = models.CharField(max_length=3, choices=CURRENCY_CHOICES, blank=True, default='')
    amount_home = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    rate_to_home = models.DecimalField(max_digits=20, decimal_places=10, null=True, blank=True)
    rate_date = models.DateField(null=True, blank=True)
    # Wer schuldet wem (15.11.2026): wer bezahlt hat und für wen. Ohne Zahler zählt die Ausgabe nicht in der
    # Aufteilung (ältere Ausgaben). `shared_with` leer = alle, die mitreisen – auch wer später dazukommt.
    paid_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    shared_with = models.ManyToManyField(settings.AUTH_USER_MODEL, blank=True, related_name='+')
    # Herkunft (Reisebudget 05.12.2026, docs/travel/TRAVEL_BUDGET.md): aus den Kosten einer Buchung oder eines
    # Programmpunkts übernommen – je Quelle höchstens eine Ausgabe. Wird die Quelle gelöscht, bleibt die Ausgabe.
    booking = models.ForeignKey('TripBooking', on_delete=models.SET_NULL, null=True, blank=True, related_name='expenses')
    event = models.ForeignKey('TripEvent', on_delete=models.SET_NULL, null=True, blank=True, related_name='expenses')
    kind = models.CharField(max_length=7, choices=Kind.choices, default=Kind.EXPENSE)
    # Erstattung zu welcher Ausgabe (optional; dann gelten deren Kategorie und Währung). Wird die Ausgabe gelöscht,
    # bleibt die Erstattung als eigener Eintrag stehen.
    refund_of = models.ForeignKey('self', on_delete=models.SET_NULL, null=True, blank=True, related_name='refunds')
    # Nachvollziehbare Umrechnung in die Reisewährung: Quelle und Kursdatum des Werts `amount_trip`.
    trip_rate_source = models.CharField(max_length=6, choices=RateSource.choices, blank=True, default='')
    trip_rate_date = models.DateField(null=True, blank=True)

    @property
    def sign(self) -> int:
        return -1 if self.kind == self.Kind.REFUND else 1

    @staticmethod
    def signed_trip_amount():
        """Wert in Reisewährung mit Vorzeichen für Summen: Erstattungen zählen negativ (nie Originalbeträge
        verschiedener Währungen addieren – ohne Kurs bleibt `amount_trip` leer und zählt nicht)."""
        return models.Case(
            models.When(kind='REFUND', then=-models.F('amount_trip')),
            default=models.F('amount_trip'),
            output_field=models.DecimalField(max_digits=14, decimal_places=2),
        )

    def save(self, *args, **kwargs):
        # Ohne Angabe gilt die Reisewährung; in gleicher Währung ist der Wert in Reisewährung der Betrag selbst
        # (Kurs 1, keine Umrechnung). Alles mit echtem Kurs rechnet reisen/expense_fx.py.
        if not self.currency:
            self.currency = self.trip.currency
        if self.amount_trip is None and self.currency == self.trip.currency:
            self.amount_trip, self.rate_to_trip = self.amount, 1
        if self.currency == self.trip.currency and self.amount_trip is not None:
            self.trip_rate_source = self.RateSource.SAME
        super().save(*args, **kwargs)

    class Meta:
        ordering = ['date', 'id']
        indexes = [models.Index(fields=['trip', 'date'])]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gte=0), name='trip_expense_not_negative'),
            models.UniqueConstraint(fields=['booking'], condition=models.Q(booking__isnull=False), name='trip_expense_one_per_booking'),
            models.UniqueConstraint(fields=['event'], condition=models.Q(event__isnull=False), name='trip_expense_one_per_event'),
            # Erstattungen: Bezug nur bei Art Erstattung; eine Erstattung stammt nie aus einer Buchung/einem Programmpunkt
            models.CheckConstraint(condition=models.Q(refund_of__isnull=True) | models.Q(kind='REFUND'), name='trip_expense_refund_of_only_refund'),
            models.CheckConstraint(
                condition=models.Q(kind='EXPENSE') | models.Q(booking__isnull=True, event__isnull=True), name='trip_expense_refund_without_source'
            ),
            models.CheckConstraint(condition=models.Q(currency__regex=r'^[A-Z]{3}$'), name='trip_expense_currency_iso'),
            models.CheckConstraint(condition=models.Q(home_currency__regex=r'^([A-Z]{3})?$'), name='trip_expense_home_currency_iso'),
            # Umrechnungs-Schnappschuss: Kurse positiv, umgerechnete Beträge nie negativ (reisen/expense_fx.py)
            models.CheckConstraint(
                condition=(models.Q(rate_to_trip__isnull=True) | models.Q(rate_to_trip__gt=0))
                & (models.Q(rate_to_home__isnull=True) | models.Q(rate_to_home__gt=0)),
                name='trip_expense_rates_positive',
            ),
            models.CheckConstraint(
                condition=(models.Q(amount_trip__isnull=True) | models.Q(amount_trip__gte=0))
                & (models.Q(amount_home__isnull=True) | models.Q(amount_home__gte=0)),
                name='trip_expense_converted_not_negative',
            ),
        ]


class TripSettlement(TripScopedModel):
    """„Als beglichen markiert“: jemand hat einer anderen Person Geld für diese Reise gegeben. Lumiknot überweist nie
    selbst – das ist nur der Vermerk, damit die offene Schuld verschwindet. Betrag in der Reisewährung."""

    from_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    to_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    class Meta:
        ordering = ['created_at', 'id']
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name='trip_settlement_positive'),
            models.CheckConstraint(condition=~models.Q(from_user=models.F('to_user')), name='trip_settlement_two_people'),
        ]


class TripBudgetCategory(TripScopedModel):
    """Geplanter Betrag je Budget-Kategorie einer Reise. Die Ausgaben (TripExpense) tragen dieselbe Kategorie,
    so zeigt der Reiter „Budget“ geplant, ausgegeben und verbleibend je Kategorie."""

    Category = BudgetCategory

    category = models.CharField(max_length=12, choices=Category.choices)
    planned_amount = models.DecimalField(max_digits=14, decimal_places=2)

    class Meta:
        ordering = ['id']
        constraints = [
            models.UniqueConstraint(fields=['trip', 'category'], name='trip_budget_category_unique_per_trip'),
            models.CheckConstraint(condition=models.Q(planned_amount__gte=0), name='trip_budget_category_not_negative'),
        ]


class TripParticipant(models.Model):
    """Wer an einer Reise teilnimmt und mit welcher Rolle — getrennt von Trip.owner (siehe Trip-Docstring).

    Bei einer Solo-Reise entsteht automatisch genau eine Zeile für den Ersteller mit Rolle OWNER (siehe
    TripViewSet.perform_create) — keine Pflicht, vorher eine Gruppe oder einen Haushalt anzulegen. Der Ersteller
    kann diese Zeile später trotzdem wieder entfernen (die Reise selbst bleibt über Trip.owner weiter seine),
    denn "Ersteller" und "Teilnehmer" sind laut Aufgabenstellung bewusst unterschiedliche Dinge.

    Nur drei Rollen, keine Enterprise-Matrix:
    - OWNER: darf wie der Ersteller Teilnehmer verwalten und die Reise selbst bearbeiten.
    - EDITOR: darf Packliste/Aufgaben/Budget/Ausgaben bearbeiten, aber nicht Teilnehmer verwalten oder die Reise selbst ändern.
    - VIEWER: nur lesen.

    Teilnehmer werden ausschließlich aus den eigenen Kontakten (core.Contact) ausgewählt — keine neue
    Einladungs-Infrastruktur per E-Mail, und kein Endpunkt, der beliebige E-Mail-Adressen gegen vorhandene Konten
    prüfen würde (das wäre eine User-Enumeration-Lücke, OWASP API Security Top 10)."""

    class Role(models.TextChoices):
        OWNER = 'OWNER', 'Besitzer'
        EDITOR = 'EDITOR', 'Bearbeiter'
        VIEWER = 'VIEWER', 'Betrachter'

    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name='participants')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='trip_participations')
    role = models.CharField(max_length=6, choices=Role.choices, default=Role.VIEWER)
    added_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)  # Rollenwechsel nachvollziehbar (seit 04.12.2026)

    class Meta:
        ordering = ['added_at', 'id']
        constraints = [models.UniqueConstraint(fields=['trip', 'user'], name='unique_trip_participant')]

    def __str__(self) -> str:
        return f'{self.user} @ {self.trip} ({self.role})'


class TripPrivateNote(models.Model):
    """„Meine Notiz“ (Spezifikation § 4.8, docs/travel/TRAVEL_TRIP_DETAIL.md): je Person und Reise, nur für diese
    Person sichtbar – auch Ersteller und Mitreisende mit Rolle OWNER sehen sie nie. Schreiben darf jede Person, die die
    Reise sieht (auch mit Rolle VIEWER), aber nur die eigene Notiz. Leer gespeichert = Zeile gelöscht."""

    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name='private_notes')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='trip_private_notes')
    text = models.TextField(max_length=5000)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['trip', 'user'], name='unique_trip_private_note')]

    def __str__(self) -> str:
        return f'Notiz {self.user_id} @ {self.trip_id}'


class TripReminder(models.Model):
    """Eigene Reiseerinnerung (Travel R5, 19.12.2026, docs/travel/TRAVEL_REMINDER_SYSTEM.md): je Person und Reise, nur
    für diese Person sichtbar – wie „Meine Notiz“ auch mit Rolle „Ansehen“ anlegbar. Fällig zur eingetragenen Ortszeit
    (`local_date` + `local_time` in `timezone`, Standard: Zone der Reise); `remind_at` ist derselbe Zeitpunkt in UTC
    für den 5-Minuten-Lauf. Kein Status: Nach dem Zeitpunkt gilt sie als vorbei."""

    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name='own_reminders')
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='trip_reminders')
    title = models.CharField(max_length=120)
    local_date = models.DateField()
    local_time = models.TimeField()
    timezone = models.CharField(max_length=64, blank=True, default='')
    remind_at = models.DateTimeField()
    note = models.CharField(max_length=240, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['remind_at', 'id']
        indexes = [models.Index(fields=['remind_at']), models.Index(fields=['trip', 'owner'])]

    def __str__(self) -> str:
        return f'Erinnerung {self.owner_id} @ {self.trip_id}: {self.title}'


class BoardingPass(models.Model):
    """Bordkarte (Schritt 1, docs/BORDKARTE_KONZEPT.md): der echte Code der Airline, importiert von der Person selbst.

    Gehört genau einer Person (`owner`) – auch bei geteilten Reisen sehen Mitreisende sie nie: Buchungscode + Name
    erlauben bei vielen Airlines das Umbuchen. Der Code-Inhalt liegt nur verschlüsselt vor (reisen/boarding.py); kurz
    nach der Reise löscht `cleanup_expired` die Bordkarte."""

    class Format(models.TextChoices):
        QR = 'QR', 'QR-Code'
        AZTEC = 'AZTEC', 'Aztec'
        PDF417 = 'PDF417', 'PDF417'
        CODE128 = 'CODE128', 'Code 128'

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='boarding_passes')
    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name='boarding_passes')
    # Leer nur bei Originalen ohne lesbaren Code (manuell zugeordnet, docs/travel/TRAVEL_BOARDING_PASS_IMPORT.md § 6)
    barcode_format = models.CharField(max_length=8, choices=Format.choices, blank=True)
    barcode_ciphertext = models.TextField(blank=True, default='')
    source = models.CharField(max_length=8, default='image')  # pkpass | image
    passenger_name = models.CharField(max_length=60, blank=True, default='')
    pnr_hint = models.CharField(max_length=8, blank=True, default='')  # gekürzt, z. B. „K7••••“
    airline_name = models.CharField(max_length=60, blank=True, default='')
    flight_number = models.CharField(max_length=12, blank=True, default='')
    from_code = models.CharField(max_length=3, blank=True, default='')
    from_name = models.CharField(max_length=60, blank=True, default='')
    to_code = models.CharField(max_length=3, blank=True, default='')
    to_name = models.CharField(max_length=60, blank=True, default='')
    flight_date = models.DateField(null=True, blank=True)
    boarding_time = models.CharField(max_length=20, blank=True, default='')
    departure_time = models.CharField(max_length=20, blank=True, default='')
    gate = models.CharField(max_length=10, blank=True, default='')
    seat = models.CharField(max_length=6, blank=True, default='')
    group = models.CharField(max_length=10, blank=True, default='')
    sequence = models.CharField(max_length=6, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    # Import mit Original (docs/travel/TRAVEL_BOARDING_PASS_IMPORT.md): die unveränderte Datei der Airline, der von
    # der Person bestätigte Flug, das Segment im Code, die Versionskette und welche Angaben sie korrigiert hat.
    original = models.ForeignKey('BoardingPassFile', null=True, blank=True, on_delete=models.SET_NULL, related_name='passes')
    booking = models.ForeignKey('TripBooking', null=True, blank=True, on_delete=models.SET_NULL, related_name='assigned_boarding_passes')
    confirmed_at = models.DateTimeField(null=True, blank=True)
    leg = models.PositiveSmallIntegerField(default=1)
    legs = models.PositiveSmallIntegerField(default=1)
    code_hash = models.CharField(max_length=64, blank=True, default='')  # HMAC von Code + Segment, für Dubletten
    version = models.PositiveSmallIntegerField(default=1)
    superseded_by = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    corrected_fields = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ['flight_date', 'id']
        indexes = [models.Index(fields=['owner', 'trip'])]


def boarding_original_path(instance, filename):
    import uuid

    return f'reisen/{instance.owner_id}/bp-{uuid.uuid4().hex}'


class BoardingPassFile(models.Model):
    """Original-Bordkarte (PDF oder Wallet-Datei), unverändert und verschlüsselt im privaten Speicher (Schlüsselring
    crypto.BOARDING). Gehört genau einer Person; eine Datei kann mehrere Flugsegmente (BoardingPass) tragen. Erreichbar
    nur über boarding-passes/<id>/original/ mit Besitzerprüfung. Verschwindet mit der letzten Bordkarte, die sie
    trägt (reisen/file_cleanup.py), also spätestens mit cleanup_expired."""

    class Kind(models.TextChoices):
        PDF = 'application/pdf', 'PDF'
        PKPASS = 'application/vnd.apple.pkpass', 'Wallet-Datei'

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='boarding_pass_files')
    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name='boarding_pass_files')
    file = models.FileField(storage=_private_storage, upload_to=boarding_original_path, max_length=200)
    content_type = models.CharField(max_length=40, choices=Kind.choices)
    name = models.CharField(max_length=160)
    size = models.PositiveIntegerField(default=0)
    file_hash = models.CharField(max_length=64)  # HMAC des Klartexts: Dubletten erkennen, Unversehrtheit prüfen
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=['owner', 'trip', 'file_hash'])]


def travel_document_path(instance, filename):
    # Zufälliger Speichername je Person; der Originalname wird nie als Pfad verwendet.
    import uuid

    return f'reisen/{instance.owner_id}/{uuid.uuid4().hex}'


class TravelDocument(models.Model):
    """Reisedokument (Reisen V2 Stufe 4, docs/reisen/REISEN_PRODUCT_SPECIFICATION.md § 4.6, D32): Buchungsbestätigung,
    Versicherung, Ausweis-Hinweis … – gehört genau einer Person, optional zu einer Reise. Datei optional; ein Ausweis muss
    nie als Datei gespeichert werden (für die Erinnerung genügen Art, Land, Ablaufdatum). Dateien der Kategorien Ausweis
    und Visum werden zusätzlich verschlüsselt (reisen/documents.py). „Für Mitreisende“ geht nur bei Reise-Dokumenten
    ohne Ausweisbezug; Mitreisende lesen dann nur, ändern nie."""

    class Category(models.TextChoices):
        BOOKING = 'BOOKING', 'Buchungsbestätigung'
        FLIGHT = 'FLIGHT', 'Flugunterlagen'
        HOTEL = 'HOTEL', 'Hotelunterlagen'
        # seit 05.12.2026 (docs/travel/TRAVEL_DOCUMENT_MANAGEMENT.md): Bahn, Bus, Fähre, Mietwagen; Restaurant, Tickets
        TRANSPORT = 'TRANSPORT', 'Transportbuchung'
        RESERVATION = 'RESERVATION', 'Reservierung'
        INSURANCE = 'INSURANCE', 'Reiseversicherung'
        ID = 'ID', 'Ausweis / Reisepass'
        VISA = 'VISA', 'Visum / Einreise'
        HEALTH = 'HEALTH', 'Gesundheit'
        OTHER = 'OTHER', 'Sonstiges'

    class Visibility(models.TextChoices):
        PRIVATE = 'PRIVATE', 'Nur ich'
        TRIP = 'TRIP', 'Für Mitreisende'

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='travel_documents')
    # Reise gelöscht: das Dokument bleibt (z. B. Versicherungspolice), nur ohne Reise
    trip = models.ForeignKey(Trip, on_delete=models.SET_NULL, null=True, blank=True, related_name='documents')
    # Zu welcher Buchung (Unterkunft, Zug, Fähre …) es gehört – optional; Buchung gelöscht: Dokument bleibt
    booking = models.ForeignKey('TripBooking', on_delete=models.SET_NULL, null=True, blank=True, related_name='documents')
    category = models.CharField(max_length=12, choices=Category.choices, default=Category.OTHER)
    custom_category = models.CharField(max_length=60, blank=True, default='')
    title = models.CharField(max_length=120)
    valid_until = models.DateField(null=True, blank=True)
    # Erinnerung vor dem Ablaufdatum (Tage vorher) – vorbereitet, noch ohne Versand (TRAVEL_DOCUMENT_MANAGEMENT.md § 6)
    remind_days_before = models.PositiveSmallIntegerField(null=True, blank=True)
    issuing_country = models.CharField(max_length=60, blank=True, default='')
    note = models.CharField(max_length=500, blank=True, default='')
    visibility = models.CharField(max_length=7, choices=Visibility.choices, default=Visibility.PRIVATE)
    file = models.FileField(storage=_private_storage, upload_to=travel_document_path, max_length=200, blank=True)
    file_name = models.CharField(max_length=160, blank=True, default='')
    content_type = models.CharField(max_length=100, blank=True, default='')
    size = models.PositiveIntegerField(default=0)
    encrypted = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['valid_until', 'title', 'id']
        indexes = [models.Index(fields=['owner', 'trip'])]

    def __str__(self) -> str:
        return self.title


class ChecklistTemplate(models.Model):
    """Eigene Vorlage für Packliste oder Reisevorbereitung (Reisen V2 Stufe 4): aus einer bestehenden Liste gespeichert,
    beim Anwenden wird nur Angehaktes übernommen (wie die festen Vorschläge). Privat je Person; Einträge als kleine Liste."""

    class Kind(models.TextChoices):
        PACKING = 'PACKING', 'Packliste'
        TASKS = 'TASKS', 'Reisevorbereitung'

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='checklist_templates')
    kind = models.CharField(max_length=7, choices=Kind.choices)
    title = models.CharField(max_length=80)
    # [{"title": "Reisepass", "category": "DOKUMENTE", "quantity": 1}] – Kategorie und Menge nur bei Packlisten,
    # bei Reisevorbereitung optional {"days_before": 14} (fällig 14 Tage vor Reisebeginn). Eine Vorlage ist eine Kopiervorlage:
    # Übernehmen legt eigenständige Einträge an, spätere Änderungen an der Vorlage ändern keine Reise
    # (docs/travel/TRAVEL_CHECKLIST_TEMPLATES.md).
    items = models.JSONField(default=list)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['kind', 'title', 'id']


def trip_idea_path(instance, filename):
    import uuid

    return f'reisen/{instance.owner_id}/ideen/{uuid.uuid4().hex}'


class TripIdea(models.Model):
    """Reiseidee in „Entdecken“ (Reisen V2 Stufe 5, Spezifikation § 4.5): persönliche Wunschliste, kein Katalog.
    Ohne Datum – Reiseideen sind bewusst kein Trip (siehe Trip-Docstring). Links werden nie vom Server abgerufen (keine
    Vorschaubilder fremder Seiten); ein Foto ist immer ein eigenes (core/files.py, privat). Übernahme in eine Reise legt
    nur nach Bestätigung etwas an; `trip` merkt sich, wohin die Idee übernommen wurde."""

    class Kind(models.TextChoices):
        DESTINATION = 'DESTINATION', 'Reiseziel'
        SIGHT = 'SIGHT', 'Sehenswürdigkeit'
        STAY = 'STAY', 'Unterkunft'
        LINK = 'LINK', 'Webseite'
        NOTE = 'NOTE', 'Notiz'

    class Category(models.TextChoices):
        NATURE = 'NATURE', 'Natur'
        CITY = 'CITY', 'Städte'
        CULTURE = 'CULTURE', 'Kultur'
        RELAX = 'RELAX', 'Erholung'
        FOOD = 'FOOD', 'Kulinarik'  # seit 05.12.2026 (docs/travel/TRAVEL_DISCOVERY_SYSTEM.md)
        ADVENTURE = 'ADVENTURE', 'Abenteuer'
        OTHER = 'OTHER', 'Sonstiges'

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='trip_ideas')
    kind = models.CharField(max_length=11, choices=Kind.choices, default=Kind.DESTINATION)
    title = models.CharField(max_length=120)
    place = models.CharField(max_length=160, blank=True, default='')
    country = models.CharField(max_length=60, blank=True, default='')
    category = models.CharField(max_length=10, choices=Category.choices, default=Category.OTHER)
    custom_category = models.CharField(max_length=40, blank=True, default='')
    url = models.URLField(max_length=500, blank=True, default='')
    note = models.TextField(max_length=2000, blank=True, default='')
    season = models.CharField(max_length=60, blank=True, default='')  # „Mai bis Juni“, „Winter“
    image = models.FileField(storage=_private_storage, upload_to=trip_idea_path, max_length=200, blank=True)
    image_type = models.CharField(max_length=40, blank=True, default='')
    image_size = models.PositiveIntegerField(default=0)
    trip = models.ForeignKey(Trip, on_delete=models.SET_NULL, null=True, blank=True, related_name='ideas')
    # E9 (03.12.2026, D36): im eigenen (aktiven) Haushalt zeigen – nur lesen, ändern bleibt beim Ersteller. Aus, bis man
    # es je Idee einschaltet; das Foto teilt nur `share_image` mit. Die Zuordnung zu Reise/Entwurf bleibt privat.
    shared_household = models.BooleanField(default=False)
    share_image = models.BooleanField(default=False)
    # Persönliche Ordnung (05.12.2026): Favorit und freie Tags (höchstens 8, je bis 30 Zeichen – idea_views.clean_tags)
    favorite = models.BooleanField(default=False)
    tags = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['owner', 'category']), models.Index(fields=['owner', 'shared_household']),
                   models.Index(fields=['owner', 'favorite'])]

    def __str__(self) -> str:
        return self.title
