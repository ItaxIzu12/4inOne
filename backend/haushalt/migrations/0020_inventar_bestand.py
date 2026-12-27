"""Home Phase 07: bestehende Geräte in die neuen Tabellen übernehmen (docs/home/HOME_INVENTORY_MANAGEMENT.md § 2).

- `warranty_end_date` → eine Herstellergarantie (`legacy=True`, Beginn = Kaufdatum, falls davor)
- `maintenance_interval_months` / `maintenance_due_date` / `last_maintenance` → ein Wartungsplan „Wartung“
  (`legacy=True`, „Nach Erledigung“ mit Intervall, sonst einmalig)
- Fotos an Geräten → Dokumentart „Produktbild“, das erste wird Titelbild; PDF bleiben „Sonstiges“
Die alten Spalten bleiben unverändert (Spiegel). Rückwärts: die übernommenen Zeilen werden wieder entfernt.
"""

from django.db import migrations


def forwards(apps, schema_editor):
    FolderEntry = apps.get_model('haushalt', 'FolderEntry')
    AssetCoverage = apps.get_model('haushalt', 'AssetCoverage')
    MaintenancePlan = apps.get_model('haushalt', 'MaintenancePlan')
    FolderAttachment = apps.get_model('haushalt', 'FolderAttachment')
    for entry in FolderEntry.objects.filter(kind='geraet').iterator():
        if entry.warranty_end_date and not AssetCoverage.objects.filter(entry=entry, legacy=True).exists():
            start = entry.purchase_date if entry.purchase_date and entry.purchase_date <= entry.warranty_end_date else None
            AssetCoverage.objects.create(entry=entry, kind='garantie', title='Garantie', start_date=start,
                                         end_date=entry.warranty_end_date, legacy=True, created_by_id=entry.created_by_id)
        has_plan = entry.maintenance_interval_months or entry.maintenance_due_date
        if has_plan and not MaintenancePlan.objects.filter(entry=entry, legacy=True).exists():
            periodic = bool(entry.maintenance_interval_months)
            MaintenancePlan.objects.create(
                entry=entry, title='Wartung', mode='erledigung' if periodic else 'einmalig',
                interval_months=entry.maintenance_interval_months if periodic else None,
                next_due=entry.maintenance_due_date, last_done=entry.last_maintenance, legacy=True,
                created_by_id=entry.created_by_id,
            )
        photos = FolderAttachment.objects.filter(entry=entry, content_type__startswith='image/').order_by('id')
        photos.update(doc_type='bild')
        first = photos.first()
        if first is not None and entry.cover_id is None:
            FolderEntry.objects.filter(pk=entry.pk).update(cover=first)


def backwards(apps, schema_editor):
    apps.get_model('haushalt', 'AssetCoverage').objects.filter(legacy=True).delete()
    apps.get_model('haushalt', 'MaintenancePlan').objects.filter(legacy=True, records__isnull=True).delete()


class Migration(migrations.Migration):
    dependencies = [('haushalt', '0019_inventar_phase07')]

    operations = [migrations.RunPython(forwards, backwards)]
