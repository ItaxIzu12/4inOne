from decimal import Decimal

from django.db.models import Sum
from django.utils import timezone
from rest_framework import serializers

from core.currencies import CURRENCY_CHOICES, DEFAULT_HOME_CURRENCY
from core.fx import convert
from core.models import Contact, home_currency_for

from .expense_fx import _Rates, resnapshot_trip_currency, snapshot_expense, today as fx_today
from . import airports, boarding, crypto, lifecycle, timezones
from .models import PackingItem, Trip, TripBooking, TripBudgetCategory, TripEvent, TripExpense, TripParticipant, TripSettlement, TripTask

# Meine Reisen: weitere Reiseorte je Reise (Rundreise), je Ort so lang wie das Ziel
MAX_PLACES = 12
MAX_PLACE_LENGTH = 160


def _display_name(user) -> str:
    # Dieselbe, bereits etablierte Regel wie core/contact_views.py — kein voller Name/E-Mail an andere
    # Teilnehmer, nur ein Anzeigename (AGENTS.md: private Profilinformationen nicht automatisch teilen).
    return user.first_name or user.email.split('@')[0]


class TripParticipantSerializer(serializers.ModelSerializer):
    """Erzeugen geschieht ausschließlich über einen eigenen Kontakt (core.Contact), nie über eine frei eingegebene
    E-Mail-Adresse — ein Endpunkt, der beliebige E-Mails gegen bestehende Konten prüft, wäre eine
    User-Enumeration-Lücke. contact_id ist deshalb write-only und auf die eigenen Kontakte eingeschränkt."""

    contact_id = serializers.PrimaryKeyRelatedField(queryset=Contact.objects.none(), write_only=True, required=False)
    display_name = serializers.SerializerMethodField()
    is_self = serializers.SerializerMethodField()

    class Meta:
        model = TripParticipant
        fields = ['id', 'trip', 'user', 'display_name', 'is_self', 'role', 'added_at', 'updated_at', 'contact_id']
        read_only_fields = ['id', 'user', 'added_at', 'updated_at']

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get('request')
        if request is not None:
            self.fields['contact_id'].queryset = Contact.objects.filter(owner=request.user)

    def get_display_name(self, obj) -> str:
        return _display_name(obj.user)

    def get_is_self(self, obj) -> bool:
        # Fürs Frontend: nur so lässt sich "Reise verlassen" (Selbstentfernung, immer erlaubt) von "jemand
        # anderen entfernen" (nur Ersteller/OWNER) unterscheiden, ohne dass das Frontend eine Nutzer-ID kennen
        # müsste (AuthService liefert bewusst nur Name/E-Mail, siehe core/auth_views.py::_user_payload).
        request = self.context.get('request')
        return request is not None and obj.user_id == request.user.id

    def validate(self, attrs):
        if self.instance is None:
            contact = attrs.pop('contact_id', None)
            if contact is None:
                raise serializers.ValidationError({'contact_id': 'Bitte wähle eine Person aus deinen Kontakten.'})
            attrs['user'] = contact.other
            trip = attrs.get('trip')
            if trip is not None and TripParticipant.objects.filter(trip=trip, user=attrs['user']).exists():
                raise serializers.ValidationError({'contact_id': 'Diese Person ist bereits Teilnehmer dieser Reise.'})
        return attrs

    def validate_trip(self, trip):
        """Nur der Ersteller oder ein Teilnehmer mit Rolle OWNER darf neue Teilnehmer hinzufügen — für
        Rollenänderung/Entfernen bestehender Zeilen prüft TripParticipantManagePermission zusätzlich pro Objekt,
        weil ein PATCH ohne erneutes `trip`-Feld hier sonst gar nicht validiert würde.

        Beim Ändern bleibt die Reise immer die gespeicherte: Teilnehmer kommen nur per angenommener Einladung in
        eine Reise, nie durch Umhängen einer bestehenden Zeile."""
        if self.instance is not None:
            return self.instance.trip
        request = self.context.get('request')
        if request is None:
            return trip
        if trip.owner_id == request.user.id:
            return trip
        if TripParticipant.objects.filter(trip=trip, user=request.user, role=TripParticipant.Role.OWNER).exists():
            return trip
        raise serializers.ValidationError('Du darfst keine Teilnehmer für diese Reise verwalten.')


class TripSerializer(serializers.ModelSerializer):
    # Kennzahlen für Meine Reisen und die Übersicht. Die Liste liefert sie per Annotation in einer Abfrage
    # (siehe annotate_trip_counts() in views.py); ohne Annotation (z. B. direkt nach dem Anlegen) wird gezählt.
    packing_total = serializers.SerializerMethodField()
    packing_packed = serializers.SerializerMethodField()
    tasks_open = serializers.SerializerMethodField()
    tasks_total = serializers.SerializerMethodField()
    # Übersicht (05.12.2026): früheste Fälligkeit offener Aufgaben, null ohne Termin
    tasks_next_due = serializers.SerializerMethodField()
    events_count = serializers.SerializerMethodField()
    budget_spent = serializers.SerializerMethodField()
    participants = serializers.SerializerMethodField()
    my_role = serializers.SerializerMethodField()
    # Lebenszyklus (reisen/lifecycle.py): abgeleiteter Zustand, ob er auf einer Entscheidung beruht, und welche
    # Status die Person jetzt wählen kann
    lifecycle = serializers.SerializerMethodField()
    lifecycle_manual = serializers.SerializerMethodField()
    allowed_statuses = serializers.SerializerMethodField()
    # Seit E5 sind die Spalten für Entwürfe leer erlaubt – eine Reise braucht ihren Zeitraum aber weiterhin
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    # Meine Reisen (04.12.2026): weitere Orte, Archiv, Titelbild (Datei nur über /trips/<id>/cover/)
    places = serializers.ListField(
        child=serializers.CharField(max_length=MAX_PLACE_LENGTH, allow_blank=True), required=False, allow_empty=True,
        max_length=MAX_PLACES,
    )
    archived = serializers.SerializerMethodField()
    has_cover = serializers.SerializerMethodField()

    class Meta:
        model = Trip
        fields = [
            'id', 'title', 'destination', 'departure', 'start_date', 'end_date', 'notes', 'status',
            'travel_type', 'transport_type', 'baggage', 'climate', 'budget_amount', 'currency',
            'accommodation', 'accommodation_area', 'transport_note', 'free_cancellation_until', 'timezone',
            'created_at', 'updated_at',
            'packing_total', 'packing_packed', 'tasks_open', 'tasks_total', 'tasks_next_due', 'events_count', 'budget_spent',
            'participants', 'my_role', 'lifecycle', 'lifecycle_manual', 'allowed_statuses',
            'places', 'archived', 'archived_at', 'has_cover',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at', 'archived_at']

    def get_archived(self, obj) -> bool:
        return obj.archived_at is not None

    def get_has_cover(self, obj) -> bool:
        return bool(obj.cover)

    def validate_places(self, value):
        """Weitere Reiseorte: getrimmt, ohne Leere und Doppelte (Groß/Klein egal), Reihenfolge wie eingegeben."""
        seen, out = set(), []
        for raw in value:
            place = ' '.join(str(raw).split())
            if place and place.casefold() not in seen:
                seen.add(place.casefold())
                out.append(place)
        return out

    def get_lifecycle(self, obj):
        return str(lifecycle.lifecycle_of(obj))

    def get_lifecycle_manual(self, obj):
        return lifecycle.is_manual(obj.status)

    def get_allowed_statuses(self, obj):
        return lifecycle.allowed_statuses(obj)

    def validate(self, attrs):
        start = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        end = attrs.get('end_date', getattr(self.instance, 'end_date', None))
        if self.instance is None and start and start < timezone.localdate():
            raise serializers.ValidationError({'start_date': 'Der erste Reisetag darf nicht vor heute liegen.'})
        if start and end and end < start:
            raise serializers.ValidationError({'end_date': 'Das Ende darf nicht vor dem Beginn liegen.'})
        # Statuswechsel und Zeitraum gemeinsam prüfen (reisen/lifecycle.py) – auch ein neuer Zeitraum darf keinen
        # Widerspruch erzeugen (z. B. abgeschlossene Reise in die Zukunft verschoben)
        old_status = getattr(self.instance, 'status', None)
        new_status = attrs.get('status', old_status or Trip.Status.PLANNED)
        if start and end:
            zone = attrs.get('timezone', getattr(self.instance, 'timezone', ''))
            error = lifecycle.transition_error(old_status, new_status, start, end, lifecycle.trip_days(zone))
            if error:
                raise serializers.ValidationError({'status': error})
        # Kostenlos stornieren geht nur bis zur Anreise – eine spätere Frist wäre ein Tippfehler
        cancel = attrs.get('free_cancellation_until', getattr(self.instance, 'free_cancellation_until', None))
        # Eine neue Frist vor heute hilft niemandem (keine Erinnerung mehr) – eine gespeicherte, inzwischen abgelaufene
        # bleibt beim Bearbeiten stehen, solange man sie nicht ändert
        changed = 'free_cancellation_until' in attrs and attrs['free_cancellation_until'] != getattr(self.instance, 'free_cancellation_until', None)
        if cancel and changed and cancel < timezone.localdate():
            raise serializers.ValidationError({'free_cancellation_until': 'Die Frist darf nicht vor heute liegen.'})
        if cancel and start and cancel > start:
            raise serializers.ValidationError(
                {'free_cancellation_until': 'Die Frist muss vor oder am ersten Reisetag liegen.'}
            )
        # Reisen V1: eine Reise braucht ein Ziel. Ältere Reisen ohne Ziel bleiben bearbeitbar, solange das Ziel
        # nicht ausdrücklich geleert wird.
        destination = attrs.get('destination')
        if (self.instance is None or 'destination' in attrs) and not (destination or '').strip():
            raise serializers.ValidationError({'destination': 'Bitte gib ein Reiseziel an.'})
        return attrs

    def create(self, validated_data):
        # Ohne Angabe: die Heimatwährung dessen, der die Reise anlegt — keine fest eingebaute Währung.
        request = self.context.get('request')
        if 'currency' not in validated_data and request is not None:
            validated_data['currency'] = home_currency_for(request.user)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        old_currency = instance.currency
        trip = super().update(instance, validated_data)
        if trip.currency != old_currency:
            resnapshot_trip_currency(trip)
        return trip

    baggage = serializers.ListField(
        child=serializers.ChoiceField(choices=Trip.BaggageType.choices), required=False, allow_empty=True, max_length=3,
    )

    def validate_baggage(self, value):
        order = [choice for choice, _ in Trip.BaggageType.choices]
        return [choice for choice in order if choice in set(value)]

    def validate_timezone(self, value):
        if value and not timezones.is_valid(value):
            raise serializers.ValidationError('Unbekannte Zeitzone.')
        return value

    def validate_budget_amount(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError('Das Budget darf nicht negativ sein.')
        return value

    @staticmethod
    def _count(obj, name, fallback):
        value = getattr(obj, name, None)
        return fallback() if value is None else value

    def get_packing_total(self, obj):
        return self._count(obj, 'n_packing', lambda: obj.packingitems.count())

    def get_packing_packed(self, obj):
        return self._count(obj, 'n_packed', lambda: obj.packingitems.filter(is_packed=True).count())

    def get_tasks_open(self, obj):
        return self._count(obj, 'n_tasks_open', lambda: obj.triptasks.filter(status=TripTask.Status.OPEN).count())

    def get_tasks_total(self, obj):
        return self._count(obj, 'n_tasks', lambda: obj.triptasks.count())

    def get_tasks_next_due(self, obj):
        if hasattr(obj, 'next_task_due'):
            value = obj.next_task_due
        else:
            row = obj.triptasks.filter(status=TripTask.Status.OPEN, due_date__isnull=False).order_by('due_date').values_list('due_date', flat=True).first()
            value = row
        return value.isoformat() if value else None

    def get_events_count(self, obj):
        return self._count(obj, 'n_events', lambda: obj.tripevents.count())

    def get_budget_spent(self, obj):
        total = self._count(obj, 'sum_spent', lambda: obj.tripexpenses.aggregate(total=Sum(TripExpense.signed_trip_amount()))['total'])
        return str((total or Decimal('0')).quantize(Decimal('0.01')))

    def get_participants(self, obj):
        return TripParticipantSerializer(obj.participants.all(), many=True, context=self.context).data

    def get_my_role(self, obj):
        request = self.context.get('request')
        if request is None:
            return None
        if obj.owner_id == request.user.id:
            return 'OWNER'
        participant = next((p for p in obj.participants.all() if p.user_id == request.user.id), None)
        return participant.role if participant else None


class TripScopedSerializer(serializers.ModelSerializer):
    """Gemeinsame Validierung für alles, was an eine Reise hängt: die Reise muss existieren und für den
    anfragenden Nutzer SCHREIBBAR sein — Ersteller oder Teilnehmer mit Rolle OWNER/EDITOR. Eine reine
    VIEWER-Mitgliedschaft darf lesen (siehe get_queryset() in views.py), aber nichts anhängen."""

    def validate_trip(self, trip):
        # Ein bestehender Eintrag wandert nie in eine andere Reise: Er bliebe sonst mit Zuständigen/Inhalten einer
        # Reise in einer anderen sichtbar oder verschwände aus der Reise der Besitzerin. Ein mitgesendetes `trip`
        # beim Ändern zählt nicht — es gilt immer die gespeicherte Reise (Schreibrecht darauf prüft die View).
        if self.instance is not None:
            return self.instance.trip
        request = self.context.get('request')
        if request is None:
            return trip
        if trip.owner_id == request.user.id:
            return trip
        participant = TripParticipant.objects.filter(trip=trip, user=request.user).first()
        if participant is not None and participant.role in (TripParticipant.Role.OWNER, TripParticipant.Role.EDITOR):
            return trip
        raise serializers.ValidationError('Du darfst dieser Reise nichts hinzufügen.')


class PackingItemSerializer(TripScopedSerializer):
    class Meta:
        model = PackingItem
        fields = ['id', 'trip', 'title', 'is_packed', 'quantity', 'category', 'note', 'to_buy', 'packed_at', 'created_at', 'updated_at']
        read_only_fields = ['id', 'packed_at', 'created_at', 'updated_at']

    def _stamp(self, validated_data, before: bool):
        # „Erledigt am“ folgt allein dem Häkchen: abhaken setzt den Zeitpunkt, zurücknehmen löscht ihn.
        if 'is_packed' in validated_data and validated_data['is_packed'] != before:
            validated_data['packed_at'] = timezone.now() if validated_data['is_packed'] else None

    def create(self, validated_data):
        self._stamp(validated_data, False)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        self._stamp(validated_data, instance.is_packed)
        return super().update(instance, validated_data)


class TripTaskSerializer(TripScopedSerializer):
    assignee_name = serializers.SerializerMethodField()

    class Meta:
        model = TripTask
        fields = ['id', 'trip', 'title', 'due_date', 'due_time', 'status', 'note', 'assignee', 'assignee_name', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']
        # Zuständig sein kann nur, wer die Reise sieht — die Prüfung gegen genau diese Reise folgt in validate().
        # Unbekannte ID und fremde Person bekommen dieselbe Meldung, damit sich keine Konten erraten lassen.
        extra_kwargs = {'assignee': {'error_messages': {'does_not_exist': 'Diese Person reist nicht mit.'}}}

    def get_assignee_name(self, obj):
        return _display_name(obj.assignee) if obj.assignee_id else ''

    def validate(self, attrs):
        due_date = attrs.get('due_date', getattr(self.instance, 'due_date', None))
        if attrs.get('due_time') and not due_date:
            raise serializers.ValidationError({'due_time': 'Eine Uhrzeit braucht ein Datum.'})
        if 'due_date' in attrs and attrs['due_date'] is None:
            attrs['due_time'] = None
        assignee = attrs.get('assignee')
        if assignee is not None:
            trip = attrs.get('trip') or getattr(self.instance, 'trip', None)
            if trip is None or not (
                trip.owner_id == assignee.id or TripParticipant.objects.filter(trip=trip, user=assignee).exists()
            ):
                # Gleiche Meldung wie für eine unbekannte ID: verrät nicht, ob es das Konto gibt.
                raise serializers.ValidationError({'assignee': 'Diese Person reist nicht mit.'})
        return attrs


class TripEventSerializer(TripScopedSerializer):
    """Programmpunkt. Zwei Wege, die Zeit zu senden: wie bisher `starts_at`/`ends_at` als Zeitpunkt, oder (Reisen V2
    Stufe 2) als Ortszeit `starts_local`/`ends_local` („YYYY-MM-DDTHH:MM“) mit `timezone` – dann rechnet das Backend
    den Zeitpunkt. Lesend kommen `starts_local`/`ends_local` in der Zone des Eintrags (leer ohne Zone)."""

    starts_local = serializers.DateTimeField(write_only=True, required=False, format=None, input_formats=['%Y-%m-%dT%H:%M'], default_timezone=None)
    ends_local = serializers.DateTimeField(write_only=True, required=False, allow_null=True, input_formats=['%Y-%m-%dT%H:%M'], default_timezone=None)
    local = serializers.SerializerMethodField()
    # Herkunft aus Entdecken (05.12.2026): nur ja/nein – die Idee selbst bleibt privat
    from_idea = serializers.SerializerMethodField()

    class Meta:
        model = TripEvent
        fields = ['id', 'trip', 'title', 'kind', 'starts_at', 'ends_at', 'location', 'note', 'timezone', 'starts_local',
                  'ends_local', 'local', 'untimed', 'position', 'address', 'reservation', 'cost_amount', 'cost_currency',
                  'from_idea', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']
        extra_kwargs = {'starts_at': {'required': False}}

    def get_from_idea(self, obj) -> bool:
        return obj.source_idea_id is not None

    def get_local(self, obj) -> dict | None:
        if not obj.timezone:
            return None
        start = timezones.local_parts(obj.starts_at, obj.timezone)
        end = timezones.local_parts(obj.ends_at, obj.timezone)
        return {'start_date': start[0], 'start_time': None if obj.untimed else start[1], 'end_date': end[0] if end else None,
                'end_time': end[1] if end else None}

    def validate_cost_amount(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError('Der Betrag darf nicht negativ sein.')
        return value

    def validate_timezone(self, value):
        if value and not timezones.is_valid(value):
            raise serializers.ValidationError('Unbekannte Zeitzone.')
        return value

    def validate(self, attrs):
        starts_local = attrs.pop('starts_local', None)
        ends_local = attrs.pop('ends_local', serializers.empty)
        if starts_local is not None or ends_local is not serializers.empty:
            name = attrs.get('timezone', getattr(self.instance, 'timezone', ''))
            if not name:
                raise serializers.ValidationError({'timezone': 'Für eine Ortszeit braucht es eine Zeitzone.'})
            if starts_local is not None:
                attrs['starts_at'] = timezones.to_instant(starts_local.date(), starts_local.time(), name)
            if ends_local is not serializers.empty:
                attrs['ends_at'] = timezones.to_instant(ends_local.date(), ends_local.time(), name) if ends_local else None
        if self.instance is None and 'starts_at' not in attrs:
            raise serializers.ValidationError({'starts_at': 'Bitte gib den Beginn an.'})
        current = lambda field: attrs.get(field, getattr(self.instance, field, None))  # noqa: E731
        if current('cost_amount') is not None and not current('cost_currency'):
            raise serializers.ValidationError({'cost_currency': 'Bitte gib die Währung an.'})
        if current('untimed'):
            # Ohne Uhrzeit zählt nur der Tag: 12:00 Ortszeit (oder UTC ohne Zone), nie ein Ende
            name = current('timezone') or ''
            day = timezones.local_parts(current('starts_at'), name)[0]
            from datetime import date as _date, time as _time

            attrs['starts_at'] = timezones.to_instant(_date.fromisoformat(day), _time(12, 0), name)
            attrs['ends_at'] = None
        start = attrs.get('starts_at', getattr(self.instance, 'starts_at', None))
        end = attrs.get('ends_at', getattr(self.instance, 'ends_at', None))
        if end and start and end < start:
            raise serializers.ValidationError({'ends_at': 'Das Ende darf nicht vor dem Beginn liegen.'})
        return attrs


BOOKING_REQUIRED = {
    # Pflichtangaben je Art (docs/reisen/REISEN_PRODUCT_SPECIFICATION.md § 4.3)
    TripBooking.Kind.STAY: ('title', 'end_date'),
    TripBooking.Kind.FLIGHT: ('from_place', 'to_place', 'start_time'),
    TripBooking.Kind.TRAIN: ('from_place', 'to_place', 'start_time'),
    TripBooking.Kind.CAR_RENTAL: ('from_place', 'start_time', 'end_date', 'end_time'),
    TripBooking.Kind.BUS: ('from_place', 'to_place', 'start_time'),
    TripBooking.Kind.FERRY: ('from_place', 'to_place', 'start_time'),
    TripBooking.Kind.TRANSFER: ('from_place', 'to_place', 'start_time'),
    TripBooking.Kind.ACTIVITY: ('title',),
    TripBooking.Kind.OTHER: ('title',),
}
BOOKING_FIELD_LABELS = {
    'title': 'Bitte gib einen Namen an.', 'end_date': 'Bitte gib das Ende an.', 'from_place': 'Bitte gib an, wo es losgeht.',
    'to_place': 'Bitte gib das Ziel an.', 'start_time': 'Bitte gib die Uhrzeit an.', 'end_time': 'Bitte gib die Uhrzeit an.',
}
MAX_REFERENCE = 40


class TripBookingSerializer(TripScopedSerializer):
    """Buchung (Reisen V2 Stufe 2). Die Buchungsnummer kommt als `reference` (nur schreiben) und wird verschlüsselt;
    gelesen wird nur `reference_hint` („K7••••“). Die ganze Nummer gibt `bookings/<id>/reference/` – nur der Person,
    die sie eingetragen hat. Zeitpunkte (`starts_at`/`ends_at`) rechnet das Backend aus Ortszeit und Zone."""

    reference = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=MAX_REFERENCE)
    has_reference = serializers.SerializerMethodField()
    # Check-in-Fristen als Ortszeit des Abflugs („YYYY-MM-DDTHH:MM“), Zeitpunkt rechnet das Backend (Stufe 3)
    checkin_opens_local = serializers.CharField(required=False, allow_blank=True, allow_null=True, max_length=16)
    checkin_closes_local = serializers.CharField(required=False, allow_blank=True, allow_null=True, max_length=16)
    trip_title = serializers.CharField(source='trip.title', read_only=True)
    mine = serializers.SerializerMethodField()
    from_idea = serializers.SerializerMethodField()  # Herkunft aus Entdecken, siehe TripEventSerializer
    # Flight Management (05.12.2026): „Eingecheckt“ als Schalter; den Zeitpunkt setzt das Backend
    checked_in = serializers.BooleanField(write_only=True, required=False)
    duration_minutes = serializers.SerializerMethodField()

    class Meta:
        model = TripBooking
        fields = [
            'id', 'trip', 'kind', 'title', 'status', 'provider', 'start_date', 'start_time', 'start_tz', 'end_date',
            'end_time', 'end_tz', 'starts_at', 'ends_at', 'from_place', 'to_place', 'address', 'reference',
            'reference_hint', 'has_reference', 'free_cancellation_until', 'cost_amount', 'cost_currency', 'cancellation_fee', 'note',
            'visibility', 'mine', 'created_at', 'updated_at', 'airline', 'flight_number', 'terminal', 'gate', 'cabin', 'seat',
            'checkin_opens_at', 'checkin_closes_at', 'checkin_opens_local', 'checkin_closes_local', 'trip_title',
            'stay_type', 'contact_phone', 'contact_email', 'from_idea',
            'flight_leg', 'baggage', 'checkin_source', 'checked_in', 'checked_in_at', 'start_fold', 'end_fold', 'duration_minutes',
        ]
        read_only_fields = [
            'id', 'starts_at', 'ends_at', 'reference_hint', 'created_at', 'updated_at', 'checkin_opens_at', 'checkin_closes_at',
            'checked_in_at',
        ]

    def get_duration_minutes(self, obj) -> int | None:
        # Dauer aus den beiden Zeitpunkten (Zonen und Sommerzeit stecken schon darin) – nur mit beiden Uhrzeiten
        if not (obj.start_time and obj.end_time and obj.ends_at and obj.starts_at):
            return None
        return int((obj.ends_at - obj.starts_at).total_seconds() // 60)

    def get_from_idea(self, obj) -> bool:
        return obj.source_idea_id is not None

    def to_representation(self, obj):
        data = super().to_representation(obj)
        zone = obj.start_tz or getattr(obj.trip, 'timezone', '')
        for field in ('checkin_opens', 'checkin_closes'):
            parts = timezones.local_parts(getattr(obj, f'{field}_at'), zone)
            data[f'{field}_local'] = f'{parts[0]}T{parts[1]}' if parts else None
        return data

    @staticmethod
    def _local(value: str | None, zone: str, field: str):
        from datetime import datetime as _dt

        if not value:
            return None
        try:
            local = _dt.strptime(value, '%Y-%m-%dT%H:%M')
        except ValueError:
            raise serializers.ValidationError({field: 'Bitte Datum und Uhrzeit angeben.'})
        if timezones.classify(local.date(), local.time(), zone) == 'gap':
            raise serializers.ValidationError({field: 'Diese Uhrzeit gibt es wegen der Zeitumstellung nicht. Bitte prüfe sie.'})
        return timezones.to_instant(local.date(), local.time(), zone)

    def _fold(self, prefix: str, day, clock, zone: str) -> bool:
        """Zeitumstellung (docs/travel/TRAVEL_FLIGHT_TIMEZONE_RULES.md § 3): eine Ortszeit, die es nicht gibt, wird
        abgelehnt; eine doppelte braucht die ausdrückliche Wahl (`<prefix>_fold`) – nichts wird still geraten."""
        kind = timezones.classify(day, clock, zone)
        field = f'{prefix}_time'
        when = f'am {day.strftime("%d.%m.%Y")} um {clock.strftime("%H:%M")} ({zone or "Zone der Reise"})' if clock else ''
        if kind == 'gap':
            raise serializers.ValidationError({field: f'Diese Ortszeit gibt es nicht: {when} wird die Uhr vorgestellt. Bitte prüfe die Uhrzeit.'})
        if kind == 'ok':
            return False
        if f'{prefix}_fold' in getattr(self, 'initial_data', {}):
            return bool(self.validated_fold.get(prefix))
        inst = self.instance
        if inst is not None and (getattr(inst, f'{prefix}_date'), getattr(inst, f'{prefix}_time'), getattr(inst, f'{prefix}_tz')) == (day, clock, zone):
            return getattr(inst, f'{prefix}_fold')
        first = timezones.offset_label(timezones.to_instant(day, clock, zone, 0))
        second = timezones.offset_label(timezones.to_instant(day, clock, zone, 1))
        raise serializers.ValidationError({
            field: f'Diese Ortszeit gibt es zweimal: {when} wird die Uhr zurückgestellt. Bitte wähle, ob {first} oder {second} gemeint ist.',
            f'{prefix}_fold': 'required',
        })

    def get_has_reference(self, obj) -> bool:
        return bool(obj.reference_ciphertext)

    def get_mine(self, obj) -> bool:
        request = self.context.get('request')
        return bool(request and obj.created_by_id == request.user.id)

    def validate_start_tz(self, value):
        if value and not timezones.is_valid(value):
            raise serializers.ValidationError('Unbekannte Zeitzone.')
        return value

    validate_end_tz = validate_start_tz

    def validate_cost_amount(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError('Der Betrag darf nicht negativ sein.')
        return value

    def validate(self, attrs):
        current = lambda field: attrs.get(field, getattr(self.instance, field, None))  # noqa: E731
        kind = current('kind')
        errors = {}
        for field in BOOKING_REQUIRED.get(kind, ()):
            value = current(field)
            if value in (None, ''):
                errors[field] = BOOKING_FIELD_LABELS[field]
        start_date, end_date = current('start_date'), current('end_date')
        if start_date and end_date and end_date < start_date:
            # Über die Datumsgrenze kommt ein Flug am Kalendertag davor an (Tokio 00:05 → Los Angeles am Vortag). Ob das
            # stimmt, zeigen erst die Zeitpunkte unten – dafür braucht es beide Uhrzeiten.
            if kind != TripBooking.Kind.FLIGHT:
                errors['end_date'] = 'Das Ende darf nicht vor dem Beginn liegen.'
            elif not (current('start_time') and current('end_time')):
                errors['end_date'] = 'Ankunft vor dem Abflugtag geht nur über die Datumsgrenze – bitte beide Uhrzeiten angeben.'
        if current('cost_amount') is not None and not current('cost_currency'):
            errors['cost_currency'] = 'Bitte gib die Währung an.'
        fee = current('cancellation_fee')
        if fee is not None and fee <= 0:
            errors['cancellation_fee'] = 'Stornokosten müssen größer als 0 sein – sonst leer lassen.'
        elif fee is not None and not current('cost_currency'):
            # Stornokosten ohne Kostenangabe: in der Reisewährung (TRAVEL_BUDGET_SYSTEM.md § 4)
            trip_for_fee = current('trip')
            if trip_for_fee is not None:
                attrs['cost_currency'] = trip_for_fee.currency
        if errors:
            raise serializers.ValidationError(errors)
        if kind != TripBooking.Kind.STAY:
            attrs['stay_type'] = ''  # die Art gibt es nur bei Unterkünften
        trip = current('trip')
        if kind == TripBooking.Kind.FLIGHT:
            # Flughafen bekannt und keine Zone gewählt: Zone aus der Flughafenliste (Vorschlag; die Oberfläche zeigt sie)
            if not current('start_tz') and (found := airports.lookup(current('from_place'))):
                attrs['start_tz'] = found['tz']
            if not current('end_tz') and (found := airports.lookup(current('to_place'))):
                attrs['end_tz'] = found['tz']
            for field in ('from_place', 'to_place'):
                if field in attrs and len(attrs[field].strip()) == 3:
                    attrs[field] = attrs[field].strip().upper()
        start_tz = current('start_tz') or (trip.timezone if trip else '')
        end_tz = current('end_tz') or start_tz
        attrs['start_tz'], attrs['end_tz'] = start_tz, end_tz if end_date else ''
        self.validated_fold = {'start': attrs.pop('start_fold', False), 'end': attrs.pop('end_fold', False)}
        attrs['start_fold'] = self._fold('start', start_date, current('start_time'), start_tz)
        attrs['starts_at'] = timezones.to_instant(start_date, current('start_time'), start_tz, attrs['start_fold'])
        if end_date:
            attrs['end_fold'] = self._fold('end', end_date, current('end_time'), end_tz)
            starts, ends = attrs['starts_at'], timezones.to_instant(end_date, current('end_time'), end_tz, attrs['end_fold'])
            if ends < starts and current('end_time') and current('start_time'):
                label = 'Die Ankunft liegt vor dem Abflug' if kind == TripBooking.Kind.FLIGHT else 'Das Ende liegt vor dem Beginn'
                raise serializers.ValidationError({'end_time': f'{label} – bitte Datum, Uhrzeit und Zeitzone prüfen.'})
            attrs['ends_at'] = ends
        else:
            attrs['ends_at'], attrs['end_fold'] = None, False
        for field in ('checkin_opens', 'checkin_closes'):
            if f'{field}_local' in attrs:
                attrs[f'{field}_at'] = self._local(attrs.pop(f'{field}_local'), start_tz, f'{field}_local')
        opens, closes = current('checkin_opens_at'), current('checkin_closes_at')
        if opens and closes and closes < opens:
            raise serializers.ValidationError({'checkin_closes_local': 'Der Check-in schließt nicht, bevor er öffnet.'})
        if kind == TripBooking.Kind.FLIGHT:
            if closes and closes > attrs['starts_at']:
                raise serializers.ValidationError({'checkin_closes_local': 'Der Check-in schließt spätestens beim Abflug.'})
            # Herkunft der Frist: ohne Frist leer, mit Frist ohne Angabe „eigene Erinnerung“ (nie „laut Airline“ geraten)
            attrs['checkin_source'] = (current('checkin_source') or TripBooking.CheckinSource.OWN) if (opens or closes) else ''
            if 'checked_in' in attrs:
                done = attrs.pop('checked_in')
                attrs['checked_in_at'] = (getattr(self.instance, 'checked_in_at', None) or timezone.now()) if done else None
        else:
            attrs.pop('checked_in', None)
            attrs.update(flight_leg='', baggage='', checkin_source='', checked_in_at=None)
        request = self.context.get('request')
        others = self.instance is not None and request is not None and self.instance.created_by_id != request.user.id
        if others and ('reference' in attrs or ('visibility' in attrs and attrs['visibility'] != self.instance.visibility)):
            raise serializers.ValidationError({'reference': 'Buchungsnummer und Sichtbarkeit ändert nur, wer die Buchung eingetragen hat.'})
        if 'reference' in attrs:
            raw = attrs.pop('reference').strip()
            attrs['reference_ciphertext'] = crypto.BOARDING.encrypt_text(raw) if raw else ''
            attrs['reference_hint'] = boarding.masked_pnr(raw) if raw else ''
        return attrs


def _travels_with(trip, user) -> bool:
    """Ersteller:in oder Teilnehmer:in dieser Reise – nur sie können zahlen oder mittragen."""
    return trip.owner_id == user.id or TripParticipant.objects.filter(trip=trip, user=user).exists()


def _de(value: Decimal) -> str:
    """Betrag in Meldungen deutsch geschrieben: 1.180,50."""
    return f'{value.quantize(Decimal("0.01")):,.2f}'.replace(',', ' ').replace('.', ',').replace(' ', '.')


class TripExpenseSerializer(TripScopedSerializer):
    """Originalbetrag + Originalwährung kommen vom Nutzer (Standard: Reisewährung); die Umrechnungen rechnet nur das
    Backend (expense_fx.py) — vom Client gesendete Werte dafür werden ignoriert (read-only).
    Wer schuldet wem (15.11.2026): `paid_by` (wer bezahlt hat) und `shared_with` (für wen; leer = alle Mitreisenden).

    Budget & Finanzen (07.12.2026, docs/travel/TRAVEL_BUDGET_SYSTEM.md, TRAVEL_CURRENCY_RULES.md):
    - `kind` Ausgabe oder Erstattung; eine Erstattung kann sich auf eine Ausgabe beziehen (`refund_of`, dann deren
      Währung und Kategorie, zusammen höchstens so viel wie bezahlt); `paid_by` heißt bei ihr „erhalten von“.
    - `manual_rate` (nur schreibend): eigener Kurs „1 Ausgabenwährung = x Reisewährung“; `null` nimmt ihn zurück.
      Lesbar sind Quelle und Datum des Kurses (`trip_rate_source`, `trip_rate_date`)."""

    currency = serializers.ChoiceField(choices=CURRENCY_CHOICES, required=False)
    paid_by_name = serializers.SerializerMethodField()
    refunded = serializers.SerializerMethodField()
    manual_rate = serializers.DecimalField(
        max_digits=20, decimal_places=10, min_value=Decimal('0.0000000001'), max_value=Decimal('1000000000'),
        required=False, allow_null=True, write_only=True,
        error_messages={'invalid': 'Bitte gib einen gültigen Kurs ein, z. B. 0,0062.', 'min_value': 'Der Kurs muss größer als 0 sein.',
                        'max_decimal_places': 'Höchstens zehn Nachkommastellen.'},
    )

    class Meta:
        model = TripExpense
        fields = [
            'id', 'trip', 'title', 'amount', 'currency', 'date', 'category', 'note', 'kind', 'refund_of', 'refunded',
            'amount_trip', 'rate_to_trip', 'trip_rate_source', 'trip_rate_date', 'manual_rate',
            'home_currency', 'amount_home', 'rate_to_home', 'rate_date',
            'paid_by', 'paid_by_name', 'shared_with', 'booking', 'event', 'created_at', 'updated_at',
        ]
        # Die Umrechnungen rechnet nur das Backend. Stand bis 05.12.2026 versehentlich hinter `return` in validate()
        # und galt deshalb nicht – ein PATCH konnte amount_trip/amount_home setzen (Test test_conversion_is_read_only).
        read_only_fields = [
            'id', 'created_at', 'updated_at', 'amount_trip', 'rate_to_trip', 'trip_rate_source', 'trip_rate_date',
            'home_currency', 'amount_home', 'rate_to_home', 'rate_date',
        ]
        extra_kwargs = {
            'paid_by': {'error_messages': {'does_not_exist': 'Diese Person reist nicht mit.'}},
            'shared_with': {'required': False, 'error_messages': {'does_not_exist': 'Diese Person reist nicht mit.'}},
            # Gleiche Meldung für „gibt es nicht“ und „sieht die Person nicht“ – verrät keine fremden IDs
            'booking': {'required': False, 'error_messages': {'does_not_exist': 'Buchung nicht gefunden.'}},
            'event': {'required': False, 'error_messages': {'does_not_exist': 'Programmpunkt nicht gefunden.'}},
            'refund_of': {'required': False, 'error_messages': {'does_not_exist': 'Ausgabe nicht gefunden.'}},
        }

    def get_paid_by_name(self, obj) -> str:
        return _display_name(obj.paid_by) if obj.paid_by_id else ''

    def get_refunded(self, obj) -> str | None:
        """Summe der Erstattungen zu dieser Ausgabe in ihrer Währung; null bei Erstattungen selbst."""
        if obj.kind == TripExpense.Kind.REFUND:
            return None
        total = sum((r.amount for r in obj.refunds.all()), Decimal('0'))
        return str(total.quantize(Decimal('0.01')))

    def validate(self, attrs):
        attrs = super().validate(attrs)
        trip = attrs.get('trip') or getattr(self.instance, 'trip', None)
        if trip is None:
            return attrs
        payer = attrs.get('paid_by')
        if payer is not None and not _travels_with(trip, payer):
            raise serializers.ValidationError({'paid_by': 'Diese Person reist nicht mit.'})
        if any(not _travels_with(trip, user) for user in attrs.get('shared_with', [])):
            raise serializers.ValidationError({'shared_with': 'Diese Person reist nicht mit.'})
        self._validate_kind(attrs, trip)
        self._validate_source(attrs, trip)
        self._validate_manual_rate(attrs, trip)
        return attrs

    def _value(self, attrs, key, default=None):
        return attrs[key] if key in attrs else getattr(self.instance, key, default)

    def _validate_kind(self, attrs, trip):
        """Erstattungen (TRAVEL_BUDGET_SYSTEM.md § 3): nie aus einer Quelle, Bezug nur auf eine Ausgabe derselben Reise,
        gleiche Währung wie diese, zusammen höchstens so viel wie bezahlt. Eine Ausgabe mit Erstattungen wird nicht
        zur Erstattung und nicht kleiner als ihre Erstattungen."""
        kind = self._value(attrs, 'kind', TripExpense.Kind.EXPENSE)
        refund_of = self._value(attrs, 'refund_of')
        amount = self._value(attrs, 'amount')
        if kind == TripExpense.Kind.EXPENSE:
            if refund_of is not None:
                raise serializers.ValidationError({'refund_of': 'Nur eine Erstattung bezieht sich auf eine Ausgabe.'})
            if self.instance is not None and amount is not None:
                refunded = sum((r.amount for r in self.instance.refunds.all()), Decimal('0'))
                if amount < refunded:
                    raise serializers.ValidationError({'amount': f'Dazu gibt es schon Erstattungen über {_de(refunded)} {self.instance.currency}.'})
            return
        if self.instance is not None and self.instance.refunds.exists():
            raise serializers.ValidationError({'kind': 'Zu dieser Ausgabe gibt es Erstattungen – sie bleibt eine Ausgabe.'})
        if self._value(attrs, 'booking') is not None or self._value(attrs, 'event') is not None:
            raise serializers.ValidationError({'kind': 'Eine Erstattung stammt nicht aus einer Buchung oder einem Programmpunkt.'})
        if refund_of is None:
            return
        if refund_of.trip_id != trip.id:
            raise serializers.ValidationError({'refund_of': 'Ausgabe nicht gefunden.'})
        if refund_of.kind != TripExpense.Kind.EXPENSE or (self.instance is not None and refund_of.pk == self.instance.pk):
            raise serializers.ValidationError({'refund_of': 'Eine Erstattung bezieht sich auf eine Ausgabe.'})
        currency = attrs.get('currency') or getattr(self.instance, 'currency', None) or refund_of.currency
        if currency != refund_of.currency:
            raise serializers.ValidationError({'currency': f'Eine Erstattung hat die Währung der Ausgabe ({refund_of.currency}).'})
        attrs['currency'] = refund_of.currency
        attrs['category'] = refund_of.category
        others = refund_of.refunds.exclude(pk=getattr(self.instance, 'pk', None))
        already = sum((r.amount for r in others), Decimal('0'))
        if amount is not None and already + amount > refund_of.amount:
            free = refund_of.amount - already
            raise serializers.ValidationError(
                {'amount': f'Mehr als bezahlt: höchstens noch {_de(free)} {refund_of.currency} erstattbar.'}
            )

    def _validate_source(self, attrs, trip):
        """Herkunft (docs/travel/TRAVEL_BUDGET.md § 3): Buchung oder Programmpunkt derselben Reise, die die Person
        sieht, nicht storniert (außer mit Stornokosten), je Quelle höchstens eine Ausgabe. Nie beides zugleich."""
        booking = attrs.get('booking', getattr(self.instance, 'booking', None))
        event = attrs.get('event', getattr(self.instance, 'event', None))
        if booking is not None and event is not None:
            raise serializers.ValidationError({'booking': 'Eine Ausgabe stammt aus einer Buchung oder einem Programmpunkt, nicht aus beidem.'})
        others = TripExpense.objects.exclude(pk=getattr(self.instance, 'pk', None))
        if 'booking' in attrs and booking is not None:
            user = self.context['request'].user
            if booking.trip_id != trip.id or (booking.visibility != TripBooking.Visibility.TRIP and booking.created_by_id != user.id):
                raise serializers.ValidationError({'booking': 'Buchung nicht gefunden.'})
            if booking.status == TripBooking.Status.CANCELLED and not booking.cancellation_fee:
                raise serializers.ValidationError({'booking': 'Die Buchung ist storniert.'})
            if others.filter(booking=booking).exists():
                raise serializers.ValidationError({'booking': 'Diese Buchung ist schon als Ausgabe erfasst.'})
        if 'event' in attrs and event is not None:
            if event.trip_id != trip.id:
                raise serializers.ValidationError({'event': 'Programmpunkt nicht gefunden.'})
            if others.filter(event=event).exists():
                raise serializers.ValidationError({'event': 'Dieser Programmpunkt ist schon als Ausgabe erfasst.'})

    def _validate_manual_rate(self, attrs, trip):
        if attrs.get('manual_rate') is None:
            return
        currency = attrs.get('currency') or getattr(self.instance, 'currency', None) or trip.currency
        if currency == trip.currency:
            raise serializers.ValidationError({'manual_rate': 'In der Reisewährung braucht es keinen Kurs.'})

    def validate_amount(self, value):
        # Eine Ausgabe von 0 ist keine Ausgabe. Das Datum darf vor der Reise liegen (Flug Monate vorher gebucht).
        if value <= 0:
            raise serializers.ValidationError('Der Betrag muss größer als 0 sein.')
        return value

    def _home(self) -> str:
        request = self.context.get('request')
        if not request:
            return DEFAULT_HOME_CURRENCY
        # Einmal je Anfrage lesen – in der Liste sonst eine Abfrage je Ausgabe
        if '_viewer_home' not in self.context:
            self.context['_viewer_home'] = home_currency_for(request.user)
        return self.context['_viewer_home']

    def to_representation(self, instance):
        """Der Heimatwährungs-Wert ist persönlich: gespeichert ist er in der Währung dessen, der die Ausgabe erfasst
        hat. Mitreisende mit anderer Heimatwährung bekommen stattdessen ihren eigenen Vergleichswert (aktueller Kurs)
        — so verrät die Antwort nie die Heimatwährung einer anderen Person."""
        data = super().to_representation(instance)
        # „Nur ich“-Buchung einer anderen Person: deren ID nicht verraten (die Ausgabe selbst sehen alle Mitreisenden)
        request = self.context.get('request')
        if instance.booking_id and request and instance.booking.visibility != TripBooking.Visibility.TRIP \
                and instance.booking.created_by_id != request.user.id:
            data['booking'] = None
        viewer_home = self._home()
        if data.get('home_currency') in (None, '', viewer_home):
            return data
        rates = self.context.setdefault('_fx_rates', _Rates())
        rate = rates.rate(instance.currency, viewer_home)
        data['home_currency'] = viewer_home
        data['rate_to_home'] = str(rate.rate) if rate else None
        data['amount_home'] = str(convert(instance.amount, rate)) if rate else None
        data['rate_date'] = rate.rate_date.isoformat() if rate and rate.rate_date else None
        return data

    def create(self, validated_data):
        shared = validated_data.pop('shared_with', None)  # Mehrfachauswahl erst nach dem Speichern setzbar
        manual_rate = validated_data.pop('manual_rate', None)
        validated_data.setdefault('currency', validated_data['trip'].currency)
        original = validated_data.get('refund_of')
        if original is not None:
            # Erstattung zu einer Ausgabe: ohne Angabe erhält sie, wer bezahlt hat, und sie gilt denselben Personen
            validated_data.setdefault('paid_by', original.paid_by)
            if shared is None:
                shared = list(original.shared_with.all())
        expense = TripExpense(**validated_data)
        manual = (manual_rate, fx_today()) if manual_rate is not None else None
        snapshot_expense(expense, home_currency=self._home(), recompute=True, manual=manual)
        expense.save()
        if shared is not None:
            expense.shared_with.set(shared)
        return expense

    def update(self, instance, validated_data):
        validated_data.pop('trip', None)  # eine Ausgabe wandert nicht in eine andere Reise
        shared = validated_data.pop('shared_with', None)
        rate_sent = 'manual_rate' in validated_data
        manual_rate = validated_data.pop('manual_rate', None)
        currency_changed = 'currency' in validated_data and validated_data['currency'] != instance.currency
        changed = currency_changed or ('amount' in validated_data and validated_data['amount'] != instance.amount)
        was_manual = instance.trip_rate_source == TripExpense.RateSource.MANUAL
        for key, value in validated_data.items():
            setattr(instance, key, value)
        manual = None
        if manual_rate is not None:
            keep_day = was_manual and instance.rate_to_trip == manual_rate and not currency_changed
            manual = (manual_rate, instance.trip_rate_date if keep_day else fx_today())
        elif was_manual and not rate_sent and not currency_changed:
            manual = (instance.rate_to_trip, instance.trip_rate_date)  # nur der Betrag änderte sich: gleicher Kurs
        elif was_manual and (rate_sent or currency_changed):
            changed = True  # eigener Kurs entfernt bzw. ungültig geworden: wieder EZB
        snapshot_expense(instance, home_currency=self._home(), recompute=changed, manual=manual)
        instance.save()
        if shared is not None:
            instance.shared_with.set(shared)
        return instance


class TripBudgetCategorySerializer(TripScopedSerializer):
    class Meta:
        model = TripBudgetCategory
        fields = ['id', 'trip', 'category', 'planned_amount', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate_planned_amount(self, value):
        if value < 0:
            raise serializers.ValidationError('Der geplante Betrag darf nicht negativ sein.')
        return value


class TripSettlementSerializer(TripScopedSerializer):
    """„Als beglichen markieren“: Geld ist zwischen zwei Mitreisenden geflossen – nur ein Vermerk, Lumiknot zahlt nie."""

    from_name = serializers.SerializerMethodField()
    to_name = serializers.SerializerMethodField()

    class Meta:
        model = TripSettlement
        fields = ['id', 'trip', 'from_user', 'from_name', 'to_user', 'to_name', 'amount', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']
        extra_kwargs = {
            'from_user': {'error_messages': {'does_not_exist': 'Diese Person reist nicht mit.'}},
            'to_user': {'error_messages': {'does_not_exist': 'Diese Person reist nicht mit.'}},
        }

    def get_from_name(self, obj) -> str:
        return _display_name(obj.from_user)

    def get_to_name(self, obj) -> str:
        return _display_name(obj.to_user)

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError('Der Betrag muss größer als 0 sein.')
        return value

    def validate(self, attrs):
        attrs = super().validate(attrs)
        trip = attrs.get('trip') or getattr(self.instance, 'trip', None)
        giver = attrs.get('from_user', getattr(self.instance, 'from_user', None))
        receiver = attrs.get('to_user', getattr(self.instance, 'to_user', None))
        if giver is not None and receiver is not None and giver.id == receiver.id:
            raise serializers.ValidationError({'to_user': 'Ausgleichen geht nur zwischen zwei Personen.'})
        for field, user in (('from_user', giver), ('to_user', receiver)):
            if trip is not None and user is not None and not _travels_with(trip, user):
                raise serializers.ValidationError({field: 'Diese Person reist nicht mit.'})
        return attrs


class TripDraftSerializer(serializers.ModelSerializer):
    """Reise-Entwurf ohne Zeitraum (E5, docs/DECISIONS.md D36): nur Eckdaten, die schon ohne Termin Sinn ergeben.
    Teilnehmer, Buchungen, Ausgaben, Programm und Listen kommen erst mit „Zeitraum festlegen“."""

    idea_count = serializers.SerializerMethodField()

    class Meta:
        model = Trip
        fields = ['id', 'title', 'destination', 'departure', 'notes', 'travel_type', 'transport_type', 'budget_amount',
                  'currency', 'idea_count', 'created_at', 'updated_at']
        read_only_fields = ['id', 'idea_count', 'created_at', 'updated_at']

    def get_idea_count(self, obj) -> int:
        value = getattr(obj, 'n_ideas', None)
        return obj.ideas.count() if value is None else value

    def validate_budget_amount(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError('Das Budget darf nicht negativ sein.')
        return value

    def validate(self, attrs):
        if not attrs.get('title', getattr(self.instance, 'title', '')).strip():
            raise serializers.ValidationError({'title': 'Bitte gib dem Entwurf einen Namen.'})
        return attrs

    def create(self, validated_data):
        request = self.context.get('request')
        if 'currency' not in validated_data and request is not None:
            validated_data['currency'] = home_currency_for(request.user)
        return super().create(validated_data)


class TripDraftPlanSerializer(serializers.Serializer):
    """„Zeitraum festlegen“: aus dem Entwurf wird eine Reise – dieselben Regeln wie beim Anlegen einer Reise."""

    start_date = serializers.DateField()
    end_date = serializers.DateField()
    timezone = serializers.CharField(required=False, allow_blank=True, max_length=64)

    def validate_timezone(self, value):
        if value and not timezones.is_valid(value):
            raise serializers.ValidationError('Unbekannte Zeitzone.')
        return value

    def validate(self, attrs):
        if attrs['start_date'] < timezone.localdate():
            raise serializers.ValidationError({'start_date': 'Der erste Reisetag darf nicht vor heute liegen.'})
        if attrs['end_date'] < attrs['start_date']:
            raise serializers.ValidationError({'end_date': 'Das Ende darf nicht vor dem Beginn liegen.'})
        return attrs

