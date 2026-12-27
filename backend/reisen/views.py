from decimal import Decimal

from django.core.files.base import ContentFile
from datetime import timedelta

from django.db import transaction
from django.http import HttpResponse
from django.db.models import Count, DateField, DecimalField, IntegerField, OuterRef, Prefetch, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core import files as file_rules
from .expense_fx import backfill_pending
from . import crypto, documents, lifecycle
from .boarding_match import flight_no
from .models import BudgetCategory, PackingItem, TravelDocument, Trip, TripBooking, TripPrivateNote, TripBudgetCategory, TripEvent, TripExpense, TripIdea, TripParticipant, TripSettlement, TripTask
from .permissions import WRITABLE_ROLES, TripAccessPermission, TripContentAccessPermission, TripParticipantManagePermission
from core.idempotency import idempotent
from .access import member_q, trip_id_param, trips_visible_to  # noqa: F401 – trips_visible_to bleibt hier importierbar
from .api_query import OptionalPagination, StrictOrderingFilter, bool_param, choice_param, date_range, safe_date, year_param
from .view_mixins import PrivateResponseMixin, WriteThrottleMixin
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


# Titelbilder: dieselben Formate wie die Fotos der Reiseideen
COVER_TYPES = {'image/png', 'image/jpeg', 'image/webp'}
# Titelbilder werden nur angezeigt (Kopfkarte, Karten), nie als Original gebraucht: beim Upload auf 1600 px und WebP
# (O16, Entscheidung 18.12.2026: nur neue Uploads; vorhandene bleiben unverändert).
COVER_MAX_SIDE = 1600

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


def _subquery_count(model, **filters):
    rows = model.objects.filter(trip=OuterRef('pk'), **filters).order_by().values('trip').annotate(n=Count('id')).values('n')
    return Coalesce(Subquery(rows, output_field=IntegerField()), Value(0))


def annotate_trip_counts(queryset):
    """Alle Kennzahlen der Reisekarten in EINER Abfrage (Subqueries statt Joins, damit sich die Zählungen nicht
    gegenseitig vervielfachen) plus Teilnehmer vorab — kein N+1 bei vielen Reisen."""
    spent = TripExpense.objects.filter(trip=OuterRef('pk')).order_by().values('trip').annotate(s=Sum(TripExpense.signed_trip_amount())).values('s')
    # Früheste Fälligkeit offener Aufgaben – die Übersicht entscheidet mit dem eigenen „heute“ über überfällig/bald
    next_due = TripTask.objects.filter(trip=OuterRef('pk'), status=TripTask.Status.OPEN, due_date__isnull=False).order_by('due_date').values('due_date')[:1]
    return queryset.annotate(
        next_task_due=Subquery(next_due, output_field=DateField()),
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


def _flag(value, default=True) -> bool:
    """Ja/Nein aus JSON (true/false) oder Formular ('true'/'false'); fehlt der Wert, gilt der Standard."""
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if value in ('true', 'false'):
        return value == 'true'
    raise ValidationError({'detail': 'Bitte true oder false.'})


def _money(value):
    return None if value is None else str(Decimal(value).quantize(Decimal('0.01')))


class TripViewSet(WriteThrottleMixin, PrivateResponseMixin, viewsets.ModelViewSet):
    """Eine Reise gehört ihrem Ersteller (owner), ist aber für alle Teilnehmer sichtbar — siehe
    trips_visible_to() und TripAccessPermission."""

    serializer_class = TripSerializer
    permission_classes = [IsAuthenticated, TripAccessPermission]
    pagination_class = OptionalPagination
    filter_backends = [StrictOrderingFilter]
    ordering_fields = ['start_date', 'end_date', 'title', 'created_at', 'updated_at', 'id']
    http_method_names = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']
    queryset = Trip.objects.all()
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    @idempotent('reisen.trip.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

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
        # Zuordnung nach Lebenszyklus (reisen/lifecycle.py): eine vorzeitig abgeschlossene Reise ist vergangen
        if scope == 'upcoming':
            queryset = lifecycle.reminder_trips(queryset, today)
        elif scope == 'past':
            queryset = queryset.filter(lifecycle.completed_q(today))
        elif scope == 'cancelled':
            queryset = queryset.filter(status=Trip.Status.CANCELLED)
        if self.action == 'list':
            params = self.request.query_params
            if status := choice_param(params, 'status', [s for s in Trip.Status.values if s != Trip.Status.DRAFT]):
                queryset = queryset.filter(status=status)
            if (archived := bool_param(params, 'archived')) is not None:
                queryset = queryset.filter(archived_at__isnull=not archived)
            if (year := year_param(params)) is not None:
                # Reisen, die das Jahr berühren (auch über Silvester)
                queryset = queryset.filter(start_date__year__lte=year, end_date__year__gte=year)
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

    # ── Meine Reisen (04.12.2026, docs/travel/TRAVEL_MY_TRIPS.md) ─────────────────────────────────────────────

    @action(detail=True, methods=['post'])
    def duplicate(self, request, pk=None):
        """Reise als Vorlage für eine neue nutzen: gleiche Dauer ab einem neuen Startdatum. Übernommen werden nur
        Planungsinhalte (Packliste ungepackt, Aufgaben offen und ohne Zuständige, Ablauf verschoben, Budget). Nie
        kopiert: Buchungen, Ausgaben, Ausgleiche, Dokumente, Bordkarten, Teilnehmende, Verbindungen, Titelbild – sie
        gehören zu genau einer Reise bzw. sind privat. Die Kopie gehört der Person, die dupliziert."""
        source = self.get_object()  # Lesen reicht nicht: TripAccessPermission verlangt für POST das Bearbeitungsrecht
        data = request.data
        start = safe_date(raw) if isinstance(raw := data.get('start_date'), str) else None
        if start is None:
            raise ValidationError({'start_date': 'Bitte ein Startdatum wählen.'})
        if start < lifecycle.trip_days(source.timezone).earliest:
            raise ValidationError({'start_date': 'Das Startdatum darf nicht in der Vergangenheit liegen.'})
        title = ' '.join(str(data.get('title') or '').split()) or f'{source.title} (Kopie)'
        if len(title) > 120:
            raise ValidationError({'title': 'Höchstens 120 Zeichen.'})
        copy_flags = {key: _flag(data.get(key)) for key in ('packing', 'tasks', 'events', 'budget')}
        if Trip.objects.filter(owner=request.user).count() >= MAX_TRIPS_PER_OWNER:
            raise ValidationError({'detail': f'Höchstens {MAX_TRIPS_PER_OWNER} Reisen je Konto.'})
        shift = timedelta(days=(start - source.start_date).days)
        with transaction.atomic():
            trip = Trip.objects.create(
                owner=request.user, title=title, destination=source.destination, departure=source.departure,
                places=list(source.places or []), notes=source.notes, start_date=start,
                end_date=start + (source.end_date - source.start_date), status=Trip.Status.PLANNED,
                travel_type=source.travel_type, transport_type=source.transport_type, baggage=list(source.baggage or []),
                climate=source.climate, currency=source.currency, timezone=source.timezone,
                budget_amount=source.budget_amount if copy_flags['budget'] else None,
            )
            TripParticipant.objects.create(trip=trip, user=request.user, role=TripParticipant.Role.OWNER)
            if copy_flags['packing']:
                PackingItem.objects.bulk_create(
                    PackingItem(trip=trip, title=i.title, quantity=i.quantity, category=i.category, note=i.note)
                    for i in source.packingitems.all()
                )
            if copy_flags['tasks']:
                TripTask.objects.bulk_create(
                    TripTask(trip=trip, title=t.title, note=t.note, due_time=t.due_time,
                             due_date=t.due_date + shift if t.due_date else None)
                    for t in source.triptasks.all()
                )
            if copy_flags['events']:
                TripEvent.objects.bulk_create(
                    TripEvent(trip=trip, title=e.title, kind=e.kind, note=e.note, location=e.location, timezone=e.timezone,
                              starts_at=e.starts_at + shift, ends_at=e.ends_at + shift if e.ends_at else None)
                    for e in source.tripevents.all()
                )
            if copy_flags['budget']:
                TripBudgetCategory.objects.bulk_create(
                    TripBudgetCategory(trip=trip, category=c.category, planned_amount=c.planned_amount)
                    for c in source.tripbudgetcategorys.all()
                )
        trip = annotate_trip_counts(Trip.objects.filter(pk=trip.pk)).get()
        return Response(self.get_serializer(trip).data, status=201)

    @action(detail=True, methods=['get', 'put'], url_path='my-note', permission_classes=[IsAuthenticated])
    def my_note(self, request, pk=None):
        """„Meine Notiz“: nur die eigene, nur für mich. Jede Person, die die Reise sieht, darf ihre Notiz schreiben –
        auch mit Rolle Ansehen (sie ändert nichts an der Reise). Fremde Reisen: 404 wie beim Lesen."""
        trip = trips_visible_to(request.user).filter(pk=trip_id_param(pk) or 0).first()
        if trip is None:
            raise NotFound()
        if request.method == 'PUT':
            text = request.data.get('text', '')
            if not isinstance(text, str):
                raise ValidationError({'text': 'Bitte Text eingeben.'})
            text = text.strip()
            if len(text) > 5000:
                raise ValidationError({'text': 'Höchstens 5000 Zeichen.'})
            if text:
                TripPrivateNote.objects.update_or_create(trip=trip, user=request.user, defaults={'text': text})
            else:
                TripPrivateNote.objects.filter(trip=trip, user=request.user).delete()
        note = TripPrivateNote.objects.filter(trip=trip, user=request.user).first()
        return Response({'text': note.text if note else '', 'updated_at': note.updated_at if note else None})

    def _set_archived(self, archived: bool):
        trip = self.get_object()
        if archived and lifecycle.lifecycle_of(trip) not in (lifecycle.Lifecycle.COMPLETED, lifecycle.Lifecycle.CANCELLED):
            raise ValidationError({'detail': 'Nur abgeschlossene oder abgesagte Reisen kommen ins Archiv.'})
        trip.archived_at = timezone.now() if archived else None
        trip.save(update_fields=['archived_at', 'updated_at'])
        return Response(self.get_serializer(trip).data)

    @action(detail=True, methods=['post'])
    def archive(self, request, pk=None):
        """Erledigte Reise aus „Meine Reisen“ ins Archiv legen – nichts wird gelöscht, „Zurückholen“ hebt es auf."""
        return self._set_archived(True)

    @action(detail=True, methods=['post'])
    def unarchive(self, request, pk=None):
        return self._set_archived(False)

    @action(detail=True, methods=['get', 'post', 'delete'])
    def cover(self, request, pk=None):
        """Eigenes Titelbild (privat, wie die Fotos der Ideen): lesen alle, die die Reise sehen; setzen und
        entfernen nur mit Bearbeitungsrecht. Zählt zum Reisen-Speicher der Person, der die Reise gehört."""
        trip = self.get_object()
        if request.method == 'GET':
            if not trip.cover:
                raise NotFound()
            try:
                with trip.cover.open('rb') as handle:
                    data = handle.read()
            except (FileNotFoundError, OSError):
                raise NotFound()
            response = HttpResponse(data, content_type=trip.cover_type or 'application/octet-stream')
            response['Content-Disposition'] = 'inline; filename="titelbild"'
            response['X-Content-Type-Options'] = 'nosniff'
            response['Cache-Control'] = 'private, no-store'
            return response
        old = trip.cover.name if trip.cover else ''
        storage = trip.cover.storage
        if request.method == 'DELETE':
            trip.cover, trip.cover_type, trip.cover_size = '', '', 0
        else:
            upload = request.FILES.get('image')
            if upload is None:
                raise ValidationError({'image': 'Bitte ein Foto wählen.'})
            try:
                content_type, _, content = file_rules.prepare_upload(upload, COVER_TYPES)
            except file_rules.UploadRejected as error:
                raise ValidationError({'image': str(error).replace('Fotos (JPG, PNG, WebP) und PDF', 'Fotos (JPG, PNG, WebP)')})
            if content_type not in COVER_TYPES:
                raise ValidationError({'image': 'Bitte ein Foto (JPG, PNG, WebP) wählen.'})
            content.seek(0)
            shrunk = file_rules.shrink_to_webp(content.read(), COVER_MAX_SIDE)
            if shrunk is None:
                raise ValidationError({'image': 'Das Bild lässt sich nicht lesen.'})
            content_type, content = 'image/webp', ContentFile(shrunk)
            if documents.used_bytes(trip.owner) - trip.cover_size + content.size > documents.QUOTA:
                raise ValidationError({'image': 'Der Speicher in Reisen ist voll (250 MB). Lösche ältere Dateien oder Fotos.'})
            trip.cover.save('titelbild', content, save=False)
            trip.cover_type, trip.cover_size = content_type, content.size
        trip.save(update_fields=['cover', 'cover_type', 'cover_size', 'updated_at'])
        if old:
            transaction.on_commit(lambda: storage.delete(old) if storage.exists(old) else None)
        return Response(self.get_serializer(annotate_trip_counts(Trip.objects.filter(pk=trip.pk)).get()).data)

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
        start = safe_date(request.query_params.get('start_date'))
        end = safe_date(request.query_params.get('end_date'))
        if not start or not end:
            return Response([])
        queryset = annotate_trip_counts(trips_visible_to(request.user)).filter(
            start_date__isnull=False, end_date__isnull=False, start_date__lte=end, end_date__gte=start,
        )
        exclude_id = trip_id_param(request.query_params.get('exclude'))
        if exclude_id:
            queryset = queryset.exclude(pk=exclude_id)
        return Response(TripSerializer(queryset, many=True, context={'request': request}).data)


class TripScopedViewSet(WriteThrottleMixin, PrivateResponseMixin, viewsets.ModelViewSet):
    """Für alles, was an eine Trip hängt (Packliste/Aufgaben/Termine/Ausgaben/Budget). Sichtbar für Ersteller UND
    Teilnehmer, schreibbar nur für Ersteller und Teilnehmer mit Rolle OWNER/EDITOR (siehe
    TripContentAccessPermission). Optionaler Query-Parameter ?trip=<id> grenzt auf eine einzelne Reise ein, da
    ein Nutzer mehrere Reisen gleichzeitig haben kann (anders als z. B. Haushalt, wo es je Nutzer nur einen
    aktiven Haushalt gibt)."""

    permission_classes = [IsAuthenticated, TripContentAccessPermission]
    pagination_class = OptionalPagination
    filter_backends = [StrictOrderingFilter]
    ordering_fields = ['created_at', 'updated_at', 'id']
    http_method_names = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        queryset = self.queryset.filter(member_q(self.request.user, 'trip__')).distinct()
        if 'trip' in self.request.query_params:
            queryset = queryset.filter(trip_id=trip_id_param(self.request.query_params['trip']) or 0)
        if self.action == 'list':
            queryset = self.filter_list(queryset, self.request.query_params)
        return queryset

    def filter_list(self, queryset, params):
        """Zusätzliche Listen-Filter der Unterklassen (nur `list`, nie beim Lesen eines einzelnen Eintrags)."""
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
    ordering_fields = ['title', 'category', 'is_packed', 'created_at', 'updated_at', 'id']

    @idempotent('reisen.packing.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def filter_list(self, queryset, params):
        if (packed := bool_param(params, 'is_packed')) is not None:
            queryset = queryset.filter(is_packed=packed)
        if category := choice_param(params, 'category', PackingItem.Category.values):
            queryset = queryset.filter(category=category)
        return queryset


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
    ordering_fields = ['due_date', 'title', 'status', 'created_at', 'updated_at', 'id']

    @idempotent('reisen.task.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def filter_list(self, queryset, params):
        if status := choice_param(params, 'status', TripTask.Status.values):
            queryset = queryset.filter(status=status)
        return queryset


class TripEventViewSet(TripScopedViewSet):
    queryset = TripEvent.objects.all()
    serializer_class = TripEventSerializer
    ordering_fields = ['starts_at', 'title', 'created_at', 'updated_at', 'id']

    @idempotent('reisen.event.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def filter_list(self, queryset, params):
        if kind := choice_param(params, 'kind', TripEvent.Kind.values):
            queryset = queryset.filter(kind=kind)
        return queryset


class TripSettlementViewSet(TripScopedViewSet):
    """Ausgleichszahlungen („als beglichen markiert“). Anlegen und Rückgängig (Löschen) wie andere Reiseinhalte:
    Ersteller:in sowie Mitreisende mit Rolle OWNER/EDITOR. Ändern gibt es nicht – lieber löschen und neu eintragen."""

    queryset = TripSettlement.objects.select_related('from_user', 'to_user')
    serializer_class = TripSettlementSerializer
    ordering_fields = ['created_at', 'amount', 'id']
    http_method_names = ['get', 'post', 'delete', 'head', 'options']

    def save_new(self, serializer):
        serializer.save(created_by=self.request.user)


class TripExpenseViewSet(TripScopedViewSet):
    # Zahler und „für wen“ gleich mitladen – sonst je Ausgabe eigene Abfragen
    queryset = TripExpense.objects.select_related('paid_by', 'booking').prefetch_related('shared_with', 'refunds')
    serializer_class = TripExpenseSerializer
    ordering_fields = ['date', 'amount', 'category', 'created_at', 'updated_at', 'id']

    def filter_list(self, queryset, params):
        if category := choice_param(params, 'category', BudgetCategory.values):
            queryset = queryset.filter(category=category)
        first, last = date_range(params)
        if first:
            queryset = queryset.filter(date__gte=first)
        if last:
            queryset = queryset.filter(date__lte=last)
        return queryset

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
    ordering_fields = ['starts_at', 'kind', 'status', 'created_at', 'updated_at', 'id']

    def filter_list(self, queryset, params):
        if kind := choice_param(params, 'kind', TripBooking.Kind.values):
            queryset = queryset.filter(kind=kind)
        if status := choice_param(params, 'status', TripBooking.Status.values):
            queryset = queryset.filter(status=status)
        return queryset

    def get_queryset(self):
        return super().get_queryset().filter(Q(visibility=TripBooking.Visibility.TRIP) | Q(created_by=self.request.user))

    @idempotent('reisen.booking.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def save_new(self, serializer):
        serializer.save(created_by=self.request.user)

    @action(detail=False, methods=['get'])
    def duplicates(self, request):
        """Mögliche Dubletten vor dem Speichern (wie `trips/overlaps/` rein informativ, blockiert nichts): gleiche Reise,
        Art und erster Tag, nicht storniert; bei Flügen dieselbe Flugnummer, sonst derselbe Titel oder Anbieter
        (ohne Groß-/Kleinschreibung). Nur Buchungen, die die Person sehen darf; `?exclude=<id>` beim Bearbeiten."""
        params = request.query_params
        errors = {}
        trip_id = trip_id_param(params.get('trip'))
        if trip_id is None:
            errors['trip'] = 'Bitte die Reise angeben.'
        kind = params.get('kind')
        if kind not in TripBooking.Kind.values:
            errors['kind'] = f'Erlaubt: {", ".join(TripBooking.Kind.values)}.'
        start = safe_date(params.get('start_date'))
        if start is None:
            errors['start_date'] = 'Bitte ein Datum im Format JJJJ-MM-TT.'
        if errors:
            raise ValidationError(errors)
        candidates = (
            self.get_queryset().filter(trip_id=trip_id, kind=kind, start_date=start)
            .exclude(status=TripBooking.Status.CANCELLED)
        )
        if (exclude := trip_id_param(params.get('exclude'))) is not None:
            candidates = candidates.exclude(pk=exclude)
        flight_number = flight_no((params.get('flight_number') or '')[:12])
        title = (params.get('title') or '').strip()[:120]
        if kind == TripBooking.Kind.FLIGHT and flight_number:
            candidates = [b for b in candidates if flight_no(b.flight_number) == flight_number]  # „LH 0716“ = „LH716“
        elif title:
            candidates = candidates.filter(Q(title__iexact=title) | Q(provider__iexact=title))
        return Response(TripBookingSerializer(list(candidates)[:10], many=True, context={'request': request}).data)

    @action(detail=True, methods=['get'])
    def reference(self, request, pk=None):
        """Die ganze Buchungsnummer – nur für die Person, die sie eingetragen hat (Name + Nummer erlauben oft das
        Umbuchen). Alle anderen bekommen 404, als gäbe es keine."""
        booking = self.get_object()
        if booking.created_by_id != request.user.id or not booking.reference_ciphertext:
            raise NotFound()
        return Response({'reference': crypto.BOARDING.decrypt_text(booking.reference_ciphertext) or ''})


class TripBudgetCategoryViewSet(TripScopedViewSet):
    queryset = TripBudgetCategory.objects.all()
    serializer_class = TripBudgetCategorySerializer
    ordering_fields = ['category', 'planned_amount', 'created_at', 'updated_at', 'id']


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
        # Person, die die Reise gar nicht mehr sehen kann). Ihre eigenen Dokumente bleiben bei ihr, werden privat und
        # lösen sich von der Reise – wie beim Löschen der Reise; sonst sähen die anderen sie weiter und sie selbst den
        # aktuellen Reisetitel (Sicherheitsprüfung 27.12.2026). Ebenso ihre Ideen. Atomar mit dem Entfernen.
        with transaction.atomic():
            if instance.trip.owner_id != instance.user_id:  # Ersteller:innen sehen die Reise auch ohne Teilnahme
                TravelDocument.objects.filter(trip=instance.trip, owner=instance.user).update(
                    trip=None, booking=None, visibility=TravelDocument.Visibility.PRIVATE)
                TripIdea.objects.filter(trip=instance.trip, owner=instance.user).update(trip=None)
            TripTask.objects.filter(trip=instance.trip, assignee=instance.user).update(assignee=None)
            instance.delete()

    def get_queryset(self):
        # Person gleich mitladen (Anzeigename) – sonst je Zeile eine eigene Abfrage
        queryset = TripParticipant.objects.select_related('user').filter(member_q(self.request.user, 'trip__')).distinct()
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
        from .boarding_match import assigned_booking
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
        trip_ids = {b.trip_id for b in rows}
        passes = list(BoardingPass.objects.filter(owner=request.user, trip_id__in=trip_ids))
        # Zuordnung gegen alle sichtbaren Flüge der Reise (nicht nur diese Liste): passt eine Bordkarte zu mehreren
        # Flügen, hängt sie an keinem (reisen/boarding_match.py)
        everything = list(
            TripBooking.objects.filter(trip_id__in=trip_ids, kind=TripBooking.Kind.FLIGHT)
            .filter(Q(visibility=TripBooking.Visibility.TRIP) | Q(created_by=request.user))
        )
        matched = {bp.pk: assigned_booking(bp, [f for f in everything if f.trip_id == bp.trip_id]) for bp in passes}
        data = TripBookingSerializer(rows, many=True, context={'request': request}).data
        for row, booking in zip(data, rows):
            row['boarding_passes'] = [pk for pk, target in matched.items() if target == booking.pk]
        return Response(data)
