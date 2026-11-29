"""Finanzen › Budgets mit eigenem Zeitraum (D28). Rechnung: calculation.period_budget_figures (eine Rechenstelle)."""

from decimal import Decimal

from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from core import registry
from core.idempotency import idempotent

from .calculation import MAX_PERIOD_DAYS, money, period_budget_figures
from .models import Category, PeriodBudget

MAX_AMOUNT = Decimal('999999.99')


def trips_for(user, ids=None) -> list[dict]:
    result: list[dict] = []
    for source in registry.hooks(registry.TRIP_SOURCES):
        result.extend(source(user, ids))
    return result


class PeriodBudgetSerializer(serializers.ModelSerializer):
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal('.01'), max_value=MAX_AMOUNT,
                                      error_messages={'max_value': 'Der Betrag darf höchstens 999.999,99 € betragen.'})
    categories = serializers.PrimaryKeyRelatedField(queryset=Category.objects.none(), many=True, required=False)
    currency = serializers.ChoiceField(choices=['EUR'], default='EUR')
    figures = serializers.SerializerMethodField()
    source_label = serializers.SerializerMethodField()

    class Meta:
        model = PeriodBudget
        fields = ['id', 'title', 'start_date', 'end_date', 'amount', 'currency', 'categories', 'source_type', 'source_id',
                  'warn_percent', 'figures', 'source_label']
        read_only_fields = ['id']

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields['categories'].child_relation.queryset = Category.objects.filter(owner=self.context['request'].user)

    def validate_title(self, value):
        title = ' '.join(value.split())
        if not title:
            raise ValidationError('Gib dem Budget einen Namen.')
        return title

    def validate_warn_percent(self, value):
        if not 1 <= value <= 100:
            raise ValidationError('Die Warnschwelle liegt zwischen 1 und 100 %.')
        return value

    def validate(self, attrs):
        start = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        end = attrs.get('end_date', getattr(self.instance, 'end_date', None))
        if start and end:
            if end < start:
                raise ValidationError({'end_date': 'Das Ende darf nicht vor dem Beginn liegen.'})
            if (end - start).days > MAX_PERIOD_DAYS:
                raise ValidationError({'end_date': 'Ein Budget umfasst höchstens zwei Jahre.'})
        kind = attrs.get('source_type', getattr(self.instance, 'source_type', ''))
        source_id = attrs['source_id'] if 'source_id' in attrs else getattr(self.instance, 'source_id', None)
        if kind == 'TRIP':
            if not source_id or not trips_for(self.context['request'].user, [source_id]):
                raise ValidationError({'source_id': 'Diese Reise gibt es nicht oder du siehst sie nicht.'})
        else:
            attrs['source_id'] = None  # Haushalt: die eigene Person; ohne Zuordnung: nichts
        return attrs

    def get_figures(self, obj):
        f = period_budget_figures(obj, with_history=self.context.get('history', False))
        out = {k: money(f[k]) for k in ('spent', 'refunds', 'planned', 'remaining')}
        out.update(used_percent=f['used_percent'], bound_percent=f['bound_percent'], state=f['state'], finished=f['finished'])
        if 'history' in f:
            out['history'] = f['history']
        return out

    def get_source_label(self, obj):
        if obj.source_type == 'TRIP' and obj.source_id:
            trips = self.context.setdefault('_trips', {})
            if obj.source_id not in trips:
                found = trips_for(self.context['request'].user, [obj.source_id])
                trips[obj.source_id] = found[0]['title'] if found else ''
            return f'Reise „{trips[obj.source_id]}“' if trips[obj.source_id] else 'Reise (nicht mehr sichtbar)'
        if obj.source_type == 'HOUSEHOLD':
            return 'Haushalt'
        return ''


class PeriodBudgetViewSet(viewsets.ModelViewSet):
    """Eigene Budgets mit Zeitraum: Liste mit Kennzahlen, Detail mit Verlauf (`?verlauf=1`), Reisen zur Auswahl."""

    serializer_class = PeriodBudgetSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        return PeriodBudget.objects.filter(owner=self.request.user).prefetch_related('categories')

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['history'] = self.action == 'retrieve' and self.request.query_params.get('verlauf') == '1'
        return context

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)

    @idempotent('finanzen.period_budget.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    @action(detail=False, methods=['get'], url_path='reisen')
    def trips(self, request):
        """Reisen, denen ein Budget zugeordnet werden kann (eigene und mitreisende)."""
        return Response([{**t, 'start_date': t['start_date'].isoformat(), 'end_date': t['end_date'].isoformat()}
                         for t in trips_for(request.user)])
