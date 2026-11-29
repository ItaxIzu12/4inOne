"""Finanzen › Verträge & Abos (D27): Ansicht der Verträge aus dem Haushaltsordner mit Kosten, Fristen und Zahlungen.

Angelegt und geändert werden Verträge über die Haushalts-API (`/api/v1/haushalt/ordner/`) — eine Quelle. Hier:
- GET  contracts/                     Liste + Summen (monatlich/jährlich normalisiert, einmalige getrennt)
- POST contracts/{id}/zahlung/        Zahlung in Finanzen planen (Regel anlegen; idempotent, je Vertrag höchstens eine)
- DELETE contracts/{id}/zahlung/      Planung lösen (Regel weg, bestätigte Transaktionen bleiben)"""

from datetime import date, timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .calculation import money
from .contracts import FREQUENCY, SOURCE, contracts_for, monthly_cost, yearly_cost
from .models import PaymentRule, Transaction
from .recurrence import occurrences_for

HORIZON_DAYS = 92


def _iso(value):
    return value.isoformat() if isinstance(value, date) else None


def _visible_contract(user, contract_id):
    found = contracts_for(user, [int(contract_id)]) if str(contract_id).isdigit() else []
    if not found:
        raise NotFound('Vertrag nicht gefunden.')
    return found[0]


class ContractListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user, today = request.user, timezone.localdate()
        contracts = contracts_for(user)
        rules = {r.source_id: r for r in PaymentRule.objects.filter(owner=user, source_type=SOURCE)}
        start = today.replace(day=1)
        upcoming = occurrences_for(user, start, today + timedelta(days=HORIZON_DAYS), rules=list(rules.values()))
        by_rule: dict[int, list] = {}
        for o in upcoming:
            by_rule.setdefault(o.rule_id, []).append(o)
        rows, monthly_total, yearly_total, once_total = [], Decimal('0'), Decimal('0'), Decimal('0')
        for c in contracts:
            rule = rules.get(c['id'])
            monthly, yearly = monthly_cost(c), yearly_cost(c)
            active = c['status'] in ('ACTIVE', 'EXPIRING', 'CANCELLED')  # gekündigt läuft bis zum Ende weiter
            if active and yearly is not None:
                monthly_total += yearly / 12
                yearly_total += yearly
            if active and c['billing_cycle'] == 'ONE_TIME' and c['cost'] is not None:
                once_total += c['cost']
            payments = by_rule.get(rule.pk, []) if rule else []
            rows.append({
                'id': c['id'], 'name': c['name'], 'provider': c['provider'], 'category': c['category'], 'status': c['status'],
                'billing_cycle': c['billing_cycle'], 'cost': money(c['cost']) if c['cost'] is not None else None,
                'cost_visible': c['cost_visible'], 'next_cost': money(c['next_cost']) if c['next_cost'] is not None else None,
                'next_cost_from': _iso(c['next_cost_from']), 'monthly': money(monthly) if monthly is not None else None,
                'yearly': money(yearly) if yearly is not None else None, 'start_date': _iso(c['start_date']),
                'end_date': _iso(c['end_date']), 'auto_renewal': c['auto_renewal'], 'notice_deadline': _iso(c['notice_deadline']),
                'reminder_day': _iso(c['reminder_day']), 'attachment_count': c['attachment_count'],
                'rule': {'id': rule.pk, 'active': rule.active, 'category': rule.category_id} if rule else None,
                'payments': [{'date': o.date.isoformat(), 'amount': money(o.amount), 'status': o.status, 'transaction': o.transaction_id}
                             for o in payments if o.date >= start][:6],
                'plannable': c['cost_visible'] and c['cost'] is not None and c['cost'] > 0 and c['status'] != 'ENDED',
            })
        return Response({
            'contracts': rows,
            'totals': {'monthly': money(monthly_total.quantize(Decimal('0.01'))), 'yearly': money(yearly_total),
                       'one_time': money(once_total), 'active': sum(1 for r in rows if r['status'] in ('ACTIVE', 'EXPIRING', 'CANCELLED')),
                       'hidden_costs': sum(1 for r in rows if not r['cost_visible'])},
        })


class ContractPaymentView(APIView):
    """Zahlung eines Vertrags in Finanzen planen oder lösen. Nur, wer den Betrag sieht (erfasst hat), kann planen."""

    permission_classes = [IsAuthenticated]

    def post(self, request, contract_id):
        contract = _visible_contract(request.user, contract_id)
        if not contract['cost_visible']:
            raise ValidationError({'detail': 'Den Betrag hat jemand anderes eingetragen — nur diese Person kann die Zahlung planen.'})
        if contract['cost'] is None or contract['cost'] <= 0:
            raise ValidationError({'detail': 'Trage im Vertrag zuerst den Betrag ein.'})
        if contract['status'] == 'ENDED':
            raise ValidationError({'detail': 'Der Vertrag ist beendet.'})
        category = request.data.get('category')
        from .models import Category

        category_obj = Category.objects.filter(owner=request.user, pk=category).first() if category else None
        if category and category_obj is None:
            raise ValidationError({'category': 'Kategorie nicht gefunden.'})
        existing = PaymentRule.objects.filter(owner=request.user, source_type=SOURCE, source_id=contract['id']).first()
        if existing is not None:
            return Response({'rule': existing.pk, 'created': False})
        try:
            with transaction.atomic():
                rule = PaymentRule.objects.create(
                    owner=request.user, title=contract['name'][:120], type='EXPENSE', amount=contract['cost'],
                    category=category_obj, frequency=FREQUENCY.get(contract['billing_cycle'], 'MONTHLY'),
                    anchor_date=contract['start_date'] or timezone.localdate().replace(day=1), source_type=SOURCE, source_id=contract['id'],
                )
        except IntegrityError:  # gleichzeitig zweimal: die Datenbank lässt nur eine Regel je Vertrag zu
            rule = PaymentRule.objects.get(owner=request.user, source_type=SOURCE, source_id=contract['id'])
            return Response({'rule': rule.pk, 'created': False})
        return Response({'rule': rule.pk, 'created': True}, status=201)

    def delete(self, request, contract_id):
        rule = PaymentRule.objects.filter(owner=request.user, source_type=SOURCE, source_id=contract_id if str(contract_id).isdigit() else -1).first()
        if rule is None:
            raise NotFound()
        with transaction.atomic():
            Transaction.all_objects.filter(rule=rule).update(rule=None, occurrence_date=None)
            rule.delete()
        return Response(status=204)
