"""Stammdaten des Haushalts (Haushalt V2): Räume, Lagerorte, Kategorien, Einheiten, Einstellungen.

Regeln (docs/home/HOME_DOMAIN_ARCHITECTURE.md § 4):

- **Eigentum:** alles gehört dem Haushalt; erwachsene Mitglieder ändern, Kind-Konten lesen (views: AdultWritesOnly).
- **Umbenennen** wirkt überall sofort, weil Aufgaben und Ordner per Verweis zeigen. Der Textspiegel
  `FolderEntry.category` wird in derselben Transaktion nachgezogen.
- **Archivieren** blendet einen Eintrag in Auswahlen aus; bestehende Verweise bleiben und zeigen „archiviert“. Neu
  zuordnen lässt sich ein archivierter Eintrag nicht (`check_assignable`).
- **Löschen** geht nur ohne Verweise; sonst `InUse` mit der Zahl der Verweise (HTTP 409). Die Datenbank schützt
  zusätzlich (`on_delete=RESTRICT`: ein einzelner Raum mit Verweisen lässt sich nicht löschen, ein ganzer Haushalt
  samt Aufgaben und Räumen schon).

Views bleiben dünn und rufen nur diese Funktionen auf."""

from django.db import IntegrityError, transaction
from django.db.models import Count, Q
from django.utils import timezone

from core.models import Household
from haushalt.models import (
    FolderEntry, HomeCategory, HomeUnit, HouseholdRoom, HouseholdSettings, PantryBatch, PantryProduct, StockMovement,
    StorageLocation, Task,
)

# Die früheren festen Räume (haushalt.models.Room ohne „alle“) — Vorbelegung jedes Haushalts.
SEED_ROOMS = (
    ('kueche', 'Küche', 'utensils'),
    ('bad', 'Badezimmer', 'bath'),
    ('wohnzimmer', 'Wohnzimmer', 'sofa'),
    ('schlafzimmer', 'Schlafzimmer', 'bed'),
    ('kinderzimmer', 'Kinderzimmer', 'blocks'),
    ('waschkueche', 'Waschküche', 'washer'),
    ('flur', 'Flur', 'door'),
    ('arbeitszimmer', 'Arbeitszimmer', 'desk'),
    ('aussen', 'Außenbereich', 'tree'),
)
# „Alle Räume“: kein Raum, sondern die ganze Wohnung — bleibt Text in `room`, ohne Verweis.
EVERYWHERE = 'alle'

# Obergrenzen je Haushalt (wie services.MAX_*): weit über normalem Gebrauch.
MAX_ROOMS = 50
MAX_STORAGE_LOCATIONS = 200
MAX_CATEGORIES_PER_SCOPE = 100
MAX_UNITS = 50


class InUse(Exception):
    """Löschen abgelehnt, weil noch etwas darauf verweist."""

    def __init__(self, usage: dict[str, int]):
        super().__init__('in use')
        self.usage = usage


class NotAssignable(ValueError):
    """Archivierter oder nicht mehr vorhandener Eintrag soll neu zugeordnet werden."""


# ---------------------------------------------------------------------------
# Einstellungen und Vorbelegung
# ---------------------------------------------------------------------------


def settings_for(household: Household) -> HouseholdSettings:
    settings, _ = HouseholdSettings.objects.get_or_create(household=household)
    return settings


@transaction.atomic
def ensure_rooms(household: Household) -> None:
    """Die früheren festen Räume einmal je Haushalt anlegen. Danach entscheidet der Haushalt — ein gelöschter
    Standardraum kommt nicht wieder."""
    settings = HouseholdSettings.objects.select_for_update().filter(household=household).first() or settings_for(household)
    _seed_task_categories(household, settings)  # Home Phase 04: im selben Schritt, eine schreibende Anfrage
    if settings.rooms_seeded:
        _seed_pantry(household, settings)
        return
    existing = set(HouseholdRoom.objects.filter(household=household).values_list('legacy_key', flat=True))
    taken = {name.lower() for name in HouseholdRoom.objects.filter(household=household).values_list('name', flat=True)}
    for index, (key, name, icon) in enumerate(SEED_ROOMS):
        if key in existing or name.lower() in taken:
            continue
        try:
            with transaction.atomic():
                HouseholdRoom.objects.create(household=household, name=name, icon=icon, legacy_key=key, sort_order=index)
        except IntegrityError:  # gleichzeitig angelegt
            pass
    settings.rooms_seeded = True
    settings.save(update_fields=['rooms_seeded', 'updated_at'])
    _seed_pantry(household, settings)  # Home Phase 06: Lagerorte brauchen die Räume


# Home Phase 04: Schwerpunkte des Auftrags als Startkategorien für Aufgaben; danach entscheidet der Haushalt.
SEED_TASK_CATEGORIES = ('Reinigung', 'Wäsche', 'Haushaltsorganisation')


def ensure_task_categories(household: Household) -> None:
    """Die Startkategorien für Aufgaben einmal je Haushalt anlegen – gelöschte kommen nicht wieder. Schneller Weg ohne
    Schreibtransaktion, sobald angelegt (die Liste der Kategorien wird oft gelesen)."""
    if HouseholdSettings.objects.filter(household=household, task_categories_seeded=True).exists():
        return
    with transaction.atomic():
        settings = HouseholdSettings.objects.select_for_update().filter(household=household).first() or settings_for(household)
        _seed_task_categories(household, settings)


def _seed_task_categories(household: Household, settings: HouseholdSettings) -> None:
    """Innerhalb einer Transaktion mit gesperrter Einstellungszeile (auch aus ensure_rooms, damit beim ersten Besuch
    nur eine Anfrage schreibt)."""
    if settings.task_categories_seeded:
        return
    taken = {n.lower() for n in HomeCategory.objects.filter(household=household, scope=HomeCategory.Scope.TASK).values_list('name', flat=True)}
    for index, name in enumerate(SEED_TASK_CATEGORIES):
        if name.lower() in taken:
            continue
        try:
            with transaction.atomic():
                HomeCategory.objects.create(household=household, scope=HomeCategory.Scope.TASK, name=name, sort_order=index)
        except IntegrityError:
            pass
    settings.task_categories_seeded = True
    settings.save(update_fields=['task_categories_seeded', 'updated_at'])


# Home Phase 06: Lagerorte aus dem Auftrag (mit Raum, falls es den Standardraum noch gibt) und Vorratskategorien
SEED_STORAGE = (('Kühlschrank', 'kueche'), ('Gefrierfach', 'kueche'), ('Vorratsschrank', 'kueche'), ('Badezimmer', 'bad'))
SEED_SUPPLY_CATEGORIES = (
    'Milchprodukte', 'Obst & Gemüse', 'Trockenwaren', 'Konserven', 'Getränke', 'Tiefkühlkost', 'Drogerie & Hygiene',
    'Putz- & Waschmittel',
)


def ensure_pantry_defaults(household: Household) -> None:
    """Start-Lagerorte und Vorratskategorien einmal je Haushalt – gelöschte kommen nicht wieder. Schneller Weg ohne
    Schreibtransaktion, sobald angelegt."""
    if HouseholdSettings.objects.filter(household=household, pantry_seeded=True).exists():
        return
    ensure_rooms(household)  # legt die Räume und danach (im selben Schritt) die Vorratsvorgaben an


def _seed_pantry(household: Household, settings: HouseholdSettings) -> None:
    if settings.pantry_seeded:
        return
    rooms = {r.legacy_key: r for r in HouseholdRoom.objects.filter(household=household).exclude(legacy_key='')}
    taken = {n.lower() for n in StorageLocation.objects.filter(household=household).values_list('name', flat=True)}
    start = next_sort_order(StorageLocation, household)
    for index, (name, room_key) in enumerate(SEED_STORAGE):
        if name.lower() in taken:
            continue
        room = rooms.get(room_key)
        try:
            with transaction.atomic():
                StorageLocation.objects.create(household=household, name=name, sort_order=start + index,
                                               room=room if room and room.archived_at is None else None)
        except IntegrityError:
            pass
    scope = HomeCategory.Scope.SUPPLY
    taken = {n.lower() for n in HomeCategory.objects.filter(household=household, scope=scope).values_list('name', flat=True)}
    for index, name in enumerate(SEED_SUPPLY_CATEGORIES):
        if name.lower() in taken:
            continue
        try:
            with transaction.atomic():
                HomeCategory.objects.create(household=household, scope=scope, name=name, sort_order=index)
        except IntegrityError:
            pass
    settings.pantry_seeded = True
    settings.save(update_fields=['pantry_seeded', 'updated_at'])


def room_for_legacy_key(household: Household, key: str) -> HouseholdRoom | None:
    ensure_rooms(household)
    return HouseholdRoom.objects.filter(household=household, legacy_key=key).first()


# ---------------------------------------------------------------------------
# Zuordnen
# ---------------------------------------------------------------------------


def check_assignable(item, current) -> None:
    """Archivierte Einträge bleiben an bestehenden Verweisen, werden aber nicht neu zugeordnet."""
    if item is not None and item.is_archived and (current is None or current.pk != item.pk):
        raise NotAssignable(f'„{item.name}“ ist archiviert und kann nicht neu zugeordnet werden.')


def resolve_room(household: Household, *, room_id_given: bool, room, legacy, current) -> tuple[HouseholdRoom | None, str]:
    """(Verweis, Textspiegel) für Aufgaben und Geräte. `room` (Objekt aus `room_id`) hat Vorrang vor dem alten
    Textwert `legacy` ('', 'alle' oder ein früherer Raumschlüssel)."""
    if room_id_given:
        check_assignable(room, current)
        if room is None:
            return None, EVERYWHERE if legacy == EVERYWHERE else ''
        return room, room.legacy_key
    if legacy in ('', EVERYWHERE):
        return None, legacy
    resolved = room_for_legacy_key(household, legacy)
    if resolved is None:
        raise NotAssignable('Diesen Raum gibt es im Haushalt nicht mehr.')
    check_assignable(resolved, current)
    return resolved, resolved.legacy_key


def resolve_category(household: Household, scope: str, *, category_id_given: bool, category, text, current):
    """(Verweis, Textspiegel) für Verträge und Geräte. Alter Freitext wird zur Kategorie dieses Bereichs (gleiche
    Schreibweise ohne Groß-/Kleinschreibung = dieselbe Kategorie; neue werden angelegt)."""
    if category_id_given:
        if category is not None and category.scope != scope:
            raise NotAssignable('Diese Kategorie gehört zu einem anderen Bereich.')
        check_assignable(category, current)
        return category, category.name if category else ''
    name = (text or '').strip()[:60]
    if not name:
        return None, ''
    found = HomeCategory.objects.filter(household=household, scope=scope, name__iexact=name).first()
    if found is None:
        if HomeCategory.objects.filter(household=household, scope=scope).count() >= MAX_CATEGORIES_PER_SCOPE:
            raise NotAssignable(f'Maximal {MAX_CATEGORIES_PER_SCOPE} Kategorien je Bereich.')
        found, _ = HomeCategory.objects.get_or_create(household=household, scope=scope, name=name)
    check_assignable(found, current)
    return found, found.name


# ---------------------------------------------------------------------------
# Verwenden, Archivieren, Umbenennen, Löschen
# ---------------------------------------------------------------------------


def rooms_with_usage(queryset):
    return queryset.annotate(
        used_tasks=Count('tasks', distinct=True),
        used_devices=Count('folder_entries', distinct=True),
        used_storage=Count('storage_locations', distinct=True),
    )


def categories_with_usage(queryset):
    return queryset.annotate(
        used_entries=Count('folder_entries', distinct=True),
        used_tasks=Count('tasks', distinct=True),
        used_products=Count('pantry_products', distinct=True),
    )


def usage(item) -> dict[str, int]:
    """Wer verweist auf `item`? Schlüssel sind stabil (API `usage`)."""
    if isinstance(item, HouseholdRoom):
        return {
            'tasks': Task.objects.filter(room_ref=item).count(),
            'devices': FolderEntry.objects.filter(room_ref=item).count(),
            'storage_locations': StorageLocation.objects.filter(room=item).count(),
        }
    if isinstance(item, HomeCategory):
        if item.scope == HomeCategory.Scope.TASK:
            return {'tasks': Task.objects.filter(category_ref=item).count()}
        if item.scope == HomeCategory.Scope.SUPPLY:
            return {'products': PantryProduct.objects.filter(category=item).count()}
        if item.scope == HomeCategory.Scope.INVENTORY:
            return {}
        key = 'contracts' if item.scope == HomeCategory.Scope.CONTRACT else 'devices'
        return {key: FolderEntry.objects.filter(category_ref=item).count()}
    if isinstance(item, StorageLocation):
        # Auch aufgebrauchte Chargen zählen: ihr Verlauf nennt den Lagerort (Datenbank: RESTRICT)
        return {
            'products': PantryProduct.objects.filter(preferred_location=item).count(),
            'batches': PantryBatch.objects.filter(location=item).count(),
        }
    if isinstance(item, HomeUnit):
        key = f'u{item.pk}'
        return {
            'products': PantryProduct.objects.filter(household=item.household, unit=key).count(),
            'batches': PantryBatch.objects.filter(product__household=item.household, unit=key).count()
            + StockMovement.objects.filter(operation__household=item.household, unit=key).count(),
        }
    return {}


def set_archived(item, archived: bool) -> None:
    item.archived_at = (item.archived_at or timezone.now()) if archived else None


@transaction.atomic
def rename_category(category: HomeCategory) -> None:
    """Nach dem Umbenennen den Textspiegel der verweisenden Verträge/Geräte nachziehen (Finanzen liest ihn)."""
    FolderEntry.objects.filter(category_ref=category).exclude(category=category.name).update(
        category=category.name, updated_at=timezone.now()
    )


@transaction.atomic
def delete(item) -> None:
    counts = usage(item)
    if any(counts.values()):
        raise InUse(counts)
    item.delete()


def at_limit(model, household: Household, **filters) -> bool:
    limit = {
        HouseholdRoom: MAX_ROOMS,
        StorageLocation: MAX_STORAGE_LOCATIONS,
        HomeCategory: MAX_CATEGORIES_PER_SCOPE,
        HomeUnit: MAX_UNITS,
    }[model]
    return model.objects.filter(household=household, **filters).count() >= limit


def next_sort_order(model, household: Household, **filters) -> int:
    last = model.objects.filter(household=household, **filters).order_by('-sort_order').values_list('sort_order', flat=True).first()
    return 0 if last is None else min(last + 1, 32000)


def active(queryset):
    return queryset.filter(archived_at__isnull=True)


def archived_filter(queryset, value: str | None):
    """`?archiviert=` – leer: nur aktive, `1`: nur archivierte, `alle`: beide (wie bei Einkaufslisten)."""
    if value == 'alle':
        return queryset
    if value == '1':
        return queryset.filter(~Q(archived_at=None))
    return active(queryset)
