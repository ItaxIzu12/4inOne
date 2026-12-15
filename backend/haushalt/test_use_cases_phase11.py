"""Home Phase 11 – verbindliche Use Cases A–E, G, H als durchgehende Abläufe über die REST-API mit echter Datenbank
(docs/home/HOME_TEST_REPORT.md). Kein Mock außer der absichtlich fehlschlagenden Buchung in Use Case H.

Use Case F (Abmelden, Neustart, Dokumente bleiben) läuft mit echtem Serverprozess in `test_persistence_restart.py`.
Die Einzelregeln sind in den Phasentests vertieft (test_aufgaben_routinen, test_einkauf_phase05, test_vorraete_phase06,
test_inventar_phase07, connections/tests/test_home_integration); hier geht es um den zusammenhängenden Weg eines
Haushalts und darum, dass jeder Schritt dauerhaft gespeichert ist (Nachlesen über die API und die Datenbank)."""

import threading
import uuid
from datetime import timedelta
from decimal import Decimal
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.utils import timezone
from rest_framework.test import APIClient

from connections.models import Connection, MaintenanceEventLink, TripHomeTask
from core.models import Household, HouseholdMembership
from finanzen.models import Transaction
from haushalt import stammdaten
from haushalt.models import (
    FolderAttachment, FolderEntry, MaintenancePlan, PantryBatch, PantryProduct, ShoppingItem, ShoppingTrip,
    StorageLocation, Task, TaskCompletion,
)
from organisation.models import PersonalEvent
from reisen.models import Trip

pytestmark = pytest.mark.django_db

HH = '/api/v1/haushalt/'
HOME = '/api/v1/connections/home/'
PDF = b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<<>>\nendobj\n'
WEEKDAYS = ('MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU')


def today():
    return timezone.localdate()


def iso(days: int) -> str:
    return (today() + timedelta(days=days)).isoformat()


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com',
                                                password='irrelevant-1A', first_name=name.capitalize())


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture(autouse=True)
def private_media(tmp_path, settings):
    settings.PRIVATE_MEDIA_ROOT = tmp_path / 'private'


@pytest.fixture
def w():
    """Zwei unabhängige Haushalte: Anna (Admin) und Ben in „Zuhause“, Fremd allein in „Anderswo“."""
    anna, ben, fremd = _user('anna'), _user('ben'), _user('fremd')
    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=anna, household=home, role=HouseholdMembership.Role.ADMIN)
    HouseholdMembership.objects.create(user=ben, household=home)
    other = Household.objects.create(name='Anderswo')
    HouseholdMembership.objects.create(user=fremd, household=other, role=HouseholdMembership.Role.ADMIN)
    stammdaten.ensure_pantry_defaults(home)
    stammdaten.ensure_pantry_defaults(other)
    return {'anna': anna, 'ben': ben, 'fremd': fremd, 'home': home, 'other': other,
            'a': _client(anna), 'b': _client(ben), 'f': _client(fremd)}


def ok(response, status=(200, 201)):
    codes = status if isinstance(status, tuple) else (status,)
    assert response.status_code in codes, (response.status_code, getattr(response, 'data', response.content))
    return response.data


# =========================================================================== A – Haushaltsroutine


def test_use_case_a_weekly_cleaning_routine_completed_late_and_undone(w):
    client = w['a']
    late = today() - timedelta(days=3)
    cleaning = next(c for c in ok(client.get(f'{HH}stammdaten/kategorien/?bereich=aufgabe')) if c['name'] == 'Reinigung')

    # Kalenderbasiert: jeden Wochentag des (verpassten) Termins; die Serie verschiebt sich durch Verspätung nicht
    calendar = ok(client.post(f'{HH}aufgaben/', {
        'title': 'Bad putzen', 'recurrence_mode': 'kalender', 'rrule': f'FREQ=WEEKLY;BYDAY={WEEKDAYS[late.weekday()]}',
        'due_date': late.isoformat(), 'category_id': cleaning['id'],
    }, format='json'), 201)
    assert calendar['due_date'] == late.isoformat() and calendar['is_overdue']
    done = ok(client.post(f'{HH}aufgaben/{calendar["id"]}/erledigt/', {'due_date': late.isoformat()}, format='json'))
    assert done['due_date'] == (late + timedelta(days=7)).isoformat()  # nächster regulärer Termin, nicht heute + 7
    # Ben sieht denselben Stand (gespeichert, nicht nur in Annas Antwort)
    seen = next(t for t in ok(w['b'].get(f'{HH}aufgaben/')) if t['id'] == calendar['id'])
    assert seen['due_date'] == done['due_date'] and seen['last_done_at']
    undo = ok(client.post(f'{HH}aufgaben/{calendar["id"]}/rueckgaengig/', {'completion_id': done['last_entry']['id']}, format='json'))
    assert undo['due_date'] == late.isoformat() and undo['is_overdue']
    assert not TaskCompletion.objects.filter(task_id=calendar['id'], kind='erledigt').exists()

    # Erledigungsbasiert: der nächste Termin zählt ab dem Tag der Erledigung
    flexible = ok(client.post(f'{HH}aufgaben/', {
        'title': 'Kühlschrank auswischen', 'recurrence_mode': 'erledigung', 'recurrence_days': 7, 'due_date': late.isoformat(),
    }, format='json'), 201)
    done = ok(client.post(f'{HH}aufgaben/{flexible["id"]}/erledigt/', {'due_date': late.isoformat()}, format='json'))
    assert done['due_date'] == iso(7)
    undo = ok(client.post(f'{HH}aufgaben/{flexible["id"]}/rueckgaengig/', {'completion_id': done['last_entry']['id']}, format='json'))
    assert undo['due_date'] == late.isoformat()
    # Ein zweites Rückgängig derselben Erledigung ist ein Konflikt, kein stiller Erfolg
    assert client.post(f'{HH}aufgaben/{flexible["id"]}/rueckgaengig/', {'completion_id': done['last_entry']['id']},
                       format='json').status_code == 409
    assert Task.objects.filter(household=w['home']).count() == 2


# =========================================================================== B – Vollständiger Einkauf


def test_use_case_b_full_shopping_with_pantry_and_finance_without_duplicates(w):
    client = w['a']
    milk = ok(client.post(f'{HH}vorraete/produkte/', {'name': 'Milch', 'unit': 'l', 'min_stock': '1'}, format='json'), 201)
    list_id = ok(client.post(f'{HH}einkauf/listen/', {'name': 'Wocheneinkauf'}, format='json'), 201)['id']
    items = {name: ok(client.post(f'{HH}einkauf/eintraege/', {'name': name, 'shopping_list': list_id, **extra}, format='json'), 201)
             for name, extra in (('Milch', {'amount': '2', 'unit': 'l'}), ('Brot', {}), ('Äpfel', {'amount': '1', 'unit': 'kg'}),
                                 ('Spülmittel', {}))}
    for name in ('Milch', 'Brot', 'Äpfel'):
        ok(client.patch(f'{HH}einkauf/eintraege/{items[name]["id"]}/', {'is_checked': True}, format='json'))

    payload = {
        'shopping_list': list_id, 'amount': '23.80', 'store': 'Markt am Eck', 'request_id': str(uuid.uuid4()),
        'lines': [{'item_id': items['Milch']['id'], 'bought': True}, {'item_id': items['Brot']['id'], 'bought': True},
                  {'item_id': items['Äpfel']['id'], 'bought': True}],
    }
    first = client.post(f'{HH}einkauf/eintraege/abschliessen/', payload, format='json')
    assert first.status_code == 201, first.data
    trip = ShoppingTrip.objects.get()
    assert trip.item_count == 3 and trip.transaction is not None
    tx = Transaction.objects.get()
    assert (tx.amount, tx.owner) == (Decimal('23.80'), w['anna'])
    # Erneuter Abschluss mit derselben Anfrage (Doppelklick, Wiederholung nach Netzabbruch): nichts Neues
    again = client.post(f'{HH}einkauf/eintraege/abschliessen/', payload, format='json')
    assert again.status_code == 200 and again.data['replayed'] is True
    # Erneuter Abschluss als neue Anfrage: es ist nichts Abgehaktes mehr übrig
    fresh = client.post(f'{HH}einkauf/eintraege/abschliessen/', {'shopping_list': list_id, 'amount': '5'}, format='json')
    assert fresh.status_code == 400
    assert (ShoppingTrip.objects.count(), Transaction.objects.count()) == (1, 1)
    # Nicht Gekauftes bleibt offen auf der Liste
    assert list(ShoppingItem.objects.filter(shopping_list_id=list_id).values_list('name', 'is_checked')) == [('Spülmittel', False)]
    # Die Buchung erscheint in Annas Finanzen, Ben sieht sie nicht
    assert tx.pk in [t['id'] for t in ok(client.get('/api/v1/finanzen/private/transactions/'))]
    assert w['b'].get(f'/api/v1/finanzen/private/transactions/{tx.pk}/').status_code == 404

    # Geeignete Artikel in den Vorrat übernehmen – einmal
    url = f'{HH}einkauf/einkaeufe/{trip.pk}/vorraete/'
    rows = {r['name']: r for r in ok(client.get(url))['items']}
    fridge = StorageLocation.objects.get(household=w['home'], name='Kühlschrank')
    body = {'lines': [{'item': rows['Milch']['item'], 'product': milk['id'], 'amount': '2', 'unit': 'l', 'location': fridge.pk,
                       'expiry_kind': 'mhd', 'expiry_date': iso(8)}]}
    assert ok(client.post(url, body, format='json'), 201)['results'][0]['status'] == 'added'
    assert ok(client.post(url, body, format='json'), 200)['results'][0]['status'] == 'already'
    product = ok(client.get(f'{HH}vorraete/produkte/{milk["id"]}/'))
    assert product['total_text'] == '2 l' and product['stock_state'] == 'ok'
    assert PantryBatch.objects.filter(product_id=milk['id']).count() == 1


# =========================================================================== C – Vorratsverwaltung


def test_use_case_c_batches_consume_move_correct_minimum_and_refused_withdrawal(w):
    client = w['a']
    fridge = StorageLocation.objects.get(household=w['home'], name='Kühlschrank')
    freezer = StorageLocation.objects.get(household=w['home'], name='Gefrierfach')
    milk = ok(client.post(f'{HH}vorraete/produkte/', {'name': 'Milch', 'unit': 'l', 'min_stock': '2'}, format='json'), 201)
    pid = milk['id']
    for amount, days in (('1', 3), ('2', 10), ('1', 20)):
        ok(client.post(f'{HH}vorraete/produkte/{pid}/zugang/', {'amount': amount, 'unit': 'l', 'location_id': fridge.pk,
                                                                 'expiry_kind': 'mhd', 'expiry_date': iso(days)}, format='json'), 201)
    data = ok(client.get(f'{HH}vorraete/produkte/{pid}/'))
    assert (data['total_text'], data['batch_count'], data['next_expiry']) == ('4 l', 3, {'date': iso(3), 'kind': 'mhd'})

    # Teilverbrauch nimmt zuerst die früheste Haltbarkeit (1 l leer, dann 0,5 l aus der zweiten Charge)
    ok(client.post(f'{HH}vorraete/produkte/{pid}/entnehmen/', {'amount': '1,5', 'unit': 'l'}, format='json'), 201)
    batches = {b['expiry_date']: b for b in ok(client.get(f'{HH}vorraete/produkte/{pid}/'))['batches']}
    assert iso(3) not in batches and batches[iso(10)]['amount_text'] == '1,5 l'

    # Umlagern ändert die Summe nicht
    moved = ok(client.post(f'{HH}vorraete/chargen/{batches[iso(20)]["id"]}/umlagern/', {'amount': '1', 'location_id': freezer.pk},
                           format='json'), 201)
    assert moved['product']['total_text'] == '2,5 l'
    assert {(b['location_name'], b['expiry_date']) for b in moved['product']['batches']} == {('Kühlschrank', iso(10)), ('Gefrierfach', iso(20))}

    # Inventur: 1,5 l → 1 l; der Gesamtbestand erreicht den Mindestbestand → „niedrig“ und Hinweis in der Übersicht
    corrected = ok(client.post(f'{HH}vorraete/chargen/{batches[iso(10)]["id"]}/korrigieren/',
                               {'amount': '1', 'expected': batches[iso(10)]['quantity']}, format='json'), 201)
    assert corrected['product']['total_text'] == '2 l' and corrected['product']['stock_state'] == 'niedrig'
    assert pid in ok(client.get(f'{HH}vorraete/'))['hints']['niedrig']
    assert pid in [row['product'] for row in ok(client.get(f'{HH}vorraete/einkaufsvorschlaege/'))['suggestions']]

    # Unzulässige Entnahme: mehr als vorhanden → abgelehnt, nichts verändert
    refused = client.post(f'{HH}vorraete/produkte/{pid}/entnehmen/', {'amount': '5', 'unit': 'l'}, format='json')
    assert refused.status_code == 400 and refused.data['code'] == 'insufficient'
    assert ok(client.get(f'{HH}vorraete/produkte/{pid}/'))['total_text'] == '2 l'
    for batch in PantryBatch.objects.filter(product_id=pid):
        assert batch.quantity == sum((m.delta for m in batch.movements.all()), Decimal('0')) and batch.quantity >= 0


# =========================================================================== D – Inventar und Wartung


def test_use_case_d_item_with_invoice_maintenance_calendar_and_archive(w):
    client = w['a']
    entry = ok(client.post(f'{HH}ordner/', {'kind': 'geraet', 'name': 'Waschmaschine', 'purchase_date': iso(-30),
                                           'purchase_price': '649.00', 'purchase_currency': 'EUR'}, format='json'), 201)
    eid = entry['id']
    invoice = ok(client.post(f'{HH}ordner/{eid}/anhaenge/', {'file': SimpleUploadedFile('rechnung.pdf', PDF), 'doc_type': 'rechnung'},
                             format='multipart'), 201)
    ok(client.post(f'{HH}inventar/fristen/', {'entry_id': eid, 'kind': 'garantie', 'end_date': iso(700)}, format='json'), 201)
    plan = ok(client.post(f'{HH}inventar/wartungen/', {'entry_id': eid, 'title': 'Flusensieb reinigen', 'mode': 'erledigung',
                                                      'interval_months': 3, 'next_due': iso(10)}, format='json'), 201)
    # Kalendererinnerung im eigenen Planner
    ok(client.post(f'{HOME}wartungen/{plan["id"]}/planner/'), 201)
    event = PersonalEvent.objects.get(owner=w['anna'])
    assert event.start_date == today() + timedelta(days=10)
    # Anschaffung in Finanzen
    booking = ok(client.post(f'{HOME}inventar/{eid}/finanzen/', {'amount': '649', 'date': iso(-30)}, format='json'), 201)
    tx_id = booking['booking']['transaction']['id']

    # Wartung erledigt → nächster Termin drei Monate ab heute, der Kalendertermin zieht nach
    done = ok(client.post(f'{HH}inventar/wartungen/{plan["id"]}/erledigt/', {'request_id': str(uuid.uuid4())}, format='json'), 201)
    stored = MaintenancePlan.objects.get(pk=plan['id'])
    assert stored.last_done == today() and today() + timedelta(days=89) <= stored.next_due <= today() + timedelta(days=92)
    event.refresh_from_db()
    assert event.start_date == stored.next_due
    assert done['record']['id']

    # Archivieren: Gegenstand verschwindet aus Liste und Fristen, nichts Verknüpftes wird gelöscht
    ok(client.patch(f'{HH}ordner/{eid}/', {'archived': True}, format='json'))
    assert eid not in [e['id'] for e in ok(client.get(f'{HH}ordner/?kind=geraet'))]
    overview = ok(client.get(f'{HH}inventar/'))
    assert all(row['entry_id'] != eid for row in overview['maintenance'] + overview['coverages'])
    assert MaintenanceEventLink.objects.get(plan_id=plan['id']).status == 'SOURCE_ARCHIVED'
    assert PersonalEvent.objects.filter(pk=event.pk).exists()
    assert Transaction.objects.filter(pk=tx_id).exists()
    assert Connection.objects.filter(source_type='DEVICE', source_id=eid, target_type='TRANSACTION', target_id=tx_id).exists()
    # Rechnung bleibt geschützt abrufbar
    download = client.get(f'{HH}ordner/{eid}/anhaenge/{invoice["id"]}/?download=1')
    assert download.status_code == 200 and b''.join(download.streaming_content).startswith(b'%PDF')
    # Wiederhergestellt: Planner-Verbindung wieder aktiv
    ok(client.patch(f'{HH}ordner/{eid}/', {'archived': False}, format='json'))
    assert MaintenanceEventLink.objects.get(plan_id=plan['id']).status == 'ACTIVE'


# =========================================================================== E – Reisevorbereitung


def test_use_case_e_trip_preparation_follows_date_change_without_duplicates(w):
    client = w['a']
    trip = Trip.objects.create(owner=w['anna'], title='Lissabon', destination='Lissabon',
                               start_date=today() + timedelta(days=10), end_date=today() + timedelta(days=14))
    url = f'{HOME}reisen/{trip.pk}/vorbereitung/'
    state = ok(client.get(url))
    assert state['available']
    created = ok(client.post(url, {'templates': [{'key': 'muell'}, {'key': 'lebensmittel'}, {'key': 'pflanzen'}]}, format='json'), 201)
    assert [r['status'] for r in created['results']] == ['created'] * 3
    due_before = {r.template: Task.objects.get(pk=r.task_id).due_date for r in TripHomeTask.objects.all()}

    # Reisedatum über die Reisen-API um eine Woche verschoben → offene, unveränderte Aufgaben ziehen mit
    moved = client.patch(f'/api/v1/reisen/trips/{trip.pk}/', {'start_date': iso(17), 'end_date': iso(21)}, format='json')
    assert moved.status_code == 200, moved.data
    for link in TripHomeTask.objects.all():
        assert Task.objects.get(pk=link.task_id).due_date == due_before[link.template] + timedelta(days=7)

    # Erneut angestoßen (auch gleichzeitig): keine doppelten Aufgaben
    again = ok(client.post(url, {'templates': [{'key': 'muell'}, {'key': 'pflanzen'}]}, format='json'), 200)
    assert {r['status'] for r in again['results']} == {'exists'}
    titles = [t['title'] for t in ok(w['b'].get(f'{HH}aufgaben/'))]
    assert len(titles) == len(set(titles)) == 3
    assert Connection.objects.filter(source_type='TRIP', source_id=trip.pk, target_type='HOUSEHOLD_TASK').count() == 3


# =========================================================================== G – Datenisolation


def test_use_case_g_second_user_cannot_reach_anything_of_the_first_household(w):
    a, f = w['a'], w['f']
    task = ok(a.post(f'{HH}aufgaben/', {'title': 'Fenster putzen'}, format='json'), 201)
    list_id = ok(a.post(f'{HH}einkauf/listen/', {'name': 'Privat'}, format='json'), 201)['id']
    item = ok(a.post(f'{HH}einkauf/eintraege/', {'name': 'Milch', 'shopping_list': list_id}, format='json'), 201)
    product = ok(a.post(f'{HH}vorraete/produkte/', {'name': 'Kaffee', 'unit': 'g'}, format='json'), 201)
    ok(a.post(f'{HH}vorraete/produkte/{product["id"]}/zugang/', {'amount': '500', 'unit': 'g'}, format='json'), 201)
    batch = ok(a.get(f'{HH}vorraete/produkte/{product["id"]}/'))['batches'][0]
    entry = ok(a.post(f'{HH}ordner/', {'kind': 'geraet', 'name': 'Kaffeemaschine', 'purchase_price': '199.00'}, format='json'), 201)
    doc = ok(a.post(f'{HH}ordner/{entry["id"]}/anhaenge/', {'file': SimpleUploadedFile('rechnung.pdf', PDF)}, format='multipart'), 201)
    plan = ok(a.post(f'{HH}inventar/wartungen/', {'entry_id': entry['id'], 'title': 'Entkalken', 'mode': 'erledigung',
                                                 'interval_months': 2, 'next_due': iso(5)}, format='json'), 201)
    ok(a.post(f'{HOME}wartungen/{plan["id"]}/planner/'), 201)
    trip = Trip.objects.create(owner=w['anna'], title='Rom', destination='Rom', start_date=today() + timedelta(days=9),
                               end_date=today() + timedelta(days=12))
    ok(a.post(f'{HOME}reisen/{trip.pk}/vorbereitung/', {'templates': [{'key': 'muell'}]}, format='json'), 201)
    connection_id = Connection.objects.filter(source_type='TRIP', source_id=trip.pk).values_list('pk', flat=True).first()

    # Lesen, Ändern, Löschen fremder Objekte: immer 404 (nicht 403 – keine Bestätigung, dass es sie gibt)
    attempts = [
        ('get', f'{HH}aufgaben/{task["id"]}/', None), ('patch', f'{HH}aufgaben/{task["id"]}/', {'title': 'x'}),
        ('post', f'{HH}aufgaben/{task["id"]}/erledigt/', {}), ('delete', f'{HH}aufgaben/{task["id"]}/', None),
        ('get', f'{HH}einkauf/listen/{list_id}/', None), ('delete', f'{HH}einkauf/listen/{list_id}/', None),
        ('patch', f'{HH}einkauf/eintraege/{item["id"]}/', {'is_checked': True}),
        ('get', f'{HH}vorraete/produkte/{product["id"]}/', None),
        ('post', f'{HH}vorraete/produkte/{product["id"]}/entnehmen/', {'amount': '100', 'unit': 'g'}),
        ('post', f'{HH}vorraete/chargen/{batch["id"]}/korrigieren/', {'amount': '0', 'expected': batch['quantity']}),
        ('get', f'{HH}ordner/{entry["id"]}/', None), ('patch', f'{HH}ordner/{entry["id"]}/', {'archived': True}),
        ('get', f'{HH}ordner/{entry["id"]}/anhaenge/{doc["id"]}/?download=1', None),
        ('delete', f'{HH}ordner/{entry["id"]}/anhaenge/{doc["id"]}/', None),
        ('get', f'{HH}inventar/wartungen/{plan["id"]}/', None),
        ('post', f'{HH}inventar/wartungen/{plan["id"]}/erledigt/', {'request_id': str(uuid.uuid4())}),
        ('get', f'{HOME}inventar/{entry["id"]}/planner/', None), ('post', f'{HOME}wartungen/{plan["id"]}/planner/', {}),
        ('get', f'{HOME}inventar/{entry["id"]}/finanzen/', None),
        ('post', f'{HOME}inventar/{entry["id"]}/finanzen/', {'amount': '1'}),
        ('get', f'{HOME}reisen/{trip.pk}/vorbereitung/', None),
        ('post', f'{HOME}reisen/{trip.pk}/vorbereitung/', {'templates': [{'key': 'waesche'}]}),
        ('delete', f'/api/v1/connections/{connection_id}/', None),
        ('get', f'/api/v1/connections/?object_type=TRIP&object_id={trip.pk}', None),
        ('get', f'/api/v1/connections/?object_type=DEVICE&object_id={entry["id"]}', None),
    ]
    for method, url, body in attempts:
        response = getattr(f, method)(url, body, format='json') if body is not None else getattr(f, method)(url)
        assert response.status_code == 404, (method, url, response.status_code)

    # Fremde IDs in eigenen Anfragen: ein eigener Eintrag auf Annas Liste, eine Verbindung zu Annas Aufgabe
    assert f.post(f'{HH}einkauf/eintraege/', {'name': 'X', 'shopping_list': list_id}, format='json').status_code in (400, 404)
    assert f.post('/api/v1/connections/', {'source_type': 'HOUSEHOLD_TASK', 'source_id': task['id'],
                                          'target_type': 'TRIP', 'target_id': trip.pk}, format='json').status_code == 404
    # Listen der fremden Person enthalten nichts von Anna
    blob = str(ok(f.get(f'{HH}aufgaben/'))) + str(ok(f.get(f'{HH}einkauf/'))) + str(ok(f.get(f'{HH}vorraete/'))) \
        + str(ok(f.get(f'{HH}ordner/'))) + str(ok(f.get(f'{HH}dashboard/'))) + str(ok(f.get('/api/v1/today/')))
    for secret in ('Fenster putzen', 'Privat', 'Kaffee', 'Kaffeemaschine', 'Entkalken', 'Rom'):
        assert secret not in blob, secret
    # Nichts wurde verändert
    assert Task.objects.get(pk=task['id']).title == 'Fenster putzen'
    assert FolderAttachment.objects.filter(pk=doc['id']).exists() and not FolderEntry.objects.get(pk=entry['id']).archived_at
    assert PantryProduct.objects.get(pk=product['id']).batches.get().quantity == Decimal('500')
    assert TripHomeTask.objects.count() == 1 and MaintenanceEventLink.objects.count() == 1
    # Ohne Anmeldung: 401
    for url in (f'{HH}aufgaben/', f'{HH}einkauf/', f'{HH}vorraete/', f'{HH}ordner/', f'{HH}dashboard/'):
        assert APIClient().get(url).status_code == 401, url


# =========================================================================== H – Fehler und Wiederherstellung


def test_use_case_h_failed_call_reports_failure_and_leaves_consistent_state(w):
    client = w['a']
    list_id = ok(client.post(f'{HH}einkauf/listen/', {'name': 'Woche'}, format='json'), 201)['id']
    item = ok(client.post(f'{HH}einkauf/eintraege/', {'name': 'Kaffee', 'shopping_list': list_id}, format='json'), 201)
    ok(client.patch(f'{HH}einkauf/eintraege/{item["id"]}/', {'is_checked': True}, format='json'))
    request_id = str(uuid.uuid4())
    payload = {'shopping_list': list_id, 'amount': '9.99', 'request_id': request_id}
    # Finanzbuchung schlägt fehl → kein Erfolg, kein halber Einkauf
    with mock.patch('haushalt.shopping.finanzen.book_shopping_expense', side_effect=RuntimeError('Datenbank weg')):
        failed = client.post(f'{HH}einkauf/eintraege/abschliessen/', payload, format='json')
    assert failed.status_code >= 500
    assert ShoppingTrip.objects.count() == 0 and Transaction.objects.count() == 0
    assert ShoppingItem.objects.get(pk=item['id']).is_checked
    # Wiederholung derselben Anfrage nach dem Fehler: gelingt genau einmal
    assert client.post(f'{HH}einkauf/eintraege/abschliessen/', payload, format='json').status_code == 201
    assert client.post(f'{HH}einkauf/eintraege/abschliessen/', payload, format='json').status_code == 200
    assert (ShoppingTrip.objects.count(), Transaction.objects.count()) == (1, 1)
    # Offline gesammelter Eintrag wird doppelt übertragen → ein Eintrag
    client_id = str(uuid.uuid4())
    for _ in range(2):
        ok(client.post(f'{HH}einkauf/eintraege/', {'name': 'Eier', 'shopping_list': list_id, 'client_id': client_id}, format='json'))
    assert ShoppingItem.objects.filter(name='Eier').count() == 1
    # Veralteter Stand überschreibt nichts still
    product = ok(client.post(f'{HH}vorraete/produkte/', {'name': 'Mehl', 'unit': 'g'}, format='json'), 201)
    ok(client.patch(f'{HH}vorraete/produkte/{product["id"]}/', {'name': 'Weizenmehl', 'version': product['version']}, format='json'))
    stale = client.patch(f'{HH}vorraete/produkte/{product["id"]}/', {'name': 'Dinkelmehl', 'version': product['version']}, format='json')
    assert stale.status_code == 409 and PantryProduct.objects.get(pk=product['id']).name == 'Weizenmehl'


@pytest.mark.django_db(transaction=True)
def test_use_case_h_simultaneous_changes_stay_consistent(w):
    """Zwei Geräte gleichzeitig: dieselbe Erledigung, derselbe Abschluss, dieselbe Charge – je genau einmal."""
    a = w['a']
    task = ok(a.post(f'{HH}aufgaben/', {'title': 'Müll', 'recurrence_mode': 'erledigung', 'recurrence_days': 7,
                                         'due_date': today().isoformat()}, format='json'), 201)
    list_id = ok(a.post(f'{HH}einkauf/listen/', {'name': 'Woche'}, format='json'), 201)['id']
    item = ok(a.post(f'{HH}einkauf/eintraege/', {'name': 'Brot', 'shopping_list': list_id}, format='json'), 201)
    ok(a.patch(f'{HH}einkauf/eintraege/{item["id"]}/', {'is_checked': True}, format='json'))
    checkout = {'shopping_list': list_id, 'amount': '3.20', 'request_id': str(uuid.uuid4())}
    product = ok(a.post(f'{HH}vorraete/produkte/', {'name': 'Milch', 'unit': 'l'}, format='json'), 201)
    ok(a.post(f'{HH}vorraete/produkte/{product["id"]}/zugang/', {'amount': '1', 'unit': 'l'}, format='json'), 201)

    def run(calls):
        statuses, barrier = [], threading.Barrier(len(calls))

        def worker(call):
            try:
                barrier.wait()
                statuses.append(call().status_code)
            finally:
                connection.close()

        threads = [threading.Thread(target=worker, args=(c,)) for c in calls]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        return sorted(statuses)

    complete = lambda: _client(w['anna']).post(f'{HH}aufgaben/{task["id"]}/erledigt/', {'due_date': today().isoformat()}, format='json')
    run([complete, lambda: _client(w['ben']).post(f'{HH}aufgaben/{task["id"]}/erledigt/', {'due_date': today().isoformat()}, format='json')])
    assert TaskCompletion.objects.filter(task_id=task['id'], kind='erledigt').count() == 1
    assert Task.objects.get(pk=task['id']).due_date == today() + timedelta(days=7)

    shop = lambda: _client(w['anna']).post(f'{HH}einkauf/eintraege/abschliessen/', checkout, format='json')
    statuses = run([shop, shop])
    assert all(s < 500 for s in statuses), statuses
    assert (ShoppingTrip.objects.count(), Transaction.objects.count()) == (1, 1)

    take = lambda: _client(w['anna']).post(f'{HH}vorraete/produkte/{product["id"]}/entnehmen/', {'amount': '0,7', 'unit': 'l'},
                                           format='json')
    assert run([take, take]) == [201, 400]
    assert PantryBatch.objects.get(product_id=product['id']).quantity == Decimal('300')
