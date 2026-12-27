"""Gespeicherte Dateien von Ordner-Anhängen nach dem Löschen entfernen (auch beim Löschen von Eintrag/Haushalt).
Home Phase 04: Startkategorien für Aufgaben beim Anlegen eines Haushalts (nicht erst beim Lesen – sonst schreiben beim
ersten Besuch mehrere parallele Anfragen)."""
from django.db import transaction
from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

from core.models import Household

from .models import FolderAttachment


@receiver(post_delete, sender=FolderAttachment)
def remove_folder_file(sender, instance, using, **kwargs):
    if instance.file.name:
        storage, name = instance.file.storage, instance.file.name
        from .inventory import remove_file

        # Erst nach dem Commit: scheitert das Löschen in der Datenbank, bleibt die Datei erhalten
        transaction.on_commit(lambda: remove_file(storage, name), using=using)


@receiver(post_save, sender=Household)
def seed_task_categories(sender, instance, created, raw=False, **kwargs):
    if created and not raw:
        from . import stammdaten

        stammdaten.ensure_task_categories(instance)
        stammdaten.ensure_pantry_defaults(instance)  # Home Phase 06: Start-Lagerorte und Vorratskategorien

