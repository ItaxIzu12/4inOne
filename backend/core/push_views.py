"""Web Push (Reisen V2 E8, docs/DECISIONS.md D36) – Geräte und Einstellungen der eigenen Person.

push/                  GET  {enabled, public_key, preferences, devices}
push/preferences/      PATCH {checkin?, departure?, trip_start?}
push/subscriptions/    POST {endpoint, keys: {p256dh, auth}, label?} – dieses Gerät eintragen (gleiche Adresse = ersetzen)
push/subscriptions/<id>/  DELETE – ein Gerät entfernen
push/unsubscribe/      POST {endpoint} – dieses Gerät austragen (auch ohne ID, z. B. beim Abmelden)
push/test/             POST – Probe an alle eigenen Geräte (begrenzt)

Nur eigene Datensätze; fremde IDs sind 404. Adressen nur bekannter Push-Dienste (core/webpush.allowed_endpoint)."""

from __future__ import annotations

from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from config.brand import PRODUCT_NAME

from . import webpush
from .models import PushSubscription, UserPreference
from .throttling import LocalCacheThrottle

TOPICS = {'checkin': 'push_checkin', 'departure': 'push_departure', 'trip_start': 'push_trip_start'}


class _PerUserThrottle(LocalCacheThrottle):
    """Pro Person, im 'throttle'-Cache wie alle anderen Limits – nicht im Redis-Default-Cache (core/throttling.py)."""

    def get_cache_key(self, request, view):
        return self.cache_format % {'scope': self.scope, 'ident': request.user.pk}


class PushWriteThrottle(_PerUserThrottle):
    scope = 'push_write'
    rate = '60/hour'


class PushTestThrottle(_PerUserThrottle):
    scope = 'push_test'
    rate = '6/hour'


def _preferences(user) -> dict:
    pref = UserPreference.objects.filter(user=user).first()
    return {topic: getattr(pref, field) if pref else True for topic, field in TOPICS.items()}


def _device(sub: PushSubscription) -> dict:
    return {
        'id': sub.pk,
        'label': sub.label,
        'created_at': sub.created_at.isoformat(),
        'last_success_at': sub.last_success_at.isoformat() if sub.last_success_at else None,
        # Damit die Oberfläche „dieses Gerät“ erkennt, ohne die ganze Adresse zurückzugeben
        'endpoint_hint': sub.endpoint[-24:],
    }


class _PushView(APIView):
    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        return [] if self.request.method in ('GET', 'HEAD', 'OPTIONS') else [PushWriteThrottle()]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store'
        return response


class PushOverviewView(_PushView):
    def get(self, request):
        return Response({
            'enabled': webpush.enabled(),
            'public_key': webpush.public_key(),
            'preferences': _preferences(request.user),
            'devices': [_device(s) for s in PushSubscription.objects.filter(user=request.user)],
        })


class PushPreferencesView(_PushView):
    def patch(self, request):
        body = request.data if isinstance(request.data, dict) else {}
        changes = {}
        for topic, field in TOPICS.items():
            if topic in body:
                if not isinstance(body[topic], bool):
                    raise ValidationError({topic: 'Bitte true oder false.'})
                changes[field] = body[topic]
        if not changes:
            raise ValidationError({'detail': 'Keine Einstellung angegeben.'})
        UserPreference.objects.update_or_create(user=request.user, defaults=changes)
        return Response(_preferences(request.user))


class PushSubscriptionsView(_PushView):
    def post(self, request):
        if not webpush.enabled():
            return Response({'detail': 'Push-Mitteilungen sind auf diesem Server nicht eingerichtet.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        body = request.data if isinstance(request.data, dict) else {}
        endpoint = str(body.get('endpoint') or '').strip()
        keys = body.get('keys') if isinstance(body.get('keys'), dict) else {}
        p256dh, auth = str(keys.get('p256dh') or ''), str(keys.get('auth') or '')
        label = str(body.get('label') or '').strip()[:80]
        if len(endpoint) > 1000 or not webpush.allowed_endpoint(endpoint):
            raise ValidationError({'endpoint': 'Dieser Browser nutzt einen unbekannten Push-Dienst.'})
        if len(p256dh) > 100 or len(auth) > 40 or not webpush.valid_subscription_keys(p256dh, auth):
            raise ValidationError({'keys': 'Ungültige Schlüssel.'})
        with transaction.atomic():
            # Dieselbe Adresse = dasselbe Gerät/Profil: meldet sich jemand anderes im selben Browser an, gehört es jetzt ihm
            PushSubscription.objects.filter(endpoint=endpoint).exclude(user=request.user).delete()
            existing = PushSubscription.objects.select_for_update().filter(endpoint=endpoint).first()
            if existing is None and PushSubscription.objects.filter(user=request.user).count() >= PushSubscription.MAX_PER_USER:
                raise ValidationError({'detail': f'Höchstens {PushSubscription.MAX_PER_USER} Geräte. Entferne zuerst ein altes.'})
            sub, created = PushSubscription.objects.update_or_create(
                endpoint=endpoint,
                defaults={'user': request.user, 'p256dh': p256dh, 'auth': auth, 'label': label, 'failures': 0},
            )
        return Response(_device(sub), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class PushSubscriptionDetailView(_PushView):
    def delete(self, request, pk):
        deleted, _ = PushSubscription.objects.filter(user=request.user, pk=pk).delete()
        if not deleted:
            raise NotFound()
        return Response(status=status.HTTP_204_NO_CONTENT)


class PushUnsubscribeView(_PushView):
    def post(self, request):
        body = request.data if isinstance(request.data, dict) else {}
        endpoint = str(body.get('endpoint') or '').strip()[:1000]
        PushSubscription.objects.filter(user=request.user, endpoint=endpoint).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def deliver(sub: PushSubscription, payload: bytes, *, urgency: str = 'normal', topic: str = '') -> bool:
    """Eine Nachricht an ein Gerät; pflegt Erfolg/Fehler am Abo (weg beim Dienst oder 5 Fehlschläge → löschen)."""
    try:
        webpush.send(sub.endpoint, sub.p256dh, sub.auth, payload, urgency=urgency, topic=topic)
    except webpush.PushError as exc:
        if exc.gone or sub.failures + 1 >= 5:
            sub.delete()
        else:
            PushSubscription.objects.filter(pk=sub.pk).update(failures=sub.failures + 1)
        return False
    PushSubscription.objects.filter(pk=sub.pk).update(failures=0, last_success_at=timezone.now())
    return True


class PushTestView(_PushView):
    def get_throttles(self):
        return [PushTestThrottle()]

    def post(self, request):
        if not webpush.enabled():
            return Response({'detail': 'Push-Mitteilungen sind auf diesem Server nicht eingerichtet.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        subs = list(PushSubscription.objects.filter(user=request.user))
        if not subs:
            raise ValidationError({'detail': 'Auf keinem Gerät eingeschaltet.'})
        payload = webpush.notification_payload(PRODUCT_NAME, 'So sehen Erinnerungen auf diesem Gerät aus.', '/einstellungen/profil', 'test')
        sent = sum(deliver(s, payload, topic='test') for s in subs)
        return Response({'sent': sent, 'devices': len(subs)})
