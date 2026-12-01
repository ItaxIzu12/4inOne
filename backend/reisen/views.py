from decimal import Decimal

from django.db import transaction
from django.db.models import Count, DecimalField, IntegerField, OuterRef, Prefetch, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import SAFE_METHODS, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .expense_fx import backfill_pending
from . import boarding
from .models import PackingItem, Trip, TripBooking, TripBudgetCategory, TripEvent, TripExpense, TripParticipant, TripSettlement, TripTask
from .permissions import WRITABLE_ROLES, TripAccessPermission, TripContentAccessPermission, TripParticipantManagePermission
from core.idempotency import idempotent
from .throttling import ReisenWriteRateThrottle
from .serializers import (
    PackingItemSerializer,
    TripBookingSerializer,
    TripBudgetCategorySerializer,
    TripEventSerializer,
    TripSettlementSerializer,
    TripExpenseSerializer,
    TripParticipantSerializer,
    TripSerializer,
    TripTaskSerializer,
)


MAX_ID = 2_147_483_647
# Obergrenzen gegen Frontend-Bugs und Missbrauch (Bestandsanalyse 30.11.2026, R5) — weit über normaler Nutzung.
MAX_TRIPS_PER_OWNER = 1000
MAX_ITEMS_PER_TRIP = {
    'PackingItem': 1000,
    'TripTask': 1000,
    'TripEvent': 1000,
    'TripExpense': 2000,
    'TripSettlement': 1000,
    'TripBooking': 500,
}


def trip_id_param(raw) -> int | None:
    """`?trip=` als gültige ID oder None. Ungültige Werte („abc“, „-1“, zu groß) führten früher zu HTTP 500
    (Bestandsanalyse 30.11.2026, R3); jetzt verhalten sie sich wie eine unbekannte Reise."""
    if raw is None or not str(raw).isdigit():
        return None
    value = int(raw)
    return value if 1 <= value <= MAX_ID else None


class WriteThrottleMixin:
    """Schreibende Anfragen begrenzen (reisen_write), Lesen nie."""

    def get_throttles(self):
        if self.request.method in SAFE_METHODS:
            return []
        return [ReisenWriteRateThrottle()]


def trips_visible_to(user):
    """Reisen, die ein Nutzer sehen darf: eigene plus die, an denen er als Teilnehmer beteiligt ist (gleich
    welcher Rolle) — siehe TripParticipant-Docstring für die Trennung von owner und participants."""
    return Trip.objects.filter(Q(owner=user) | Q(participants__user=user)).distinct()


def _subquery_count(model, **filters):
    rows = model.objects.filter(trip=OuterRef('pk'), **filters).order_by().values('trip').annotate(n=Count('id')).values('n')
    return Coalesce(Subquery(rows, output_field=IntegerField()), Value(0))


def annotate_trip_counts(queryset):
    """Alle Kennzahlen der Reisekarten in EINER Abfrage (Subqueries statt Joins, damit sich die Zählungen nicht
    gegenseitig vervielfachen) plus Teilnehmer vorab — kein N+1 bei vielen Reisen."""
    spent = TripExpense.objects.filter(trip=OuterRef('pk')).order_by().values('trip').annotate(s=Sum('amount_trip')).values('s')
    return queryset.annotate(
        n_packing=_subquery_count(PackingItem),
        n_packed=_subquery_count(PackingItem, is_packed=True),
        n_tasks=_subquery_count(TripTask),
        n_tasks_open=_subquery_count(TripTask, status=TripTask.Status.OPEN),
        n_events=_subquery_count(TripEvent),
        sum_spent=Coalesce(
            Subquery(spent, output_field=DecimalField(max_digits=12, decimal_places=2)),
            Value(Decimal('0')),
            output_field=DecimalField(max_digits=12, decimal_places=2),
        ),
    ).prefetch_related(Prefetch('participants', queryset=TripParticipant.objects.select_related('user')))


def _money(value):
    return None if value is None else str(Decimal(value).quantize(Decimal('0.01')))


class PrivateResponseMixin:
    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store'
        return response


class TripViewSet(WriteThrottleMixin, PrivateResponseMixin, viewsets.ModelViewSet):
    """Eine Reise gehört ihrem Ersteller (owner), ist aber für alle Teilnehmer sichtbar — siehe
    trips_visible_to() und TripAccessPermission."""

    serializer_class = TripSerializer
    permission_classes = [IsAuthenticated, TripAccessPermission]
    pagination_class = None
    http_method_names = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']
    queryset = Trip.objects.all()

    def get_queryset(self):
        # Vor dem Zählen: Ausgaben aus einem Kursausfall nachrechnen, damit „Ausgegeben“ sie wieder enthält — nur für
        # Ansichten, die Summen zeigen, und bei einer einzelnen Reise nur für diese (vorher bei jeder Anfrage über
        # alle sichtbaren Reisen, Bestandsanalyse R4).
        if self.action in ('list', 'retrieve', 'summary', 'balances'):
            pending = TripExpense.objects.filter(trip__in=trips_visible_to(self.request.user))
            if self.kwargs.get('pk') is not None:
                pending = pending.filter(trip_id=trip_id_param(self.kwargs['pk']) or 0)
            backfill_pending(pending)
        queryset = annotate_trip_counts(trips_visible_to(self.request.user))
        # Meine Reisen: ?scope=upcoming (läuft noch oder kommt), past (vorbei) oder cancelled (abgesagt).
        scope = self.request.query_params.get('scope')
        today = timezone.localdate()
        if scope == 'upcoming':
            queryset = queryset.filter(end_date__gte=today).exclude(status=Trip.Status.CANCELLED)
        elif scope == 'past':
            queryset = queryset.filter(end_date__lt=today).exclude(status=Trip.Status.CANCELLED)
        elif scope == 'cancelled':
            queryset = queryset.filter(status=Trip.Status.CANCELLED)
        return queryset

    @action(detail=True, methods=['get'])
    def summary(self, request, pk=None):
        """Die Zahlen für Reise › Übersicht in einer Antwort — Berechtigung wie beim Lesen der Reise selbst."""
        trip = self.get_object()
        spent = trip.sum_spent
        planned = trip.tripbudgetcategorys.aggregate(total=Sum('planned_amount'))['total'] or Decimal('0')
        budget = trip.budget_amount if trip.budget_amount else (planned if planned > 0 else None)
        return Response({
            'open_tasks': trip.n_tasks_open,
            'tasks_total': trip.n_tasks,
            'packing_total': trip.n_packing,
            'packing_completed': trip.n_packed,
            'participants': len(trip.participants.all()),
            'budget_total': _money(budget),
            'budget_spent': _money(spent),
            'budget_remaining': _money(budget - spent) if budget is not None else None,
            'currency': trip.currency,
        })

    @action(detail=True, methods=['get'])
    def balances(self, request, pk=None):
        """Wer schuldet wem: ausgelegt, Anteil, Saldo je Person, die wenigsten Überweisungen und was schon beglichen
        ist (reisen/split.py). Sichtbar für alle, die die Reise sehen – wie die Ausgaben selbst."""
        from .split import balances

        return Response(balances(self.get_object()))

    def perform_create(self, serializer):
        if Trip.objects.filter(owner=self.request.user).count() >= MAX_TRIPS_PER_OWNER:
            raise ValidationError({'detail': f'Höchstens {MAX_TRIPS_PER_OWNER} Reisen je Konto.'})
        trip = serializer.save(owner=self.request.user)
        # Solo-Reise: der Ersteller ist automatisch der einzige Teilnehmer, ohne vorher eine Gruppe oder einen
        # Haushalt anzulegen (siehe TripParticipant-Docstring) — kann später ausdrücklich entfernt werden.
        TripParticipant.objects.create(trip=trip, user=self.request.user, role=TripParticipant.Role.OWNER)

    @action(detail=True, methods=['post'], url_path='unterkunft-umwandeln')
    def convert_accommodation(self, request, pk=None):
        """E4 (docs/DECISIONS.md D30): die bisherige Unterkunft der Reise (Freitext) auf Wunsch in eine Buchung
        umwandeln. Nur wer die Reise bearbeiten darf (TripAccessPermission); atomar: Buchung anlegen, alte Felder leeren
        – so steht die Unterkunft danach nie doppelt."""
        trip = self.get_object()
        if not trip.accommodation.strip():
            raise ValidationError({'detail': 'Diese Reise hat keine Unterkunft zum Umwandeln.'})
        with transaction.atomic():
            booking = TripBooking.objects.create(
                trip=trip, kind=TripBooking.Kind.STAY, title=trip.accommodation, address=trip.accommodation_area,
                start_date=trip.start_date, end_date=trip.end_date, start_tz=trip.timezone, end_tz=trip.timezone,
                starts_at=_to_instant(trip.start_date, trip.timezone), ends_at=_to_instant(trip.end_date, trip.timezone),
                free_cancellation_until=trip.free_cancellation_until, created_by=request.user,
            )
            trip.accommodation, trip.accommodation_area, trip.free_cancellation_until = '', '', None
            trip.save(update_fields=['accommodation', 'accommodation_area', 'free_cancellation_until', 'updated_at'])
        return Response(TripBookingSerializer(booking, context={'request': request}).data, status=201)

    @action(detail=False, methods=['get'])
    def overlaps(self, request):
        """Reisen, an denen der Nutzer tatsächlich beteiligt ist (Ersteller ODER Teilnehmer), deren Zeitraum
        sich mit dem übergebenen überschneidet — nicht nur die eigenen, da Überschneidungen genauso relevant
        sind, wenn man nur Teilnehmer einer fremden Reise ist. Rein informativ: blockiert nichts, das Frontend
        zeigt damit nur eine Warnung mit der Wahl "Daten ändern" oder "Trotzdem erstellen" — serverseitig, weil
        eine rein clientseitige Prüfung sich umgehen ließe und nicht verlässlich wäre.
        """
        start = parse_date(request.query_params.get('start_date') or '')
        end = parse_date(request.query_params.get('end_date') or '')
        if not start or not end:
            return Response([])
        queryset = annotate_trip_counts(trips_visible_to(request.user)).filter(
            start_date__isnull=False, end_date__isnull=False, start_date__lte=end, end_date__gte=start,
        )
        exclude_id = request.query_params.get('exclude')
        if exclude_id and exclude_id.isdigit():
            queryset = queryset.exclude(pk=exclude_id)
        return Response(TripSerializer(queryset, many=True, context={'request': request}).data)


class TripScopedViewSet(WriteThrottleMixin, PrivateResponseMixin, viewsets.ModelViewSet):
    """Für alles, was an eine Trip hängt (Packliste/Aufgaben/Termine/Ausgaben/Budget). Sichtbar für Ersteller UND
    Teilnehmer, schreibbar nur für Ersteller und Teilnehmer mit Rolle OWNER/EDITOR (siehe
    TripContentAccessPermission). Optionaler Query-Parameter ?trip=<id> grenzt auf eine einzelne Reise ein, da
    ein Nutzer mehrere Reisen gleichzeitig haben kann (anders als z. B. Haushalt, wo es je Nutzer nur einen
    aktiven Haushalt gibt)."""

    permission_classes = [IsAuthenticated, TripContentAccessPermission]
    pagination_class = None
    http_method_names = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        queryset = self.queryset.filter(Q(trip__owner=self.request.user) | Q(trip__participants__user=self.request.user)).distinct()
        if 'trip' in self.request.query_params:
            queryset = queryset.filter(trip_id=trip_id_param(self.request.query_params['trip']) or 0)
        return queryset

    def perform_create(self, serializer):
        limit = MAX_ITEMS_PER_TRIP.get(self.queryset.model.__name__)
        trip = serializer.validated_data.get('trip')
        if limit and trip is not None and self.queryset.model.objects.filter(trip=trip).count() >= limit:
            raise ValidationError({'detail': f'Höchstens {limit} Einträge dieser Art je Reise.'})
        self.save_new(serializer)

    def save_new(self, serializer):
        serializer.save()


class PackingItemViewSet(TripScopedViewSet):
    queryset = PackingItem.objects.all()
    serializer_class = PackingItemSerializer


    @action(detail=False, methods=['post'], url_path='zuruecksetzen')
    def reset(self, request):
        """Alle Häkchen einer Reise auf einmal zurücknehmen (?trip=<id>) — nur mit Schreibrecht an der Reise."""
        trip = trips_visible_to(request.user).filter(pk=trip_id_param(request.query_params.get('trip')) or 0).first()
        if trip is None:
            raise NotFound()
        if trip.owner_id != request.user.id and not TripParticipant.objects.filter(
            trip=trip, user=request.user, role__in=WRITABLE_ROLES
        ).exists():
            raise PermissionDenied('Du darfst diese Packliste nicht ändern.')
        changed = PackingItem.objects.filter(trip=trip, is_packed=True).update(is_packed=False, packed_at=None)
        return Response({'reset': changed})


class TripTaskViewSet(TripScopedViewSet):
    queryset = TripTask.objects.all()
    serializer_class = TripTaskSerializer


class TripEventViewSet(TripScopedViewSet):
    queryset = TripEvent.objects.all()
    serializer_class = TripEventSerializer


class TripSettlementViewSet(TripScopedViewSet):
    """Ausgleichszahlungen („als beglichen markiert“). Anlegen und Rückgängig (Löschen) wie andere Reiseinhalte:
    Ersteller:in sowie Mitreisende mit Rolle OWNER/EDITOR. Ändern gibt es nicht – lieber löschen und neu eintragen."""

    queryset = TripSettlement.objects.select_related('from_user', 'to_user')
    serializer_class = TripSettlementSerializer
    http_method_names = ['get', 'post', 'delete', 'head', 'options']

    def save_new(self, serializer):
        serializer.save(created_by=self.request.user)


class TripExpenseViewSet(TripScopedViewSet):
    # Zahler und „für wen“ gleich mitladen – sonst je Ausgabe eigene Abfragen
    queryset = TripExpense.objects.select_related('paid_by').prefetch_related('shared_with')
    serializer_class = TripExpenseSerializer

    @idempotent('reisen.expense.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def list(self, request, *args, **kwargs):
        backfill_pending(self.get_queryset())
        return super().list(request, *args, **kwargs)


def _to_instant(day, name):
    from .timezones import to_instant

    return to_instant(day, None, name)


class TripBookingViewSet(TripScopedViewSet):
    """Buchungen (Reisen V2 Stufe 2). Zusätzlich zur Reise-Regel: „Nur ich“-Buchungen sieht und ändert nur, wer sie
    eingetragen hat – auch in geteilten Reisen (für alle anderen gibt es sie nicht, 404)."""

    queryset = TripBooking.objects.select_related('trip')
    serializer_class = TripBookingSerializer

    def get_queryset(self):
        return super().get_queryset().filter(Q(visibility=TripBooking.Visibility.TRIP) | Q(created_by=self.request.user))

    @idempotent('reisen.booking.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def save_new(self, serializer):
        serializer.save(created_by=self.request.user)

    @action(detail=True, methods=['get'])
    def reference(self, request, pk=None):
        """Die ganze Buchungsnummer – nur für die Person, die sie eingetragen hat (Name + Nummer erlauben oft das
        Umbuchen). Alle anderen bekommen 404, als gäbe es keine."""
        booking = self.get_object()
        if booking.created_by_id != request.user.id or not booking.reference_ciphertext:
            raise NotFound()
        return Response({'reference': boarding.decrypt(booking.reference_ciphertext) or ''})


class TripBudgetCategoryViewSet(TripScopedViewSet):
    queryset = TripBudgetCategory.objects.all()
    serializer_class = TripBudgetCategorySerializer


class TripParticipantViewSet(WriteThrottleMixin, PrivateResponseMixin, viewsets.ModelViewSet):
    """Teilnehmer einer Reise. Sichtbar für jeden mit Zugriff auf die Reise (siehe get_queryset()); verwalten
    (hinzufügen/Rolle ändern/entfernen) dürfen nur Ersteller und Teilnehmer mit Rolle OWNER — außer man entfernt
    sich selbst, das darf jeder (siehe TripParticipantManagePermission)."""

    queryset = TripParticipant.objects.all()
    serializer_class = TripParticipantSerializer
    permission_classes = [IsAuthenticated, TripParticipantManagePermission]
    pagination_class = None
    # Kein POST: Teilnehmer entsteht nur, wenn die Person eine Einladung annimmt (core/invitations.py).
    http_method_names = ['get', 'patch', 'delete', 'head', 'options']

    def perform_destroy(self, instance):
        # Verlässt jemand die Reise, behalten seine Reiseaufgaben keinen Verweis auf ihn (sonst stünde dort eine
        # Person, die die Reise gar nicht mehr sehen kann). Atomar mit dem Entfernen.
        with transaction.atomic():
            TripTask.objects.filter(trip=instance.trip, assignee=instance.user).update(assignee=None)
            instance.delete()

    def get_queryset(self):
        queryset = TripParticipant.objects.filter(
            Q(trip__owner=self.request.user) | Q(trip__participants__user=self.request.user)
        ).distinct()
        if 'trip' in self.request.query_params:
            queryset = queryset.filter(trip_id=trip_id_param(self.request.query_params['trip']) or 0)
        return queryset


class AirportView(PrivateResponseMixin, APIView):
    """Flughafen nachschlagen (`?code=FRA`) oder suchen (`?q=Frank`) – lokal aus `airportsdata` (Reisen V2 Stufe 3)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from . import airports

        code = request.query_params.get('code')
        if code is not None:
            found = airports.lookup(code)
            return Response(found) if found else Response(status=404)
        return Response(airports.search(request.query_params.get('q', '')[:60]))


class FlightListView(PrivateResponseMixin, APIView):
    """Meine Flüge über alle Reisen (Reisen V2 Stufe 3): Flugbuchungen, die ich sehen darf (für Mitreisende oder meine
    eigenen „Nur ich“), kommend oder als Archiv (`?archive=1`, nach dem Ankunftstag). Dazu meine Bordkarten, die zu
    einem Flug passen (deterministisch, reisen/boarding_match.py)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .boarding_match import match_for
        from .models import BoardingPass

        archive = request.query_params.get('archive') in ('1', 'true')
        today = timezone.localdate()
        bookings = (
            TripBooking.objects.filter(trip__in=trips_visible_to(request.user), kind=TripBooking.Kind.FLIGHT)
            .filter(Q(visibility=TripBooking.Visibility.TRIP) | Q(created_by=request.user))
            .select_related('trip')
        )
        last_day = Coalesce('end_date', 'start_date')
        bookings = bookings.annotate(last_day=last_day)
        bookings = (bookings.filter(last_day__lt=today).order_by('-starts_at', '-id') if archive
                    else bookings.filter(last_day__gte=today).order_by('starts_at', 'id'))
        rows = list(bookings[:200])
        passes = list(BoardingPass.objects.filter(owner=request.user, trip_id__in={b.trip_id for b in rows}))
        data = TripBookingSerializer(rows, many=True, context={'request': request}).data
        for row, booking in zip(data, rows):
            row['boarding_passes'] = [bp.pk for bp in passes if match_for(bp, [booking]) == booking.pk]
        return Response(data)
