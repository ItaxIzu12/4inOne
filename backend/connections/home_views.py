"""API der Home-Verbindungen (Home Phase 08, docs/home/HOME_API_CONTRACT.md § Phase 08).

Unter /api/v1/connections/home/…, wie die übrigen Engine-Endpunkte: nur eingeloggt, `no-store`, Schreiben gedrosselt.
Fremd und nicht vorhanden sind gleich (404). Die Regeln stehen in den Diensten; hier nur Ein- und Ausgabe.
"""

from rest_framework import status
from rest_framework.response import Response

from connections.serializers import MAX_ID
from connections.views import ConnectionsView


class _HomeView(ConnectionsView):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        for name in ('shopping_trip_id', 'entry_id', 'plan_id'):
            if name in kwargs and kwargs[name] > MAX_ID:
                from connections import services

                raise services.NotFound()

    def handle_exception(self, exc):
        from connections.home_finance import HomeFinanceError
        from connections.maintenance_planner import MaintenancePlannerError
        from connections.trip_home import TripHomeError
        from connections.trip_shopping import TripShoppingError

        if isinstance(exc, HomeFinanceError):
            return Response({'detail': exc.message, 'code': exc.code, **exc.extra}, status=exc.status)
        if isinstance(exc, (MaintenancePlannerError, TripHomeError, TripShoppingError)):
            return Response({'detail': exc.message}, status=exc.status)
        return super().handle_exception(exc)

    @staticmethod
    def body(request) -> dict:
        return request.data if isinstance(request.data, dict) else {}


class ShoppingTripFinanceView(_HomeView):
    """/home/einkaeufe/<id>/finanzen/ — GET Zustand · POST buchen/verknüpfen · DELETE trennen."""

    def get(self, request, shopping_trip_id):
        from connections import home_finance

        return Response(home_finance.trip_state(request.user, shopping_trip_id))

    def post(self, request, shopping_trip_id):
        from connections import home_finance

        state, created = home_finance.book_trip(request.user, shopping_trip_id, self.body(request))
        return Response(state, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    def delete(self, request, shopping_trip_id):
        from connections import home_finance

        return Response(home_finance.unbook_trip(request.user, shopping_trip_id))


class AssetFinanceView(_HomeView):
    """/home/inventar/<id>/finanzen/ — GET Zustand · POST buchen/verknüpfen (409 possible_duplicate) · DELETE trennen."""

    def get(self, request, entry_id):
        from connections import home_finance

        return Response(home_finance.asset_state(request.user, entry_id))

    def post(self, request, entry_id):
        from connections import home_finance

        state, created = home_finance.book_asset(request.user, entry_id, self.body(request))
        return Response(state, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    def delete(self, request, entry_id):
        from connections import home_finance

        return Response(home_finance.unbook_asset(request.user, entry_id))


class AssetMaintenancePlannerView(_HomeView):
    """GET /home/inventar/<id>/planner/ — je Wartungsplan: steht er in meinem Kalender, in welchem Zustand."""

    def get(self, request, entry_id):
        from connections import maintenance_planner

        return Response(maintenance_planner.entry_state(request.user, entry_id))


class MaintenancePlannerView(_HomeView):
    """/home/wartungen/<id>/planner/ — POST eintragen (idempotent, erneut nach Löschen/Fehler) · PATCH {action: align}
    angleichen · DELETE ?termin_loeschen=1 trennen (Termin nur auf ausdrücklichen Wunsch löschen)."""

    def post(self, request, plan_id):
        from connections import maintenance_planner

        state, created = maintenance_planner.create(request.user, plan_id)
        return Response(state, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    def patch(self, request, plan_id):
        from connections import maintenance_planner

        if self.body(request).get('action') != 'align':
            return Response({'detail': 'Unbekannte Aktion.'}, status=status.HTTP_400_BAD_REQUEST)
        return Response(maintenance_planner.align(request.user, plan_id))

    def delete(self, request, plan_id):
        from connections import maintenance_planner

        delete_event = request.query_params.get('termin_loeschen') in ('1', 'true')
        return Response(maintenance_planner.unlink(request.user, plan_id, delete_event))


class TripHomeView(_HomeView):
    """/home/reisen/<id>/vorbereitung/ — GET Vorlagen und Zustand · POST {templates: [{key, title?, due_date?}]} ·
    DELETE ?vorlage=<key> (ohne: alle) – Zuordnung lösen, offene Aufgaben archivieren."""

    def get(self, request, trip_id):
        from connections import trip_home

        return Response(trip_home.state(request.user, trip_id))

    def post(self, request, trip_id):
        from connections import trip_home

        choices = self.body(request).get('templates')
        state, results = trip_home.create(request.user, trip_id, choices if isinstance(choices, list) else [])
        created = any(r['status'] == 'created' for r in results)
        return Response({**state, 'results': results}, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    def delete(self, request, trip_id):
        from connections import trip_home

        key = request.query_params.get('vorlage') or None
        return Response(trip_home.remove(request.user, trip_id, key))


class TripShoppingView(_HomeView):
    """/home/reisen/<id>/einkauf/ — Travel TC5. GET: welche Packlisten-Punkte auf der Einkaufsliste stehen oder gekauft
    sind · POST {packing_items?: [id]} – ohne Auswahl alle markierten Punkte ohne Eintrag."""

    def get(self, request, trip_id):
        from connections import trip_shopping

        return Response(trip_shopping.state(request.user, trip_id))

    def post(self, request, trip_id):
        from connections import trip_shopping

        state, results = trip_shopping.add(request.user, trip_id, self.body(request).get('packing_items'))
        created = any(r['status'] == 'created' for r in results)
        return Response({**state, 'results': results}, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class TripCancelView(_HomeView):
    """/reisen/<id>/folgen/ — Travel TC7. GET: was an einer abgesagten Reise noch hängt (nur, was ich auslösen darf) ·
    POST {key} führt genau eine Folge aus."""

    def get(self, request, trip_id):
        from connections import trip_cancel

        return Response(trip_cancel.state(request.user, trip_id))

    def post(self, request, trip_id):
        from connections import trip_cancel

        return Response(trip_cancel.resolve(request.user, trip_id, self.body(request).get('key')))


class HomePreparationsView(_HomeView):
    """/home/vorbereitung/ — GET: Reisevorbereitungen des eigenen Haushalts für die Haushaltsübersicht (Home Phase 09)."""

    def get(self, request):
        from connections import trip_home

        return Response({'trips': trip_home.household_preparations(request.user)})

