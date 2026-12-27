"""REST-API der Haushalt-Stammdaten unter /api/v1/haushalt/stammdaten/ (Vertrag: docs/home/HOME_API_CONTRACT.md).

Rechte: nur der aktive Haushalt der anfragenden Person (Queryset + HouseholdScopedPermission, fremde IDs → 404);
schreiben dürfen erwachsene Mitglieder (AdultWritesOnly), Kind-Konten lesen. Vertrags- und Gerätekategorien sind wie
der Haushaltsordner für Kind-Konten unsichtbar. Fehler: Feldfehler 400, `{"detail", "code": "in_use", "usage"}` 409."""

from django.db import IntegrityError, transaction
from rest_framework import serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import SAFE_METHODS, BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.viewsets import ModelViewSet

from core.households import active_household
from core.permissions import HouseholdScopedPermission
from haushalt import services, stammdaten, units
from haushalt.models import HomeCategory, HomeUnit, HouseholdRoom, HouseholdSettings, ShoppingList, StorageLocation
from haushalt.throttling import HaushaltWriteRateThrottle


def _membership(request):
    membership = services.membership_for(request.user)
    if membership is None:
        raise ValidationError('Dieses Konto ist noch keinem Haushalt zugeordnet.')
    return membership


class AdultWritesOnly(BasePermission):
    """Stammdaten gehören dem ganzen Haushalt: lesen alle Mitglieder, ändern nur Erwachsene."""

    message = 'Kind-Konten können die Stammdaten des Haushalts nicht ändern.'

    def has_permission(self, request, view) -> bool:
        return request.method in SAFE_METHODS or not services.is_child_account(services.membership_for(request.user))


def _clean(value: str, label: str = 'einen Namen') -> str:
    value = (value or '').strip()
    if not value:
        raise serializers.ValidationError(f'Bitte {label} eingeben.')
    return value


class _HouseholdField(serializers.PrimaryKeyRelatedField):
    """Relation nur innerhalb des aktiven Haushalts — fremde IDs sind „nicht gefunden“ (IDOR-Schutz)."""

    def __init__(self, model, **kwargs):
        self.model = model
        super().__init__(**kwargs)

    def get_queryset(self):
        household = active_household(self.context['request'].user)
        return self.model.objects.filter(household=household) if household else self.model.objects.none()


class _MasterDataSerializer(serializers.ModelSerializer):
    archived = serializers.BooleanField(required=False, write_only=True)
    is_archived = serializers.BooleanField(read_only=True)

    COMMON = ['id', 'name', 'sort_order', 'archived', 'is_archived', 'archived_at', 'created_at', 'updated_at']
    READ_ONLY = ['id', 'is_archived', 'archived_at', 'created_at', 'updated_at']

    def validate_name(self, value):
        return _clean(value)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['usage'] = self.usage_of(instance)
        data['in_use'] = any(data['usage'].values())
        return data

    def usage_of(self, instance) -> dict[str, int]:
        return stammdaten.usage(instance)

    def save(self, **kwargs):
        archived = self.validated_data.pop('archived', None)
        if archived is not None:
            target = self.instance or self.Meta.model()
            stammdaten.set_archived(target, archived)
            kwargs['archived_at'] = target.archived_at
        try:
            with transaction.atomic():
                return super().save(**kwargs)
        except IntegrityError:
            raise ValidationError({'name': self.duplicate_message}) from None

    duplicate_message = 'Diesen Namen gibt es schon.'


class RoomSerializer(_MasterDataSerializer):
    duplicate_message = 'Einen Raum mit diesem Namen gibt es schon (auch archiviert).'

    class Meta:
        model = HouseholdRoom
        fields = _MasterDataSerializer.COMMON + ['icon', 'legacy_key']
        read_only_fields = _MasterDataSerializer.READ_ONLY + ['legacy_key']

    def usage_of(self, instance):
        if hasattr(instance, 'used_tasks'):
            return {'tasks': instance.used_tasks, 'devices': instance.used_devices, 'storage_locations': instance.used_storage}
        return super().usage_of(instance)


class StorageLocationSerializer(_MasterDataSerializer):
    room_id = _HouseholdField(HouseholdRoom, source='room', required=False, allow_null=True)
    room_name = serializers.CharField(source='room.name', read_only=True, default=None)
    duplicate_message = 'Einen Lagerort mit diesem Namen gibt es schon (auch archiviert).'

    class Meta:
        model = StorageLocation
        fields = _MasterDataSerializer.COMMON + ['room_id', 'room_name']
        read_only_fields = _MasterDataSerializer.READ_ONLY

    def validate_room_id(self, room):
        try:
            stammdaten.check_assignable(room, getattr(self.instance, 'room', None))
        except stammdaten.NotAssignable as error:
            raise serializers.ValidationError(str(error)) from None
        return room


class CategorySerializer(_MasterDataSerializer):
    duplicate_message = 'Eine Kategorie mit diesem Namen gibt es in diesem Bereich schon (auch archiviert).'

    class Meta:
        model = HomeCategory
        fields = _MasterDataSerializer.COMMON + ['scope']
        read_only_fields = _MasterDataSerializer.READ_ONLY

    def validate_scope(self, value):
        if self.instance is not None and value != self.instance.scope:
            raise serializers.ValidationError('Der Bereich einer Kategorie kann nicht geändert werden.')
        return value

    def usage_of(self, instance):
        if hasattr(instance, 'used_entries'):
            if instance.scope == HomeCategory.Scope.TASK:
                return {'tasks': instance.used_tasks}
            if instance.scope == HomeCategory.Scope.SUPPLY:
                return {'products': instance.used_products}
            if instance.scope == HomeCategory.Scope.INVENTORY:
                return {}
            key = 'contracts' if instance.scope == HomeCategory.Scope.CONTRACT else 'devices'
            return {key: instance.used_entries}
        return super().usage_of(instance)


class UnitSerializer(_MasterDataSerializer):
    factor = serializers.DecimalField(max_digits=12, decimal_places=3, coerce_to_string=True)
    base_symbol = serializers.SerializerMethodField()
    duplicate_message = 'Eine Einheit mit diesem Namen oder Kürzel gibt es schon.'

    class Meta:
        model = HomeUnit
        fields = _MasterDataSerializer.COMMON + ['symbol', 'dimension', 'factor', 'base_symbol']
        read_only_fields = _MasterDataSerializer.READ_ONLY

    def get_base_symbol(self, obj) -> str:
        return units.BASE_SYMBOL[obj.dimension]

    def validate_symbol(self, value):
        value = _clean(value, 'ein Kürzel')
        if value.lower() in units.SYSTEM_SYMBOLS:
            raise serializers.ValidationError('Dieses Kürzel ist eine Standardeinheit.')
        return value

    def validate_name(self, value):
        value = _clean(value)
        if value.lower() in units.SYSTEM_SYMBOLS:
            raise serializers.ValidationError('So heißt schon eine Standardeinheit.')
        return value

    def validate_factor(self, value):
        try:
            return units.validate_factor(value)
        except units.QuantityError as error:
            raise serializers.ValidationError(str(error)) from None

    def validate(self, attrs):
        # Größe und Faktor sind nach dem Anlegen fest: gespeicherte Mengen sollen ihre Bedeutung behalten.
        if self.instance is not None:
            for field, label in (('dimension', 'Die Größe'), ('factor', 'Der Umrechnungswert')):
                if field in attrs and attrs[field] != getattr(self.instance, field):
                    raise ValidationError({field: f'{label} einer Einheit kann nach dem Anlegen nicht geändert werden.'})
        elif 'dimension' not in attrs or 'factor' not in attrs:
            raise ValidationError({'factor': 'Bitte Größe und Umrechnungswert angeben.'})
        return attrs


class _MasterDataViewSet(ModelViewSet):
    permission_classes = [IsAuthenticated, AdultWritesOnly, HouseholdScopedPermission]
    household_field = 'household'
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']
    limit_message = 'Die Obergrenze für diesen Haushalt ist erreicht.'

    def get_throttles(self):
        return [] if self.request.method in SAFE_METHODS else [HaushaltWriteRateThrottle()]

    def base_queryset(self, household):
        return self.serializer_class.Meta.model.objects.filter(household=household).select_related('household')

    def get_queryset(self):
        household = active_household(self.request.user)
        model = self.serializer_class.Meta.model
        if household is None:
            return model.objects.none()
        queryset = self.base_queryset(household)
        if self.action == 'list':
            queryset = stammdaten.archived_filter(queryset, self.request.query_params.get('archiviert'))
        return queryset

    def limit_filters(self, serializer) -> dict:
        return {}

    def perform_create(self, serializer):
        household = _membership(self.request).household
        model = self.serializer_class.Meta.model
        filters = self.limit_filters(serializer)
        if stammdaten.at_limit(model, household, **filters):
            raise ValidationError(self.limit_message)
        serializer.save(
            household=household, created_by=self.request.user,
            sort_order=serializer.validated_data.get('sort_order') or stammdaten.next_sort_order(model, household, **filters),
        )

    def destroy(self, request, *args, **kwargs):
        item = self.get_object()
        try:
            stammdaten.delete(item)
        except stammdaten.InUse as error:
            return Response(
                {
                    'detail': f'„{item.name}“ wird noch verwendet. Archiviere den Eintrag oder entferne zuerst die Zuordnungen.',
                    'code': 'in_use',
                    'usage': error.usage,
                },
                status=status.HTTP_409_CONFLICT,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class HomeRoomViewSet(_MasterDataViewSet):
    serializer_class = RoomSerializer
    limit_message = f'Maximal {stammdaten.MAX_ROOMS} Räume je Haushalt.'

    def base_queryset(self, household):
        stammdaten.ensure_rooms(household)
        return stammdaten.rooms_with_usage(super().base_queryset(household))

    def perform_create(self, serializer):
        # Erst die Standardräume, damit „Küche“ nicht doppelt entsteht
        stammdaten.ensure_rooms(_membership(self.request).household)
        super().perform_create(serializer)


class HomeStorageLocationViewSet(_MasterDataViewSet):
    serializer_class = StorageLocationSerializer
    limit_message = f'Maximal {stammdaten.MAX_STORAGE_LOCATIONS} Lagerorte je Haushalt.'

    def base_queryset(self, household):
        return super().base_queryset(household).select_related('room')


class HomeCategoryViewSet(_MasterDataViewSet):
    serializer_class = CategorySerializer
    limit_message = f'Maximal {stammdaten.MAX_CATEGORIES_PER_SCOPE} Kategorien je Bereich.'
    # Verträge und Geräte sind für Kind-Konten gesperrt (wie der Haushaltsordner)
    FOLDER_SCOPES = (HomeCategory.Scope.CONTRACT, HomeCategory.Scope.DEVICE)

    def base_queryset(self, household):
        queryset = stammdaten.categories_with_usage(super().base_queryset(household))
        if services.is_child_account(services.membership_for(self.request.user)):
            queryset = queryset.exclude(scope__in=self.FOLDER_SCOPES)
        scope = self.request.query_params.get('bereich')
        if self.action == 'list' and scope:
            queryset = queryset.filter(scope=scope)
        return queryset

    def limit_filters(self, serializer):
        return {'scope': serializer.validated_data['scope']}

    def perform_update(self, serializer):
        renamed = 'name' in serializer.validated_data and serializer.validated_data['name'] != serializer.instance.name
        with transaction.atomic():
            category = serializer.save()
            if renamed:
                stammdaten.rename_category(category)


class HomeUnitViewSet(_MasterDataViewSet):
    serializer_class = UnitSerializer
    limit_message = f'Maximal {stammdaten.MAX_UNITS} eigene Einheiten je Haushalt.'


class SettingsSerializer(serializers.ModelSerializer):
    default_shopping_list_id = _HouseholdField(ShoppingList, source='default_shopping_list', required=False, allow_null=True)

    class Meta:
        model = HouseholdSettings
        fields = ['default_reminder_lead_days', 'default_shopping_list_id', 'expiry_warning_days', 'updated_at']
        read_only_fields = ['updated_at']

    def validate_expiry_warning_days(self, value):
        if not 0 <= value <= 30:
            raise serializers.ValidationError('„Bald ablaufend“ gilt 0 bis 30 Tage vorher.')
        return value

    def validate_default_reminder_lead_days(self, value):
        if value not in services.REMINDER_LEAD_CHOICES:
            raise serializers.ValidationError('Die Erinnerung geht am Fristtag oder 7, 14 bzw. 30 Tage vorher.')
        return value

    def validate_default_shopping_list_id(self, value):
        if value is not None and value.archived:
            raise serializers.ValidationError('Eine archivierte Liste kann nicht die Standardliste sein.')
        return value


class SettingsView(APIView):
    """Einstellungen des Bereichs Haushalt; dazu die Standardeinheiten (nur lesend)."""

    permission_classes = [IsAuthenticated, AdultWritesOnly]

    def get_throttles(self):
        return [] if self.request.method in SAFE_METHODS else [HaushaltWriteRateThrottle()]

    def _response(self, settings):
        data = SettingsSerializer(settings, context={'request': self.request}).data
        data['system_units'] = [
            {'key': u.key, 'name': u.name, 'symbol': u.symbol, 'dimension': u.dimension, 'factor': str(u.factor)}
            for u in units.SYSTEM_UNITS
        ]
        data['reminder_lead_choices'] = list(services.REMINDER_LEAD_CHOICES)
        return Response(data)

    def get(self, request):
        return self._response(stammdaten.settings_for(_membership(request).household))

    def patch(self, request):
        settings = stammdaten.settings_for(_membership(request).household)
        serializer = SettingsSerializer(settings, data=request.data, partial=True, context={'request': request})
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return self._response(settings)
