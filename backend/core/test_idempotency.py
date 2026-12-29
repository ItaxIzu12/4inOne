"""Idempotente Anlage (core/idempotency.py): dieselbe Anfrage zweimal = genau ein Objekt."""

from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from core.models import IdempotencyRecord
from finanzen.models import Category, SavingsGoal, Transaction
from reisen.models import Trip, TripExpense

pytestmark = pytest.mark.django_db
URL = '/api/v1/finanzen/private/transactions/'


def person(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='x')


def api(user, key=None):
    client = APIClient()
    client.force_authenticate(user)
    if key:
        client.credentials(HTTP_IDEMPOTENCY_KEY=key)
    return client


@pytest.fixture
def anna():
    return person('anna')


def payload(user, amount='12.30'):
    category = Category.objects.get_or_create(owner=user, name='Lebensmittel')[0]
    return {'amount': amount, 'type': 'EXPENSE', 'date': '2026-10-13', 'category': category.pk, 'description': 'Markt'}


def test_retry_with_the_same_key_creates_one_transaction_and_replays_the_answer(anna):
    client = api(anna, 'form-1234-abcd')
    first = client.post(URL, payload(anna), format='json')
    second = client.post(URL, payload(anna), format='json')
    assert first.status_code == second.status_code == 201
    assert first.data == second.data and second['Idempotent-Replay'] == 'true'
    assert Transaction.objects.filter(owner=anna).count() == 1


def test_without_key_nothing_changes_and_a_new_key_is_a_new_transaction(anna):
    api(anna).post(URL, payload(anna), format='json')
    api(anna).post(URL, payload(anna), format='json')
    api(anna, 'form-0000-0001').post(URL, payload(anna), format='json')
    api(anna, 'form-0000-0002').post(URL, payload(anna), format='json')
    assert Transaction.objects.filter(owner=anna).count() == 4


def test_same_key_with_different_content_is_rejected(anna):
    client = api(anna, 'form-same-key')
    assert client.post(URL, payload(anna, '1.00'), format='json').status_code == 201
    response = client.post(URL, payload(anna, '2.00'), format='json')
    assert response.status_code == 422
    assert Transaction.objects.filter(owner=anna).count() == 1


def test_failed_request_can_be_retried_with_the_same_key(anna):
    client = api(anna, 'form-after-error')
    assert client.post(URL, {**payload(anna), 'amount': '-5'}, format='json').status_code == 400
    assert client.post(URL, {**payload(anna), 'amount': '-5'}, format='json').status_code == 400  # kein „Replay“ eines Fehlers
    assert not IdempotencyRecord.objects.exists()


def test_keys_are_per_person_and_cannot_read_foreign_answers(anna):
    eve = person('eve')
    api(anna, 'shared-key-1234').post(URL, payload(anna), format='json')
    response = api(eve, 'shared-key-1234').post(URL, payload(eve), format='json')
    assert response.status_code == 201 and 'Idempotent-Replay' not in response
    assert Transaction.objects.filter(owner=eve).count() == 1


def test_in_flight_duplicate_gets_409_and_old_keys_expire(anna):
    IdempotencyRecord.objects.create(user=anna, scope='finanzen.transaction.create', key='busy-key-1234', fingerprint='x')
    assert api(anna, 'busy-key-1234').post(URL, payload(anna), format='json').status_code in (409, 422)
    IdempotencyRecord.objects.update(created_at=timezone.now() - timedelta(days=2))
    assert api(anna, 'busy-key-1234').post(URL, payload(anna), format='json').status_code == 201


def test_invalid_keys_are_rejected(anna):
    assert api(anna, 'kurz').post(URL, payload(anna), format='json').status_code == 400
    assert api(anna, 'mit leerzeichen 1234').post(URL, payload(anna), format='json').status_code == 400


def test_savings_goals_and_trip_expenses_are_idempotent_too(anna):
    client = api(anna, 'goal-form-1234')
    for _ in range(2):
        client.post('/api/v1/finanzen/private/goals/', {'title': 'Rad', 'target_amount': '300'}, format='json')
    assert SavingsGoal.objects.filter(owner=anna).count() == 1
    trip = Trip.objects.create(owner=anna, title='Rom', destination='Rom', start_date=timezone.localdate(),
                               end_date=timezone.localdate() + timedelta(days=2))
    client = api(anna, 'expense-form-1234')
    for _ in range(2):
        client.post('/api/v1/reisen/expenses/', {'trip': trip.pk, 'title': 'Hotel', 'amount': '280.00',
                                                 'date': timezone.localdate().isoformat()}, format='json')
    assert TripExpense.objects.filter(trip=trip).count() == 1


def test_import_with_the_same_key_imports_once(anna):
    rows = [{'date': '2026-10-01', 'amount': '9.99', 'type': 'EXPENSE', 'note': 'Kino', 'category': ''}]
    client = api(anna, 'import-run-1234')
    first = client.post(URL + 'import/', {'rows': rows, 'dry_run': False}, format='json')
    second = client.post(URL + 'import/', {'rows': rows, 'dry_run': False}, format='json')
    assert first.data['created'] == 1 and second.data == first.data
    assert Transaction.objects.filter(owner=anna).count() == 1


@pytest.mark.parametrize('path, body', [
    ('events', {'title': 'Zahnarzt', 'starts_at': '2026-10-15T08:00:00Z'}),
    ('tasks', {'title': 'Steuer'}),
    ('notes', {'title': 'WLAN'}),
])
def test_captured_events_tasks_and_notes_are_saved_once_and_only_for_their_owner(anna, path, body):
    """Schnellerfassung (D42): Antwort verloren, noch einmal gesendet."""
    url = f'/api/v1/organisation/{path}/'
    first = api(anna, 'capture-1234').post(url, body, format='json')
    again = api(anna, 'capture-1234').post(url, body, format='json')
    assert first.status_code == again.status_code == 201, first.data
    assert first.data['id'] == again.data['id'] and again['Idempotent-Replay'] == 'true'
    # Der Schlüssel gilt je Person: Ben bekommt einen eigenen Eintrag, nie den von Anna
    other = api(person('ben'), 'capture-1234').post(url, body, format='json')
    assert other.status_code == 201 and other.data['id'] != first.data['id']
    # Zurückgenommen bleibt zurückgenommen
    assert api(anna).delete(f"{url}{first.data['id']}/").status_code == 204
    assert api(anna, 'capture-1234').post(url, body, format='json').status_code == 404


# --------------------------------------------------------------------------- V3-Audit R4: übrige Formulare


@pytest.fixture
def places(anna):
    from core.models import Household, HouseholdMembership
    from organisation.models import PersonalProject, PersonalTask

    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=anna, household=home, role=HouseholdMembership.Role.ADMIN)
    return {'project': PersonalProject.objects.create(owner=anna, title='Umzug').pk,
            'task': PersonalTask.objects.create(owner=anna, title='Kisten packen').pk}


FORMS = [
    ('haushalt.Task', 'haushalt/aufgaben/', {'title': 'Müll rausbringen'}),
    ('haushalt.FolderEntry', 'haushalt/ordner/', {'kind': 'geraet', 'name': 'Waschmaschine'}),
    ('haushalt.FolderEntry', 'haushalt/ordner/', {'kind': 'vertrag', 'name': 'Strom'}),
    ('haushalt.PantryProduct', 'haushalt/vorraete/produkte/', {'name': 'Reis', 'unit': 'stueck'}),
    ('haushalt.ShoppingList', 'haushalt/einkauf/listen/', {'name': 'Baumarkt'}),
    ('reisen.TravelDocument', 'reisen/documents/', {'title': 'Reisepass', 'category': 'ID'}),
    ('reisen.TripIdea', 'reisen/ideas/', {'title': 'Porto', 'kind': 'DESTINATION'}),
    ('organisation.Milestone', 'organisation/milestones/', {'title': 'Wohnung gekündigt', 'project_id': 'project'}),
    ('organisation.TaskTimeBlock', 'organisation/task-blocks/',
     {'task_id': 'task', 'starts_at': '2026-10-15T08:00:00Z', 'ends_at': '2026-10-15T09:00:00Z'}),
]


@pytest.mark.parametrize('model, path, body', FORMS, ids=[f'{path}{body.get("kind", "")}' for _, path, body in FORMS])
def test_every_form_sent_twice_saves_one_object(anna, places, model, path, body):
    from django.apps import apps

    objects, url = apps.get_model(model).objects, f'/api/v1/{path}'
    body = {name: places.get(value, value) for name, value in body.items()}
    client = api(anna, 'form-retry-1234')
    first = client.post(url, body, format='json')
    assert first.status_code == 201, first.data
    count = objects.count()
    again = client.post(url, body, format='json')
    assert again.status_code == 201 and again['Idempotent-Replay'] == 'true'
    assert again.data['id'] == first.data['id'] and objects.count() == count
    # Inzwischen gelöscht: die alte Antwort kommt nicht zurück, und es entsteht nichts Neues
    objects.filter(pk=first.data['id']).delete()
    assert client.post(url, body, format='json').status_code == 404
    assert objects.count() == count - 1


@pytest.mark.parametrize('path, field, body', [
    ('reisen/documents/', 'file', {'title': 'Hotel', 'category': 'OTHER'}),
    ('reisen/ideas/', 'image', {'title': 'Porto', 'kind': 'DESTINATION'}),
])
def test_an_upload_counts_with_its_content(anna, path, field, body, settings, tmp_path):
    """Dieselbe Datei noch einmal gesendet bleibt ein Eintrag; eine andere mit demselben Namen ist eine andere Eingabe."""
    import io

    from django.core.files.uploadedfile import SimpleUploadedFile
    from PIL import Image

    settings.PRIVATE_MEDIA_ROOT = tmp_path / 'private'

    def photo(color):
        buffer = io.BytesIO()
        Image.new('RGB', (20, 20), color).save(buffer, 'PNG')
        return {**body, field: SimpleUploadedFile('foto.png', buffer.getvalue(), 'image/png')}

    client, url = api(anna, 'form-photo-1234'), f'/api/v1/{path}'
    first = client.post(url, photo('white'), format='multipart')
    assert first.status_code == 201, first.data
    content = client.get(f'{url}{first.data["id"]}/{field}/')
    assert content.status_code == 200  # die Prüfsumme hat die Datei nicht leer gelesen
    again = client.post(url, photo('white'), format='multipart')
    assert again.status_code == 201 and again.data['id'] == first.data['id']
    assert client.post(url, photo('black'), format='multipart').status_code == 422
