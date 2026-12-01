"""Passt die Kategorie „Reisen“ an die neue Reisefarbe an (Travel Editorial, freigegeben 30.11.2026; Umfärben vom
Nutzer freigegeben am 01.12.2026).

Reisen folgt --travel-fill (jetzt Primary #126f9c statt #197390, finanzen/category_colors.py). Umgefärbt werden nur
private Kategorien, die noch genau die alte, automatisch vergebene Farbe tragen. Haushalts-Kategorien (owner = NULL)
und selbst gewählte Farben bleiben unverändert. Rückwärts genau umkehrbar.
"""

from django.db import migrations

# Bewusst kopiert statt importiert: Eine Migration darf sich nicht ändern,
# wenn category_colors.py später angepasst wird.
CHANGES = {'#197390': '#126f9c'}


def recolor(apps, schema_editor, mapping=CHANGES):
    Category = apps.get_model('finanzen', 'Category')
    for old, new in mapping.items():
        Category.objects.filter(owner__isnull=False, color__iexact=old).update(color=new)


def restore(apps, schema_editor):
    recolor(apps, schema_editor, {new: old for old, new in CHANGES.items()})


class Migration(migrations.Migration):
    dependencies = [('finanzen', '0027_savings_ledger')]

    operations = [migrations.RunPython(recolor, restore)]
