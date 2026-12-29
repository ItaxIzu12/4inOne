"""Aktive Sitzungen (Geräte) und Profil unter /api/v1/auth/."""

import pytest
from django.contrib.auth import get_user_model
from django.test import Client

from core.models import UserSession

pytestmark = pytest.mark.django_db

PASSWORD = 'Sicher-Wald-27x'
AGENT_A = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605 Version/17.0 Safari/605'
AGENT_B = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605 Version/17.0 Mobile Safari/604'


@pytest.fixture
def user():
    return get_user_model().objects.create_user(username='mira@example.com', email='mira@example.com', password=PASSWORD, first_name='Mira')


def sign_in(agent, email='mira@example.com'):
    client = Client(HTTP_USER_AGENT=agent)
    response = client.post('/api/v1/auth/login/', {'email': email, 'password': PASSWORD}, content_type='application/json')
    assert response.status_code == 200, response.content
    return client, response.json()['access']


def get(client, path, token, method='get'):
    return getattr(client, method)(path, HTTP_AUTHORIZATION=f'Bearer {token}', content_type='application/json')


def test_login_records_the_device_and_marks_it_as_current(user):
    client, token = sign_in(AGENT_A)
    rows = get(client, '/api/v1/auth/sessions/', token).json()
    assert len(rows) == 1
    assert rows[0]['current'] is True and rows[0]['device'] == AGENT_A
    assert set(rows[0]) == {'id', 'device', 'created_at', 'last_seen', 'current'}   # keine IP, kein Token


def test_two_devices_are_listed_and_only_the_asking_one_is_current(user):
    a, token_a = sign_in(AGENT_A)
    b, token_b = sign_in(AGENT_B)
    rows = get(a, '/api/v1/auth/sessions/', token_a).json()
    assert [r['current'] for r in rows if r['device'] == AGENT_A] == [True]
    assert [r['current'] for r in rows if r['device'] == AGENT_B] == [False]
    rows_b = get(b, '/api/v1/auth/sessions/', token_b).json()
    assert [r['device'] for r in rows_b if r['current']] == [AGENT_B]


def test_refresh_keeps_the_session_and_follows_the_new_token(user):
    client, token = sign_in(AGENT_A)
    before = UserSession.objects.get()
    assert client.post('/api/v1/auth/refresh/', content_type='application/json').status_code == 200
    after = UserSession.objects.get()
    assert after.sid == before.sid and after.current_jti != before.current_jti
    assert len(get(client, '/api/v1/auth/sessions/', token).json()) == 1        # nicht doppelt


def test_revoking_another_device_stops_its_refresh(user):
    a, token_a = sign_in(AGENT_A)
    b, _ = sign_in(AGENT_B)
    other = next(r for r in get(a, '/api/v1/auth/sessions/', token_a).json() if not r['current'])
    assert get(a, f"/api/v1/auth/sessions/{other['id']}/", token_a, 'delete').status_code == 204
    assert b.post('/api/v1/auth/refresh/', content_type='application/json').status_code == 401   # das andere Gerät ist abgemeldet
    assert a.post('/api/v1/auth/refresh/', content_type='application/json').status_code == 200   # dieses bleibt
    assert len(get(a, '/api/v1/auth/sessions/', token_a).json()) == 1


def test_the_current_device_is_signed_out_with_logout_not_here(user):
    a, token_a = sign_in(AGENT_A)
    own = get(a, '/api/v1/auth/sessions/', token_a).json()[0]['id']
    assert get(a, f'/api/v1/auth/sessions/{own}/', token_a, 'delete').status_code == 400
    assert UserSession.objects.count() == 1


def test_sign_out_all_others_keeps_this_device(user):
    a, token_a = sign_in(AGENT_A)
    b, _ = sign_in(AGENT_B)
    c, _ = sign_in(AGENT_B)
    assert get(a, '/api/v1/auth/sessions/', token_a, 'delete').status_code == 204
    rows = get(a, '/api/v1/auth/sessions/', token_a).json()
    assert len(rows) == 1 and rows[0]['current'] is True
    assert b.post('/api/v1/auth/refresh/', content_type='application/json').status_code == 401
    assert c.post('/api/v1/auth/refresh/', content_type='application/json').status_code == 401


def test_logout_removes_the_session(user):
    a, token_a = sign_in(AGENT_A)
    assert get(a, '/api/v1/auth/logout/', token_a, 'post').status_code == 204
    assert UserSession.objects.count() == 0


def test_sessions_are_private_and_need_a_login(user):
    other = get_user_model().objects.create_user(username='x@example.com', email='x@example.com', password=PASSWORD, first_name='X')
    _, token_other = sign_in(AGENT_A, 'x@example.com')
    a, token_a = sign_in(AGENT_B)
    foreign = UserSession.objects.get(user=other)
    assert get(a, f'/api/v1/auth/sessions/{foreign.sid}/', token_a, 'delete').status_code == 404
    assert UserSession.objects.filter(pk=foreign.pk).exists()
    assert all(r['device'] == AGENT_B for r in get(a, '/api/v1/auth/sessions/', token_a).json())
    assert Client().get('/api/v1/auth/sessions/').status_code == 401


def test_profile_name_can_be_changed_but_not_the_email(user):
    client, token = sign_in(AGENT_A)
    assert get(client, '/api/v1/auth/me/', token).json() == {'name': 'Mira', 'email': 'mira@example.com', 'home_currency': 'EUR', 'email_verified': False, 'is_admin': False, 'has_password': True, 'reminder_email': 'off', 'external_places': None, 'week_start': 1, 'federal_state': '', 'favorites': None, 'start_view': 'today'}
    response = client.patch('/api/v1/auth/me/', {'name': ' Mira Neu ', 'email': 'evil@example.com'}, content_type='application/json', HTTP_AUTHORIZATION=f'Bearer {token}')
    assert response.status_code == 200 and response.json() == {'name': 'Mira Neu', 'email': 'mira@example.com', 'home_currency': 'EUR', 'email_verified': False, 'is_admin': False, 'has_password': True, 'reminder_email': 'off', 'external_places': None, 'week_start': 1, 'federal_state': '', 'favorites': None, 'start_view': 'today'}
    user.refresh_from_db()
    assert user.first_name == 'Mira Neu' and user.email == 'mira@example.com' and user.username == 'mira@example.com'
    short = client.patch('/api/v1/auth/me/', {'name': 'M'}, content_type='application/json', HTTP_AUTHORIZATION=f'Bearer {token}')
    assert short.status_code == 400
    assert Client().patch('/api/v1/auth/me/', {'name': 'Zwei'}, content_type='application/json').status_code == 401


# ---- Gnadenfrist für das gerade rotierte Refresh-Token (Planner Phase 11, R1) ----
# Der Browser lädt neu, während die Antwort mit dem neuen Cookie unterwegs ist: er verwirft sie und schickt das alte.

REFRESH = '/api/v1/auth/refresh/'


def _lost_rotation(client):
    """Refresh, dessen Antwort der Browser nie bekommt: danach steckt wieder das alte Cookie im Client."""
    old = client.cookies['refresh_token'].value
    response = client.post(REFRESH, content_type='application/json')
    assert response.status_code == 200
    delivered = response.cookies['refresh_token'].value
    client.cookies['refresh_token'] = old
    return old, delivered


def test_reload_during_refresh_keeps_the_person_signed_in(user):
    client, _ = sign_in(AGENT_A)
    _, delivered = _lost_rotation(client)
    response = client.post(REFRESH, content_type='application/json')
    assert response.status_code == 200
    assert response.json()['access'] and response.json()['user']['email'] == 'mira@example.com'
    # dasselbe aktuelle Token noch einmal – kein zusätzliches gültiges Token
    assert response.cookies['refresh_token'].value == delivered
    session = UserSession.objects.get()
    assert len(UserSession.objects.all()) == 1
    # danach geht es normal weiter
    assert client.post(REFRESH, content_type='application/json').status_code == 200
    assert UserSession.objects.get().current_jti != session.current_jti


def test_grace_is_idempotent_for_two_racing_tabs(user):
    client, _ = sign_in(AGENT_A)
    old, delivered = _lost_rotation(client)
    for _ in range(2):
        client.cookies['refresh_token'] = old
        response = client.post(REFRESH, content_type='application/json')
        assert response.status_code == 200 and response.cookies['refresh_token'].value == delivered


def test_grace_ends_after_the_window_and_is_not_extended(user, settings):
    from datetime import timedelta
    from django.utils import timezone

    settings.REFRESH_REUSE_GRACE_SECONDS = 30
    client, _ = sign_in(AGENT_A)
    old, _ = _lost_rotation(client)
    assert client.post(REFRESH, content_type='application/json').status_code == 200   # innerhalb: gut
    UserSession.objects.update(rotated_at=timezone.now() - timedelta(seconds=31))
    client.cookies['refresh_token'] = old
    assert client.post(REFRESH, content_type='application/json').status_code == 401   # nach der Frist: abgemeldet wie bisher


def test_only_the_immediately_previous_token_is_accepted(user):
    client, _ = sign_in(AGENT_A)
    first = client.cookies['refresh_token'].value
    assert client.post(REFRESH, content_type='application/json').status_code == 200
    assert client.post(REFRESH, content_type='application/json').status_code == 200   # zwei Rotationen
    client.cookies['refresh_token'] = first
    assert client.post(REFRESH, content_type='application/json').status_code == 401


def test_grace_never_survives_logout_device_signout_or_password_change(user):
    # Abmelden
    client, _ = sign_in(AGENT_A)
    old, _ = _lost_rotation(client)
    client.cookies['refresh_token'] = old
    client.post('/api/v1/auth/logout/', content_type='application/json')
    client.cookies['refresh_token'] = old
    assert client.post(REFRESH, content_type='application/json').status_code == 401

    # Gerät von einem anderen aus abgemeldet
    a, token_a = sign_in(AGENT_A)
    b, _ = sign_in(AGENT_B)
    old_b, _ = _lost_rotation(b)
    other = next(r for r in get(a, '/api/v1/auth/sessions/', token_a).json() if not r['current'])
    assert get(a, f"/api/v1/auth/sessions/{other['id']}/", token_a, 'delete').status_code == 204
    b.cookies['refresh_token'] = old_b
    assert b.post(REFRESH, content_type='application/json').status_code == 401

    # Passwort geändert
    c, _ = sign_in(AGENT_A)
    old_c, _ = _lost_rotation(c)
    user.refresh_from_db()
    user.set_password('Neu-Wald-28y')
    user.save()
    c.cookies['refresh_token'] = old_c
    assert c.post(REFRESH, content_type='application/json').status_code == 401


def test_forged_or_foreign_tokens_get_no_grace(user):
    other = get_user_model().objects.create_user(username='ole@example.com', email='ole@example.com', password=PASSWORD)
    client, _ = sign_in(AGENT_A)
    old, _ = _lost_rotation(client)
    # Signatur verändert
    client.cookies['refresh_token'] = old[:-3] + ('aaa' if not old.endswith('aaa') else 'bbb')
    assert client.post(REFRESH, content_type='application/json').status_code == 401
    # fremde Sitzung: Oles altes Token passt nicht zu Miras Sitzung und umgekehrt
    ole, _ = sign_in(AGENT_B, email='ole@example.com')
    ole_old, _ = _lost_rotation(ole)
    UserSession.objects.filter(user=other).update(previous_jti='x')   # Oles Sitzung kennt sein altes Token nicht mehr
    ole.cookies['refresh_token'] = ole_old
    assert ole.post(REFRESH, content_type='application/json').status_code == 401


def test_grace_can_be_switched_off(user, settings):
    settings.REFRESH_REUSE_GRACE_SECONDS = 0
    client, _ = sign_in(AGENT_A)
    _lost_rotation(client)
    assert client.post(REFRESH, content_type='application/json').status_code == 401
