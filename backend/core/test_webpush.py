"""Web Push (Reisen V2 E8, D36): Verschlüsselung gegen RFC 8291 Anhang A, VAPID-Signatur, erlaubte Push-Dienste,
Geräte nur für die eigene Person, Erinnerungen genau einmal und nur an Berechtigte."""

from datetime import datetime, timedelta
from datetime import timezone as dt_timezone
from unittest import mock
from zoneinfo import ZoneInfo

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from django.contrib.auth import get_user_model
from django.core.management import call_command
from rest_framework.test import APIClient

from core import webpush
from core.models import PushDelivery, PushSubscription, UserPreference

PRIVATE, PUBLIC = webpush.generate_vapid_keys()
FCM = 'https://fcm.googleapis.com/fcm/send/abc123'
# Schlüssel eines echten Browser-Abos aus RFC 8291 Anhang A
UA_PRIVATE = 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94'
UA_PUBLIC = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
AUTH = 'BTBZMqHH6r4Tts7J_aSIgg'


@pytest.fixture
def keys(settings):
    settings.VAPID_PRIVATE_KEY = PRIVATE
    settings.VAPID_SUBJECT = 'mailto:test@example.org'


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='irrelevant-1A')


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


# --------------------------------------------------------------------------- Bibliothek


def test_encryption_matches_rfc_8291_appendix_a():
    body = webpush.encrypt(
        b'When I grow up, I want to be a watermelon', UA_PUBLIC, AUTH,
        as_private=webpush.private_key_from_b64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
        salt=webpush.b64url_decode('DGv6ra1nlYgDCS1FRnbzlw'),
    )
    assert webpush.b64url_encode(body) == (
        'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_'
        'yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
    )


def test_random_encryption_decrypts_for_the_receiver_only():
    body = webpush.encrypt(b'{"x":1}', UA_PUBLIC, AUTH)
    salt, as_public = body[:16], body[21:86]
    ua_key = webpush.private_key_from_b64(UA_PRIVATE)
    secret = ua_key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_public))
    prk_key = webpush._hmac(webpush.b64url_decode(AUTH), secret)
    ikm = webpush._hmac(prk_key, b'WebPush: info\x00' + webpush.b64url_decode(UA_PUBLIC) + as_public + b'\x01')
    prk = webpush._hmac(salt, ikm)
    cek = webpush._hmac(prk, b'Content-Encoding: aes128gcm\x00\x01')[:16]
    nonce = webpush._hmac(prk, b'Content-Encoding: nonce\x00\x01')[:12]
    assert AESGCM(cek).decrypt(nonce, body[86:], None) == b'{"x":1}\x02'


def test_vapid_header_is_a_valid_es256_token(keys):
    header = webpush.vapid().authorization(FCM)
    token = header.split('t=')[1].split(',')[0]
    public = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), webpush.b64url_decode(PUBLIC))
    claims = jwt.decode(token, public, algorithms=['ES256'], audience='https://fcm.googleapis.com')
    assert claims['sub'] == 'mailto:test@example.org'
    assert header.endswith(f'k={PUBLIC}')


@pytest.mark.parametrize('endpoint,ok', [
    (FCM, True),
    ('https://updates.push.services.mozilla.com/wpush/v2/x', True),
    ('https://web.push.apple.com/abc', True),
    ('https://db5p.notify.windows.com/w/?token=x', True),
    ('http://fcm.googleapis.com/fcm/send/x', False),
    ('https://fcm.googleapis.com.evil.example/x', False),
    ('https://evil-push.services.mozilla.com.example/x', False),
    ('https://127.0.0.1/x', False),
    ('https://fcm.googleapis.com:8443/x', False),
    ('https://user:pw@fcm.googleapis.com/x', False),
    ('https://localhost/x', False),
])
def test_only_known_push_services(endpoint, ok):
    assert webpush.allowed_endpoint(endpoint) is ok


def test_without_keys_push_is_off(settings):
    settings.VAPID_PRIVATE_KEY = ''
    assert not webpush.enabled() and webpush.public_key() == ''


def test_send_handles_gone_and_errors(keys):
    ok = mock.Mock(status_code=201)
    with mock.patch('core.webpush.requests.post', return_value=ok) as post:
        assert webpush.send(FCM, UA_PUBLIC, AUTH, b'{}', urgency='high') == 201
    headers = post.call_args.kwargs['headers']
    assert headers['Content-Encoding'] == 'aes128gcm' and headers['Urgency'] == 'high' and headers['TTL']
    assert post.call_args.kwargs['allow_redirects'] is False
    with mock.patch('core.webpush.requests.post', return_value=mock.Mock(status_code=410)):
        with pytest.raises(webpush.PushError) as gone:
            webpush.send(FCM, UA_PUBLIC, AUTH, b'{}')
    assert gone.value.gone
    with pytest.raises(webpush.PushError):
        webpush.send('https://evil.example/x', UA_PUBLIC, AUTH, b'{}')


# --------------------------------------------------------------------------- Endpunkte


@pytest.mark.django_db
def test_devices_belong_to_their_owner(keys):
    anna, ben = _user('anna'), _user('ben')
    overview = _client(anna).get('/api/v1/push/').json()
    assert overview['enabled'] and overview['public_key'] == PUBLIC
    assert overview['preferences'] == {'checkin': True, 'departure': True, 'trip_start': True, 'calendar': True, 'tasks': True, 'household': True}

    body = {'endpoint': FCM, 'keys': {'p256dh': UA_PUBLIC, 'auth': AUTH}, 'label': 'iPhone'}
    assert _client(anna).post('/api/v1/push/subscriptions/', body, format='json').status_code == 201
    assert _client(anna).post('/api/v1/push/subscriptions/', body, format='json').status_code == 200  # gleiches Gerät
    sub = PushSubscription.objects.get()
    assert _client(ben).delete(f'/api/v1/push/subscriptions/{sub.pk}/').status_code == 404
    assert 'endpoint' not in _client(anna).get('/api/v1/push/').json()['devices'][0]

    # Ben meldet sich im selben Browser an → das Gerät gehört jetzt ihm, Anna bekommt dort nichts mehr
    assert _client(ben).post('/api/v1/push/subscriptions/', body, format='json').status_code == 201
    assert PushSubscription.objects.get().user == ben
    assert _client(ben).post('/api/v1/push/unsubscribe/', {'endpoint': FCM}, format='json').status_code == 204
    assert not PushSubscription.objects.exists()


@pytest.mark.django_db
def test_subscription_validation_and_limits(keys, settings):
    anna = _user('anna')
    client = _client(anna)
    bad = [
        {'endpoint': 'https://169.254.169.254/latest', 'keys': {'p256dh': UA_PUBLIC, 'auth': AUTH}},
        {'endpoint': FCM, 'keys': {'p256dh': 'abc', 'auth': AUTH}},
        {'endpoint': FCM, 'keys': {'p256dh': UA_PUBLIC, 'auth': 'kurz'}},
        {'endpoint': FCM},
    ]
    for body in bad:
        assert client.post('/api/v1/push/subscriptions/', body, format='json').status_code == 400, body
    for i in range(PushSubscription.MAX_PER_USER):
        PushSubscription.objects.create(user=anna, endpoint=f'{FCM}{i}', p256dh=UA_PUBLIC, auth=AUTH)
    over = client.post('/api/v1/push/subscriptions/', {'endpoint': FCM + 'x', 'keys': {'p256dh': UA_PUBLIC, 'auth': AUTH}}, format='json')
    assert over.status_code == 400
    settings.VAPID_PRIVATE_KEY = ''
    off = client.post('/api/v1/push/subscriptions/', {'endpoint': FCM + 'y', 'keys': {'p256dh': UA_PUBLIC, 'auth': AUTH}}, format='json')
    assert off.status_code == 503


@pytest.mark.django_db
def test_preferences_and_test_push(keys):
    anna = _user('anna')
    client = _client(anna)
    assert client.patch('/api/v1/push/preferences/', {'departure': False}, format='json').json() == {'checkin': True, 'departure': False, 'trip_start': True, 'calendar': True, 'tasks': True, 'household': True}
    assert client.patch('/api/v1/push/preferences/', {'departure': 'nein'}, format='json').status_code == 400
    assert client.post('/api/v1/push/test/').status_code == 400  # kein Gerät
    PushSubscription.objects.create(user=anna, endpoint=FCM, p256dh=UA_PUBLIC, auth=AUTH)
    PushSubscription.objects.create(user=anna, endpoint=FCM + 'gone', p256dh=UA_PUBLIC, auth=AUTH)

    def answer(url, **kwargs):
        return mock.Mock(status_code=410 if url.endswith('gone') else 201)

    with mock.patch('core.webpush.requests.post', side_effect=answer):
        assert client.post('/api/v1/push/test/').json() == {'sent': 1, 'devices': 2}
    assert list(PushSubscription.objects.values_list('endpoint', flat=True)) == [FCM]  # Abgelaufenes aufgeräumt


# --------------------------------------------------------------------------- Erinnerungen


@pytest.mark.django_db
def test_reminders_once_and_only_to_entitled_people(keys):
    from reisen.models import Trip, TripBooking, TripParticipant
    from reisen.push_reminders import send_due

    anna, ben, eve = _user('anna'), _user('ben'), _user('eve')
    for user in (anna, ben, eve):
        PushSubscription.objects.create(user=user, endpoint=f'{FCM}-{user.pk}', p256dh=UA_PUBLIC, auth=AUTH)
    now = datetime(2027, 5, 10, 8, 0, tzinfo=dt_timezone.utc)
    trip = Trip.objects.create(owner=anna, title='Lissabon', start_date=now.date(), end_date=now.date() + timedelta(days=4))
    TripParticipant.objects.create(trip=trip, user=anna, role=TripParticipant.Role.OWNER)
    TripParticipant.objects.create(trip=trip, user=ben, role=TripParticipant.Role.VIEWER)
    flight = TripBooking.objects.create(
        trip=trip, kind=TripBooking.Kind.FLIGHT, title='TP 571', from_place='Frankfurt', to_place='Lissabon',
        flight_number='TP571', start_date=now.date(), start_time=(now + timedelta(hours=2, minutes=50)).time(),
        start_tz='UTC', starts_at=now + timedelta(hours=2, minutes=50), checkin_opens_at=now - timedelta(minutes=10),
        created_by=anna,
    )
    private = TripBooking.objects.create(
        trip=trip, kind=TripBooking.Kind.TRAIN, title='ICE', from_place='Köln', to_place='Frankfurt', start_date=now.date(),
        start_time=(now + timedelta(hours=3)).time(), start_tz='UTC', starts_at=now + timedelta(hours=3),
        visibility=TripBooking.Visibility.PRIVATE, created_by=ben,
    )
    UserPreference.objects.create(user=anna, push_checkin=False)

    sent = []
    with mock.patch('core.webpush.requests.post', side_effect=lambda url, **kw: sent.append(url) or mock.Mock(status_code=201)):
        stats = send_due(now)
        again = send_due(now + timedelta(minutes=5))
    by_key = {(d.user.username.split('@')[0], d.key.split(':')[0]) for d in PushDelivery.objects.select_related('user')}
    assert ('anna', 'checkin') not in by_key            # Thema aus
    assert ('ben', 'checkin') in by_key                 # Mitreisender sieht die Buchung
    assert ('anna', 'departure') in by_key and ('ben', 'departure') in by_key
    assert PushDelivery.objects.filter(key__startswith='departure:').count() == 3  # Flug: Anna + Ben; privater Zug: nur Ben
    assert PushDelivery.objects.get(key__startswith=f'departure:{private.pk}:').user == ben
    assert not any(u == 'eve' for u, _ in by_key)       # reist nicht mit
    assert stats['sent'] == 4 and again['sent'] == 0     # zweiter Lauf schickt nichts doppelt
    assert len(sent) == 4
    assert private.pk and flight.pk


@pytest.mark.django_db
def test_trip_start_cancelled_and_without_keys(keys, settings):
    from reisen.models import Trip, TripParticipant
    from reisen.push_reminders import send_due

    anna = _user('anna')
    PushSubscription.objects.create(user=anna, endpoint=FCM, p256dh=UA_PUBLIC, auth=AUTH)
    home = ZoneInfo(settings.TIME_ZONE)
    now = datetime(2027, 6, 1, 18, 10, tzinfo=home)
    trip = Trip.objects.create(owner=anna, title='Rom', start_date=now.date() + timedelta(days=1), end_date=now.date() + timedelta(days=5))
    TripParticipant.objects.create(trip=trip, user=anna, role=TripParticipant.Role.OWNER)
    Trip.objects.create(owner=anna, title='Abgesagt', start_date=trip.start_date, end_date=trip.end_date, status=Trip.Status.CANCELLED)

    settings.VAPID_PRIVATE_KEY = ''
    assert send_due(now)['due'] == 0  # ohne Schlüssel passiert nichts
    settings.VAPID_PRIVATE_KEY = PRIVATE
    with mock.patch('core.webpush.requests.post', return_value=mock.Mock(status_code=201)):
        stats = send_due(now)
    assert stats == {'due': 1, 'sent': 1, 'skipped': 0, 'failed': 0, 'expired': 0}
    assert PushDelivery.objects.get().key.startswith(f'tripstart:{trip.pk}:')


def test_generate_vapid_keys_command(capsys):
    call_command('generate_vapid_keys')
    out = capsys.readouterr().out
    private = next(line.split('=', 1)[1] for line in out.splitlines() if line.startswith('VAPID_PRIVATE_KEY='))
    assert len(webpush.b64url_decode(private)) == 32


@pytest.mark.django_db
def test_push_catches_up_after_outage_with_honest_text(keys):
    """Travel R2: nach 6 Stunden Pause holt Push nach, was noch gilt; Verfallenes nur gezählt; Text nennt die Uhrzeit."""
    from reisen.models import Trip, TripBooking, TripParticipant
    from reisen.push_reminders import send_due

    anna = _user('anna')
    PushSubscription.objects.create(user=anna, endpoint=FCM, p256dh=UA_PUBLIC, auth=AUTH)
    now = datetime(2027, 5, 10, 8, 0, tzinfo=dt_timezone.utc)
    trip = Trip.objects.create(owner=anna, title='Lissabon', start_date=now.date(), end_date=now.date() + timedelta(days=4))
    TripParticipant.objects.create(trip=trip, user=anna, role=TripParticipant.Role.OWNER)

    def flight(departs, title):
        return TripBooking.objects.create(
            trip=trip, kind=TripBooking.Kind.FLIGHT, title=title, from_place='LIS', to_place='FRA', start_date=departs.date(),
            start_time=departs.time(), start_tz='UTC', starts_at=departs, created_by=anna)

    flight(now + timedelta(hours=1), 'noch gültig')       # fällig vor 2 Stunden
    flight(now - timedelta(minutes=30), 'abgeflogen')     # verfallen
    bodies = []
    with mock.patch('reisen.push_reminders.deliver', side_effect=lambda sub, payload, urgency: bodies.append(payload) or True):
        stats = send_due(now)
        again = send_due(now + timedelta(minutes=5))
    # „Morgen geht's los“ von gestern 18:00 galt bis Mitternacht: verfallen
    assert stats == {'due': 1, 'sent': 1, 'skipped': 0, 'failed': 0, 'expired': 2}
    assert again['sent'] == 0 and again['skipped'] == 1
    assert len(bodies) == 1
    text = bodies[0].decode()
    assert 'Abflug um 09:00 Uhr' in text and 'in 3 Stunden' not in text
