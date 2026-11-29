"""Wiederkehrende Zahlungen der privaten Finanzen (docs/FINANZEN_V1.md § 3.7, § 7; D21).

Eine Regel erzeugt nie selbst Buchungen. Ihre Vorkommen sind „geplant“ bzw. „fällig“, bis die Person sie bestätigt
(`book`) — dann entsteht genau eine Transaktion mit (Regel, Fälligkeitstag); die Datenbank verhindert eine zweite
(`transaction_occurrence_booked_once`). Änderungen an der Regel wirken nur auf ungebuchte Vorkommen: gebuchte
Transaktionen tragen ihren eigenen Betrag und bleiben unverändert."""

from datetime import date
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from core.idempotency import idempotent

from .calculation import money
from .models import Category, PaymentRule, RuleException, Transaction
from .recurrence import occurrences_for

MAX_AMOUNT = Decimal('999999.99')
MAX_RANGE_DAYS = 731


class PaymentRuleSerializer(serializers.ModelSerializer):
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal('.01'), max_value=MAX_AMOUNT,
                                      error_messages={'max_value': 'Der Betrag darf höchstens 999.999,99 € betragen.'})
    category = serializers.PrimaryKeyRelatedField(queryset=Category.objects.none(), required=False, allow_null=True)
    currency = serializers.ChoiceField(choices=['EUR'], default='EUR')

    class Meta:
        model = PaymentRule
        fields = ['id', 'title', 'type', 'amount', 'currency', 'category', 'frequency', 'anchor_date', 'end_date', 'active',
                  'note', 'source_type', 'source_id', 'created_at', 'updated_at']
        read_only_fields = ['id', 'source_type', 'source_id', 'created_at', 'updated_at']

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields['category'].queryset = Category.objects.filter(owner=self.context['request'].user)

    def validate_title(self, value):
        title = ' '.join(value.split())
        if not title:
            raise ValidationError('Gib der Zahlung einen Namen.')
        return title

    def validate(self, attrs):
        if self.instance is not None and self.instance.source_type == 'CONTRACT':
            locked = [f for f in ('amount', 'frequency', 'anchor_date', 'end_date', 'type') if f in attrs and attrs[f] != getattr(self.instance, f)]
            if locked:
                raise ValidationError({locked[0]: 'Betrag, Rhythmus und Laufzeit kommen aus dem Vertrag — ändere sie unter Verträge & Abos.'})
        anchor = attrs.get('anchor_date', getattr(self.instance, 'anchor_date', None))
        end = attrs['end_date'] if 'end_date' in attrs else getattr(self.instance, 'end_date', None)
        if anchor and end and end < anchor:
            raise ValidationError({'end_date': 'Das Ende darf nicht vor der ersten Zahlung liegen.'})
        return attrs


def occurrence_dto(o):
    return {'rule': o.rule_id, 'title': o.title, 'type': o.type, 'category': o.category_id, 'date': o.date.isoformat(),
            'amount': money(o.amount), 'status': o.status, 'transaction': o.transaction_id,
            'source_type': o.source_type, 'source_id': o.source_id}


def safe_date(raw, field):
    """ISO-Datum oder None; ein formal richtiges, aber unmögliches Datum (Monat 13) ist ein 400, kein 500."""
    try:
        return parse_date(raw or '')
    except ValueError:
        raise ValidationError({field: 'Bitte ein gültiges Datum im Format JJJJ-MM-TT angeben.'})


def _range(params, default_days=92):
    today = timezone.localdate()
    start = safe_date(params.get('from'), 'from') or today.replace(day=1)
    end = safe_date(params.get('to'), 'to')
    end = end if end else date.fromordinal(start.toordinal() + default_days)
    if end < start:
        raise ValidationError({'to': 'Das Ende darf nicht vor dem Anfang liegen.'})
    if (end - start).days > MAX_RANGE_DAYS:
        raise ValidationError({'to': 'Höchstens zwei Jahre auf einmal.'})
    return start, date.fromordinal(end.toordinal() + 1)  # `to` einschließlich


def plan_for(rule, user):
    """(Rhythmus, Anker, Ende, Betrag am Tag) — bei Vertragsregeln live aus dem Vertrag (D27), sonst aus der Regel."""
    from .contracts import SOURCE, contracts_for, schedule

    if rule.source_type == SOURCE and rule.source_id:
        found = contracts_for(user, [rule.source_id])
        plan = schedule(found[0] if found else None, rule)
        if not plan.plannable:
            raise ValidationError({'occurrence_date': 'Der Vertrag oder sein Betrag ist nicht mehr sichtbar.'})
        return plan.frequency, plan.anchor, plan.end, plan.amount_on
    return rule.frequency, rule.anchor_date, rule.end_date, (lambda day: rule.amount)


def _occurrence_date(rule, raw, user=None):
    """Das angefragte Datum muss ein echtes Vorkommen der Regel sein (kein beliebiger Tag)."""
    day = safe_date(raw, 'occurrence_date')
    if day is None:
        raise ValidationError({'occurrence_date': 'Bitte das Datum der Zahlung im Format JJJJ-MM-TT angeben.'})
    from .recurrence import dates_between

    frequency, anchor, end, _ = plan_for(rule, user or rule.owner)
    if day not in set(dates_between(frequency, anchor, end, day, date.fromordinal(day.toordinal() + 1))):
        raise ValidationError({'occurrence_date': 'An diesem Tag ist diese Zahlung nicht fällig.'})
    return day


class PaymentRuleViewSet(viewsets.ModelViewSet):
    serializer_class = PaymentRuleSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        return PaymentRule.objects.filter(owner=self.request.user).select_related('category')

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)

    @idempotent('finanzen.rule.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def perform_destroy(self, instance):
        # Gebuchte Transaktionen bleiben mit Betrag und Datum; sie verlieren nur den Bezug auf die Regel (beide Felder
        # zusammen, Constraint `transaction_rule_with_occurrence`). Regel und Ausnahmen verschwinden.
        with transaction.atomic():
            Transaction.all_objects.filter(rule=instance).update(rule=None, occurrence_date=None)
            instance.delete()

    @action(detail=False, methods=['get'], url_path='vorkommen')
    def occurrences(self, request):
        """Vorkommen aller eigenen Regeln im Zeitraum (`from`, `to` einschließlich; Standard: ab Monatsanfang 3 Monate)."""
        start, end = _range(request.query_params)
        rules = None
        if request.query_params.get('rule'):
            rules = self.get_queryset().filter(pk=request.query_params['rule'])
        return Response([occurrence_dto(o) for o in occurrences_for(request.user, start, end, rules=rules)])

    @action(detail=True, methods=['post'], url_path='bestaetigen')
    @idempotent('finanzen.rule.book')
    def book(self, request, pk=None):
        """Vorkommen bestätigen → genau eine Transaktion (Betrag und Datum optional abweichend, z. B. später abgebucht).
        Ein zweites Bestätigen desselben Vorkommens liefert 409 statt einer zweiten Buchung."""
        rule = self.get_object()
        day = _occurrence_date(rule, request.data.get('occurrence_date'))
        amount = request.data.get('amount')
        try:
            amount = Decimal(str(amount)) if amount not in (None, '') else None
        except Exception:
            raise ValidationError({'amount': 'Bitte einen gültigen Betrag angeben.'})
        if amount is not None and not (Decimal('0.01') <= amount <= MAX_AMOUNT):
            raise ValidationError({'amount': 'Der Betrag muss zwischen 0,01 € und 999.999,99 € liegen.'})
        booked_on = safe_date(request.data.get('date'), 'date') or day
        exception = RuleException.objects.filter(rule=rule, occurrence_date=day).first()
        if exception is not None and exception.action == RuleException.Action.SKIP:
            raise ValidationError({'occurrence_date': 'Diese Zahlung ist ausgesetzt. Nimm das Aussetzen zuerst zurück.'})
        if amount is None:
            amount = exception.amount if exception is not None else plan_for(rule, request.user)[3](day)
        try:
            with transaction.atomic():
                tx = Transaction.objects.create(
                    owner=request.user, created_by=request.user, type=rule.type, amount=amount, datum=booked_on,
                    category=rule.category, description=rule.title, currency='EUR', rule=rule, occurrence_date=day,
                    source=Transaction.Source.RULE,
                )
        except IntegrityError:
            return Response({'detail': 'Diese Zahlung ist schon bestätigt.'}, status=409)
        from .private_api import PrivateTransactionSerializer

        # Ohne oberste `id`: die idempotente Wiederholung prüft Sichtbarkeit über das Regel-Queryset dieses Views.
        return Response({'transaction': PrivateTransactionSerializer(tx, context={'request': request}).data,
                         'rule': rule.pk, 'occurrence_date': day.isoformat()}, status=201)

    @action(detail=True, methods=['post', 'delete'], url_path='aussetzen')
    def skip(self, request, pk=None):
        """Ein Vorkommen aussetzen (POST) oder das Aussetzen zurücknehmen (DELETE). Gebuchte lassen sich nicht aussetzen."""
        rule = self.get_object()
        day = _occurrence_date(rule, request.data.get('occurrence_date') or request.query_params.get('occurrence_date'))
        if request.method == 'DELETE':
            RuleException.objects.filter(rule=rule, occurrence_date=day, action=RuleException.Action.SKIP).delete()
            return Response(status=204)
        if Transaction.objects.filter(rule=rule, occurrence_date=day).exists():
            raise ValidationError({'occurrence_date': 'Diese Zahlung ist schon bestätigt; lösche die Transaktion, wenn sie nicht stattfand.'})
        RuleException.objects.update_or_create(rule=rule, occurrence_date=day,
                                               defaults={'action': RuleException.Action.SKIP, 'amount': None})
        return Response({'occurrence_date': day.isoformat(), 'status': 'skipped'}, status=201)

    @action(detail=False, methods=['post'], url_path='aus-serie')
    def from_series(self, request):
        """Eine als „wiederkehrend“ markierte Transaktion in eine Regel umwandeln (nur auf Wunsch, § 9): Titel, Betrag,
        Kategorie und Tag der jüngsten Buchung; die Markierung der Serie wird entfernt, damit nichts doppelt geplant ist.
        Bestehende Buchungen bleiben unverändert."""
        source = Transaction.objects.filter(owner=request.user, pk=request.data.get('transaction'), type='EXPENSE').first()
        if source is None:
            raise ValidationError({'transaction': 'Transaktion nicht gefunden.'})
        key = ((source.description or '').strip().lower(), source.category_id)
        series = [t for t in Transaction.objects.filter(owner=request.user, type='EXPENSE', recurring=True, category_id=source.category_id)
                  if (t.description or '').strip().lower() == key[0]]
        latest = max(series or [source], key=lambda t: (t.datum, t.pk))
        from .recurrence import add_months

        anchor = add_months(latest.datum, 1)
        with transaction.atomic():
            rule = PaymentRule.objects.create(owner=request.user, title=(latest.description or 'Wiederkehrend').strip()[:120],
                                              type='EXPENSE', amount=latest.amount, category=latest.category,
                                              frequency=PaymentRule.Frequency.MONTHLY, anchor_date=anchor)
            Transaction.objects.filter(pk__in=[t.pk for t in series]).update(recurring=False)
        return Response(PaymentRuleSerializer(rule, context={'request': request}).data, status=201)
