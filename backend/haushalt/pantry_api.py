"""REST-API der Vorräte unter /api/v1/haushalt/vorraete/ (Home Phase 06, docs/home/HOME_PANTRY_MANAGEMENT.md § 4).

Rechte: nur der aktive Haushalt (Querysets + HouseholdScopedPermission, fremde IDs → 404). Erwachsene dürfen alles.
Kind-Konten (Entscheidung 12.12.2026) erfassen Zugang und Verbrauch und nehmen eigene Zugänge/Verbräuche zurück;
Produkte pflegen, korrigieren, entsorgen und umlagern dürfen sie nicht (403).

Fehler: Feldfehler 400 `{"feld": ["…"], "code": "…"}`, geänderter Stand 409 `{"detail", "code": "conflict",
"current"}`. Vorgänge: 201 mit `operation` und `product`; dieselbe `request_id` noch einmal → 200 mit `replayed`."""

from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Prefetch
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import SAFE_METHODS, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.viewsets import GenericViewSet, ModelViewSet, mixins

from core.households import active_household
from core.idempotency import idempotent
from core.permissions import HouseholdScopedPermission
from haushalt import pantry, services, stammdaten, units
from haushalt.models import HomeCategory, HomeUnit, PantryBatch, PantryProduct, StockOperation, StorageLocation
from haushalt.throttling import HaushaltWriteRateThrottle

Kind = StockOperation.Kind
KIND_LABELS = dict(Kind.choices)
STATE_RANK = {'verbrauch_ueberschritten': 0, 'mhd_ueberschritten': 1, 'bald': 2, 'ok': 3, 'keine': 4}


def _membership(request):
    membership = services.membership_for(request.user)
    if membership is None:
        raise ValidationError('Dieses Konto ist noch keinem Haushalt zugeordnet.')
    return membership


def _is_child(request) -> bool:
    return services.is_child_account(services.membership_for(request.user))


def _adults_only(request, message='Kind-Konten können das nicht ändern – frag eine erwachsene Person im Haushalt.'):
    if _is_child(request):
        raise PermissionDenied(message)


class UnitCache:
    """Alle Einheiten des Haushalts einmal laden (keine Abfrage je Produkt)."""

    def __init__(self, household):
        self.household = household
        self._map = {u.key: u for u in units.SYSTEM_UNITS}
        for home_unit in HomeUnit.objects.filter(household=household):
            unit = units.from_model(home_unit)
            self._map[unit.key] = unit

    def get(self, key: str) -> units.Unit:
        return self._map.get(key) or units.system_unit('stueck')


def _context_today(context) -> tuple:
    return context.get('today') or timezone.localdate(), context.get('warn_days', 3)


# ---------------------------------------------------------------------------
# Darstellung
# ---------------------------------------------------------------------------


def batch_data(batch: PantryBatch, unit_cache: UnitCache, product_unit: units.Unit, today, warn_days) -> dict:
    unit = unit_cache.get(batch.unit)
    return {
        'id': batch.pk,
        'product_id': batch.product_id,
        'location_id': batch.location_id,
        'location_name': batch.location.name if batch.location else None,
        'quantity': pantry.plain(batch.quantity),
        'amount': pantry.plain(pantry.from_base(batch.quantity, unit)),
        'unit': batch.unit,
        'unit_symbol': unit.symbol,
        'amount_text': pantry.text(batch.quantity, unit),
        'amount_in_product_unit': pantry.plain(pantry.from_base(batch.quantity, product_unit)),
        'expiry_kind': batch.expiry_kind,
        'expiry_date': batch.expiry_date.isoformat() if batch.expiry_date else None,
        'expiry_state': pantry.expiry_state(batch, today, warn_days),
        'note': batch.note,
        'is_empty': batch.emptied_at is not None,
        'created_at': batch.created_at.isoformat(),
        'updated_at': batch.updated_at.isoformat(),
    }


def product_data(product: PantryProduct, unit_cache: UnitCache, today, warn_days, *, detail=False) -> dict:
    unit = unit_cache.get(product.unit)
    batches = list(product.open_batches) if hasattr(product, 'open_batches') else list(pantry.open_batches(product))
    total = sum((b.quantity for b in batches), Decimal('0'))
    min_base = product.min_stock * unit.factor if product.min_stock is not None else None
    states = [pantry.expiry_state(b, today, warn_days) for b in batches]
    worst = min(states, key=lambda s: STATE_RANK[s]) if states else 'keine'
    dated = sorted((b for b in batches if b.expiry_date), key=lambda b: b.expiry_date)
    data = {
        'id': product.pk,
        'name': product.name,
        'category_id': product.category_id,
        'category_name': product.category.name if product.category else None,
        'unit': product.unit,
        'unit_symbol': unit.symbol,
        'dimension': unit.dimension,
        'description': product.description,
        'min_stock': pantry.plain(product.min_stock) if product.min_stock is not None else None,
        'preferred_location_id': product.preferred_location_id,
        'preferred_location_name': product.preferred_location.name if product.preferred_location else None,
        'is_archived': product.archived_at is not None,
        'archived_at': product.archived_at.isoformat() if product.archived_at else None,
        'version': product.version,
        'total': pantry.plain(pantry.from_base(total, unit)),
        'total_text': pantry.text(total, unit),
        'stock_state': pantry.stock_state(total, min_base),
        'expiry_state': worst,
        'next_expiry': {'date': dated[0].expiry_date.isoformat(), 'kind': dated[0].expiry_kind} if dated else None,
        'batch_count': len(batches),
        'locations': sorted({b.location.name for b in batches if b.location}),
        'location_ids': sorted({b.location_id for b in batches if b.location_id}),
        'created_at': product.created_at.isoformat(),
        'updated_at': product.updated_at.isoformat(),
    }
    if detail:
        ordered = sorted(batches, key=lambda b: (b.expiry_date is None, b.expiry_date or today.max, b.created_at, b.pk))
        data['batches'] = [batch_data(b, unit_cache, unit, today, warn_days) for b in ordered]
        suggested = pantry.suggestion_order(batches, today)
        data['suggested_batch_id'] = suggested[0].pk if suggested else None
    return data


def operation_data(operation: StockOperation, unit_cache: UnitCache, *, user=None, child=False) -> dict:
    movements = list(operation.movements.all())
    product_unit = unit_cache.get(operation.product.unit)
    try:
        reversed_by = operation.reversed_by
    except StockOperation.DoesNotExist:
        reversed_by = None
    can_reverse = operation.kind != Kind.REVERSAL and reversed_by is None and (
        not child or (operation.kind in (Kind.ADD, Kind.CONSUME) and operation.created_by_id == getattr(user, 'pk', None))
    )

    def signed(delta):
        sign = '+' if delta > 0 else '−'
        return f'{sign}{pantry.text(abs(delta), product_unit)}'

    net = sum((m.delta for m in movements), Decimal('0'))
    return {
        'id': operation.pk,
        'uid': str(operation.uid),
        'kind': operation.kind,
        'kind_label': KIND_LABELS[operation.kind],
        'product_id': operation.product_id,
        'product_name': operation.product.name,
        'created_by_name': operation.created_by_name,
        'occurred_at': operation.occurred_at.isoformat(),
        'manual_choice': operation.manual_choice,
        'note': operation.note,
        'origin_type': operation.origin_type,
        'origin_ref': operation.origin_ref,
        'reverses_id': operation.reverses_id,
        'reversed': reversed_by is not None,
        'can_reverse': can_reverse,
        'net_text': signed(net) if net else '±0',
        'movements': [
            {
                'batch_id': m.batch_id,
                'delta': str(m.delta),
                'delta_text': signed(m.delta),
                'location_name': m.location_name,
                'quantity_after_text': pantry.text(m.quantity_after, product_unit),
            }
            for m in movements
        ],
    }


# ---------------------------------------------------------------------------
# Eingaben
# ---------------------------------------------------------------------------


class _HouseholdField(serializers.PrimaryKeyRelatedField):
    def __init__(self, model, **kwargs):
        self.model = model
        self.extra_filter = kwargs.pop('extra_filter', {})
        super().__init__(**kwargs)

    def get_queryset(self):
        household = active_household(self.context['request'].user)
        if not household:
            return self.model.objects.none()
        return self.model.objects.filter(household=household, **self.extra_filter)


class ProductInput(serializers.Serializer):
    name = serializers.CharField(max_length=80)
    category_id = _HouseholdField(HomeCategory, extra_filter={'scope': HomeCategory.Scope.SUPPLY}, required=False, allow_null=True)
    unit = serializers.CharField(max_length=12, required=False)
    description = serializers.CharField(max_length=500, required=False, allow_blank=True)
    min_stock = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    preferred_location_id = _HouseholdField(StorageLocation, required=False, allow_null=True)
    archived = serializers.BooleanField(required=False)
    version = serializers.IntegerField(required=False)

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('Bitte einen Namen eingeben.')
        return value


class AddInput(serializers.Serializer):
    amount = serializers.CharField()
    unit = serializers.CharField(max_length=12, required=False)
    location_id = _HouseholdField(StorageLocation, required=False, allow_null=True)
    expiry_kind = serializers.ChoiceField(choices=PantryBatch.Expiry.values, default=PantryBatch.Expiry.NONE)
    expiry_date = serializers.DateField(required=False, allow_null=True)
    note = serializers.CharField(max_length=200, required=False, allow_blank=True, default='')
    request_id = serializers.CharField(required=False, allow_blank=True, allow_null=True)


class TakeInput(serializers.Serializer):
    kind = serializers.ChoiceField(choices=[Kind.CONSUME, Kind.DISCARD], default=Kind.CONSUME)
    amount = serializers.CharField()
    unit = serializers.CharField(max_length=12, required=False)
    batch_id = serializers.IntegerField(required=False, allow_null=True)
    confirm_use_by = serializers.BooleanField(default=False)
    note = serializers.CharField(max_length=200, required=False, allow_blank=True, default='')
    request_id = serializers.CharField(required=False, allow_blank=True, allow_null=True)


class CorrectInput(serializers.Serializer):
    amount = serializers.CharField()
    unit = serializers.CharField(max_length=12, required=False)
    expected = serializers.DecimalField(max_digits=18, decimal_places=6)
    note = serializers.CharField(max_length=200, required=False, allow_blank=True, default='')
    request_id = serializers.CharField(required=False, allow_blank=True, allow_null=True)


class MoveInput(serializers.Serializer):
    amount = serializers.CharField()
    unit = serializers.CharField(max_length=12, required=False)
    location_id = _HouseholdField(StorageLocation, allow_null=True)
    request_id = serializers.CharField(required=False, allow_blank=True, allow_null=True)


class BatchInput(serializers.Serializer):
    expiry_kind = serializers.ChoiceField(choices=PantryBatch.Expiry.values)
    expiry_date = serializers.DateField(required=False, allow_null=True)
    note = serializers.CharField(max_length=200, required=False, allow_blank=True)


def _pantry_error(error: pantry.PantryError):
    return ValidationError({error.field or 'non_field_errors': [str(error)], 'code': error.code})


def _conflict(error: pantry.Conflict) -> Response:
    return Response({'detail': str(error), 'code': 'conflict', 'current': error.current}, status=status.HTTP_409_CONFLICT)


def _decimal_or_none(value, field: str):
    if value in (None, ''):
        return None
    try:
        amount = units.parse_amount(value)
    except units.QuantityError as error:
        raise ValidationError({field: [str(error)]}) from None
    if amount < 0 or amount >= units.MAX_AMOUNT or amount != amount.quantize(Decimal('0.001')):
        raise ValidationError({field: ['Bitte eine Zahl ab 0 mit höchstens drei Nachkommastellen angeben.']})
    return amount


# ---------------------------------------------------------------------------
# Views
# ---------------------------------------------------------------------------


class _Base:
    permission_classes = [IsAuthenticated, HouseholdScopedPermission]

    def get_throttles(self):
        return [] if self.request.method in SAFE_METHODS else [HaushaltWriteRateThrottle()]

    @property
    def household(self):
        return _membership(self.request).household

    def ctx(self):
        household = self.household
        return {'units': UnitCache(household), 'today': timezone.localdate(), 'warn_days': pantry.warning_days(household)}

    def product_queryset(self, household):
        return PantryProduct.objects.filter(household=household).select_related('category', 'preferred_location').prefetch_related(
            Prefetch('batches', queryset=PantryBatch.objects.filter(emptied_at__isnull=True).select_related('location'), to_attr='open_batches')
        )

    def product_response(self, product_id, code=status.HTTP_200_OK, extra=None):
        c = self.ctx()
        product = self.product_queryset(self.household).get(pk=product_id)
        data = product_data(product, c['units'], c['today'], c['warn_days'], detail=True)
        return Response({**(extra or {}), 'product': data} if extra is not None else data, status=code)

    def result_response(self, result: pantry.Result):
        c = self.ctx()
        operation = StockOperation.objects.select_related('product').prefetch_related('movements').get(pk=result.operation.pk)
        payload = {
            'operation': operation_data(operation, c['units'], user=self.request.user, child=_is_child(self.request)),
            'replayed': not result.created,
        }
        return self.product_response(operation.product_id, status.HTTP_201_CREATED if result.created else status.HTTP_200_OK, payload)


class PantryOverviewView(_Base, APIView):
    """Alles für die Vorratsübersicht in einer Antwort: aktive Produkte mit Bestand und Zustand, Hinweise (bald
    ablaufend, überschritten, niedrig, leer) und die Einstellung „bald“. `?archiviert=1` zeigt das Archiv."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        household = self.household
        stammdaten.ensure_pantry_defaults(household)
        c = self.ctx()
        queryset = self.product_queryset(household)
        queryset = queryset.filter(archived_at__isnull=request.query_params.get('archiviert') != '1')
        products = [product_data(p, c['units'], c['today'], c['warn_days']) for p in queryset]
        hints = {'verbrauch_ueberschritten': [], 'mhd_ueberschritten': [], 'bald': [], 'niedrig': [], 'leer': []}
        if request.query_params.get('archiviert') != '1':
            for p in products:
                if p['expiry_state'] in ('verbrauch_ueberschritten', 'mhd_ueberschritten', 'bald'):
                    hints[p['expiry_state']].append(p['id'])
                if p['stock_state'] in ('niedrig', 'leer'):
                    hints[p['stock_state']].append(p['id'])
        return Response({
            'products': products,
            'hints': hints,
            'warn_days': c['warn_days'],
            'can_manage': not _is_child(request),
            'today': c['today'].isoformat(),
        })


class PantryProductViewSet(_Base, ModelViewSet):
    """Produkte: anlegen, ändern (mit `version` gegen stilles Überschreiben), archivieren, löschen nur ohne Verlauf.
    Aktionen: `zugang/`, `entnehmen/`, `verlauf/`."""

    def get_queryset(self):
        return self.product_queryset(self.household)

    def list(self, request, *args, **kwargs):
        c = self.ctx()
        return Response([product_data(p, c['units'], c['today'], c['warn_days']) for p in self.get_queryset()])

    def retrieve(self, request, *args, **kwargs):
        return self.product_response(self.get_object().pk)

    def _unit_and_min(self, household, data, product=None):
        unit_key = data.get('unit', product.unit if product else 'stueck')
        try:
            unit = pantry.assignable_unit(household, unit_key, product.unit if product else None)
        except pantry.PantryError as error:
            raise _pantry_error(error) from None
        min_stock = _decimal_or_none(data['min_stock'], 'min_stock') if 'min_stock' in data else (product.min_stock if product else None)
        if product and unit_key != product.unit:
            old = pantry.unit_of(household, product.unit)
            if old.dimension != unit.dimension and (product.batches.exists()):
                raise ValidationError({'unit': [f'{product.name} hat schon Bestand in {old.name} – Stück, Gewicht und Volumen '
                                                'lassen sich nicht ineinander umrechnen. Leg dafür ein neues Produkt an.'],
                                       'code': 'incompatible_unit'})
            if old.dimension == unit.dimension and min_stock is not None and 'min_stock' not in data:
                min_stock = (min_stock * old.factor / unit.factor).quantize(Decimal('0.001'))
        return unit_key, min_stock

    def _check_refs(self, data, product=None):
        for field, current in (('category_id', getattr(product, 'category', None)), ('preferred_location_id', getattr(product, 'preferred_location', None))):
            value = data.get(field)
            if value is not None:
                try:
                    stammdaten.check_assignable(value, current)
                except stammdaten.NotAssignable as error:
                    raise ValidationError({field: [str(error)]}) from None

    @idempotent('haushalt.pantry_product.create')
    def create(self, request, *args, **kwargs):
        _adults_only(request)
        household = self.household
        serializer = ProductInput(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        self._check_refs(data)
        unit_key, min_stock = self._unit_and_min(household, data)
        if PantryProduct.objects.filter(household=household).count() >= pantry.MAX_PRODUCTS:
            raise ValidationError([f'Maximal {pantry.MAX_PRODUCTS} Produkte je Haushalt.'])
        try:
            with transaction.atomic():
                product = PantryProduct.objects.create(
                    household=household, name=data['name'], category=data.get('category_id'), unit=unit_key,
                    description=data.get('description', ''), min_stock=min_stock,
                    preferred_location=data.get('preferred_location_id'), created_by=request.user,
                )
        except IntegrityError:
            raise ValidationError({'name': ['Ein Produkt mit diesem Namen gibt es schon (auch im Archiv).']}) from None
        return self.product_response(product.pk, status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        _adults_only(request)
        household = self.household
        product = self.get_object()
        serializer = ProductInput(data=request.data, partial=True, context={'request': request})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if 'version' not in data:
            raise ValidationError({'version': ['Bitte die Seite neu laden und noch einmal speichern.']})
        self._check_refs(data, product)
        try:
            with transaction.atomic():
                locked = PantryProduct.objects.select_for_update().get(pk=product.pk)
                if locked.version != data['version']:
                    c = self.ctx()
                    fresh = self.product_queryset(household).get(pk=product.pk)
                    return Response({
                        'detail': 'Inzwischen hat jemand dieses Produkt geändert. Prüfe den neuen Stand und speichere noch einmal.',
                        'code': 'conflict',
                        'current': product_data(fresh, c['units'], c['today'], c['warn_days'], detail=True),
                    }, status=status.HTTP_409_CONFLICT)
                unit_key, min_stock = self._unit_and_min(household, data, locked)
                for field in ('name', 'description'):
                    if field in data:
                        setattr(locked, field, data[field])
                if 'category_id' in data:
                    locked.category = data['category_id']
                if 'preferred_location_id' in data:
                    locked.preferred_location = data['preferred_location_id']
                if 'archived' in data:
                    locked.archived_at = (locked.archived_at or timezone.now()) if data['archived'] else None
                locked.unit, locked.min_stock = unit_key, min_stock
                locked.version += 1
                locked.save()
        except IntegrityError:
            raise ValidationError({'name': ['Ein Produkt mit diesem Namen gibt es schon (auch im Archiv).']}) from None
        return self.product_response(product.pk)

    def destroy(self, request, *args, **kwargs):
        _adults_only(request)
        product = self.get_object()
        if product.operations.exists():
            return Response({
                'detail': f'„{product.name}“ hat einen Verlauf und lässt sich nur archivieren.',
                'code': 'in_use',
                'usage': {'operations': product.operations.count()},
            }, status=status.HTTP_409_CONFLICT)
        product.batches.all().delete()
        product.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'])
    def zugang(self, request, pk=None):
        product = self.get_object()
        serializer = AddInput(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            result = pantry.add_stock(
                product, request.user, amount=data['amount'], unit=data.get('unit') or product.unit,
                location=data.get('location_id'), expiry_kind=data['expiry_kind'], expiry_date=data.get('expiry_date'),
                note=data.get('note', ''), request_id=pantry.new_request_id(data.get('request_id')),
            )
        except pantry.PantryError as error:
            raise _pantry_error(error) from None
        return self.result_response(result)

    @action(detail=True, methods=['post'])
    def entnehmen(self, request, pk=None):
        product = self.get_object()
        serializer = TakeInput(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data['kind'] == Kind.DISCARD:
            _adults_only(request, 'Kind-Konten können nichts entsorgen – frag eine erwachsene Person im Haushalt.')
        try:
            result = pantry.take(
                product, request.user, kind=data['kind'], amount=data['amount'], unit=data.get('unit') or product.unit,
                batch_id=data.get('batch_id'), confirm_use_by=data['confirm_use_by'], note=data.get('note', ''),
                request_id=pantry.new_request_id(data.get('request_id')),
            )
        except pantry.PantryError as error:
            raise _pantry_error(error) from None
        return self.result_response(result)

    @action(detail=True, methods=['get'])
    def verlauf(self, request, pk=None):
        product = self.get_object()
        return Response(_operations(request, StockOperation.objects.filter(product=product), self.ctx()))


class PantryBatchViewSet(_Base, mixins.RetrieveModelMixin, mixins.UpdateModelMixin, GenericViewSet):
    """Chargen: Haltbarkeit/Notiz ändern; `korrigieren/` und `umlagern/` (nur Erwachsene)."""

    household_field = 'product__household'

    def get_queryset(self):
        return PantryBatch.objects.filter(product__household=self.household).select_related('product', 'location')

    def retrieve(self, request, *args, **kwargs):
        batch = self.get_object()
        c = self.ctx()
        return Response(batch_data(batch, c['units'], c['units'].get(batch.product.unit), c['today'], c['warn_days']))

    def update(self, request, *args, **kwargs):
        _adults_only(request)
        batch = self.get_object()
        serializer = BatchInput(data=request.data, partial=kwargs.get('partial', False))
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            kind, expiry = pantry.validate_expiry(data.get('expiry_kind', batch.expiry_kind), data.get('expiry_date', batch.expiry_date))
        except pantry.PantryError as error:
            raise _pantry_error(error) from None
        with transaction.atomic():
            pantry._lock(batch.product)
            locked = PantryBatch.objects.select_for_update().get(pk=batch.pk)
            locked.expiry_kind, locked.expiry_date = kind, expiry
            if 'note' in data:
                locked.note = data['note']
            locked.save(update_fields=['expiry_kind', 'expiry_date', 'note', 'updated_at'])
        return self.product_response(batch.product_id)

    @action(detail=True, methods=['post'])
    def korrigieren(self, request, pk=None):
        _adults_only(request)
        batch = self.get_object()
        serializer = CorrectInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            result = pantry.correct(batch, request.user, amount=data['amount'], unit=data.get('unit') or batch.unit,
                                    expected=data['expected'], note=data.get('note', ''),
                                    request_id=pantry.new_request_id(data.get('request_id')))
        except pantry.PantryError as error:
            raise _pantry_error(error) from None
        except pantry.Conflict as error:
            return _conflict(error)
        return self.result_response(result)

    @action(detail=True, methods=['post'])
    def umlagern(self, request, pk=None):
        _adults_only(request)
        batch = self.get_object()
        serializer = MoveInput(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            result = pantry.move(batch, request.user, amount=data['amount'], unit=data.get('unit') or batch.unit,
                                 location=data['location_id'], request_id=pantry.new_request_id(data.get('request_id')))
        except pantry.PantryError as error:
            raise _pantry_error(error) from None
        return self.result_response(result)


def _operations(request, queryset, c, limit=200):
    queryset = queryset.select_related('product', 'reversed_by').prefetch_related('movements')[:limit]
    child = _is_child(request)
    return [operation_data(op, c['units'], user=request.user, child=child) for op in queryset]


class StockOperationViewSet(_Base, mixins.ListModelMixin, mixins.RetrieveModelMixin, GenericViewSet):
    """Verlauf aller Vorgänge (neueste zuerst, höchstens 200, `?produkt=<id>`); `zuruecknehmen/` bucht gegen."""

    def get_queryset(self):
        return StockOperation.objects.filter(household=self.household)

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
        product = request.query_params.get('produkt')
        if product:
            if not product.isdigit():
                raise ValidationError({'produkt': ['Ungültige Produkt-ID.']})
            queryset = queryset.filter(product_id=int(product))
        return Response(_operations(request, queryset, self.ctx()))

    def retrieve(self, request, *args, **kwargs):
        operation = self.get_object()
        return Response(_operations(request, StockOperation.objects.filter(pk=operation.pk), self.ctx())[0])

    @action(detail=True, methods=['post'])
    def zuruecknehmen(self, request, pk=None):
        operation = self.get_object()
        if _is_child(request) and not (operation.kind in (Kind.ADD, Kind.CONSUME) and operation.created_by_id == request.user.pk):
            raise PermissionDenied('Kind-Konten können nur eigene Zugänge und Verbräuche zurücknehmen.')
        try:
            result = pantry.reverse(operation, request.user, request_id=pantry.new_request_id(request.data.get('request_id')))
        except pantry.PantryError as error:
            raise _pantry_error(error) from None
        except pantry.Conflict as error:
            return _conflict(error)
        return self.result_response(result)
