"""API der internen Home-Verbindungen (Home Phase 08, docs/home/HOME_API_CONTRACT.md § Phase 08).

* Einkauf → Vorräte: GET/POST /api/v1/haushalt/einkauf/einkaeufe/<id>/vorraete/, DELETE …/vorraete/<artikel>/
* Niedriger Vorrat → Einkaufsliste: GET/POST /api/v1/haushalt/vorraete/einkaufsvorschlaege/,
  PUT /api/v1/haushalt/vorraete/einkaufsautomatik/ (nur Erwachsene)

Alle Objekte werden über den aktiven Haushalt der Person aufgelöst – fremde IDs sind 404.
"""

from __future__ import annotations

from datetime import date

from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import SAFE_METHODS, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

MAX_ID = 2**63 - 1
from core.permissions import HouseholdScopedPermission
from haushalt import pantry, pantry_shopping, services, shopping_pantry
from haushalt.models import ShoppingList, ShoppingTrip
from haushalt.pantry_api import _adults_only, _is_child, _membership
from haushalt.throttling import HaushaltWriteRateThrottle


class _Base(APIView):
    permission_classes = [IsAuthenticated, HouseholdScopedPermission]

    def get_throttles(self):
        return [] if self.request.method in SAFE_METHODS else [HaushaltWriteRateThrottle()]

    @property
    def household(self):
        return _membership(self.request).household

    def body(self) -> dict:
        return self.request.data if isinstance(self.request.data, dict) else {}


def _int(value, field: str) -> int | None:
    if value in (None, ''):
        return None
    try:
        number = int(str(value))
    except ValueError:
        raise ValidationError({field: ['Ungültige ID.']}) from None
    if not 1 <= number <= MAX_ID:
        raise ValidationError({field: ['Ungültige ID.']})
    return number


def _date(value, field: str) -> date | None:
    if value in (None, ''):
        return None
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        raise ValidationError({field: ['Bitte ein gültiges Datum angeben.']}) from None


class ShoppingTripPantryView(_Base):
    """Einkauf → Vorräte. GET: je gekauftem Artikel Zustand und Vorschlag. POST {lines: [{item, product | new_product,
    amount, unit, location, expiry_kind, expiry_date, request_id}]}: je Zeile added/already/failed."""

    def _trip(self, trip_id) -> ShoppingTrip:
        trip = ShoppingTrip.objects.filter(pk=trip_id, household=self.household).first()
        if trip is None:
            raise NotFound('Diesen Einkauf gibt es nicht.')
        return trip

    def get(self, request, trip_id):
        trip = self._trip(trip_id)
        return Response(shopping_pantry.trip_state(self.household, trip))

    def post(self, request, trip_id):
        trip = self._trip(trip_id)
        raw_lines = self.body().get('lines')
        if not isinstance(raw_lines, list):
            raise ValidationError({'lines': ['Bitte wähle mindestens einen Artikel.']})
        lines = []
        for raw in raw_lines[: shopping_pantry.MAX_LINES + 1]:
            if not isinstance(raw, dict):
                raise ValidationError({'lines': ['Ungültige Zeile.']})
            expiry_kind = str(raw.get('expiry_kind') or 'keine')
            if expiry_kind not in ('mhd', 'verbrauch', 'keine'):
                raise ValidationError({'expiry_kind': ['Unbekannte Art der Haltbarkeit.']})
            lines.append(shopping_pantry.Line(
                item_id=_int(raw.get('item'), 'item') or 0,
                product_id=_int(raw.get('product'), 'product'),
                new_product_name=str(raw.get('new_product') or ''),
                amount=raw.get('amount'),
                unit=str(raw.get('unit') or ''),
                location_id=_int(raw.get('location'), 'location'),
                expiry_kind=expiry_kind,
                expiry_date=_date(raw.get('expiry_date'), 'expiry_date'),
                request_id=pantry.new_request_id(raw.get('request_id')),
            ))
        try:
            results = shopping_pantry.take_over(self.household, request.user, trip, lines, adult=not _is_child(request))
        except shopping_pantry.TakeOverError as error:
            return Response({'detail': error.message}, status=error.status)
        state = shopping_pantry.trip_state(self.household, trip)
        added = any(r['status'] == 'added' for r in results)
        return Response({**state, 'results': results}, status=status.HTTP_201_CREATED if added else status.HTTP_200_OK)


class ShoppingTripPantryUndoView(_Base):
    """DELETE …/vorraete/<artikel>/ – Übernahme zurücknehmen (Gegenbuchung), danach neu übernehmbar."""

    def delete(self, request, trip_id, item_id):
        trip = ShoppingTrip.objects.filter(pk=trip_id, household=self.household).first()
        if trip is None:
            raise NotFound('Diesen Einkauf gibt es nicht.')
        try:
            shopping_pantry.undo(self.household, request.user, trip, item_id)
        except shopping_pantry.TakeOverError as error:
            return Response({'detail': error.message}, status=error.status)
        return Response(shopping_pantry.trip_state(self.household, trip))


def _lists(household) -> list[dict]:
    return [{'id': sl.pk, 'name': sl.name} for sl in ShoppingList.objects.filter(household=household, archived=False).order_by('id')]


def _auto_dict(household) -> dict:
    target = pantry_shopping.auto_list(household)
    return {'list': {'id': target.pk, 'name': target.name} if target else None}


class PantryShoppingSuggestionsView(_Base):
    """GET: knappe Produkte (mit Liste, auf der sie schon stehen), Listen, Automatik. POST {list, products: [ids]};
    ohne `list` die Standardliste wie beim Eintragen eines Artikels (Home Phase 09: „Auf die Liste“ aus der Übersicht
    funktioniert auch, wenn der Haushalt noch keine Liste hat – dann entsteht „Wocheneinkauf“)."""

    def get(self, request):
        household = self.household
        return Response({
            'suggestions': pantry_shopping.suggestions(household),
            'lists': _lists(household),
            'auto': _auto_dict(household),
            'can_configure': not _is_child(request),
        })

    def post(self, request):
        household = self.household
        body = self.body()
        list_id = _int(body.get('list'), 'list')
        raw = body.get('products')
        if not isinstance(raw, list):
            raise ValidationError({'products': ['Bitte wähle mindestens ein Produkt.']})
        ids = [_int(value, 'products') for value in raw[: pantry_shopping.MAX_BATCH + 1]]
        if list_id is None:
            shopping_list = services.active_shopping_list(household)
        else:
            shopping_list = ShoppingList.objects.filter(pk=list_id, household=household).first()
        if shopping_list is None:
            raise NotFound('Diese Liste gibt es nicht.')
        try:
            results = pantry_shopping.add_to_list(household, request.user, shopping_list, [i for i in ids if i])
        except pantry_shopping.PantryShoppingError as error:
            return Response({'detail': error.message}, status=error.status)
        added = any(r['status'] == 'added' for r in results)
        return Response({'results': results, 'suggestions': pantry_shopping.suggestions(household)},
                        status=status.HTTP_201_CREATED if added else status.HTTP_200_OK)


class PantryShoppingAutoView(_Base):
    """PUT {list: id | null} – Automatik „Niedriger Vorrat auf die Liste“ ein (mit Liste) oder aus (null)."""

    def put(self, request):
        _adults_only(request, 'Die Automatik stellen Erwachsene ein.')
        household = self.household
        list_id = _int(self.body().get('list'), 'list')
        target = None
        if list_id is not None:
            target = ShoppingList.objects.filter(pk=list_id, household=household).first()
            if target is None:
                raise NotFound('Diese Liste gibt es nicht.')
        try:
            pantry_shopping.set_auto_list(household, target)
        except pantry_shopping.PantryShoppingError as error:
            return Response({'detail': error.message}, status=error.status)
        return Response(_auto_dict(household))
