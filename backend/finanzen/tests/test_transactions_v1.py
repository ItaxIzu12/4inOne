"""Finanzen › Transaktionen V1 (docs/FINANZEN_V1.md § 3, § 6, § 7; D21, D23, D26).

Erstattungen, wiederkehrende Zahlungen (geplant → bestätigt, aussetzen, Doppelbuchung), Suche/Filter/Sortierung/
Seiten, CSV-Export mit Schutz vor Formel-Injektion, Belege und Berechtigungen. Anna und Ben sind getrennte Personen."""

import io
from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient

from finanzen.calculation import month_figures
from finanzen.models import Category, FinanceAttachment, MonthlyBudget, PaymentRule, Transaction
from finanzen.recurrence import add_months, dates_between
from finanzen.services import month_bounds

pytestmark = pytest.mark.django_db

BASE = '/api/v1/finanzen/private/'
PDF = b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n'


@pytest.fixture(autouse=True)
def private_media(tmp_path, settings):
    settings.PRIVATE_MEDIA_ROOT = tmp_path / 'private'


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='irrelevant-1A')


def _client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


@pytest.fixture
def people():
    anna, ben = _user('anna'), _user('ben')
    food = Category.objects.create(owner=anna, name='Lebensmittel')
    fun = Category.objects.create(owner=anna, name='Freizeit')
    ben_cat = Category.objects.create(owner=ben, name='Ben')
    return {'anna': anna, 'ben': ben, 'a': _client(anna), 'b': _client(ben), 'food': food, 'fun': fun, 'ben_cat': ben_cat}


def _tx(user, amount, kind='EXPENSE', day=None, category=None, note=''):
    return Transaction.objects.create(owner=user, type=kind, amount=Decimal(amount), datum=day or timezone.localdate(),
                                      category=category, description=note)


# --------------------------------------------------------------------------- Erstattungen (D23)


def test_refund_takes_the_category_of_its_expense_and_reduces_spending(people):
    today = timezone.localdate()
    shoes = _tx(people['anna'], '100.00', category=people['fun'], note='Schuhe')
    r = people['a'].post(BASE + 'transactions/', {'type': 'REFUND', 'amount': '30.00', 'date': today.isoformat(),
                                                  'refund_of': shoes.pk, 'note': 'Rückgabe'}, format='json')
    assert r.status_code == 201, r.data
    assert r.data['category'] == people['fun'].pk and r.data['refund_of'] == shoes.pk
    start, end = month_bounds(today)
    MonthlyBudget.objects.create(owner=people['anna'], month=today.replace(day=1), open_ended=True, amount=Decimal('500'))
    figures = month_figures(people['anna'], start, end)
    assert figures['refunds'] == Decimal('30.00')
    assert figures['spent'] == Decimal('70.00')
    assert figures['available'] == Decimal('430.00')
    summary = people['a'].get(BASE + 'summary/').data
    assert [(c['name'], c['amount']) for c in summary['categories']] == [('Freizeit', '70.00')]


def test_refunds_cannot_exceed_the_expense_and_must_refer_to_own_expenses(people):
    shoes = _tx(people['anna'], '100.00', category=people['fun'])
    url, today = BASE + 'transactions/', timezone.localdate().isoformat()
    assert people['a'].post(url, {'type': 'REFUND', 'amount': '80.00', 'date': today, 'refund_of': shoes.pk}, format='json').status_code == 201
    too_much = people['a'].post(url, {'type': 'REFUND', 'amount': '20.01', 'date': today, 'refund_of': shoes.pk}, format='json')
    assert too_much.status_code == 400 and 'noch 20,00 €' in str(too_much.data['amount'])
    foreign = people['b'].post(url, {'type': 'REFUND', 'amount': '1.00', 'date': today, 'refund_of': shoes.pk}, format='json')
    assert foreign.status_code == 400 and 'refund_of' in foreign.data
    wrong_type = people['a'].post(url, {'type': 'EXPENSE', 'amount': '1.00', 'date': today, 'refund_of': shoes.pk,
                                        'category': people['food'].pk}, format='json')
    assert wrong_type.status_code == 400


def test_refund_larger_than_category_spending_never_makes_spending_negative(people):
    today = timezone.localdate()
    _tx(people['anna'], '20.00', category=people['food'])
    people['a'].post(BASE + 'transactions/', {'type': 'REFUND', 'amount': '50.00', 'date': today.isoformat(),
                                              'category': people['food'].pk}, format='json')
    start, end = month_bounds(today)
    assert month_figures(people['anna'], start, end)['spent'] == Decimal('0.00')


def test_a_deleted_expense_no_longer_counts(people):
    today = timezone.localdate()
    row = _tx(people['anna'], '40.00', category=people['food'])
    start, end = month_bounds(today)
    assert month_figures(people['anna'], start, end)['spent'] == Decimal('40.00')
    assert people['a'].delete(f"{BASE}transactions/{row.pk}/").status_code == 204
    assert month_figures(people['anna'], start, end)['spent'] == Decimal('0.00')


# --------------------------------------------------------------------------- Wiederkehrende Zahlungen (D21)


def test_month_end_rule_returns_to_the_anchor_day():
    assert list(dates_between('MONTHLY', date(2027, 1, 31), None, date(2027, 1, 1), date(2027, 6, 1))) == [
        date(2027, 1, 31), date(2027, 2, 28), date(2027, 3, 31), date(2027, 4, 30), date(2027, 5, 31)]
    assert add_months(date(2028, 1, 31), 1) == date(2028, 2, 29)
    assert list(dates_between('YEARLY', date(2024, 2, 29), None, date(2025, 1, 1), date(2029, 1, 1))) == [
        date(2025, 2, 28), date(2026, 2, 28), date(2027, 2, 28), date(2028, 2, 29)]
    assert list(dates_between('QUARTERLY', date(2027, 1, 15), date(2027, 7, 15), date(2027, 1, 1), date(2028, 1, 1))) == [
        date(2027, 1, 15), date(2027, 4, 15), date(2027, 7, 15)]
    assert list(dates_between('WEEKLY', date(2027, 3, 1), None, date(2027, 3, 10), date(2027, 3, 23))) == [date(2027, 3, 15), date(2027, 3, 22)]
    assert list(dates_between('ONCE', date(2027, 3, 1), None, date(2027, 1, 1), date(2028, 1, 1))) == [date(2027, 3, 1)]


def _rule(people, **extra):
    today = timezone.localdate()
    body = {'title': 'Miete', 'type': 'EXPENSE', 'amount': '820.00', 'category': people['food'].pk,
            'frequency': 'MONTHLY', 'anchor_date': today.replace(day=1).isoformat(), **extra}
    r = people['a'].post(BASE + 'rules/', body, format='json')
    assert r.status_code == 201, r.data
    return r.data


def test_rule_occurrence_is_planned_until_confirmed_then_counted_once(people):
    today = timezone.localdate()
    nxt = add_months(today.replace(day=1), 1)
    MonthlyBudget.objects.create(owner=people['anna'], month=today.replace(day=1), open_ended=True, amount=Decimal('2000'))
    rule = _rule(people, anchor_date=nxt.isoformat())
    summary = people['a'].get(BASE + 'summary/', {'month': nxt.strftime('%Y-%m')}).data
    assert [(i['kind'], i['amount']) for i in summary['planned_items']] == [('RULE', '820.00')]
    assert summary['available'] == '1180.00'

    url = f"{BASE}rules/{rule['id']}/bestaetigen/"
    booked = people['a'].post(url, {'occurrence_date': nxt.isoformat()}, format='json')
    assert booked.status_code == 201, booked.data
    assert booked.data['transaction']['source'] == 'RULE' and booked.data['transaction']['rule'] == rule['id']
    again = people['a'].post(url, {'occurrence_date': nxt.isoformat()}, format='json')
    assert again.status_code == 409
    assert Transaction.objects.filter(rule_id=rule['id']).count() == 1
    summary = people['a'].get(BASE + 'summary/', {'month': nxt.strftime('%Y-%m')}).data
    assert [i['kind'] for i in summary['planned_items']] == ['TRANSACTION']  # gebucht mit späterem Datum = geplant, einmal
    assert summary['available'] == '1180.00'


def test_confirming_is_idempotent_with_the_same_key(people):
    rule = _rule(people)
    day = timezone.localdate().replace(day=1).isoformat()
    url = f"{BASE}rules/{rule['id']}/bestaetigen/"
    first = people['a'].post(url, {'occurrence_date': day}, format='json', HTTP_IDEMPOTENCY_KEY='book-1-abcdefgh')
    second = people['a'].post(url, {'occurrence_date': day}, format='json', HTTP_IDEMPOTENCY_KEY='book-1-abcdefgh')
    assert first.status_code == 201 and second.status_code == 201
    assert first.data['transaction']['id'] == second.data['transaction']['id'] and second['Idempotent-Replay'] == 'true'
    assert Transaction.objects.filter(rule_id=rule['id']).count() == 1


def test_only_real_occurrences_can_be_confirmed_or_skipped(people):
    rule = _rule(people)
    wrong = timezone.localdate().replace(day=1) + timedelta(days=3)
    r = people['a'].post(f"{BASE}rules/{rule['id']}/bestaetigen/", {'occurrence_date': wrong.isoformat()}, format='json')
    assert r.status_code == 400 and 'nicht fällig' in str(r.data)


def test_skipped_occurrence_is_neither_planned_nor_bookable_until_unskipped(people):
    today = timezone.localdate()
    nxt = add_months(today.replace(day=1), 1)
    rule = _rule(people, anchor_date=nxt.isoformat())
    skip = f"{BASE}rules/{rule['id']}/aussetzen/"
    assert people['a'].post(skip, {'occurrence_date': nxt.isoformat()}, format='json').status_code == 201
    occ = people['a'].get(f'{BASE}rules/vorkommen/', {'from': nxt.isoformat(), 'to': nxt.isoformat()}).data
    assert [o['status'] for o in occ] == ['skipped']
    assert people['a'].get(BASE + 'summary/', {'month': nxt.strftime('%Y-%m')}).data['planned_items'] == []
    assert people['a'].post(f"{BASE}rules/{rule['id']}/bestaetigen/", {'occurrence_date': nxt.isoformat()}, format='json').status_code == 400
    assert people['a'].delete(f"{skip}?occurrence_date={nxt.isoformat()}").status_code == 204
    occ = people['a'].get(f'{BASE}rules/vorkommen/', {'from': nxt.isoformat(), 'to': nxt.isoformat()}).data
    assert [o['status'] for o in occ] == ['planned']


def test_changing_a_rule_never_changes_confirmed_transactions(people):
    rule = _rule(people)
    day = timezone.localdate().replace(day=1)
    booked = people['a'].post(f"{BASE}rules/{rule['id']}/bestaetigen/", {'occurrence_date': day.isoformat()}, format='json').data
    assert people['a'].patch(f"{BASE}rules/{rule['id']}/", {'amount': '900.00', 'title': 'Miete neu'}, format='json').status_code == 200
    tx = Transaction.objects.get(pk=booked['transaction']['id'])
    assert tx.amount == Decimal('820.00') and tx.description == 'Miete'
    assert people['a'].delete(f"{BASE}rules/{rule['id']}/").status_code == 204
    tx.refresh_from_db()
    assert tx.rule_id is None and tx.amount == Decimal('820.00')


def test_past_months_never_plan_rule_occurrences(people):
    rule = _rule(people, anchor_date=date(timezone.localdate().year - 1, 1, 1).isoformat())
    start, end = month_bounds(date(timezone.localdate().year - 1, 3, 1))
    assert month_figures(people['anna'], start, end)['planned'] == Decimal('0.00')
    occ = people['a'].get(f'{BASE}rules/vorkommen/', {'from': start.isoformat(), 'to': (end - timedelta(days=1)).isoformat(), 'rule': rule['id']}).data
    assert [o['status'] for o in occ] == ['due']  # sichtbar als fällig, zählt aber nicht als geplant


def test_restoring_a_deleted_booking_after_rebooking_is_refused(people):
    rule = _rule(people)
    day = timezone.localdate().replace(day=1).isoformat()
    url = f"{BASE}rules/{rule['id']}/bestaetigen/"
    first = people['a'].post(url, {'occurrence_date': day}, format='json').data
    people['a'].delete(f"{BASE}transactions/{first['transaction']['id']}/")
    assert people['a'].post(url, {'occurrence_date': day}, format='json').status_code == 201
    assert people['a'].post(f"{BASE}transactions/{first['transaction']['id']}/wiederherstellen/").status_code == 409


def test_series_becomes_a_rule_and_stops_being_planned_twice(people):
    today = timezone.localdate()
    last = add_months(today.replace(day=1), -1).replace(day=3)
    old = _tx(people['anna'], '49.99', day=last, category=people['food'], note='Strom')
    Transaction.objects.filter(pk=old.pk).update(recurring=True)
    r = people['a'].post(BASE + 'rules/aus-serie/', {'transaction': old.pk}, format='json')
    assert r.status_code == 201, r.data
    assert r.data['title'] == 'Strom' and r.data['amount'] == '49.99' and r.data['anchor_date'] == add_months(last, 1).isoformat()
    old.refresh_from_db()
    assert old.recurring is False
    planned = people['a'].get(BASE + 'summary/').data['planned_items']
    assert [i['kind'] for i in planned if i['title'] == 'Strom'] in (['RULE'], [])  # nie RECURRING und RULE zugleich


def test_rules_are_private(people):
    rule = _rule(people)
    assert people['b'].get(f"{BASE}rules/{rule['id']}/").status_code == 404
    assert people['b'].post(f"{BASE}rules/{rule['id']}/bestaetigen/", {'occurrence_date': rule['anchor_date']}, format='json').status_code == 404
    assert people['b'].get(f'{BASE}rules/vorkommen/').data == []
    foreign_cat = people['a'].post(BASE + 'rules/', {'title': 'X', 'amount': '1.00', 'frequency': 'MONTHLY',
                                                     'anchor_date': rule['anchor_date'], 'category': people['ben_cat'].pk}, format='json')
    assert foreign_cat.status_code == 400
    assert APIClient().get(f'{BASE}rules/').status_code in (401, 403)


# --------------------------------------------------------------------------- Suche, Filter, Sortierung, Seiten


def test_search_filter_sort_and_pages(people):
    today = timezone.localdate()
    for i in range(7):
        _tx(people['anna'], f'{10 + i}.00', day=today - timedelta(days=i), category=people['food'], note=f'Einkauf {i}')
    _tx(people['anna'], '3000.00', kind='INCOME', day=today, category=people['fun'], note='Gehalt')
    _tx(people['anna'], '5.00', day=today + timedelta(days=5), category=people['fun'], note='Kino geplant')
    _tx(people['ben'], '99.00', category=people['ben_cat'], note='Einkauf Ben')
    url = BASE + 'transactions/'
    assert len(people['a'].get(url).data) == 9  # ohne Parameter vollständig wie bisher
    page = people['a'].get(url, {'page_size': 3, 'type': 'EXPENSE', 'ordering': '-amount'}).data
    assert page['count'] == 8 and len(page['results']) == 3 and page['next']
    assert [r['amount'] for r in page['results']] == ['16.00', '15.00', '14.00']
    assert [r['note'] for r in people['a'].get(url, {'q': 'gehalt'}).data] == ['Gehalt']
    assert [r['note'] for r in people['a'].get(url, {'q': 'freizeit'}).data] == ['Kino geplant', 'Gehalt']  # Kategoriename
    assert [r['note'] for r in people['a'].get(url, {'status': 'planned'}).data] == ['Kino geplant']
    ranged = people['a'].get(url, {'from': (today - timedelta(days=1)).isoformat(), 'to': today.isoformat(), 'category': people['food'].pk}).data
    assert sorted(r['note'] for r in ranged) == ['Einkauf 0', 'Einkauf 1']
    assert 'Einkauf Ben' not in str(people['a'].get(url, {'q': 'Einkauf', 'page_size': 50}).data)
    for bad in ({'ordering': 'secret'}, {'type': 'X'}, {'status': 'x'}, {'from': '2027-13-01'}, {'to': 'gestern'}, {'category': 'abc'}):
        assert people['a'].get(url, bad).status_code == 400, bad


# --------------------------------------------------------------------------- CSV-Export


def test_csv_export_neutralises_formulas_and_contains_only_own_rows(people):
    _tx(people['anna'], '12.50', category=people['food'], note='=HYPERLINK("http://x")')
    _tx(people['anna'], '1.00', category=people['food'], note='+SUM(A1)')
    _tx(people['ben'], '99.00', category=people['ben_cat'], note='Ben geheim')
    r = people['a'].get(BASE + 'transactions/export/')
    assert r.status_code == 200 and r['Content-Type'].startswith('text/csv')
    assert 'attachment;' in r['Content-Disposition'] and r['Cache-Control'] == 'no-store'
    text = r.content.decode('utf-8')
    assert text.startswith('﻿Datum;Art;Kategorie;Text;Betrag (EUR);Status;Herkunft')
    assert '"\'=HYPERLINK' in text and ";'+SUM(A1)" in text  # führendes ' — Excel/LibreOffice werten nichts aus
    assert '12,50' in text and 'Ben geheim' not in text
    assert people['a'].get(BASE + 'transactions/export/', {'q': 'SUM'}).content.decode().count('\n') == 2


# --------------------------------------------------------------------------- Belege (D26)


def _image() -> bytes:
    from PIL import Image

    out = io.BytesIO()
    Image.new('RGB', (20, 10), (90, 140, 200)).save(out, 'PNG')
    return out.getvalue()


def test_receipts_upload_list_download_delete_and_privacy(people):
    tx = _tx(people['anna'], '12.00', category=people['food'])
    url = f'{BASE}transactions/{tx.pk}/belege/'
    up = people['a'].post(url, {'file': SimpleUploadedFile('bon.png', _image())}, format='multipart')
    assert up.status_code == 201, up.data
    assert people['a'].post(url, {'file': SimpleUploadedFile('vertrag.pdf', PDF)}, format='multipart').status_code == 201
    assert [a['name'] for a in people['a'].get(url).data] == ['bon.png', 'vertrag.pdf']
    assert people['a'].get(f'{BASE}transactions/').data[0]['attachment_count'] == 2
    one = f"{url}{up.data['id']}/"
    file = people['a'].get(one)
    assert file.status_code == 200 and file['X-Content-Type-Options'] == 'nosniff' and 'sandbox' in file['Content-Security-Policy']
    assert people['b'].get(url).status_code == 404 and people['b'].get(one).status_code == 404
    assert people['b'].delete(one).status_code == 404
    rejected = people['a'].post(url, {'file': SimpleUploadedFile('x.txt', b'hello')}, format='multipart')
    assert rejected.status_code == 400
    assert people['a'].delete(one).status_code == 204
    assert FinanceAttachment.objects.filter(transaction=tx).count() == 1


def test_account_deletion_removes_receipt_files_but_keeps_other_peoples(people, django_capture_on_commit_callbacks):
    """Datenlöschung (Abschlussprüfung 29.11.2026): Konto löschen entfernt Belege samt Datei aus der privaten
    Ablage — erst nach dem Commit, und nur die eigenen."""
    from pathlib import Path

    mine = _tx(people['anna'], '12.00', category=people['food'])
    theirs = _tx(people['ben'], '8.00')
    own = people['a'].post(f'{BASE}transactions/{mine.pk}/belege/', {'file': SimpleUploadedFile('bon.pdf', PDF)}, format='multipart')
    other = people['b'].post(f'{BASE}transactions/{theirs.pk}/belege/', {'file': SimpleUploadedFile('b.pdf', PDF)}, format='multipart')
    assert own.status_code == 201 and other.status_code == 201
    own_path = Path(FinanceAttachment.objects.get(pk=own.data['id']).file.path)
    other_path = Path(FinanceAttachment.objects.get(pk=other.data['id']).file.path)
    assert own_path.exists() and other_path.exists()
    with django_capture_on_commit_callbacks(execute=True):
        people['anna'].delete()
    assert not own_path.exists() and not FinanceAttachment.objects.filter(owner_id=mine.owner_id).exists()
    assert other_path.exists() and FinanceAttachment.objects.filter(pk=other.data['id']).exists()


def test_the_database_itself_refuses_a_second_booking_of_the_same_occurrence(people):
    """Idempotenz auch ohne API (parallel gesendet, Abschlussprüfung 29.11.2026): Constraint je Regel und Tag."""
    from django.db import IntegrityError, transaction as db_transaction

    rule = PaymentRule.objects.create(owner=people['anna'], title='Miete', amount=Decimal('800'), anchor_date=date(2026, 12, 1))
    _ = Transaction.objects.create(owner=people['anna'], type='EXPENSE', amount=Decimal('800'), datum=date(2026, 12, 1),
                                   rule=rule, occurrence_date=date(2026, 12, 1))
    with pytest.raises(IntegrityError), db_transaction.atomic():
        Transaction.objects.create(owner=people['anna'], type='EXPENSE', amount=Decimal('800'), datum=date(2026, 12, 2),
                                   rule=rule, occurrence_date=date(2026, 12, 1))
    assert Transaction.objects.filter(rule=rule).count() == 1


def test_at_most_five_receipts_per_transaction(people):
    tx = _tx(people['anna'], '12.00', category=people['food'])
    url = f'{BASE}transactions/{tx.pk}/belege/'
    for i in range(5):
        assert people['a'].post(url, {'file': SimpleUploadedFile(f'b{i}.pdf', PDF)}, format='multipart').status_code == 201
    sixth = people['a'].post(url, {'file': SimpleUploadedFile('b6.pdf', PDF)}, format='multipart')
    assert sixth.status_code == 400 and 'höchstens 5' in str(sixth.data)


# --------------------------------------------------------------------------- CRUD und Isolation


def test_crud_and_isolation_of_transactions(people):
    url = BASE + 'transactions/'
    created = people['a'].post(url, {'type': 'EXPENSE', 'amount': '9.90', 'date': timezone.localdate().isoformat(),
                                     'category': people['food'].pk, 'note': 'Brot'}, format='json')
    assert created.status_code == 201 and created.data['source'] == 'MANUAL'
    one = f"{url}{created.data['id']}/"
    assert people['a'].patch(one, {'amount': '10.90', 'source': 'RULE'}, format='json').data['source'] == 'MANUAL'
    assert people['b'].get(one).status_code == 404
    assert people['b'].patch(one, {'amount': '1.00'}, format='json').status_code == 404
    assert people['b'].delete(one).status_code == 404
    assert people['a'].post(url, {'type': 'EXPENSE', 'amount': '1.00', 'date': timezone.localdate().isoformat(),
                                  'category': people['ben_cat'].pk}, format='json').status_code == 400
    assert people['a'].post(url, {'type': 'EXPENSE', 'amount': '1.00', 'date': timezone.localdate().isoformat()},
                            format='json').status_code == 400  # ohne Kategorie
    assert people['a'].delete(one).status_code == 204
    assert Transaction.all_objects.get(pk=created.data['id']).deleted_at is not None
