"""Home Phase 07: REST-API für Garantien/Gewährleistung, Wartungspläne, Wartungshistorie und die Inventar-Übersicht
(docs/home/HOME_INVENTORY_MANAGEMENT.md § 4). Gegenstände selbst und ihre Dokumente laufen weiter über `ordner/`.

Alle Endpunkte: angemeldet, kein Kind-Konto (der Haushaltsordner enthält Beträge), Objekt im eigenen Haushalt
(HouseholdScopedPermission über `entry__household`). Fremde IDs → 404.
"""

from __future__ import annotations

import uuid
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework import mixins, serializers, status
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.viewsets import GenericViewSet, ModelViewSet

from core.households import active_household
from core.permissions import HouseholdScopedPermission

from . import inventory, services
from .models import AssetCoverage, FolderEntry, MaintenancePlan, MaintenanceRecord
from .views import NoChildAccount, _WriteThrottleMixin


def _entry_for(request, raw_id) -> FolderEntry:
    """Gegenstand des eigenen Haushalts (nur Art „geraet“), sonst 404 – auch für fremde IDs."""
    try:
        pk = int(raw_id)
    except (TypeError, ValueError):
        raise ValidationError({'entry_id': 'Bitte einen Gegenstand angeben.'}) from None
    entry = FolderEntry.objects.filter(pk=pk, household=active_household(request.user), kind=FolderEntry.Kind.DEVICE).first()
    if entry is None:
        raise NotFound()
    return entry


def _raise(error: inventory.InventoryError):
    raise ValidationError({error.field: [error.message], 'code': error.code})


# ---------------------------------------------------------------------------
# Garantie / Gewährleistung / eigene Fristen
# ---------------------------------------------------------------------------


class CoverageSerializer(serializers.ModelSerializer):
    entry_id = serializers.IntegerField(read_only=True)
    state = serializers.SerializerMethodField()
    days_left = serializers.SerializerMethodField()
    document_ids = serializers.SerializerMethodField()

    class Meta:
        model = AssetCoverage
        fields = ['id', 'entry_id', 'kind', 'title', 'provider', 'start_date', 'end_date', 'terms', 'state', 'days_left',
                  'document_ids', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_state(self, obj) -> str:
        return inventory.coverage_state(obj)

    def get_days_left(self, obj) -> int:
        return (obj.end_date - timezone.localdate()).days

    def get_document_ids(self, obj) -> list[int]:
        return [d.pk for d in obj.documents.all()]

    def validate(self, attrs):
        for field in ('title', 'provider', 'terms'):
            if field in attrs:
                attrs[field] = attrs[field].strip()
        start = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        end = attrs.get('end_date', getattr(self.instance, 'end_date', None))
        if end is None:
            raise ValidationError({'end_date': 'Bitte das Enddatum angeben.'})
        if start and end < start:
            raise ValidationError({'end_date': 'Das Ende darf nicht vor dem Beginn liegen.'})
        today = timezone.localdate()
        if end.year > today.year + 50 or (start and start.year < today.year - inventory.MAX_BACKDATE_YEARS):
            raise ValidationError({'end_date': 'Dieses Datum ist nicht plausibel.'})
        kind = attrs.get('kind', getattr(self.instance, 'kind', None))
        if kind == AssetCoverage.Kind.CUSTOM and not attrs.get('title', getattr(self.instance, 'title', '')):
            raise ValidationError({'title': 'Bitte der Frist einen Namen geben.'})
        return attrs


class CoverageViewSet(_WriteThrottleMixin, ModelViewSet):
    """`inventar/fristen/` (`?gegenstand=`): Garantien, Gewährleistung und eigene Fristen eines Gegenstands."""

    serializer_class = CoverageSerializer
    permission_classes = [IsAuthenticated, NoChildAccount, HouseholdScopedPermission]
    household_field = 'entry__household'
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        qs = AssetCoverage.objects.filter(entry__household=active_household(self.request.user)).prefetch_related('documents')
        if self.action == 'list' and self.request.query_params.get('gegenstand'):
            qs = qs.filter(entry_id=_entry_for(self.request, self.request.query_params['gegenstand']).pk)
        return qs

    def perform_create(self, serializer):
        entry = _entry_for(self.request, self.request.data.get('entry_id'))
        with transaction.atomic():
            FolderEntry.objects.select_for_update().get(pk=entry.pk)
            if AssetCoverage.objects.filter(entry=entry).count() >= inventory.MAX_COVERAGES:
                raise ValidationError([f'Höchstens {inventory.MAX_COVERAGES} Fristen je Gegenstand.'])
            serializer.save(entry=entry, created_by=self.request.user)
            inventory.sync_mirrors(entry)

    def perform_update(self, serializer):
        coverage = serializer.save(legacy=False)  # einmal in der neuen Ansicht bearbeitet = keine Altgarantie mehr
        inventory.sync_mirrors(coverage.entry)

    def perform_destroy(self, instance):
        entry = instance.entry
        instance.delete()  # zugeordnete Dokumente bleiben am Gegenstand (SET_NULL)
        inventory.sync_mirrors(entry)


# ---------------------------------------------------------------------------
# Wartungspläne
# ---------------------------------------------------------------------------


class MaintenancePlanSerializer(serializers.ModelSerializer):
    entry_id = serializers.IntegerField(read_only=True)
    entry_name = serializers.CharField(source='entry.name', read_only=True)
    state = serializers.SerializerMethodField()
    preview = serializers.SerializerMethodField()
    archived = serializers.BooleanField(write_only=True, required=False)
    is_archived = serializers.SerializerMethodField()

    class Meta:
        model = MaintenancePlan
        fields = ['id', 'entry_id', 'entry_name', 'title', 'mode', 'interval_days', 'interval_months', 'start_date',
                  'next_due', 'last_done', 'reminder_days', 'notes', 'archived', 'is_archived', 'archived_at', 'version',
                  'state', 'preview', 'created_at', 'updated_at']
        read_only_fields = ['id', 'start_date', 'archived_at', 'created_at', 'updated_at']

    def get_state(self, obj) -> str:
        return inventory.maintenance_state(obj)

    def get_preview(self, obj) -> list[str]:
        return [d.isoformat() for d in inventory.preview(obj)]

    def get_is_archived(self, obj) -> bool:
        return obj.archived_at is not None

    def validate_title(self, value):
        value = value.strip()
        if not value:
            raise ValidationError('Bitte der Wartung einen Namen geben.')
        return value

    def validate_reminder_days(self, value):
        if value is not None and value > 60:
            raise ValidationError('Die Erinnerung geht höchstens 60 Tage vorher.')
        return value

    def validate(self, attrs):
        instance = self.instance
        if instance is not None:
            if 'version' not in self.initial_data:
                raise ValidationError({'version': 'Bitte die Seite neu laden und noch einmal speichern.'})
            if int(self.initial_data['version']) != instance.version:
                raise _Conflict(MaintenancePlanSerializer(instance, context=self.context).data)
        mode = attrs.get('mode', getattr(instance, 'mode', MaintenancePlan.Mode.COMPLETION))
        days = attrs.get('interval_days', getattr(instance, 'interval_days', None))
        months = attrs.get('interval_months', getattr(instance, 'interval_months', None))
        if 'interval_days' in attrs and attrs['interval_days'] and 'interval_months' not in attrs:
            months = None
        if 'interval_months' in attrs and attrs['interval_months'] and 'interval_days' not in attrs:
            days = None
        try:
            attrs['interval_days'], attrs['interval_months'] = inventory.validate_interval(mode, days, months)
            if 'last_done' in attrs:
                inventory.validate_past_day(attrs['last_done'], 'last_done', 'Die letzte Wartung')
        except inventory.InventoryError as error:
            raise ValidationError({error.field: error.message}) from None
        next_due = attrs.get('next_due', getattr(instance, 'next_due', None))
        last = attrs.get('last_done', getattr(instance, 'last_done', None))
        if next_due is None and mode != MaintenancePlan.Mode.ONCE:
            # Ohne Angabe: letzte Wartung + Intervall, sonst ab heute ein Intervall
            from . import recurrence

            base = last or timezone.localdate()
            attrs['next_due'] = recurrence.after_completion(base, attrs['interval_days'], attrs['interval_months'])
        elif next_due is None and instance is None:
            raise ValidationError({'next_due': 'Bitte den Termin der Wartung angeben.'})
        if next_due is not None and next_due.year > timezone.localdate().year + 20:
            raise ValidationError({'next_due': 'Dieser Termin liegt zu weit in der Zukunft.'})
        # „Nach Kalender“: die Serie läuft ab dem (neuen) Termin
        if mode == MaintenancePlan.Mode.CALENDAR and ('next_due' in attrs or 'mode' in attrs or instance is None
                                                      or 'interval_days' in self.initial_data or 'interval_months' in self.initial_data):
            attrs['start_date'] = attrs.get('next_due', next_due)
        elif mode != MaintenancePlan.Mode.CALENDAR:
            attrs['start_date'] = None
        return attrs

    def update(self, instance, validated_data):
        archived = validated_data.pop('archived', None)
        if archived is not None:
            validated_data['archived_at'] = (instance.archived_at or timezone.now()) if archived else None
        validated_data['version'] = instance.version + 1
        validated_data['legacy'] = False
        return super().update(instance, validated_data)


class _Conflict(Exception):
    def __init__(self, current):
        self.current = current


class MaintenancePlanViewSet(_WriteThrottleMixin, ModelViewSet):
    """`inventar/wartungen/` (`?gegenstand=`, `?anstehend=<Tage>`): Wartungspläne; `{id}/erledigt/` schließt einen
    Termin mit Historieneintrag ab."""

    serializer_class = MaintenancePlanSerializer
    permission_classes = [IsAuthenticated, NoChildAccount, HouseholdScopedPermission]
    household_field = 'entry__household'
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        qs = MaintenancePlan.objects.filter(entry__household=active_household(self.request.user)).select_related('entry')
        if self.action == 'list':
            params = self.request.query_params
            if params.get('gegenstand'):
                qs = qs.filter(entry_id=_entry_for(self.request, params['gegenstand']).pk)
            if params.get('anstehend'):
                try:
                    days = max(0, min(int(params['anstehend']), 366))
                except ValueError:
                    days = 30
                ids = [p.pk for p in inventory.upcoming_maintenance(active_household(self.request.user).pk, days=days)]
                qs = qs.filter(pk__in=ids).order_by('next_due', 'id')
        return qs

    def handle_exception(self, exc):
        if isinstance(exc, _Conflict):
            return Response({'detail': 'Inzwischen hat jemand diese Wartung geändert. Prüfe den neuen Stand.',
                             'code': 'conflict', 'current': exc.current}, status=status.HTTP_409_CONFLICT)
        return super().handle_exception(exc)

    def perform_create(self, serializer):
        entry = _entry_for(self.request, self.request.data.get('entry_id'))
        with transaction.atomic():
            FolderEntry.objects.select_for_update().get(pk=entry.pk)
            if MaintenancePlan.objects.filter(entry=entry, archived_at__isnull=True).count() >= inventory.MAX_PLANS:
                raise ValidationError([f'Höchstens {inventory.MAX_PLANS} Wartungen je Gegenstand.'])
            serializer.save(entry=entry, created_by=self.request.user)
            inventory.sync_mirrors(entry)

    def perform_update(self, serializer):
        plan = serializer.save()
        inventory.sync_mirrors(plan.entry)

    def perform_destroy(self, instance):
        # Mit Historie nur archivieren – erledigte Wartungen bleiben nachvollziehbar
        if instance.records.exists():
            raise _InUse()
        entry = instance.entry
        instance.delete()
        inventory.sync_mirrors(entry)

    @action(detail=True, methods=['post'])
    def erledigt(self, request, pk=None):
        plan = self.get_object()
        data = CompleteInput(data=request.data)
        data.is_valid(raise_exception=True)
        v = data.validated_data
        try:
            done_on = inventory.validate_past_day(v.get('done_on') or timezone.localdate(), 'done_on', 'Das Datum')
            cost = inventory.validate_price(v.get('cost'), 'cost')
            currency = inventory.validate_currency(v.get('currency') or ('EUR' if cost is not None else ''), 'currency')
            result = inventory.complete(plan.pk, plan.entry.household_id, request.user, done_on=done_on, cost=cost,
                                        currency=currency, performed_by=v.get('performed_by', '').strip(),
                                        note=v.get('note', '').strip(), request_id=v.get('request_id'))
        except inventory.InventoryError as error:
            _raise(error)
        plan.refresh_from_db()
        return Response(
            {'record': record_data(result.record, request.user), 'plan': MaintenancePlanSerializer(plan, context=self.get_serializer_context()).data,
             'replayed': not result.created},
            status=status.HTTP_201_CREATED if result.created else status.HTTP_200_OK,
        )


class _InUse(ValidationError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self):
        super().__init__({'detail': 'Diese Wartung hat schon eine Historie. Archiviere sie stattdessen.', 'code': 'in_use'})


class CompleteInput(serializers.Serializer):
    done_on = serializers.DateField(required=False, allow_null=True)
    cost = serializers.DecimalField(max_digits=12, decimal_places=4, required=False, allow_null=True)
    currency = serializers.CharField(max_length=3, required=False, allow_blank=True)
    performed_by = serializers.CharField(max_length=120, required=False, allow_blank=True)
    note = serializers.CharField(max_length=1000, required=False, allow_blank=True)
    request_id = serializers.UUIDField(required=False, allow_null=True)


# ---------------------------------------------------------------------------
# Wartungshistorie
# ---------------------------------------------------------------------------


def record_data(record: MaintenanceRecord, user) -> dict:
    # Kosten privat wie alle Beträge im Ordner: nur wer sie erfasst hat (ältere ohne Person: Admin)
    visible = record.created_by_id == getattr(user, 'pk', None) or (
        record.created_by_id is None and services.is_household_admin(record.household_id, user)
    )
    return {
        'id': record.pk, 'uid': str(record.uid), 'entry_id': record.entry_id, 'plan_id': record.plan_id,
        'plan_title': record.plan_title, 'done_on': record.done_on.isoformat(),
        'due_date': record.due_date.isoformat() if record.due_date else None,
        'cost': str(record.cost) if visible and record.cost is not None else None, 'cost_visible': visible,
        'currency': record.currency if visible else '', 'performed_by': record.performed_by, 'note': record.note,
        'created_by_name': record.created_by_name, 'created_at': record.created_at.isoformat(),
        'document_ids': [d.pk for d in record.documents.all()],
    }


class MaintenanceRecordViewSet(_WriteThrottleMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin,
                               mixins.DestroyModelMixin, GenericViewSet):
    """`inventar/wartungsnachweise/` (`?gegenstand=`): erledigte Wartungen. Löschen = „Rückgängig“: war es der
    jüngste Eintrag eines Plans, gilt dessen Stand von davor wieder."""

    permission_classes = [IsAuthenticated, NoChildAccount, HouseholdScopedPermission]
    household_field = 'household'

    def get_queryset(self):
        qs = (MaintenanceRecord.objects.filter(household=active_household(self.request.user))
              .select_related('entry').prefetch_related('documents'))
        if self.action == 'list' and self.request.query_params.get('gegenstand'):
            qs = qs.filter(entry_id=_entry_for(self.request, self.request.query_params['gegenstand']).pk)
        return qs

    def list(self, request, *args, **kwargs):
        return Response([record_data(r, request.user) for r in self.get_queryset()[:200]])

    def retrieve(self, request, *args, **kwargs):
        return Response(record_data(self.get_object(), request.user))

    def perform_destroy(self, instance):
        inventory.undo(instance)


# ---------------------------------------------------------------------------
# Übersicht
# ---------------------------------------------------------------------------


class InventoryOverviewView(APIView):
    """`inventar/`: anstehende Wartungen (30 Tage, inkl. überfällig) und bald endende Fristen (60 Tage) des Haushalts –
    für die Karte „Im Blick behalten“. Die Gegenstände selbst liefert `ordner/`."""

    permission_classes = [IsAuthenticated, NoChildAccount]

    def get(self, request):
        household = active_household(request.user)
        if household is None:
            return Response({'maintenance': [], 'coverages': [], 'today': timezone.localdate().isoformat()})
        today = timezone.localdate()
        plans = inventory.upcoming_maintenance(household.pk, today, 30)
        coverages = (AssetCoverage.objects.filter(
            entry__household=household, entry__archived_at__isnull=True, end_date__gte=today,
            end_date__lte=today + timedelta(days=inventory.COVERAGE_WARN_DAYS),
        ).exclude(entry__status=FolderEntry.Status.RETIRED).select_related('entry').order_by('end_date'))
        return Response({
            'maintenance': [
                {'id': p.pk, 'entry_id': p.entry_id, 'entry_name': p.entry.name, 'title': p.title,
                 'next_due': p.next_due.isoformat(), 'state': inventory.maintenance_state(p, today)}
                for p in plans
            ],
            'coverages': [
                {'id': c.pk, 'entry_id': c.entry_id, 'entry_name': c.entry.name, 'kind': c.kind, 'title': c.title,
                 'end_date': c.end_date.isoformat(), 'days_left': (c.end_date - today).days}
                for c in coverages
            ],
            'today': today.isoformat(),
        })


def new_request_id() -> uuid.UUID:
    return uuid.uuid4()
