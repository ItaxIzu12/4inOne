"""Web Push ohne Zusatzpaket (Reisen V2 E8, docs/DECISIONS.md D36).

- Verschlüsselung nach RFC 8291 (aes128gcm, RFC 8188): nur der Browser des Empfängers kann die Nachricht lesen, der
  Push-Dienst (Google, Mozilla, Apple, Microsoft) sieht nur verschlüsselte Bytes.
- Absenderkennung nach RFC 8292 (VAPID, ES256): der Push-Dienst nimmt nur Nachrichten an, die mit unserem Schlüssel
  signiert sind.
- Gesendet wird ausschließlich an bekannte Push-Dienste (ALLOWED_PUSH_HOSTS) – nie an beliebige Adressen, die ein
  Browser meldet (kein Server-Side-Request-Forgery).

Schlüssel: VAPID_PRIVATE_KEY (base64url, 32 Byte – wie `manage.py generate_vapid_keys` sie ausgibt), daraus wird der
öffentliche Schlüssel abgeleitet; VAPID_SUBJECT (mailto: oder https:). Ohne Schlüssel ist Push aus (`enabled()`).
Abhängigkeiten: cryptography, PyJWT, requests – alle schon im Projekt."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import struct
import time
from dataclasses import dataclass
from urllib.parse import urlsplit

import jwt
import requests
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from django.conf import settings

RECORD_SIZE = 4096
TTL_SECONDS = 6 * 60 * 60  # was nach 6 Stunden nicht zugestellt ist, ist als Erinnerung wertlos
TIMEOUT_SECONDS = 10
MAX_PAYLOAD = 3000  # Push-Dienste nehmen bis ~4 KB; Reserve für Kopf und Auth-Tag

# Bekannte Push-Dienste der Browser (Host oder Endung). Andere Adressen werden nie angenommen.
ALLOWED_PUSH_HOSTS = (
    'fcm.googleapis.com',            # Chrome, Edge (Chromium), Android, Opera, Samsung Internet
    'android.googleapis.com',
    '.push.services.mozilla.com',    # Firefox
    '.notify.windows.com',           # Edge (alt), Windows
    'web.push.apple.com',            # Safari (macOS 13+, iOS/iPadOS 16.4+ als Home-Bildschirm-App)
    '.push.apple.com',
)


class PushError(Exception):
    """Zustellung fehlgeschlagen. `gone` = Abo existiert beim Dienst nicht mehr (404/410) → löschen."""

    def __init__(self, message: str, status: int | None = None, gone: bool = False):
        super().__init__(message)
        self.status = status
        self.gone = gone


# --------------------------------------------------------------------------- Kodierung


def b64url_decode(value: str) -> bytes:
    value = value.strip()
    return base64.urlsafe_b64decode(value + '=' * (-len(value) % 4))


def b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b'=').decode('ascii')


def _hmac(key: bytes, data: bytes) -> bytes:
    return hmac.new(key, data, hashlib.sha256).digest()


def _public_bytes(key: ec.EllipticCurvePublicKey) -> bytes:
    return key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def private_key_from_b64(value: str) -> ec.EllipticCurvePrivateKey:
    raw = b64url_decode(value)
    if len(raw) != 32:
        raise ValueError('VAPID_PRIVATE_KEY muss 32 Byte (base64url) lang sein.')
    return ec.derive_private_key(int.from_bytes(raw, 'big'), ec.SECP256R1())


def generate_vapid_keys() -> tuple[str, str]:
    """(privat, öffentlich) als base64url – privat 32 Byte, öffentlich 65 Byte (unkomprimierter Punkt)."""
    key = ec.generate_private_key(ec.SECP256R1())
    private = key.private_numbers().private_value.to_bytes(32, 'big')
    return b64url_encode(private), b64url_encode(_public_bytes(key.public_key()))


def valid_subscription_keys(p256dh: str, auth: str) -> bool:
    """Prüft, ob die Schlüssel eines Abos verwendbar sind (gültiger P-256-Punkt, 16 Byte Auth-Geheimnis)."""
    try:
        point = b64url_decode(p256dh)
        secret = b64url_decode(auth)
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), point)
    except (ValueError, TypeError):
        return False
    return len(point) == 65 and len(secret) == 16


def allowed_endpoint(endpoint: str) -> bool:
    try:
        parts = urlsplit(endpoint)
    except ValueError:
        return False
    host = (parts.hostname or '').lower()
    if parts.scheme != 'https' or not host or parts.port not in (None, 443) or parts.username or parts.password:
        return False
    return any(host == h.lstrip('.') or (h.startswith('.') and host.endswith(h)) for h in ALLOWED_PUSH_HOSTS)


# --------------------------------------------------------------------------- RFC 8291


def encrypt(plaintext: bytes, ua_public_b64: str, auth_secret_b64: str,
            as_private: ec.EllipticCurvePrivateKey | None = None, salt: bytes | None = None) -> bytes:
    """Nachrichtentext für genau ein Abo verschlüsseln (ein Datensatz, aes128gcm). `as_private`/`salt` nur für Tests
    mit den Werten aus RFC 8291 Anhang A – sonst jedes Mal neu und zufällig."""
    ua_public = b64url_decode(ua_public_b64)
    auth_secret = b64url_decode(auth_secret_b64)
    ua_key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public)
    as_private = as_private or ec.generate_private_key(ec.SECP256R1())
    as_public = _public_bytes(as_private.public_key())
    salt = salt or os.urandom(16)

    ecdh_secret = as_private.exchange(ec.ECDH(), ua_key)
    prk_key = _hmac(auth_secret, ecdh_secret)
    ikm = _hmac(prk_key, b'WebPush: info\x00' + ua_public + as_public + b'\x01')
    prk = _hmac(salt, ikm)
    cek = _hmac(prk, b'Content-Encoding: aes128gcm\x00\x01')[:16]
    nonce = _hmac(prk, b'Content-Encoding: nonce\x00\x01')[:12]

    ciphertext = AESGCM(cek).encrypt(nonce, plaintext + b'\x02', None)  # 0x02 = letzter Datensatz, keine Auffüllung
    header = salt + struct.pack('!IB', RECORD_SIZE, len(as_public)) + as_public
    return header + ciphertext


# --------------------------------------------------------------------------- RFC 8292


@dataclass(frozen=True)
class Vapid:
    private_key: ec.EllipticCurvePrivateKey
    public_key_b64: str
    subject: str

    def authorization(self, endpoint: str, now: int | None = None) -> str:
        parts = urlsplit(endpoint)
        claims = {'aud': f'{parts.scheme}://{parts.netloc}', 'exp': (now or int(time.time())) + 12 * 60 * 60, 'sub': self.subject}
        token = jwt.encode(claims, self.private_key, algorithm='ES256', headers={'typ': 'JWT'})
        return f'vapid t={token}, k={self.public_key_b64}'


def vapid() -> Vapid | None:
    private = getattr(settings, 'VAPID_PRIVATE_KEY', '')
    subject = getattr(settings, 'VAPID_SUBJECT', '')
    if not private or not subject:
        return None
    key = private_key_from_b64(private)
    return Vapid(key, b64url_encode(_public_bytes(key.public_key())), subject)


def enabled() -> bool:
    try:
        return vapid() is not None
    except ValueError:
        return False


def public_key() -> str:
    keys = vapid() if enabled() else None
    return keys.public_key_b64 if keys else ''


# --------------------------------------------------------------------------- Nachricht und Versand


def notification_payload(title: str, body: str, url: str, tag: str) -> bytes:
    """Format des Angular-Service-Workers (ngsw): zeigt die Mitteilung selbst an und öffnet beim Antippen `url`
    (ein bestehendes Lumiknot-Fenster, sonst ein neues). Nur Pfade der eigenen App."""
    if not url.startswith('/') or url.startswith('//'):
        url = '/'
    payload = {
        'notification': {
            'title': title[:120],
            'body': body[:240],
            'icon': '/icon-192.png',
            'tag': tag[:64],
            'lang': 'de',
            'data': {'onActionClick': {'default': {'operation': 'navigateLastFocusedOrOpen', 'url': url}}},
        }
    }
    raw = json.dumps(payload, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    if len(raw) > MAX_PAYLOAD:
        raise ValueError('Nachricht zu lang für Web Push.')
    return raw


def send(endpoint: str, p256dh: str, auth: str, payload: bytes, *, urgency: str = 'normal', topic: str = '',
         session: requests.Session | None = None) -> int:
    """Eine Nachricht an ein Abo. Gibt den HTTP-Status zurück; wirft PushError bei Fehlern (gone=True → Abo löschen)."""
    keys = vapid()
    if keys is None:
        raise PushError('Web Push ist nicht eingerichtet.')
    if not allowed_endpoint(endpoint):
        raise PushError('Unbekannter Push-Dienst.', gone=True)
    body = encrypt(payload, p256dh, auth)
    headers = {
        'Authorization': keys.authorization(endpoint),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        'TTL': str(TTL_SECONDS),
        'Urgency': urgency,
    }
    if topic:
        headers['Topic'] = topic[:32]  # ersetzt eine noch nicht zugestellte Nachricht mit demselben Thema
    try:
        response = (session or requests).post(endpoint, data=body, headers=headers, timeout=TIMEOUT_SECONDS, allow_redirects=False)
    except requests.RequestException as exc:
        raise PushError(f'Push-Dienst nicht erreichbar ({type(exc).__name__}).') from None
    if response.status_code in (404, 410):
        raise PushError('Abo existiert nicht mehr.', response.status_code, gone=True)
    if response.status_code == 413:
        raise PushError('Nachricht zu groß.', 413)
    if not 200 <= response.status_code < 300:
        raise PushError(f'Push-Dienst antwortet {response.status_code}.', response.status_code)
    return response.status_code
