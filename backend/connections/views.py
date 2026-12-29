from rest_framework import status
from rest_framework.permissions import SAFE_METHODS, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from connections import link_suggestions, services, suggestions, trip_overview
from connections.plan import plan_overview
from connections.today import today_overview
from connections.search import search as global_search
from connections.serializers import (
    MAX_ID,
    CandidateQuerySerializer,
    LinkSuggestionKeySerializer,
    ConnectionCreateSerializer,
    ObjectQuerySerializer,
    OptionsQuerySerializer,
    SummaryQuerySerializer,
    SuggestionAcceptSerializer,
    SuggestionKeySerializer,
    SuggestionQuerySerializer,
)
from connections.throttling import ConnectionsWriteRateThrottle, SearchRateThrottle


class ConnectionsView(APIView):
    """Gemeinsame Basis: nur eingeloggt, nie zwischenspeichern, Regelverstöße
    aus dem Service als saubere Fehlerantwort."""

    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        return [] if self.request.method in SAFE_METHODS else [ConnectionsWriteRateThrottle()]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        # IDs aus dem Pfad: zu große Werte wie „nicht gefunden“ behandeln statt als Datenbankfehler.
        for name in ('pk', 'trip_id'):
            if name in kwargs and kwargs[name] > MAX_ID:
                raise services.NotFound()

    def handle_exception(self, exc):
        if isinstance(exc, services.ConnectionRuleError):
            return Response({'detail': exc.message}, status=exc.status)
        return super().handle_exception(exc)

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store'
        return response


class ConnectionListCreateView(ConnectionsView):
    def get(self, request):
        query = ObjectQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        data = query.validated_data
        return Response(services.get_connections_for_object(request.user, data['object_type'], data['object_id']))

    def post(self, request):
        body = ConnectionCreateSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        data = body.validated_data
        created = services.create_connection(
            request.user,
            data['source_type'], data['source_id'],
            data['target_type'], data['target_id'],
            data.get('relation_type'),
        )
        return Response(created, status=status.HTTP_201_CREATED)


class ConnectionSummaryView(ConnectionsView):
    """GET ?object_type=&ids=1,2,3 — nur lesend: je Objekt die sichtbaren Gegenstücke (für Hinweise in Listen).
    Schlüssel sind die IDs als Text; Objekte ohne sichtbare Verbindung fehlen."""

    def get(self, request):
        query = SummaryQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        data = query.validated_data
        summary = services.get_connection_summary(request.user, data['object_type'], data['ids'])
        return Response({str(key): value for key, value in summary.items()})


class ConnectionDetailView(ConnectionsView):
    def get(self, request, pk):
        return Response(services.get_connection(request.user, pk))

    def delete(self, request, pk):
        services.delete_connection(request.user, pk)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ConnectionOptionsView(ConnectionsView):
    def get(self, request):
        query = OptionsQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        data = query.validated_data
        return Response(services.options_for(data['object_type'], request.user, data.get('object_id')))


class ConnectionCandidatesView(ConnectionsView):
    def get(self, request):
        query = CandidateQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        data = query.validated_data
        return Response(
            services.candidates_for(request.user, data['object_type'], data['object_id'], data['target_type'], data['q'])
        )


class LinkSuggestionListView(ConnectionsView):
    """GET ?object_type=&object_id= — Verknüpfungs-Vorschläge zu einem Objekt (höchstens drei)."""

    def get(self, request):
        query = ObjectQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        data = query.validated_data
        return Response(link_suggestions.for_object(request.user, data['object_type'], data['object_id']))


class LinkSuggestionAcceptView(ConnectionsView):
    """POST {key} — legt die Verbindung über die Connection Engine an (201) und gibt sie zurück."""

    def post(self, request):
        body = LinkSuggestionKeySerializer(data=request.data)
        body.is_valid(raise_exception=True)
        created = link_suggestions.accept(request.user, body.validated_data['key'])
        return Response(created, status=status.HTTP_201_CREATED)


class LinkSuggestionDismissView(ConnectionsView):
    """POST {key} — „Nicht relevant“."""

    def post(self, request):
        body = LinkSuggestionKeySerializer(data=request.data)
        body.is_valid(raise_exception=True)
        link_suggestions.dismiss(request.user, body.validated_data['key'])
        return Response(status=status.HTTP_204_NO_CONTENT)


class SuggestionListView(ConnectionsView):
    """Vorschläge zu einer Reise (?trip=) oder zu allen anstehenden Reisen."""

    def get(self, request):
        query = SuggestionQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        trip_id = query.validated_data.get('trip')
        if trip_id is not None:
            return Response(suggestions.for_trip(request.user, trip_id))
        return Response(suggestions.for_user(request.user))


class SuggestionAcceptView(ConnectionsView):
    def post(self, request):
        body = SuggestionAcceptSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        data = body.validated_data
        return Response(suggestions.accept(request.user, data['key'], data['action'], data.get('member_id')))


class SuggestionDismissView(ConnectionsView):
    def post(self, request):
        body = SuggestionKeySerializer(data=request.data)
        body.is_valid(raise_exception=True)
        suggestions.dismiss(request.user, body.validated_data['key'])
        return Response(status=status.HTTP_204_NO_CONTENT)


class TodayOverviewView(ConnectionsView):
    """GET /api/v1/today/?timezone=Europe/Berlin — „Heute“ aus allen Bereichen; `tomorrow=1` ergänzt den morgigen Tag."""

    def get(self, request):
        params = request.query_params
        return Response(today_overview(request.user, params.get('timezone', 'Europe/Berlin'), tomorrow=params.get('tomorrow') == '1'))


class PlanView(ConnectionsView):
    """GET /api/v1/plan/?start=…&end=…&timezone=…[&done=1] — „Plan“ (D42): Termine und Reisen im Zeitraum, alle offenen
    Aufgaben, auf Wunsch die zuletzt selbst erledigten.
    Nur lesend: abgehakt und geändert wird über die Schnittstelle des jeweiligen Bereichs."""

    def get(self, request):
        params = request.query_params
        return Response(plan_overview(request.user, params.get('start'), params.get('end'), params.get('timezone', 'Europe/Berlin'),
                                      done=params.get('done') == '1'))


class SearchView(ConnectionsView):
    """GET /api/v1/search/?q=… — O4: Treffer aus allen Bereichen, nur was die Person ohnehin sehen darf."""

    def get_throttles(self):
        return [SearchRateThrottle()]

    def get(self, request):
        return Response(global_search(request.user, request.query_params.get('q', '')))


class TripRemindersView(ConnectionsView):
    """GET /api/v1/connections/reisen/<id>/erinnerungen/ — Reise-Aufgaben und -Termine plus eigene Haushalts- und
    Organisationseinträge rund um die Reise (siehe trip_overview.py)."""

    def get(self, request, trip_id):
        return Response(trip_overview.reminders(request.user, trip_id))


class TripSavingsView(ConnectionsView):
    """GET /api/v1/connections/reisen/<id>/sparziel/ — die eigenen, mit der Reise verknüpften Sparziele."""

    def get(self, request, trip_id):
        return Response(trip_overview.savings(request.user, trip_id))


class _TripFinanceView(ConnectionsView):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if kwargs.get('expense_id', 0) > MAX_ID:
            raise services.NotFound()

    def handle_exception(self, exc):
        from connections.trip_finance import TripFinanceError

        if isinstance(exc, TripFinanceError):
            return Response({'detail': exc.message}, status=exc.status)
        return super().handle_exception(exc)


class TripFinanceStatesView(_TripFinanceView):
    """GET /api/v1/connections/reisen/<id>/finanzen/ — je Reiseausgabe: darf ich sie übernehmen, ist sie gebucht (E11)."""

    def get(self, request, trip_id):
        from connections import trip_finance

        return Response(trip_finance.trip_states(request.user, trip_id))


class TripExpenseFinanceView(_TripFinanceView):
    """/api/v1/connections/reisen/ausgaben/<id>/finanzen/ (E11): GET Vorschlag in Euro und passende vorhandene
    Buchungen · POST {amount, date[, description]} anlegen oder {transaction} verknüpfen · DELETE rückgängig."""

    def get(self, request, expense_id):
        from connections import trip_finance

        return Response(trip_finance.expense_state(request.user, expense_id))

    def post(self, request, expense_id):
        from connections import trip_finance

        body = request.data if isinstance(request.data, dict) else {}
        state, created = trip_finance.book(request.user, expense_id, body)
        return Response(state, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    def delete(self, request, expense_id):
        from connections import trip_finance

        trip_finance.unbook(request.user, expense_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


# --------------------------------------------------------------------------- Connection Engine V2 (abgeleitet)


class _AutoView(ConnectionsView):
    def handle_exception(self, exc):
        from connections.auto_links import AutoLinkError

        if isinstance(exc, AutoLinkError):
            return Response({'detail': exc.message}, status=exc.status)
        return super().handle_exception(exc)

    @staticmethod
    def _id(raw) -> int:
        from connections.auto_links import AutoLinkError

        try:
            value = int(str(raw))
        except (TypeError, ValueError):
            raise AutoLinkError('Ungültige ID.', 400)
        if not 1 <= value <= MAX_ID:
            raise AutoLinkError('Ungültige ID.', 400)
        return value


class AutoLinkListCreateView(_AutoView):
    """GET ?source_type=CONTRACT&source_id=5 — welche Verbindungen die Quelle anbietet, mit Status und Vorschau.
    POST {kind, source_id} — anlegen (idempotent: zweimal ist einmal; 201 neu, 200 schon vorhanden)."""

    def get(self, request):
        from connections import auto_links

        source_type = str(request.query_params.get('source_type', ''))
        return Response(auto_links.states_for(request.user, source_type, self._id(request.query_params.get('source_id'))))

    def post(self, request):
        from connections import auto_links

        body = request.data if isinstance(request.data, dict) else {}
        kind = str(body.get('kind', ''))
        link, created = auto_links.create(request.user, kind, self._id(body.get('source_id')))
        source = auto_links.visible_source(request.user, link.kind, link.source_id)
        state = auto_links.link_state(request.user, link, link.kind, source)
        return Response(state, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class AutoLinkDetailView(_AutoView):
    """PATCH {status: ACTIVE|PAUSED} · DELETE = aufheben (Quelle und alles Echte bleiben)."""

    def patch(self, request, pk):
        from connections import auto_links

        body = request.data if isinstance(request.data, dict) else {}
        link = auto_links.set_status(request.user, pk, str(body.get('status', '')))
        source = auto_links.visible_source(request.user, link.kind, link.source_id)
        return Response(auto_links.link_state(request.user, link, link.kind, source))

    def delete(self, request, pk):
        from connections import auto_links

        auto_links.unlink(request.user, pk)
        return Response(status=status.HTTP_204_NO_CONTENT)


class AutoCalendarView(_AutoView):
    """GET ?start=JJJJ-MM-TT&end=JJJJ-MM-TT (höchstens 400 Tage) — abgeleitete Kalendereinträge für Organisation."""

    def get(self, request):
        from datetime import date

        from connections import auto_links

        try:
            start = date.fromisoformat(str(request.query_params.get('start')))
            end = date.fromisoformat(str(request.query_params.get('end')))
        except ValueError:
            raise auto_links.AutoLinkError('Ungültiger Zeitraum.', 400)
        if end < start or (end - start).days > 400:
            raise auto_links.AutoLinkError('Ungültiger Zeitraum.', 400)
        include_hidden = request.query_params.get('hidden') in ('1', 'true')
        response = Response(auto_links.calendar_items(request.user, start, end, include_hidden=include_hidden))
        response['Cache-Control'] = 'no-store'
        return response


class AutoHiddenView(_AutoView):
    """Planner Phase 09: abgeleitete Einträge im eigenen Kalender aus- und wieder einblenden – die Quelle bleibt.

    POST {key, date} → 201 (neu) / 200 (schon ausgeblendet); DELETE ?key=… → 204 (auch wenn nichts ausgeblendet war)."""

    def post(self, request):
        from datetime import date

        from connections import auto_links

        try:
            day = date.fromisoformat(str(request.data.get('date')))
        except ValueError:
            raise auto_links.AutoLinkError('Ungültiges Datum.', 400)
        row, created = auto_links.hide_item(request.user, str(request.data.get('key') or ''), day)
        return Response({'key': row.key, 'hidden': True}, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    def delete(self, request):
        from connections import auto_links

        auto_links.unhide_item(request.user, str(request.query_params.get('key') or ''))
        return Response(status=status.HTTP_204_NO_CONTENT)


class AutoHouseholdAbsencesView(_AutoView):
    """GET — Reisen V2 Stufe 6: wer aus meinem Haushalt bald oder gerade unterwegs ist (nur Name und Zeitraum, nur wer
    es für die eigene Reise eingeschaltet hat). Für Haushalt › Heute."""

    def get(self, request):
        from connections import auto_links

        return Response(auto_links.household_absences(request.user))


class AutoHouseholdTasksView(_AutoView):
    """GET — offene Haushaltsaufgaben für Organisation (CON-03), nur wenn verbunden; erledigt wird über die
    Haushalt-API (derselbe Datensatz). Liefert außerdem die Haushalt-ID für den Schalter."""

    def get(self, request):
        from connections import auto_links

        household = auto_links._household_of(request.user)
        tasks = [
            {'id': t.pk, 'title': t.title, 'due_date': t.due_date.isoformat() if t.due_date else None,
             'room': t.room, 'assigned_to_me': t.assigned_to_id == request.user.pk}
            for t in auto_links.household_tasks(request.user)[:100]
        ]
        return Response({'household_id': household.pk if household else None, 'tasks': tasks})
