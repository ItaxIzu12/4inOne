"""Kategorie-Farben: fest, nach Bedeutung, nie nach Listenposition.

Früher färbte die Oberfläche nach Position; eine neue Kategorie mit hohem
Betrag schob alle anderen eine Zeile nach unten und damit in eine andere
Farbe. Außerdem soll „Reisen“ das Blau des Bereichs Reisen tragen."""

import colorsys
import re
from importlib import import_module
from pathlib import Path

import pytest
from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from finanzen import category_colors as cc
from finanzen.models import Category

pytestmark = pytest.mark.django_db
BASE = '/api/v1/finanzen/private/'
STYLES = Path(__file__).resolve().parents[3] / 'frontend/src/styles.css'
TOKENS = Path(__file__).resolve().parents[3] / 'frontend/src/app/shared/styles/tokens.css'


@pytest.fixture
def client_user():
    user = get_user_model().objects.create_user(username='farben@example.com')
    client = APIClient()
    client.force_authenticate(user)
    return client, user


def _expense(client, category_id, amount):
    response = client.post(
        BASE + 'transactions/',
        {'amount': amount, 'type': 'EXPENSE', 'category': category_id, 'date': '2026-09-10'},
        format='json',
    )
    assert response.status_code == 201, response.data


def _summary(client):
    data = client.get(BASE + 'summary/?month=2026-09').data['categories']
    return {row['name']: row['color'] for row in data}, [row['name'] for row in data]


def test_default_categories_get_their_meaning_color(client_user):
    client, _ = client_user
    colors = {row['name']: row['color'] for row in client.post(BASE + 'categories/setup/').data}
    assert colors == {
        'Wohnen': cc.WOHNEN,
        'Lebensmittel': cc.LEBENSMITTEL,
        'Mobilität': cc.MOBILITAET,
        'Freizeit': cc.FREIZEIT,
        'Gesundheit': cc.GESUNDHEIT,
        'Reisen': cc.REISEN,
        'Sonstiges': cc.NEUTRAL,
    }
    # Jede Standard-Kategorie ist unterscheidbar.
    assert len(set(colors.values())) == len(colors)


def _hue(hex_color):
    r, g, b = (int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5))
    return colorsys.rgb_to_hls(r, g, b)[0] * 360


def test_travel_and_home_match_the_area_colors_of_the_app():
    """Reisen = die Füllfarbe des Bereichs Reisen, Wohnen = derselbe Farbton wie
    der Bereich Haushalt. Geprüft gegen die Design-Tokens, die in der App
    wirklich gelten (frontend/src/styles.css → Primitive in shared/styles/tokens.css, heller Modus)."""
    # Tokens zeigen seit 28.11.2026 auf Primitive (shared/styles/tokens.css): var(--…) bis zum Farbwert auflösen.
    raw = {}
    for path in (TOKENS, STYLES):
        for m in re.finditer(r'--([a-z0-9-]+):\s*([^;]+);', path.read_text()):
            raw.setdefault(m.group(1), m.group(2).strip())  # erster Wert = heller Modus in :root

    def resolve(name, depth=0):
        value = raw[name]
        ref = re.fullmatch(r'var\(--([a-z0-9-]+)\)', value)
        return resolve(ref.group(1), depth + 1) if ref and depth < 10 else value.lower()

    tokens = {name: resolve(name) for name in ('travel-fill', 'household-accent')}
    assert tokens['travel-fill'] == cc.REISEN
    assert abs(_hue(tokens['household-accent']) - _hue(cc.WOHNEN)) < 6


@pytest.mark.parametrize('name,color', [
    ('Urlaub Italien', cc.REISEN), ('Miete', cc.WOHNEN), ('Supermarkt', cc.LEBENSMITTEL),
    ('Auto & Tanken', cc.MOBILITAET), ('Apotheke', cc.GESUNDHEIT), ('Fitnessstudio', cc.FREIZEIT),
    ('Haustier', cc.NEUTRAL),
])
def test_own_categories_are_colored_by_meaning(client_user, name, color):
    client, _ = client_user
    response = client.post(BASE + 'categories/', {'name': name}, format='json')
    assert response.status_code == 201, response.data
    assert response.data['color'] == color


def test_colors_stay_when_a_new_category_reorders_the_summary(client_user):
    client, _ = client_user
    cats = {row['name']: row['id'] for row in client.post(BASE + 'categories/setup/').data}
    _expense(client, cats['Lebensmittel'], '80.00')
    _expense(client, cats['Mobilität'], '40.00')
    before, order_before = _summary(client)
    assert order_before == ['Lebensmittel', 'Mobilität']

    _expense(client, cats['Reisen'], '120.00')  # größter Betrag, rutscht nach oben

    after, order_after = _summary(client)
    assert order_after == ['Reisen', 'Lebensmittel', 'Mobilität']
    assert after['Lebensmittel'] == before['Lebensmittel'] == cc.LEBENSMITTEL
    assert after['Mobilität'] == before['Mobilität'] == cc.MOBILITAET
    assert after['Reisen'] == cc.REISEN


def test_color_cannot_be_set_by_the_client(client_user):
    client, _ = client_user
    response = client.post(BASE + 'categories/', {'name': 'Rot', 'color': '#ff0000'}, format='json')
    assert response.status_code == 201
    assert response.data['color'] == cc.NEUTRAL


def test_summary_marks_uncategorised_expenses_like_sonstiges(client_user):
    client, user = client_user
    cat = Category.objects.create(owner=user, name='Weg', color=cc.REISEN)
    _expense(client, cat.id, '10.00')
    cat.delete()  # Transaction.category wird NULL
    row = client.get(BASE + 'summary/?month=2026-09').data['categories'][0]
    assert row['name'] == 'Sonstiges'
    assert row['color'] == cc.UNCATEGORISED_COLOR == cc.NEUTRAL


def test_migration_recolors_existing_categories_by_meaning():
    """0019 färbt nach Bedeutung, 0023, 0024 und 0028 ziehen auf die Bereichs-Tokens nach."""
    first = import_module('finanzen.migrations.0019_category_colors_by_meaning')
    tokens = import_module('finanzen.migrations.0023_category_colors_area_tokens')
    lumiknot = import_module('finanzen.migrations.0024_category_colors_veyora')
    editorial = import_module('finanzen.migrations.0028_category_color_travel_editorial')
    user = get_user_model().objects.create_user(username='mig')
    reisen = Category.objects.create(owner=user, name='Reisen', color='#1f5c41')
    eigene = Category.objects.create(owner=user, name='Haustier', color='#3a8a63')
    household_cat = Category.objects.create(household=user_household(), name='Reisen', color='#164c49')

    first.recolor(django_apps, None)
    tokens.recolor(django_apps, None)
    lumiknot.recolor(django_apps, None)
    editorial.recolor(django_apps, None)

    reisen.refresh_from_db(); eigene.refresh_from_db(); household_cat.refresh_from_db()
    assert reisen.color == cc.REISEN
    assert eigene.color == cc.NEUTRAL
    assert household_cat.color == '#164c49'  # Haushalts-Kategorien bleiben unberührt


def test_migrations_together_keep_the_same_mapping_as_the_live_code():
    """Die Migrationen kopieren die Zuordnung absichtlich. 0019, dann 0023, 0024 und 0028
    muss genau die Farben des laufenden Codes ergeben."""
    first = import_module('finanzen.migrations.0019_category_colors_by_meaning')
    tokens = import_module('finanzen.migrations.0023_category_colors_area_tokens')
    lumiknot = import_module('finanzen.migrations.0024_category_colors_veyora')
    editorial = import_module('finanzen.migrations.0028_category_color_travel_editorial')
    for name in ['Reisen', 'Wohnen', 'Lebensmittel', 'Mobilität', 'Freizeit', 'Gesundheit', 'Sonstiges', 'Kino', 'xyz']:
        color = first.color_for_name(name)
        color = tokens.CHANGES.get(color, color)
        color = lumiknot.CHANGES.get(color, color)
        assert editorial.CHANGES.get(color, color) == cc.color_for_name(name)


def test_token_migration_only_touches_old_automatic_colors_and_is_reversible():
    tokens = import_module('finanzen.migrations.0023_category_colors_area_tokens')
    user = get_user_model().objects.create_user(username='mig2')
    alt_reisen = Category.objects.create(owner=user, name='Urlaub', color='#2E8AEF')  # Großschreibung egal
    alt_wohnen = Category.objects.create(owner=user, name='Miete', color='#c2336f')
    eigene_farbe = Category.objects.create(owner=user, name='Reisekasse', color='#123456')
    household_cat = Category.objects.create(household=user_household(), name='Wohnen', color='#c2336f')

    tokens.recolor(django_apps, None)
    for c in (alt_reisen, alt_wohnen, eigene_farbe, household_cat):
        c.refresh_from_db()
    assert (alt_reisen.color, alt_wohnen.color) == ('#3d6b9a', '#ab445f')
    assert eigene_farbe.color == '#123456'
    assert household_cat.color == '#c2336f'

    tokens.restore(django_apps, None)
    alt_reisen.refresh_from_db(); alt_wohnen.refresh_from_db()
    assert (alt_reisen.color, alt_wohnen.color) == ('#2e8aef', '#c2336f')


def test_lumiknot_migration_only_touches_old_automatic_colors_and_is_reversible():
    lumiknot = import_module('finanzen.migrations.0024_category_colors_veyora')
    user = get_user_model().objects.create_user(username='mig3')
    reisen = Category.objects.create(owner=user, name='Urlaub', color='#3D6B9A')  # Großschreibung egal
    wohnen = Category.objects.create(owner=user, name='Miete', color='#ab445f')
    essen = Category.objects.create(owner=user, name='Supermarkt', color='#eb6834')
    eigene_farbe = Category.objects.create(owner=user, name='Reisekasse', color='#123456')
    household_cat = Category.objects.create(household=user_household(), name='Wohnen', color='#ab445f')

    lumiknot.recolor(django_apps, None)
    for c in (reisen, wohnen, essen, eigene_farbe, household_cat):
        c.refresh_from_db()
    assert (reisen.color, wohnen.color, essen.color) == ('#197390', '#ab632b', '#a8326e')
    assert eigene_farbe.color == '#123456'
    assert household_cat.color == '#ab445f'

    lumiknot.restore(django_apps, None)
    for c in (reisen, wohnen, essen):
        c.refresh_from_db()
    assert (reisen.color, wohnen.color, essen.color) == ('#3d6b9a', '#ab445f', '#eb6834')


def user_household():
    from core.models import Household

    return Household.objects.create(name='Haushalt für Migrationstest')


def test_travel_editorial_migration_only_touches_the_old_automatic_travel_color_and_is_reversible():
    """0028 (Umfärben freigegeben 01.12.2026): nur private Kategorien mit genau der alten automatischen Reisefarbe."""
    editorial = import_module('finanzen.migrations.0028_category_color_travel_editorial')
    user = get_user_model().objects.create_user(username='mig4')
    alt_reisen = Category.objects.create(owner=user, name='Urlaub', color='#197390')
    gross = Category.objects.create(owner=user, name='Ferien', color='#197390'.upper())  # Großschreibung egal
    eigene_farbe = Category.objects.create(owner=user, name='Reisekasse', color='#123456')
    household_cat = Category.objects.create(household=user_household(), name='Reisen', color='#197390')

    editorial.recolor(django_apps, None)
    for c in (alt_reisen, gross, eigene_farbe, household_cat):
        c.refresh_from_db()
    assert (alt_reisen.color, gross.color) == ('#126f9c', '#126f9c')
    assert eigene_farbe.color == '#123456'
    assert household_cat.color == '#197390'  # Haushalts-Kategorien bleiben unberührt

    editorial.restore(django_apps, None)
    alt_reisen.refresh_from_db()
    assert alt_reisen.color == '#197390'

