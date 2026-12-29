"""Favoriten der Navigation (D42, V3 Stufe 1): persönlich, geprüfte Form, None = Standard der App."""

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

URL = '/api/v1/auth/me/'


def client_for(name):
    user = get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='x')
    client = APIClient()
    client.force_authenticate(user)
    return client


def save(client, value):
    return client.patch(URL, {'favorites': value}, format='json')


@pytest.mark.django_db
def test_favorites_keep_their_order_and_belong_to_one_person():
    mira, tom = client_for('mira'), client_for('tom')
    assert mira.get(URL).json()['favorites'] is None
    assert save(mira, ['einkauf', 'budgets', 'einkauf']).json()['favorites'] == ['einkauf', 'budgets']
    assert mira.get(URL).json()['favorites'] == ['einkauf', 'budgets']
    assert tom.get(URL).json()['favorites'] is None


@pytest.mark.django_db
def test_no_favorites_differs_from_never_changed_and_other_settings_stay():
    client = client_for('mira')
    assert save(client, []).json()['favorites'] == []
    assert client.patch(URL, {'week_start': 7}, format='json').json()['favorites'] == []
    body = save(client, None).json()
    assert body['favorites'] is None and body['week_start'] == 7


@pytest.mark.django_db
@pytest.mark.parametrize('value', ['einkauf', [1.5], ['A B'], ['<script>'], ['x\n'], ['x' * 41], [''], [None], [f'f{i}' for i in range(9)]])
def test_malformed_favorites_are_rejected(value):
    client = client_for('mira')
    assert save(client, value).status_code == 400
    assert client.get(URL).json()['favorites'] is None


@pytest.mark.django_db
def test_favorites_need_a_login():
    assert APIClient().patch(URL, {'favorites': []}, format='json').status_code == 401


@pytest.mark.django_db
def test_start_view_is_personal_checked_and_leaves_favorites_alone():
    mira, tom = client_for('mira'), client_for('tom')
    assert mira.get(URL).json()['start_view'] == 'today'
    save(mira, ['einkauf'])
    body = mira.patch(URL, {'start_view': 'plan'}, format='json').json()
    assert (body['start_view'], body['favorites']) == ('plan', ['einkauf'])
    for bad in ('finanzen', '', None, '/admin'):
        assert mira.patch(URL, {'start_view': bad}, format='json').status_code == 400
    assert mira.get(URL).json()['start_view'] == 'plan'
    assert tom.get(URL).json()['start_view'] == 'today'
