import copy
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import serializers

from core.models import HouseholdMembership
from core.recurrence import add_months
from finanzen.public import Category
from core import rrule
from haushalt import recurrence, reminders, services, shopping, stammdaten
from haushalt.models import (
    FolderAttachment,
    FolderEntry, HomeCategory, HouseholdRoom, ItemMemory, Section, ShoppingItem, ShoppingList, ShoppingTemplate,
    ShoppingTemplateItem, ShoppingTrip, ShoppingTripItem, Task, TaskCompletion,
)
from haushalt.stammdaten_api import _HouseholdField

# Wie in finanzen/serializers.py: deutlich unter dem technisch Möglichen,
# fängt Tippfehler (eine Null zu viel) ab.
_MAX_AMOUNT = Decimal('1000000')
MAX_COST = Decimal('99999.99')


def _display_name(user) -> str | None:
    # Nie die volle E-Mail-Adresse: Mitglieder sind nicht automatisch miteinander verbunden (Datenminimierung).
    if user is None:
        return None
    return user.first_name or user.email.split('@')[0]


def _household(serializer):
    request = serializer.context['request']
    membership = services.membership_for(request.user)
    if membership is None:
        raise serializers.ValidationError('Dieses Konto ist noch keinem Haushalt zugeordnet.')
    return membership.household


class _RoomRefMixin:
    """Raum als Verweis (Haushalt V2): schreiben über `room_id` (oder wie bisher `room`), lesen mit Name, Symbol und
    Archiv-Hinweis. Die Auflösung macht stammdaten.resolve_room."""

    def get_room_archived(self, obj) -> bool:
        return bool(obj.room_ref_id and obj.room_ref.is_archived)

    def _resolve_room(self, attrs):
        given = 'room_ref' in attrs
        if not given and 'room' not in attrs:
            return
        current = getattr(self.instance, 'room_ref', None) if self.instance is not None else None
        try:
            attrs['room_ref'], attrs['room'] = stammdaten.resolve_room(
                _household(self), room_id_given=given, room=attrs.get('room_ref'), legacy=attrs.get('room', ''), current=current
            )
        except stammdaten.NotAssignable as error:
            raise serializers.ValidationError({'room_id' if given else 'room': str(error)}) from None


def _clean_name(value: str) -> str:
    value = value.strip()
    if not value:
        raise serializers.ValidationError('Bitte einen Namen eingeben.')
    return value


# ---------------------------------------------------------------------------
# Einkaufsliste
# ---------------------------------------------------------------------------


class _QuantityAmountField(serializers.DecimalField):
    """Menge (Home Phase 05): nimmt großzügig an, damit haushalt/units.py mit deutscher Meldung prüft (z. B. „höchstens
    drei Nachkommastellen“), gibt aber wie gespeichert mit drei Nachkommastellen aus."""

    def __init__(self, **kwargs):
        super().__init__(max_digits=20, decimal_places=6, required=False, allow_null=True, **kwargs)

    def to_representation(self, value):
        return None if value is None else str(Decimal(value).quantize(Decimal('0.001')))


class _HouseholdListField(serializers.PrimaryKeyRelatedField):
    """Eine Einkaufsliste aus dem Haushalt der anfragenden Person — eine
    fremde Listen-ID ist schlicht „nicht gefunden“ (IDOR-Schutz)."""

    def get_queryset(self):
        membership = services.membership_for(self.context['request'].user)
        if membership is None:
            return ShoppingList.objects.none()
        return ShoppingList.objects.filter(household=membership.household)


class ShoppingListSerializer(serializers.ModelSerializer):
    item_count = serializers.IntegerField(read_only=True, default=0)
    checked_count = serializers.IntegerField(read_only=True, default=0)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ShoppingList
        fields = [
            'id',
            'name',
            'description',
            'icon',
            'archived',
            'item_count',
            'checked_count',
            'created_at',
            'updated_at',
            'created_by_name',
        ]
        read_only_fields = ['id', 'item_count', 'checked_count', 'created_at', 'updated_at', 'created_by_name']
        extra_kwargs = {
            'description': {'required': False, 'allow_blank': True},
            'icon': {'required': False},
            'archived': {'required': False},
        }

    def get_created_by_name(self, obj) -> str | None:
        return _display_name(obj.created_by)

    def validate_name(self, value):
        return _clean_name(value)

    def validate_description(self, value):
        return value.strip()


class ShoppingItemSerializer(serializers.ModelSerializer):
    section = serializers.ChoiceField(choices=Section.choices, required=False)
    # Optional: ohne Angabe landet ein neuer Eintrag auf der Standardliste.
    shopping_list = _HouseholdListField(required=False)
    amount = _QuantityAmountField()
    checked_by_name = serializers.SerializerMethodField()
    added_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ShoppingItem
        # Explizite Whitelist (Mass-Assignment-Schutz wie in finanzen/):
        # shopping_list wird nie vom Client übernommen, sondern serverseitig
        # aus dem Haushalt der anfragenden Person bestimmt.
        fields = [
            'id',
            'shopping_list',
            'name',
            'quantity',
            'notes',
            'section',
            'is_checked',
            'checked_at',
            'checked_by_name',
            'added_by_name',
            'created_at',
            'updated_at',
            'amount',
            'unit',
            'client_id',
        ]
        read_only_fields = ['id', 'checked_at', 'checked_by_name', 'added_by_name', 'created_at', 'updated_at']
        extra_kwargs = {
            'notes': {'required': False, 'allow_blank': True},
            'quantity': {'required': False, 'allow_blank': True},
            # Home Phase 05: Menge als Zahl + Einheit; geprüft in validate() (haushalt/shopping.py)
            'unit': {'required': False, 'allow_blank': True},
            'client_id': {'required': False, 'allow_null': True},
        }
        # Die Eindeutigkeit (Liste, Geräte-ID) prüft perform_create selbst: gleiche ID = derselbe Eintrag, kein Fehler.
        validators = []

    def get_checked_by_name(self, obj) -> str | None:
        return _display_name(obj.checked_by)

    def get_added_by_name(self, obj) -> str | None:
        return _display_name(obj.added_by)

    def validate_name(self, value):
        return _clean_name(value)

    def validate_quantity(self, value):
        return value.strip()

    def validate_notes(self, value):
        return value.strip()

    def validate(self, attrs):
        # Menge (Home Phase 05): Zahl + Einheit oder Text – vereinheitlicht in haushalt/shopping.normalize_quantity.
        #   amount gesetzt  → Zahl + Einheit (ohne Einheit: bisherige bzw. „Stück“), Text wird daraus gebildet
        #   amount = null   → nur Text (quantity), Zahl/Einheit werden daraus erkannt oder bleiben leer
        #   nur quantity    → wie amount = null
        #   nur unit        → Einheit zur vorhandenen Zahl
        if {'amount', 'unit', 'quantity'} & attrs.keys():
            membership = services.membership_for(self.context['request'].user)
            household = membership.household if membership else None
            instance = self.instance
            try:
                if attrs.get('amount') is not None:
                    unit = attrs.get('unit', instance.unit if instance is not None else '')
                    quantity = shopping.normalize_quantity(household, attrs['amount'], unit)
                elif 'amount' in attrs or 'quantity' in attrs:
                    quantity = shopping.normalize_quantity(household, None, '', attrs.get('quantity', ''))
                else:
                    quantity = shopping.normalize_quantity(
                        household, instance.amount if instance is not None else None, attrs['unit']
                    )
            except shopping.ShoppingError as error:
                raise serializers.ValidationError({'amount': str(error)}) from None
            attrs['amount'], attrs['unit'], attrs['quantity'] = quantity.amount, quantity.unit, quantity.text
        if self.instance is not None:
            attrs.pop('client_id', None)  # die Geräte-ID gilt nur beim Anlegen
        return attrs


class _TemplateItemSerializer(serializers.ModelSerializer):
    section = serializers.ChoiceField(choices=Section.choices, required=False)
    amount = _QuantityAmountField()

    class Meta:
        model = ShoppingTemplateItem
        fields = ['id', 'name', 'quantity', 'amount', 'unit', 'section', 'notes']
        read_only_fields = ['id']
        extra_kwargs = {
            'quantity': {'required': False, 'allow_blank': True},
            'notes': {'required': False, 'allow_blank': True},
            'unit': {'required': False, 'allow_blank': True},
        }

    def validate_name(self, value):
        return _clean_name(value)


class ShoppingTemplateSerializer(serializers.ModelSerializer):
    """Einkaufsvorlage (Home Phase 05). `items` beim Anlegen/Ändern ersetzt alle Artikel der Vorlage."""

    items = _TemplateItemSerializer(many=True, required=False)
    item_count = serializers.SerializerMethodField()

    class Meta:
        model = ShoppingTemplate
        fields = ['id', 'name', 'items', 'item_count', 'created_at', 'updated_at', 'last_used_at']
        read_only_fields = ['id', 'item_count', 'created_at', 'updated_at', 'last_used_at']

    def get_item_count(self, obj) -> int:
        return len(obj.items.all())

    def validate_name(self, value):
        value = _clean_name(value)
        membership = services.membership_for(self.context['request'].user)
        clash = ShoppingTemplate.objects.filter(household=membership.household, name__iexact=value) if membership else None
        if clash is not None and self.instance is not None:
            clash = clash.exclude(pk=self.instance.pk)
        if clash is not None and clash.exists():
            raise serializers.ValidationError('Eine Vorlage mit diesem Namen gibt es schon.')
        return value

    def validate_items(self, value):
        if len(value) > shopping.MAX_TEMPLATE_ITEMS:
            raise serializers.ValidationError(f'Höchstens {shopping.MAX_TEMPLATE_ITEMS} Artikel pro Vorlage.')
        membership = services.membership_for(self.context['request'].user)
        cleaned = []
        for entry in value:
            try:
                quantity = shopping.normalize_quantity(
                    membership.household, entry.get('amount'), entry.get('unit', ''), entry.get('quantity', '')
                )
            except shopping.ShoppingError as error:
                raise serializers.ValidationError(f'„{entry["name"]}“: {error}') from None
            section = entry.get('section') or services.guess_section(membership.household, entry['name'])
            cleaned.append({**entry, 'amount': quantity.amount, 'unit': quantity.unit, 'quantity': quantity.text,
                            'section': section, 'notes': entry.get('notes', '').strip()})
        return cleaned

    def _write_items(self, template, items):
        template.items.all().delete()
        ShoppingTemplateItem.objects.bulk_create(
            [ShoppingTemplateItem(template=template, sort_order=index, **entry) for index, entry in enumerate(items)]
        )

    def create(self, validated_data):
        items = validated_data.pop('items', [])
        template = ShoppingTemplate.objects.create(**validated_data)
        self._write_items(template, items)
        return template

    def update(self, instance, validated_data):
        items = validated_data.pop('items', None)
        instance = super().update(instance, validated_data)
        if items is not None:
            self._write_items(instance, items)
        return instance


class _TripItemSerializer(serializers.ModelSerializer):
    amount = _QuantityAmountField(read_only=True)

    class Meta:
        model = ShoppingTripItem
        fields = ['uid', 'name', 'quantity', 'amount', 'unit', 'planned_quantity', 'section', 'notes']


class ShoppingTripSerializer(serializers.ModelSerializer):
    """Abgeschlossener Einkauf aus der Historie – unveränderliche Momentaufnahme. Die Buchungs-ID sieht nur, wer
    eingekauft hat (die Ausgabe liegt in DEREN privaten Finanzen, ADR-001)."""

    items = _TripItemSerializer(many=True, read_only=True)
    list_id = serializers.IntegerField(source='shopping_list_id', read_only=True)
    completed_by_name = serializers.SerializerMethodField()
    transaction_id = serializers.SerializerMethodField()
    booked = serializers.SerializerMethodField()

    class Meta:
        model = ShoppingTrip
        fields = [
            'id', 'uid', 'list_id', 'list_name', 'purchased_on', 'store', 'amount', 'item_count', 'completed_at',
            'completed_by_name', 'transaction_id', 'booked', 'items',
        ]
        read_only_fields = fields

    def get_completed_by_name(self, obj) -> str | None:
        return _display_name(obj.completed_by)

    def _own(self, obj) -> bool:
        request = self.context.get('request')
        return request is not None and obj.completed_by_id == request.user.pk

    def get_transaction_id(self, obj) -> int | None:
        return obj.transaction_id if self._own(obj) else None

    def get_booked(self, obj) -> bool:
        return obj.transaction_id is not None


class ItemMemorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ItemMemory
        fields = ['id', 'name', 'section', 'use_count']


class _CompleteLineSerializer(serializers.Serializer):
    item_id = serializers.IntegerField(min_value=1)
    bought = serializers.BooleanField(default=True)
    amount = _QuantityAmountField()
    unit = serializers.CharField(required=False, allow_blank=True, max_length=12)
    quantity = serializers.CharField(required=False, allow_blank=True, max_length=40)


class CompleteShoppingSerializer(serializers.Serializer):
    # null/fehlend = Einkauf ohne Ausgabe abschließen.
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, allow_null=True)
    category_id = serializers.PrimaryKeyRelatedField(
        source='category', queryset=Category.objects.all(), required=False, allow_null=True
    )
    # Welche Liste abgeschlossen wird; ohne Angabe die Standardliste.
    shopping_list = _HouseholdListField(required=False, allow_null=True)
    # Home Phase 05: ausdrücklicher Abschluss (docs/home/HOME_SHOPPING_WORKFLOW.md)
    lines = _CompleteLineSerializer(many=True, required=False)
    purchased_on = serializers.DateField(required=False, allow_null=True)
    store = serializers.CharField(required=False, allow_blank=True, max_length=shopping.MAX_STORE_LENGTH)
    request_id = serializers.UUIDField(required=False, allow_null=True)

    def validate_lines(self, value):
        if not value:
            raise serializers.ValidationError('Bitte mindestens einen Artikel angeben.')
        if len(value) > services.MAX_OPEN_ITEMS * 2:
            raise serializers.ValidationError('Zu viele Artikel.')
        return value

    def validate_purchased_on(self, value):
        try:
            return shopping.validate_purchase_date(value)
        except shopping.ShoppingError as error:
            raise serializers.ValidationError(str(error)) from None

    def validate_amount(self, value):
        if value is None:
            return value
        if value <= 0:
            raise serializers.ValidationError('Der Betrag muss größer als 0 sein.')
        if value >= _MAX_AMOUNT:
            raise serializers.ValidationError('Der Betrag darf nicht 1.000.000 € oder mehr betragen.')
        return value

    def validate(self, attrs):
        # Gebucht wird in die PRIVATEN Finanzen der Person, die einkauft
        # (ADR-001). IDOR-Schutz: nur eigene Kategorien sind erlaubt — weder
        # die einer anderen Person noch die der eingefrorenen Haushaltsfinanzen.
        category = attrs.get('category')
        if category is not None and category.owner_id != self.context['request'].user.pk:
            raise serializers.ValidationError({'category_id': 'Diese Kategorie gehört nicht zu dir.'})
        return attrs


# ---------------------------------------------------------------------------
# Aufgaben
# ---------------------------------------------------------------------------


class _HouseholdMemberField(serializers.PrimaryKeyRelatedField):
    """Eine Person, die Mitglied im Haushalt der anfragenden Person sein
    muss — sonst ließe sich eine Aufgabe einer fremden Person zuweisen
    (IDOR, dieselbe Klasse wie category_id in finanzen/)."""

    def get_queryset(self):
        request = self.context['request']
        membership = services.membership_for(request.user)
        if membership is None:
            return get_user_model().objects.none()
        member_ids = HouseholdMembership.objects.filter(household=membership.household).values_list(
            'user_id', flat=True
        )
        return get_user_model().objects.filter(pk__in=member_ids)


class TaskSerializer(_RoomRefMixin, serializers.ModelSerializer):
    assigned_to = _HouseholdMemberField(required=False, allow_null=True)
    room_id = _HouseholdField(HouseholdRoom, source='room_ref', required=False, allow_null=True)
    room_name = serializers.CharField(source='room_ref.name', read_only=True, default=None)
    room_icon = serializers.CharField(source='room_ref.icon', read_only=True, default=None)
    room_archived = serializers.SerializerMethodField()
    rotation_member_ids = _HouseholdMemberField(
        source='rotation_members', many=True, required=False
    )
    assigned_to_name = serializers.SerializerMethodField()
    last_done_by_name = serializers.SerializerMethodField()
    is_overdue = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()
    recurrence = serializers.ChoiceField(
        choices=['daily', 'weekly', 'monthly', 'yearly'], required=False, allow_null=True
    )
    streak = serializers.SerializerMethodField()
    # Home Phase 04
    category_id = _HouseholdField(HomeCategory, source='category_ref', required=False, allow_null=True)
    category_name = serializers.CharField(source='category_ref.name', read_only=True, default=None)
    category_archived = serializers.SerializerMethodField()
    archived = serializers.BooleanField(required=False, write_only=True)
    is_archived = serializers.SerializerMethodField()
    is_postponed = serializers.SerializerMethodField()
    next_dates = serializers.SerializerMethodField()
    last_entry = serializers.SerializerMethodField()
    reminder_offset_minutes = serializers.ChoiceField(choices=reminders.OFFSETS, required=False, allow_null=True)

    class Meta:
        model = Task
        fields = [
            'id',
            'title',
            'description',
            'status',
            'assigned_to',
            'assigned_to_name',
            'due_date',
            'due_time',
            'recurrence',
            'recurrence_days',
            'recurrence_months',
            'effort',
            'room',
            'room_id',
            'room_name',
            'room_icon',
            'room_archived',
            'duration_minutes',
            'priority',
            'rotate',
            'rotation_member_ids',
            'is_paused',
            'streak',
            'is_done',
            'is_overdue',
            'last_done_at',
            'last_done_by_name',
            'updated_at',
            'recurrence_mode',
            'rrule',
            'recurrence_start',
            'series_date',
            'is_postponed',
            'next_dates',
            'category_id',
            'category_name',
            'category_archived',
            'archived',
            'is_archived',
            'archived_at',
            'reminder_offset_minutes',
            'last_entry',
        ]
        read_only_fields = [
            'id', 'is_done', 'last_done_at', 'last_done_by_name', 'assigned_to_name', 'is_overdue', 'streak', 'updated_at',
            'recurrence_start', 'series_date', 'archived_at',
        ]
        extra_kwargs = {'description': {'required': False, 'allow_blank': True}}

    def get_assigned_to_name(self, obj) -> str | None:
        return _display_name(obj.assigned_to)

    def get_last_done_by_name(self, obj) -> str | None:
        return _display_name(obj.last_done_by)

    def get_is_overdue(self, obj) -> bool:
        return bool(obj.due_date and not obj.is_done and obj.due_date < timezone.localdate())

    def get_status(self, obj) -> str:
        return 'done' if obj.is_done else 'open'

    def get_category_archived(self, obj) -> bool:
        return bool(obj.category_ref_id and obj.category_ref.archived_at)

    def get_is_archived(self, obj) -> bool:
        return obj.archived_at is not None

    def get_is_postponed(self, obj) -> bool:
        return bool(obj.recurrence_mode == Task.RecurrenceMode.CALENDAR and obj.series_date and obj.due_date and obj.series_date != obj.due_date)

    def get_next_dates(self, obj) -> list[str]:
        """Die nächsten Termine einer Routine (höchstens fünf), zur Kontrolle im Formular und in der Liste."""
        if not obj.recurrence_mode or obj.is_done or obj.is_paused:
            return []
        dates = recurrence.preview(obj.recurrence_start, obj.rrule, obj.recurrence_days, obj.recurrence_months,
                                   obj.recurrence_mode, obj.due_date, timezone.localdate() - timedelta(days=366), 5)
        return [d.isoformat() for d in dates]

    def get_last_entry(self, obj) -> dict | None:
        """Der jüngste Verlaufseintrag – was „Rückgängig“ zurücknehmen würde."""
        cached = getattr(obj, 'latest_entries', None)
        entry = cached[0] if cached else (None if cached is not None else obj.completions.order_by('-done_at', '-id').first())
        if entry is None:
            return None
        return {'id': entry.pk, 'kind': entry.kind, 'done_at': entry.done_at, 'occurrence_date': entry.occurrence_date}

    def get_streak(self, obj) -> int | None:
        """Serie einer Routine in ihrem Rhythmus (Tage, Wochen, Monate);
        None für einmalige Aufgaben."""
        if not (obj.recurrence_days or obj.recurrence_months):
            return None
        return services.routine_streak(obj, services.completion_days(obj))

    def validate_title(self, value):
        return _clean_name(value)

    def validate_description(self, value):
        return value.strip()

    def validate_duration_minutes(self, value):
        if value is not None and not 1 <= value <= 600:
            raise serializers.ValidationError('Die Dauer muss zwischen 1 und 600 Minuten liegen.')
        return value

    def validate_recurrence_months(self, value):
        if value is not None and not 1 <= value <= recurrence.MAX_MONTHS:
            raise serializers.ValidationError(f'Die Wiederholung muss zwischen 1 und {recurrence.MAX_MONTHS} Monaten liegen.')
        return value

    def validate_rrule(self, value):
        if not value:
            return ''
        try:
            return recurrence.validate_rule(value)
        except rrule.RuleError as error:
            raise serializers.ValidationError(str(error)) from None

    def validate_category_id(self, category):
        if category is not None and category.scope != HomeCategory.Scope.TASK:
            raise serializers.ValidationError('Diese Kategorie gehört zu einem anderen Bereich.')
        try:
            stammdaten.check_assignable(category, getattr(self.instance, 'category_ref', None))
        except stammdaten.NotAssignable as error:
            raise serializers.ValidationError(str(error)) from None
        return category

    def validate_recurrence_days(self, value):
        if value is not None and not 1 <= value <= 365:
            raise serializers.ValidationError('Die Wiederholung muss zwischen 1 und 365 Tagen liegen.')
        return value

    def validate_due_date(self, value):
        if value is not None and value < timezone.localdate() - timedelta(days=365):
            raise serializers.ValidationError('Das Datum darf nicht mehr als ein Jahr zurückliegen.')
        return value

    def _resolve_recurrence(self, attrs, current):
        """Wiederholung festlegen (docs/home/HOME_RECURRENCE_RULES.md § 2):
        - `recurrence` (einfache Auswahl täglich/wöchentlich/monatlich/jährlich) = „Nach Kalender“ mit Intervall;
        - `recurrence_mode` + Intervall (recurrence_days ODER recurrence_months) oder – nur Kalender – `rrule`;
        - leerer Modus = einmalig (Intervalle und Regel werden geleert).
        Ändert sich die Regel oder (Kalender) das Datum im Formular, beginnt die Serie neu ab diesem Datum."""
        rule_fields = {'recurrence', 'recurrence_mode', 'rrule', 'recurrence_days', 'recurrence_months'}
        if not rule_fields & set(attrs) and 'due_date' not in attrs:
            return
        if 'recurrence' in attrs:
            choice = attrs.pop('recurrence')
            attrs['recurrence_days'] = {'daily': 1, 'weekly': 7}.get(choice)
            attrs['recurrence_months'] = {'monthly': 1, 'yearly': 12}.get(choice)
            attrs['rrule'] = ''
            attrs.setdefault('recurrence_mode', Task.RecurrenceMode.CALENDAR if choice else '')
        elif attrs.get('recurrence_days'):
            attrs['recurrence_months'] = None
            attrs.setdefault('rrule', '')
        elif attrs.get('recurrence_months'):
            attrs['recurrence_days'] = None
            attrs.setdefault('rrule', '')
        if attrs.get('recurrence_mode') == Task.RecurrenceMode.COMPLETION and 'rrule' not in attrs:
            attrs['rrule'] = ''
        if attrs.get('rrule'):
            attrs['recurrence_days'] = attrs['recurrence_months'] = None

        mode = current('recurrence_mode', '')
        if 'recurrence_mode' not in attrs and (attrs.get('recurrence_days') or attrs.get('recurrence_months') or attrs.get('rrule')) and not mode:
            mode = attrs['recurrence_mode'] = Task.RecurrenceMode.CALENDAR  # ältere Clients: Intervall ohne Modus
        rule = current('rrule', '')
        days, months = current('recurrence_days'), current('recurrence_months')
        if not mode:
            if rule_fields & set(attrs):
                attrs.update(recurrence_mode='', rrule='', recurrence_days=None, recurrence_months=None,
                             recurrence_start=None, series_date=None)
            return
        if mode == Task.RecurrenceMode.COMPLETION:
            if rule:
                raise serializers.ValidationError({'rrule': 'Eigene Kalenderregeln gibt es nur bei „Nach Kalender“.'})
            if not (days or months):
                raise serializers.ValidationError({'recurrence_days': 'Bitte angeben, nach wie vielen Tagen oder Monaten es wieder dran ist.'})
            attrs['rrule'] = ''
            attrs['recurrence_start'] = attrs['series_date'] = None
            if current('due_date') is None:
                attrs['due_date'] = timezone.localdate()
            return
        if not (rule or days or months):
            raise serializers.ValidationError({'recurrence_days': 'Bitte einen Rhythmus wählen.'})
        if rule:
            attrs['recurrence_days'], attrs['recurrence_months'] = recurrence.interval_mirror(rule)
        changed = bool(rule_fields & set(attrs)) or 'due_date' in attrs or self.instance is None
        if changed:
            start = current('due_date') or timezone.localdate()
            attrs['recurrence_start'] = start
            if rule:
                first = recurrence.first_on_or_after(start, rule, None, None, start)
                if first is None:
                    raise serializers.ValidationError({'rrule': 'Diese Regel ergibt in den nächsten Jahren keinen Termin.'})
                attrs['recurrence_start'] = attrs['due_date'] = first
            else:
                attrs['due_date'] = start
            attrs['series_date'] = attrs['due_date']

    def validate(self, attrs):
        def current(field, default=None):
            if field in attrs:
                return attrs[field]
            if self.instance is not None:
                if field == 'rotation_members':
                    return list(self.instance.rotation_members.all())
                return getattr(self.instance, field)
            return default

        self._resolve_room(attrs)

        self._resolve_recurrence(attrs, current)
        recurrence_on = bool(current('recurrence_mode', ''))
        rotate = current('rotate', False)
        rotation = current('rotation_members', [])

        if current('is_paused', False) and not recurrence_on:
            raise serializers.ValidationError({'is_paused': 'Pausieren geht nur bei wiederkehrenden Aufgaben.'})
        if attrs.get('is_paused') is False and self.instance is not None and self.instance.is_paused and 'due_date' not in attrs:
            # Fortsetzen nach einer Pause: nichts nachholen (Kalender: nächster regulärer Termin ab heute, sonst heute)
            probe = copy.copy(self.instance)
            for field in ('recurrence_mode', 'rrule', 'recurrence_start', 'recurrence_days', 'recurrence_months'):
                if field in attrs:
                    setattr(probe, field, attrs[field])
            if probe.due_date is None or probe.due_date < timezone.localdate():
                attrs['due_date'] = services.resume_date(probe)
                if probe.recurrence_mode == Task.RecurrenceMode.CALENDAR:
                    attrs['series_date'] = attrs['due_date']

        if current('reminder_offset_minutes') is not None and current('due_date') is None:
            raise serializers.ValidationError({'reminder_offset_minutes': 'Eine Erinnerung braucht ein Fälligkeitsdatum.'})
        if 'reminder_offset_minutes' in attrs and attrs['reminder_offset_minutes'] is not None:
            attrs['reminder_set_by'] = self.context['request'].user

        if 'archived' in attrs:
            archived = attrs.pop('archived')
            attrs['archived_at'] = (current('archived_at') or timezone.now()) if archived else None

        if rotate:
            if not recurrence_on:
                raise serializers.ValidationError(
                    {'rotate': 'Reihum wechseln geht nur bei wiederkehrenden Aufgaben.'}
                )
            if len(rotation) < 2:
                raise serializers.ValidationError(
                    {'rotation_member_ids': 'Für „reihum“ bitte mindestens zwei Personen auswählen.'}
                )
            assigned = current('assigned_to')
            if assigned is None or assigned not in rotation:
                attrs['assigned_to'] = sorted(rotation, key=lambda user: user.pk)[0]
        return attrs


class TaskHistorySerializer(serializers.ModelSerializer):
    """Verlauf einer Aufgabe (Home Phase 04): erledigt/übersprungen, von wem, welcher Termin."""

    done_by_name = serializers.SerializerMethodField()

    class Meta:
        model = TaskCompletion
        fields = ['id', 'kind', 'done_at', 'done_by_name', 'occurrence_date', 'resulting_due_date', 'effort']

    def get_done_by_name(self, obj) -> str | None:
        return _display_name(obj.done_by) if obj.done_by_id else None


# ---------------------------------------------------------------------------
# Haushaltsordner
# ---------------------------------------------------------------------------


class FolderEntrySerializer(_RoomRefMixin, serializers.ModelSerializer):
    """Gerät oder Vertrag. Die Vertragsnummer ist sensibel und steht nur in
    der Detailantwort (und der Antwort auf das eigene Speichern) — nie in
    Listen."""

    DETAIL_ACTIONS = ('retrieve', 'create', 'partial_update', 'update')

    status = serializers.ChoiceField(
        choices=[c for c in FolderEntry.Status.choices if c[0] != FolderEntry.Status.EXPIRING], required=False
    )
    effective_status = serializers.SerializerMethodField()
    cancellation_deadline = serializers.SerializerMethodField()
    # Automatisch verlängerter Vertrag nach dem eingetragenen Ende: neue Laufzeit eintragen (services.term_outdated)
    term_outdated = serializers.SerializerMethodField()
    monthly_equivalent = serializers.SerializerMethodField()
    deadlines = serializers.SerializerMethodField()
    # Fotos/PDF (31.10.2026): nur Metadaten; Inhalt über ordner/{id}/anhaenge/{anhang}/
    attachments = serializers.SerializerMethodField()
    # Haushalt V2: Raum (nur Geräte) und Kategorie als Verweis; `room` und `category` bleiben als Spiegel.
    room_id = _HouseholdField(HouseholdRoom, source='room_ref', required=False, allow_null=True)
    room_name = serializers.CharField(source='room_ref.name', read_only=True, default=None)
    room_icon = serializers.CharField(source='room_ref.icon', read_only=True, default=None)
    room_archived = serializers.SerializerMethodField()
    category_id = _HouseholdField(HomeCategory, source='category_ref', required=False, allow_null=True)
    category_archived = serializers.SerializerMethodField()
    # Home Phase 07: Inventar (docs/home/HOME_INVENTORY_MANAGEMENT.md)
    archived = serializers.BooleanField(write_only=True, required=False)
    is_archived = serializers.SerializerMethodField()
    cover_id = serializers.IntegerField(required=False, allow_null=True)
    inventory = serializers.SerializerMethodField()

    class Meta:
        model = FolderEntry
        fields = [
            'id',
            'kind',
            'name',
            'provider',
            'category',
            'status',
            'effective_status',
            'notes',
            'cost',
            'billing_cycle',
            'monthly_equivalent',
            'start_date',
            'end_date',
            'notice_period_days',
            'notice_period_months',
            'cancellation_deadline',
            'term_outdated',
            'auto_renewal',
            'contract_number',
            'reminder_lead_days',
            'next_cost',
            'next_cost_from',
            'purchase_date',
            'warranty_end_date',
            'maintenance_interval_months',
            'maintenance_due_date',
            'last_maintenance',
            'model',
            'serial_number',
            'room',
            'room_id',
            'room_name',
            'room_icon',
            'room_archived',
            'category_id',
            'category_archived',
            'deadlines',
            'attachments',
            'item_type',
            'purchase_price',
            'purchase_currency',
            'retailer',
            'condition',
            'archived',
            'is_archived',
            'archived_at',
            'cover_id',
            'inventory',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id', 'effective_status', 'cancellation_deadline', 'term_outdated', 'monthly_equivalent', 'deadlines', 'created_at',
            'updated_at', 'archived_at',
        ]

    LEGACY_FIELDS = ('warranty_end_date', 'maintenance_interval_months', 'maintenance_due_date', 'last_maintenance')

    def create(self, validated_data):
        archived = validated_data.pop('archived', None)
        if archived:
            validated_data['archived_at'] = timezone.now()
        entry = super().create(validated_data)
        self._after_save(entry, validated_data)
        return entry

    def _after_save(self, entry, validated_data):
        from . import inventory

        legacy = {field: getattr(entry, field) for field in self.LEGACY_FIELDS if field in validated_data}
        if legacy:
            inventory.apply_legacy(entry, legacy, self._viewer())
            entry.refresh_from_db()

    def get_is_archived(self, obj) -> bool:
        return obj.archived_at is not None

    def get_inventory(self, obj) -> dict | None:
        """Kurzfassung für Liste und Detail: nächste Wartung, Garantiestand, Zahl der Dokumente."""
        if obj.kind != FolderEntry.Kind.DEVICE:
            return None
        from . import inventory

        today = timezone.localdate()
        plans = [p for p in obj.maintenance_plans.all() if p.archived_at is None and p.next_due is not None]
        plans.sort(key=lambda p: (p.next_due, p.pk))
        coverages = list(obj.coverages.all())
        running = [c for c in coverages if c.end_date >= today]
        running.sort(key=lambda c: c.end_date)
        documents = list(obj.attachments.all())
        return {
            'next_maintenance': (
                {'id': plans[0].pk, 'title': plans[0].title, 'date': plans[0].next_due.isoformat(),
                 'state': inventory.maintenance_state(plans[0], today)} if plans else None
            ),
            'maintenance_count': len(plans),
            'coverage': (
                {'kind': running[0].kind, 'end_date': running[0].end_date.isoformat(),
                 'state': inventory.coverage_state(running[0], today)} if running else
                ({'kind': coverages[-1].kind, 'end_date': max(c.end_date for c in coverages).isoformat(), 'state': 'abgelaufen'}
                 if coverages else None)
            ),
            'coverage_count': len(coverages),
            'document_count': len(documents),
        }

    def _viewer(self):
        request = self.context.get('request')
        return request.user if request is not None else None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        view = self.context.get('view')
        detail = getattr(view, 'action', None) in self.DETAIL_ACTIONS
        if instance.kind != FolderEntry.Kind.CONTRACT or not detail:
            data.pop('contract_number', None)
        if instance.kind != FolderEntry.Kind.DEVICE or not detail:
            data.pop('serial_number', None)
        # Ist der Tag einer angekündigten Preisänderung erreicht, gilt der neue Preis (gespeichert beim nächsten Sichern).
        if instance.next_cost_from is not None and instance.next_cost_from <= timezone.localdate():
            data['cost'] = data['next_cost']
            data['next_cost'] = data['next_cost_from'] = None
        # Beträge sind privat (services.can_see_cost): Mitglieder sehen den Vertrag, aber nicht, was er kostet.
        data['cost_visible'] = services.can_see_cost(instance, self._viewer())
        if not data['cost_visible']:
            data['cost'] = None
            data['monthly_equivalent'] = None
            data['next_cost'] = data['next_cost_from'] = None
            data['purchase_price'] = None  # Home Phase 07: Kaufpreis privat wie alle Beträge im Ordner
        if instance.kind != FolderEntry.Kind.DEVICE:
            for field in ('item_type', 'purchase_price', 'purchase_currency', 'retailer', 'condition', 'cover_id', 'inventory'):
                data.pop(field, None)
        return data

    def update(self, instance, validated_data):
        # Wer den Betrag nicht sehen darf, kann ihn auch nicht überschreiben (er bleibt unverändert).
        if not services.can_see_cost(instance, self._viewer()):
            for field in ('cost', 'next_cost', 'next_cost_from', 'purchase_price', 'purchase_currency'):
                validated_data.pop(field, None)
        archived = validated_data.pop('archived', None)
        if archived is not None:
            validated_data['archived_at'] = (instance.archived_at or timezone.now()) if archived else None
        entry = super().update(instance, validated_data)
        self._after_save(entry, validated_data)
        return entry

    def get_attachments(self, obj) -> list[dict]:
        viewer = self._viewer()
        # Einmal je Antwort statt je Eintrag nachsehen (Liste)
        cache = self.context.setdefault('_admin_of', {})
        if obj.household_id not in cache:
            cache[obj.household_id] = services.is_household_admin(obj.household_id, viewer)
        admin = cache[obj.household_id]
        return [
            {
                'id': a.id, 'name': a.name, 'content_type': a.content_type, 'size': a.size,
                # Löschen: wer hochgeladen hat, und Haushalts-Admins (FolderEntryViewSet.attachment)
                'can_delete': admin or (viewer is not None and a.uploaded_by_id == viewer.pk),
                # Home Phase 07: Dokumentart und Zuordnung
                'doc_type': a.doc_type, 'coverage_id': a.coverage_id, 'record_id': a.maintenance_record_id,
                'created_at': a.created_at.isoformat() if a.created_at else None,
            }
            for a in obj.attachments.all()
        ]

    def get_category_archived(self, obj) -> bool:
        return bool(obj.category_ref_id and obj.category_ref.is_archived)

    def get_effective_status(self, obj) -> str:
        if obj.kind == FolderEntry.Kind.CONTRACT:
            return services.contract_status(obj)
        return obj.status

    def get_cancellation_deadline(self, obj) -> str | None:
        day = services.cancellation_deadline(obj)
        return day.isoformat() if day else None

    def get_term_outdated(self, obj) -> bool:
        return services.term_outdated(obj)

    def get_monthly_equivalent(self, obj) -> str | None:
        value = services.monthly_equivalent(obj)
        return f'{value:.2f}' if value is not None else None

    def get_deadlines(self, obj) -> list[dict]:
        return [
            {'art': deadline['art'], 'datum': deadline['datum'].isoformat(), 'titel': deadline['titel']}
            for deadline in services.folder_deadlines(obj)
        ]

    def validate_name(self, value):
        return _clean_name(value)

    def validate_provider(self, value):
        return value.strip()

    def validate_category(self, value):
        return value.strip()

    def validate_contract_number(self, value):
        return value.strip()

    def validate_serial_number(self, value):
        return value.strip()

    def validate_reminder_lead_days(self, value):
        if value not in services.REMINDER_LEAD_CHOICES:
            raise serializers.ValidationError('Die Erinnerung geht am Fristtag oder 7, 14 bzw. 30 Tage vorher.')
        return value

    def validate_next_cost(self, value):
        if value is not None and not Decimal('0') < value <= MAX_COST:
            raise serializers.ValidationError('Der neue Preis muss größer als 0 und höchstens 99.999,99 € sein.')
        return value

    def validate_cost(self, value):
        if value is not None and not Decimal('0') < value <= MAX_COST:
            raise serializers.ValidationError('Die Kosten müssen größer als 0 und höchstens 99.999,99 € sein.')
        return value

    def validate_notice_period_days(self, value):
        if value is not None and value > 1095:
            raise serializers.ValidationError('Die Kündigungsfrist darf höchstens 1095 Tage (3 Jahre) betragen.')
        return value

    def validate_notice_period_months(self, value):
        if value is not None and not 1 <= value <= 36:
            raise serializers.ValidationError('Die Kündigungsfrist in Monaten muss zwischen 1 und 36 liegen.')
        return value

    def validate_model(self, value):
        return value.strip()

    def validate_last_maintenance(self, value):
        if value is not None and value > timezone.localdate():
            raise serializers.ValidationError('Die letzte Wartung kann nicht in der Zukunft liegen.')
        return value

    def validate_maintenance_interval_months(self, value):
        if value is not None and not 1 <= value <= 120:
            raise serializers.ValidationError('Das Wartungsintervall muss zwischen 1 und 120 Monaten liegen.')
        return value

    def validate(self, attrs):
        kind = attrs.get('kind', getattr(self.instance, 'kind', None))
        if self.instance is not None and 'kind' in attrs and attrs['kind'] != self.instance.kind:
            raise serializers.ValidationError({'kind': 'Die Art eines Eintrags kann nicht geändert werden.'})

        def current(field):
            return attrs.get(field, getattr(self.instance, field, None))

        # Felder der jeweils anderen Art werden verworfen, statt stillschweigend
        # gespeichert zu werden (ein Gerät hat keine Kündigungsfrist).
        contract_fields = (
            'cost', 'billing_cycle', 'start_date', 'end_date', 'notice_period_days', 'notice_period_months', 'auto_renewal',
            'contract_number', 'reminder_lead_days', 'next_cost', 'next_cost_from',
        )
        device_fields = (
            'purchase_date',
            'item_type',
            'purchase_price',
            'purchase_currency',
            'retailer',
            'condition',
            'archived',
            'cover_id',
            'warranty_end_date',
            'maintenance_interval_months',
            'maintenance_due_date',
            'last_maintenance',
            'model',
            'serial_number',
            'room',
            'room_ref',
        )
        foreign = device_fields if kind == FolderEntry.Kind.CONTRACT else contract_fields
        for field in foreign:
            attrs.pop(field, None)

        if kind == FolderEntry.Kind.DEVICE:
            self._resolve_room(attrs)
        if 'category_ref' in attrs or 'category' in attrs:
            given = 'category_ref' in attrs
            try:
                attrs['category_ref'], attrs['category'] = stammdaten.resolve_category(
                    _household(self), kind, category_id_given=given, category=attrs.get('category_ref'),
                    text=attrs.get('category', ''), current=getattr(self.instance, 'category_ref', None),
                )
            except stammdaten.NotAssignable as error:
                raise serializers.ValidationError({'category_id' if given else 'category': str(error)}) from None

        if 'status' in attrs:
            allowed = FolderEntry.CONTRACT_STATUSES if kind == FolderEntry.Kind.CONTRACT else FolderEntry.DEVICE_STATUSES
            if attrs['status'] not in allowed:
                raise serializers.ValidationError({'status': 'Dieser Status passt nicht zur Art des Eintrags.'})

        if kind == FolderEntry.Kind.CONTRACT:
            # Frist entweder in Tagen oder in Monaten: wird eine Einheit gesetzt, entfällt die andere.
            if attrs.get('notice_period_months') and attrs.get('notice_period_days'):
                raise serializers.ValidationError(
                    {'notice_period_months': 'Die Kündigungsfrist bitte entweder in Tagen oder in Monaten angeben.'}
                )
            if attrs.get('notice_period_months'):
                attrs['notice_period_days'] = None
            elif attrs.get('notice_period_days'):
                attrs['notice_period_months'] = None
            # Preisänderung: Betrag und „gilt ab“ nur zusammen; ein Tag heute oder früher gilt sofort.
            if 'next_cost' in attrs or 'next_cost_from' in attrs:
                next_cost, next_from = current('next_cost'), current('next_cost_from')
                if (next_cost is None) != (next_from is None):
                    field = 'next_cost_from' if next_from is None else 'next_cost'
                    raise serializers.ValidationError({field: 'Neuer Preis und „gilt ab“ gehören zusammen.'})
                if next_from is not None and next_from <= timezone.localdate():
                    attrs['cost'], attrs['next_cost'], attrs['next_cost_from'] = next_cost, None, None
            elif self.instance is not None and self.instance.next_cost_from is not None \
                    and self.instance.next_cost_from <= timezone.localdate():
                # Tag der Preisänderung ist erreicht: beim Speichern den neuen Preis übernehmen (wie angezeigt).
                attrs.setdefault('cost', self.instance.next_cost)
                attrs['next_cost'] = attrs['next_cost_from'] = None
            start, end = current('start_date'), current('end_date')
            if start and end and end < start:
                raise serializers.ValidationError({'end_date': 'Das Vertragsende darf nicht vor dem Beginn liegen.'})
        if kind == FolderEntry.Kind.DEVICE:
            from . import inventory

            try:
                if 'purchase_price' in attrs:
                    attrs['purchase_price'] = inventory.validate_price(attrs['purchase_price'])
                if 'purchase_currency' in attrs:
                    attrs['purchase_currency'] = inventory.validate_currency(attrs['purchase_currency'])
                if 'purchase_date' in attrs:
                    inventory.validate_past_day(attrs['purchase_date'], 'purchase_date', 'Das Kaufdatum')
            except inventory.InventoryError as error:
                raise serializers.ValidationError({error.field: error.message}) from None
            if current('purchase_price') is not None and not current('purchase_currency'):
                attrs['purchase_currency'] = 'EUR'
            if attrs.get('cover_id') is not None:
                cover = FolderAttachment.objects.filter(
                    pk=attrs['cover_id'], entry=self.instance, content_type__startswith='image/'
                ).first() if self.instance is not None else None
                if cover is None:
                    raise serializers.ValidationError({'cover_id': 'Als Produktbild geht nur ein Foto dieses Gegenstands.'})
            for field in ('retailer',):
                if field in attrs:
                    attrs[field] = attrs[field].strip()
            interval = current('maintenance_interval_months')
            last = current('last_maintenance')
            changed = self.instance is None or any(
                field in attrs and attrs[field] != getattr(self.instance, field)
                for field in ('last_maintenance', 'maintenance_interval_months')
            )
            due_set = 'maintenance_due_date' in attrs and (
                self.instance is None and attrs['maintenance_due_date'] is not None
                or self.instance is not None and attrs['maintenance_due_date'] != self.instance.maintenance_due_date
            )
            if interval and last and changed and not due_set:
                # Wie „Wartung erledigt“: nächste Wartung = letzte + Intervall (auch wenn das schon vorbei ist).
                attrs['maintenance_due_date'] = add_months(last, interval)
            elif interval and current('maintenance_due_date') is None:
                # Ohne Angabe: erste Wartung ein Intervall nach Kauf (oder heute).
                base = current('purchase_date')
                attrs['maintenance_due_date'] = services.first_maintenance(base or timezone.localdate(), interval)

        return attrs
