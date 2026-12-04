"""Domänen-Architektur Reisen (04.12.2026, docs/travel/TRAVEL_MODULE_BOUNDARIES.md): zentrale Zugriffsregeln
(reisen/access.py) und der gemeinsame Schlüsselring (reisen/crypto.py)."""

import base64
import hashlib
from datetime import date

import pytest
from cryptography.fernet import Fernet
from django.contrib.auth import get_user_model

from reisen import boarding, crypto, documents
from reisen.access import member_q, trip_id_param, trips_editable_by, trips_visible_to
from reisen.models import PackingItem, Trip, TripParticipant

pytestmark = pytest.mark.django_db


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


def trip(owner, title='Rom'):
    return Trip.objects.create(owner=owner, title=title, destination=title, start_date=date(2027, 5, 1), end_date=date(2027, 5, 5))


def test_visible_and_editable_follow_owner_and_roles_without_duplicates():
    sophie, max_, lena, jonas = user('sophie'), user('max'), user('lena'), user('jonas')
    rome = trip(sophie)
    TripParticipant.objects.create(trip=rome, user=max_, role=TripParticipant.Role.EDITOR)
    TripParticipant.objects.create(trip=rome, user=lena, role=TripParticipant.Role.VIEWER)
    TripParticipant.objects.create(trip=rome, user=sophie, role=TripParticipant.Role.OWNER)  # zweifach beteiligt
    trip(jonas, 'Oslo')

    assert list(trips_visible_to(sophie)) == [rome]
    assert list(trips_visible_to(max_)) == [rome]
    assert list(trips_visible_to(lena)) == [rome]
    assert list(trips_editable_by(sophie)) == [rome]
    assert list(trips_editable_by(max_)) == [rome]
    assert list(trips_editable_by(lena)) == []
    assert [t.title for t in trips_visible_to(jonas)] == ['Oslo']


def test_drafts_stay_out_of_dated_queries_and_member_q_reaches_trip_content():
    sophie = user('sophie')
    Trip.with_drafts.create(owner=sophie, title='Japan', status=Trip.Status.DRAFT)
    rome = trip(sophie)
    PackingItem.objects.create(trip=rome, title='Pass')
    assert list(trips_visible_to(sophie)) == [rome]
    assert PackingItem.objects.filter(member_q(sophie, 'trip__')).distinct().count() == 1


@pytest.mark.parametrize('raw, expected', [('7', 7), ('abc', None), ('-1', None), ('0', None), ('99999999999', None), (None, None)])
def test_trip_id_param(raw, expected):
    assert trip_id_param(raw) == expected


def _old_format(context: str, secret: str, plain: bytes) -> bytes:
    """So haben boarding.py und documents.py bis 04.12.2026 verschlüsselt – gespeicherte Werte müssen lesbar bleiben."""
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(f'{context}:{secret}'.encode()).digest())).encrypt(plain)


def test_keyrings_read_values_stored_before_the_refactoring(settings):
    settings.BOARDING_PASS_KEYS, settings.TRAVEL_DOCUMENT_KEYS = [], []
    secret = settings.SECRET_KEY
    assert boarding.decrypt(_old_format('4inone-bordkarte', secret, b'M1MUSTER/ANNA').decode()) == 'M1MUSTER/ANNA'
    assert documents.decrypt(_old_format('lumiknot-reisedokument', secret, b'%PDF')) == b'%PDF'


def test_keyrings_are_separate_and_reject_garbage():
    token = crypto.BOARDING.encrypt_text('CODE')
    assert crypto.BOARDING.decrypt_text(token) == 'CODE'
    assert crypto.DOCUMENTS.decrypt_text(token) is None
    assert crypto.BOARDING.decrypt_text('kein-token-ä') is None
    assert crypto.DOCUMENTS.decrypt_bytes(b'kaputt') is None
