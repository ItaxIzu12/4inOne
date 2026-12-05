"""Dateien verschwinden mit ihrem Datensatz (docs/travel/TRAVEL_DOCUMENT_SECURITY.md § 5).

Ein Reisedokument oder eine Reiseidee kann auf drei Wegen gelöscht werden: einzeln über die API, mit dem Konto
(CASCADE an `owner`) oder über den Admin. Nur der erste Weg hat die Datei früher mitgelöscht – nach einer
Kontolöschung blieben Ausweis-Scans und Fotos im privaten Speicher liegen. Dieser Signal-Handler deckt alle Wege ab
und löscht erst, wenn die Transaktion feststeht: Scheitert das Löschen in der Datenbank, bleibt die Datei erhalten.
"""

from __future__ import annotations

import logging

from django.db import transaction
from django.db.models.signals import post_delete

logger = logging.getLogger(__name__)


def _remove(storage, name: str) -> None:
    try:
        storage.delete(name)
    except OSError:
        # Ohne Pfad im Log: der Speichername enthält die Konto-ID
        logger.warning('Datei eines gelöschten Reise-Datensatzes ließ sich nicht entfernen')


def _cleanup(field: str):
    def handler(sender, instance, **kwargs):
        file = getattr(instance, field)
        if file and file.name:
            storage, name = file.storage, file.name
            transaction.on_commit(lambda: _remove(storage, name))

    return handler


def register() -> None:
    from .models import TravelDocument, Trip, TripIdea

    post_delete.connect(_cleanup('file'), sender=TravelDocument, weak=False, dispatch_uid='reisen.document.file')
    post_delete.connect(_cleanup('image'), sender=TripIdea, weak=False, dispatch_uid='reisen.idea.image')
    post_delete.connect(_cleanup('cover'), sender=Trip, weak=False, dispatch_uid='reisen.trip.cover')
