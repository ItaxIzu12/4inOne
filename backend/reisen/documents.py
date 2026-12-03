"""Reisedokumente (Reisen V2 Stufe 4, D32): Verschlüsselung von Ausweis- und Visum-Dateien, Kontingent, Download.

Schlüssel: `TRAVEL_DOCUMENT_KEYS` (der erste verschlüsselt, alle weiteren entschlüsseln noch), danach `SECRET_KEY` und
seine Fallbacks – gleiches Muster wie Bordkarten (reisen/boarding.py), aber eigener Ableitungs-Kontext.
"""

from __future__ import annotations

import base64
import hashlib
import io

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from django.conf import settings
from django.db.models import Sum

QUOTA = 250 * 1024 * 1024  # 250 MB je Person (D32)
MAX_PER_PERSON = 2000
ENCRYPTED_CATEGORIES = {'ID', 'VISA'}
# Ausweisbezogene Dokumente bleiben immer privat
PRIVATE_CATEGORIES = {'ID', 'VISA'}
DOCUMENT_TYPES = {'application/pdf', 'image/png', 'image/jpeg', 'image/webp'}


def _key(secret: str) -> Fernet:
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(f'lumiknot-reisedokument:{secret}'.encode()).digest()))


def _fernet() -> MultiFernet:
    secrets = [*getattr(settings, 'TRAVEL_DOCUMENT_KEYS', []), settings.SECRET_KEY, *getattr(settings, 'SECRET_KEY_FALLBACKS', [])]
    return MultiFernet([_key(s) for s in dict.fromkeys(s for s in secrets if s)])


def encrypt(data: bytes) -> bytes:
    return _fernet().encrypt(data)


def decrypt(data: bytes) -> bytes | None:
    try:
        return _fernet().decrypt(data)
    except (InvalidToken, ValueError):
        return None


def used_bytes(user) -> int:
    """Belegter Speicher in Reisen: Dokumente plus eigene Fotos der Reiseideen (ein Kontingent, D32)."""
    from .models import TravelDocument, TripIdea

    docs = TravelDocument.objects.filter(owner=user).aggregate(total=Sum('size'))['total'] or 0
    photos = TripIdea.objects.filter(owner=user).aggregate(total=Sum('image_size'))['total'] or 0
    return docs + photos


def read_plain(doc) -> bytes | None:
    """Inhalt der Datei im Klartext (entschlüsselt, wenn nötig); None, wenn sie fehlt oder unlesbar ist."""
    if not doc.file:
        return None
    try:
        with doc.file.open('rb') as handle:
            raw = handle.read()
    except (FileNotFoundError, OSError):
        return None
    return decrypt(raw) if doc.encrypted else raw


class PlainFile:
    """Für den Datenexport: liefert die entschlüsselte Datei wie ein FieldFile (`open('rb')`)."""

    def __init__(self, doc):
        self.doc = doc

    def open(self, mode='rb'):
        data = read_plain(self.doc)
        if data is None:
            raise FileNotFoundError(self.doc.file.name)
        return io.BytesIO(data)
