from django.db.models.signals import post_save
from django.dispatch import receiver

from core.models import Household
from finanzen.models import Category

# Farben exakt wie vorgegeben (nicht die früheren Migrations-Werte aus
# 0003_seed_category_colors.py, die nur bestehende, NAMENSGLEICHE
# Kategorien einmalig nachfärbten — dieses Signal ist der laufende
# Erzeugungsweg für JEDEN neuen Haushalt).
# DESIGN_SYSTEM.md Version 3 (Tannengrün-System) — Pine/Amber-Ink/Danger
# statt der vorherigen Violett/Amber/Coral-Werte.
DEFAULT_CATEGORIES = [
    ('Fixkosten', '#164c49', 'fixkosten'),
    ('Haushalt', '#8a5a23', 'haushalt'),
    ('Sonstiges', '#a8452f', 'sonstiges'),
]


@receiver(post_save, sender=Household)
def create_default_categories(sender, instance: Household, created: bool, **kwargs) -> None:
    """Jeder neue Haushalt bekommt sofort drei Standard-Kategorien, damit er
    nicht mit einer leeren Kategorien-Liste startet (siehe features/finance
    Kategorie-Chips beim Erfassen einer Ausgabe — ohne mindestens eine
    Kategorie wäre "Ausgabe hinzufügen" sonst nicht nutzbar).

    Bewusst ein Signal in finanzen/, nicht direkt in core/auth_views.py
    RegisterView: core darf laut ARCHITEKTUR.md §2.1 NICHT von finanzen
    importieren (nur umgekehrt) — ein Signal-Receiver hier hält sich an
    diese Richtung, während RegisterView unverändert bleibt.
    """
    # raw = Fixture/Datenübernahme (`loaddata`): die Kategorien kommen dort mit, sonst gäbe es sie doppelt.
    if not created or kwargs.get('raw'):
        return
    Category.objects.bulk_create(
        [
            Category(household=instance, name=name, color=color, icon_key=icon_key, is_default=True)
            for name, color, icon_key in DEFAULT_CATEGORIES
        ]
    )


from django.db import transaction as db_transaction  # noqa: E402
from django.db.models.signals import post_delete  # noqa: E402

from finanzen.models import FinanceAttachment  # noqa: E402


@receiver(post_delete, sender=FinanceAttachment)
def remove_receipt_file(sender, instance, using, **kwargs):
    """Beleg gelöscht (einzeln, mit der Transaktion oder dem Konto) → Datei erst nach erfolgreichem Commit entfernen."""
    if instance.file.name:
        storage, name = instance.file.storage, instance.file.name
        db_transaction.on_commit(lambda: storage.delete(name), using=using)
