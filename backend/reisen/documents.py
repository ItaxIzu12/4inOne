"""Reisedokumente (Reisen V2 Stufe 4, D32): Verschlüsselung von Ausweis- und Visum-Dateien, Kontingent, Download.

Schlüssel: Schlüsselring crypto.DOCUMENTS (`TRAVEL_DOCUMENT_KEYS`, dann `SECRET_KEY` und seine Fallbacks) – gleiches
Muster wie Bordkarten, eigener Ableitungs-Kontext.
"""

from __future__ import annotations

import io

from django.db.models import Sum

from . import crypto

QUOTA = 250 * 1024 * 1024  # 250 MB je Person (D32)
MAX_PER_PERSON = 2000
ENCRYPTED_CATEGORIES = {'ID', 'VISA'}
# Ausweisbezogene Dokumente bleiben immer privat
PRIVATE_CATEGORIES = {'ID', 'VISA'}
DOCUMENT_TYPES = {'application/pdf', 'image/png', 'image/jpeg', 'image/webp'}


def encrypt(data: bytes) -> bytes:
    return crypto.DOCUMENTS.encrypt_bytes(data)


def decrypt(data: bytes) -> bytes | None:
    return crypto.DOCUMENTS.decrypt_bytes(data)


def used_bytes(user) -> int:
    """Belegter Speicher in Reisen: Dokumente, eigene Fotos der Reiseideen, Titelbilder eigener Reisen und
    Original-Bordkarten (ein Kontingent, D32)."""
    from .models import BoardingPassFile, TravelDocument, Trip, TripIdea

    docs = TravelDocument.objects.filter(owner=user).aggregate(total=Sum('size'))['total'] or 0
    photos = TripIdea.objects.filter(owner=user).aggregate(total=Sum('image_size'))['total'] or 0
    covers = Trip._base_manager.filter(owner=user).aggregate(total=Sum('cover_size'))['total'] or 0
    originals = BoardingPassFile.objects.filter(owner=user).aggregate(total=Sum('size'))['total'] or 0
    return docs + photos + covers + originals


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
