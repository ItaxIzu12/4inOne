"""Dateien verschwinden mit ihrem Datensatz (docs/travel/TRAVEL_DOCUMENT_SECURITY.md § 5, Bordkarten-Originale:
docs/travel/TRAVEL_BOARDING_PASS_SECURITY.md).

Ein Reisedokument oder eine Reiseidee kann auf drei Wegen gelöscht werden: einzeln über die API, mit dem Konto
(CASCADE an `owner`) oder über den Admin. Nur der erste Weg hat die Datei früher mitgelöscht – nach einer
Kontolöschung blieben Ausweis-Scans und Fotos im privaten Speicher liegen. Dieser Signal-Handler deckt alle Wege ab
und löscht erst, wenn die Transaktion feststeht: Scheitert das Löschen in der Datenbank, bleibt die Datei erhalten.
"""

from __future__ import annotations

import logging

from django.db import transaction
from django.db.models.signals import post_delete, pre_delete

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


def _orphan_original(sender, instance, **kwargs):
    """Letzte Bordkarte einer Original-Datei gelöscht → das Original geht mit (dessen Datei dann nach dem Commit)."""
    if instance.original_id:
        from .models import BoardingPassFile

        BoardingPassFile.objects.filter(pk=instance.original_id, passes__isnull=True).delete()


def _private_bookings(sender, instance, **kwargs):
    """Konto gelöscht → „Nur ich“-Buchungen in Reisen anderer gehen mit. `created_by` würde sonst nur leer, und die
    Buchung (mit verschlüsselter Buchungsnummer) läge unsichtbar für alle weiter in der Datenbank."""
    from .models import TripBooking

    TripBooking.objects.filter(created_by=instance, visibility=TripBooking.Visibility.PRIVATE).delete()


def register() -> None:
    from django.contrib.auth import get_user_model

    from .models import BoardingPass, BoardingPassFile, TravelDocument, Trip, TripIdea

    pre_delete.connect(_private_bookings, sender=get_user_model(), weak=False, dispatch_uid='reisen.user.private_bookings')

    post_delete.connect(_cleanup('file'), sender=TravelDocument, weak=False, dispatch_uid='reisen.document.file')
    post_delete.connect(_cleanup('image'), sender=TripIdea, weak=False, dispatch_uid='reisen.idea.image')
    post_delete.connect(_cleanup('cover'), sender=Trip, weak=False, dispatch_uid='reisen.trip.cover')
    post_delete.connect(_cleanup('file'), sender=BoardingPassFile, weak=False, dispatch_uid='reisen.boarding.original')
    post_delete.connect(_orphan_original, sender=BoardingPass, weak=False, dispatch_uid='reisen.boarding.orphan')
