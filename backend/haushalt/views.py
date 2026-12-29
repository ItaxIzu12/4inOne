from datetime import date, timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Count, F, Prefetch, Q, Sum
from django.http import FileResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import SAFE_METHODS, BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.viewsets import ModelViewSet, ReadOnlyModelViewSet

from core.permissions import HouseholdScopedPermission
from haushalt import inventory, services, shopping, stammdaten
from haushalt.models import (
    FolderAttachment, FolderEntry, Section, ShoppingItem, ShoppingList, ShoppingTemplate, ShoppingTrip, Task,
    TaskCompletion,
)
from haushalt.serializers import (
    CompleteShoppingSerializer,
    ShoppingTemplateSerializer,
    ShoppingTripSerializer,
    FolderEntrySerializer,
    ItemMemorySerializer,
    ShoppingItemSerializer,
    ShoppingListSerializer,
    TaskHistorySerializer,
    TaskSerializer,
)
from haushalt.throttling import HaushaltWriteRateThrottle
from core.households import active_household
from core.idempotency import idempotent


def _require_membership(request):
    membership = services.membership_for(request.user)
    if membership is None:
        raise ValidationError('Dieses Konto ist noch keinem Haushalt zugeordnet.')
    return membership


class NoChildAccount(BasePermission):
    """Kind-Konten erreichen keine Endpunkte mit Finanzbezug (core/models.py
    HouseholdMembership, ARCHITEKTUR.md §3.2) — der Haushaltsordner enthält
    Vertragskosten und ist deshalb für sie gesperrt."""

    message = 'Kind-Konten haben keinen Zugriff auf den Haushaltsordner.'

    def has_permission(self, request, view) -> bool:
        return not services.is_child_account(services.membership_for(request.user))


class _WriteThrottleMixin:
    def get_throttles(self):
        if self.request.method in SAFE_METHODS:
            return []
        return [HaushaltWriteRateThrottle()]


# ---------------------------------------------------------------------------
# Einkaufsliste
# ---------------------------------------------------------------------------


class ShoppingOverviewView(APIView):
    """Alles, was die Einkaufsansicht braucht, in einer Antwort: Einträge
    (in Supermarkt-Reihenfolge), Schnellauswahl, Ladenbereiche und der
    Durchschnittspreis pro Artikel für den Schätz-Vorschlag beim Abschließen.

    Kein HouseholdScopedPermission nötig: keine ID vom Client, der Haushalt
    kommt ausschließlich aus request.user (wie finanzen OverviewView)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        membership = _require_membership(request)
        household = membership.household
        # ?liste=<id> wählt eine Liste des eigenen Haushalts, ohne Angabe die
        # Standardliste. Eine fremde ID ist 404 — nicht „leer“.
        shopping_list = services.shopping_list_for(household, request.query_params.get('liste'))
        if shopping_list is None:
            raise NotFound('Diese Einkaufsliste gibt es nicht.')
        items = services.sort_items(shopping_list.items.select_related('checked_by', 'added_by'))
        per_item, from_history = services.price_per_item(household)
        list_row = _lists_with_counts(household).get(pk=shopping_list.pk)
        return Response(
            {
                'list': ShoppingListSerializer(list_row).data,
                'members': services.list_members(household, shopping_list),
                'items': ShoppingItemSerializer(items, many=True).data,
                'suggestions': ItemMemorySerializer(services.suggestions(household, shopping_list), many=True).data,
                'sections': [{'key': choice.value, 'label': choice.label} for choice in Section],
                'price_per_item': str(per_item),
                'price_from_history': from_history,
                'can_book_expense': not services.is_child_account(membership),
                # Home Phase 05: Vorschläge aus der eigenen Einkaufshistorie (ohne KI), Geschäfte, Vorlagen
                **shopping.purchase_insights(
                    household, {item.name.strip().lower() for item in items if not item.is_checked}
                ),
                'stores': shopping.known_stores(household),
                'templates': [
                    {'id': t.id, 'name': t.name, 'item_count': t.item_count}
                    for t in ShoppingTemplate.objects.filter(household=household).annotate(item_count=Count('items'))
                ],
            }
        )


def _lists_with_counts(household):
    return (
        ShoppingList.objects.filter(household=household)
        .select_related('created_by')
        .annotate(item_count=Count('items'), checked_count=Count('items', filter=Q(items__is_checked=True)))
        .order_by('id')
    )


class ShoppingListViewSet(_WriteThrottleMixin, ModelViewSet):
    """Mehrere Einkaufslisten pro Haushalt (Wocheneinkauf, Drogerie …), jede
    mit Zahl der Einträge und der abgehakten. Die letzte Liste lässt sich
    nicht löschen — es gibt immer eine Standardliste."""

    serializer_class = ShoppingListSerializer
    permission_classes = [IsAuthenticated, HouseholdScopedPermission]
    household_field = 'household'
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        membership = services.membership_for(self.request.user)
        if membership is None:
            return ShoppingList.objects.none()
        # Beim ersten Aufruf gibt es die Standardliste noch nicht.
        services.active_shopping_list(membership.household)
        queryset = _lists_with_counts(membership.household)
        if self.action == 'list' and self.request.query_params.get('archiviert') != '1':
            # Archivierte Listen sind ausgeblendet; ?archiviert=1 zeigt nur sie.
            return queryset.filter(archived=False)
        if self.action == 'list':
            return queryset.filter(archived=True)
        return queryset

    @idempotent('haushalt.shopping_list.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        household = _require_membership(self.request).household
        # Die Standardliste (älteste) muss es vorher geben, sonst würde die
        # erste selbst angelegte Liste ungewollt zur Standardliste.
        services.active_shopping_list(household)
        if ShoppingList.objects.filter(household=household).count() >= services.MAX_SHOPPING_LISTS:
            raise ValidationError(f'Maximal {services.MAX_SHOPPING_LISTS} Einkaufslisten pro Haushalt.')
        serializer.save(household=household, created_by=self.request.user)

    def perform_update(self, serializer):
        instance = serializer.instance
        if serializer.validated_data.get('archived') and not instance.archived:
            active = ShoppingList.objects.filter(household=instance.household, archived=False).count()
            if active <= 1:
                raise ValidationError('Die letzte aktive Einkaufsliste kann nicht archiviert werden.')
        serializer.save(updated_at=timezone.now())

    def perform_destroy(self, instance):
        if ShoppingList.objects.filter(household=instance.household).count() <= 1:
            raise ValidationError('Die letzte Einkaufsliste kann nicht gelöscht werden.')
        instance.delete()

    @action(detail=True, methods=['post'], url_path='duplizieren')
    def duplicate(self, request, pk=None):
        """Kopie der Liste mit ihren offenen Einträgen (Home Phase 05)."""
        source = self.get_object()
        try:
            copy = shopping.duplicate_list(source, request.user, services.MAX_SHOPPING_LISTS)
        except shopping.ShoppingError as error:
            raise ValidationError(str(error)) from error
        return Response(ShoppingListSerializer(_lists_with_counts(source.household).get(pk=copy.pk)).data,
                        status=status.HTTP_201_CREATED)


class ShoppingItemViewSet(_WriteThrottleMixin, ModelViewSet):
    serializer_class = ShoppingItemSerializer
    permission_classes = [IsAuthenticated, HouseholdScopedPermission]
    household_field = 'shopping_list__household'
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        return ShoppingItem.objects.select_related('checked_by', 'added_by', 'shopping_list__household').filter(
            shopping_list__household=active_household(self.request.user)
        )

    def perform_create(self, serializer):
        household = _require_membership(self.request).household
        shopping_list = serializer.validated_data.pop('shopping_list', None) or services.active_shopping_list(
            household
        )
        client_id = serializer.validated_data.get('client_id')
        if client_id is not None:
            # Offline angelegt und erneut übertragen (Antwort ging verloren): denselben Eintrag zurückgeben.
            known = shopping_list.items.filter(client_id=client_id).first()
            if known is not None:
                serializer.instance = known
                return
        if shopping_list.items.filter(is_checked=False).count() >= services.MAX_OPEN_ITEMS:
            raise ValidationError(f'Maximal {services.MAX_OPEN_ITEMS} offene Einträge pro Liste.')
        name = serializer.validated_data['name']
        existing = shopping_list.items.filter(name__iexact=name, is_checked=False).first()
        if existing is not None:
            # Doppelter Eintrag (zwei Personen tragen gleichzeitig "Milch"
            # ein): statt einer zweiten Zeile nur die Menge übernehmen.
            quantity = serializer.validated_data.get('quantity')
            if quantity:
                existing.quantity = quantity
                existing.amount = serializer.validated_data.get('amount')
                existing.unit = serializer.validated_data.get('unit', '')
                existing.save(update_fields=['quantity', 'amount', 'unit'])
            serializer.instance = existing
            services.touch_list(shopping_list)
            return
        section = serializer.validated_data.get('section') or services.guess_section(household, name)
        try:
            with transaction.atomic():
                serializer.save(shopping_list=shopping_list, added_by=self.request.user, section=section)
        except IntegrityError:
            # Zwei gleichzeitige Übertragungen desselben Offline-Eintrags (z. B. „online“ zweimal kurz hintereinander):
            # beide sahen ihn noch nicht, die zweite scheitert am eindeutigen Index – sie bekommt den ersten Eintrag.
            known = shopping_list.items.filter(client_id=client_id).first() if client_id is not None else None
            if known is None:
                raise
            serializer.instance = known
            return
        services.remember_item(household, name, section)
        services.touch_list(shopping_list)

    def perform_update(self, serializer):
        checked = serializer.validated_data.pop('is_checked', None)
        item = serializer.save()
        if checked is not None and checked != item.is_checked:
            services.set_item_checked(item, checked, self.request.user)
        if 'section' in serializer.validated_data:
            services.update_memory_section(item.shopping_list.household, item.name, item.section)
        services.touch_list(item.shopping_list)

    def perform_destroy(self, instance):
        shopping_list = instance.shopping_list
        instance.delete()
        services.touch_list(shopping_list)

    @action(detail=False, methods=['post'], url_path='abschliessen')
    def complete(self, request):
        """Einkauf ausdrücklich abschließen (Home Phase 05, docs/home/HOME_SHOPPING_WORKFLOW.md): gekaufte Artikel
        bestätigen, Mengen korrigieren, Nicht-Gekauftes behalten, Datum/Geschäft/Betrag – transaktionssicher und mit
        `request_id` gegen doppelten Abschluss geschützt (Wiederholung → 200 mit demselben Einkauf)."""
        membership = _require_membership(request)
        serializer = CompleteShoppingSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        amount = data.get('amount')
        if amount is not None and services.is_child_account(membership):
            raise PermissionDenied('Kind-Konten können keine Ausgaben buchen.')
        household = membership.household
        lines = None
        if 'lines' in data:
            lines = []
            for line in data['lines']:
                quantity = None
                if line['bought'] and ({'amount', 'unit', 'quantity'} & line.keys()):
                    try:
                        quantity = shopping.normalize_quantity(
                            household, line.get('amount'), line.get('unit', ''), line.get('quantity', '')
                        )
                    except shopping.ShoppingError as error:
                        raise ValidationError({'lines': str(error)}) from error
                lines.append(shopping.Line(line['item_id'], line['bought'], quantity))
        try:
            trip, created = shopping.complete_purchase(
                household,
                request.user,
                data.get('shopping_list') or services.active_shopping_list(household),
                lines=lines,
                purchased_on=data.get('purchased_on'),
                store=data.get('store', ''),
                amount=amount,
                category=data.get('category'),
                request_id=data.get('request_id'),
            )
        except shopping.ShoppingError as error:
            raise ValidationError(str(error)) from error
        body = {
            'item_count': trip.item_count,
            'amount': str(trip.amount) if trip.amount is not None else None,
            'transaction_id': trip.transaction_id if trip.completed_by_id == request.user.pk else None,
            'replayed': not created,
            'trip': ShoppingTripSerializer(trip, context={'request': request}).data,
        }
        return Response(body, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class ShoppingTemplateViewSet(_WriteThrottleMixin, ModelViewSet):
    """Einkaufsvorlagen des Haushalts (Home Phase 05): anlegen (auch aus einer Liste), umbenennen, Artikel ersetzen,
    löschen und auf eine Liste anwenden."""

    serializer_class = ShoppingTemplateSerializer
    permission_classes = [IsAuthenticated, HouseholdScopedPermission]
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        return ShoppingTemplate.objects.filter(household=active_household(self.request.user)).prefetch_related('items')

    def perform_create(self, serializer):
        household = _require_membership(self.request).household
        if ShoppingTemplate.objects.filter(household=household).count() >= shopping.MAX_TEMPLATES:
            raise ValidationError(f'Maximal {shopping.MAX_TEMPLATES} Vorlagen pro Haushalt.')
        serializer.save(household=household, created_by=self.request.user)

    @action(detail=False, methods=['post'], url_path='aus-liste')
    def from_list(self, request):
        household = _require_membership(request).household
        shopping_list = services.shopping_list_for(household, request.data.get('shopping_list'))
        if shopping_list is None or not request.data.get('shopping_list'):
            raise NotFound('Diese Einkaufsliste gibt es nicht.')
        name = str(request.data.get('name') or '').strip()
        if not name or len(name) > 120:
            raise ValidationError({'name': 'Bitte einen Namen (höchstens 120 Zeichen) eingeben.'})
        try:
            template = shopping.template_from_list(shopping_list, name, request.user)
        except shopping.ShoppingError as error:
            raise ValidationError(str(error)) from error
        return Response(self.get_serializer(template).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], url_path='anwenden')
    def apply(self, request, pk=None):
        template = self.get_object()
        household = template.household
        shopping_list = services.shopping_list_for(household, request.data.get('shopping_list'))
        if shopping_list is None:
            raise NotFound('Diese Einkaufsliste gibt es nicht.')
        if shopping_list.archived:
            raise ValidationError('Die Liste ist archiviert.')
        try:
            added, skipped = shopping.apply_template(template, shopping_list, request.user, services.MAX_OPEN_ITEMS)
        except shopping.ShoppingError as error:
            raise ValidationError(str(error)) from error
        return Response({'added': added, 'skipped': skipped, 'list_id': shopping_list.pk})


class ShoppingTripViewSet(ReadOnlyModelViewSet):
    """Einkaufshistorie (Home Phase 05): abgeschlossene Einkäufe des Haushalts, neueste zuerst, höchstens 100;
    ?liste=<id> filtert. Nur lesen – eine Momentaufnahme ändert sich nicht."""

    serializer_class = ShoppingTripSerializer
    permission_classes = [IsAuthenticated, HouseholdScopedPermission]
    pagination_class = None

    def get_queryset(self):
        household = active_household(self.request.user)
        if household is None:
            return ShoppingTrip.objects.none()
        list_id = self.request.query_params.get('liste')
        try:
            list_id = int(list_id) if list_id else None
        except ValueError:
            raise ValidationError({'liste': 'Ungültige Liste.'}) from None
        queryset = shopping.history(household, list_id)
        return queryset if self.action != 'list' else queryset[:100]


# ---------------------------------------------------------------------------
# Aufgaben
# ---------------------------------------------------------------------------


class TaskViewSet(_WriteThrottleMixin, ModelViewSet):
    """Offene Aufgaben des Haushalts, nach Fälligkeit sortiert (undatierte
    zuletzt). Erledigte einmalige Aufgaben tauchen nicht mehr auf, bleiben
    aber für die Lastanzeige im Protokoll (TaskCompletion)."""

    serializer_class = TaskSerializer
    permission_classes = [IsAuthenticated, HouseholdScopedPermission]
    household_field = 'household'
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        since = timezone.now() - timedelta(days=services.STREAK_LOOKBACK_DAYS)
        queryset = (
            Task.objects.select_related('assigned_to', 'last_done_by', 'household', 'room_ref', 'category_ref')
            .prefetch_related(
                'rotation_members',
                # Für die Serie (TaskSerializer.streak) in einem Rutsch statt pro Aufgabe.
                Prefetch(
                    'completions',
                    queryset=TaskCompletion.objects.filter(done_at__gte=since, kind=TaskCompletion.Kind.DONE).only('task_id', 'done_at'),
                    to_attr='recent_completions',
                ),
                # Jüngster Verlaufseintrag (TaskSerializer.last_entry, „Rückgängig“)
                Prefetch(
                    'completions',
                    queryset=TaskCompletion.objects.order_by('-done_at', '-id')[:1],
                    to_attr='latest_entries',
                ),
            )
            .filter(household=active_household(self.request.user))
        )
        if self.action != 'list':
            # Einzelzugriff (ändern, löschen, wieder öffnen) gilt auch für
            # erledigte Aufgaben — die Haushaltsgrenze bleibt oben erhalten.
            return queryset
        # open (Standard): offen, nicht archiviert · done: erledigte einmalige · archived: archivierte · all: alles
        state = self.request.query_params.get('status', 'open')
        if state == 'done':
            return queryset.filter(is_done=True).order_by('-last_done_at', '-id')
        if state == 'archived':
            return queryset.filter(archived_at__isnull=False).order_by('-archived_at', '-id')
        if state == 'all':
            return queryset.order_by(F('due_date').asc(nulls_last=True), 'id')
        return queryset.filter(is_done=False, archived_at__isnull=True).order_by(F('due_date').asc(nulls_last=True), 'id')

    @idempotent('haushalt.task.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        household = _require_membership(self.request).household
        if Task.objects.filter(household=household, is_done=False, archived_at__isnull=True).count() >= services.MAX_OPEN_TASKS:
            raise ValidationError(f'Maximal {services.MAX_OPEN_TASKS} offene Aufgaben pro Haushalt.')
        serializer.save(household=household, created_by=self.request.user)

    @staticmethod
    def _expected_due(request):
        """Termin, den der Client gerade abhakt/überspringt (Idempotenz gegen Doppelklick und Wiederholung)."""
        expected = request.data.get('due_date') if hasattr(request.data, 'get') else None
        try:
            return date.fromisoformat(expected) if expected else None
        except (TypeError, ValueError):
            raise ValidationError({'due_date': 'Ungültiges Datum.'}) from None

    def _respond(self, task):
        # Frisch laden: Prefetches (Verlauf, Serie) gehören zum neuen Stand
        return Response(self.get_serializer(self.get_queryset().get(pk=task.pk)).data)

    def _run(self, call):
        try:
            return self._respond(call())
        except services.TaskStateError as error:
            if error.conflict:
                return Response({'detail': str(error)}, status=status.HTTP_409_CONFLICT)
            raise ValidationError(str(error)) from None

    @action(detail=True, methods=['post'], url_path='erledigt')
    def complete(self, request, pk=None):
        task = self.get_object()
        expected_due = self._expected_due(request)
        if task.is_done and expected_due is None:
            raise ValidationError('Diese Aufgabe ist bereits erledigt.')
        return self._run(lambda: services.complete_task(task, request.user, expected_due))

    @action(detail=True, methods=['post'], url_path='ueberspringen')
    def skip(self, request, pk=None):
        task = self.get_object()
        expected_due = self._expected_due(request)
        return self._run(lambda: services.skip_task(task, request.user, expected_due))

    @action(detail=True, methods=['post'], url_path='verschieben')
    def postpone(self, request, pk=None):
        task = self.get_object()
        raw = request.data.get('due_date') if hasattr(request.data, 'get') else None
        try:
            new_due = date.fromisoformat(raw)
        except (TypeError, ValueError):
            raise ValidationError({'due_date': 'Bitte ein Datum angeben.'}) from None
        return self._run(lambda: services.postpone_task(task, new_due))

    @action(detail=True, methods=['post'], url_path='rueckgaengig')
    def undo(self, request, pk=None):
        """Letztes Erledigen/Überspringen zurücknehmen. `completion_id` (optional) = der Eintrag, den der Client
        meint – ist inzwischen ein anderer der jüngste, gibt es 409 statt den falschen zurückzunehmen."""
        task = self.get_object()
        raw = request.data.get('completion_id') if hasattr(request.data, 'get') else None
        try:
            completion_id = int(raw) if raw is not None else None
        except (TypeError, ValueError):
            raise ValidationError({'completion_id': 'Ungültige Angabe.'}) from None
        return self._run(lambda: services.undo_completion(task, completion_id))

    @action(detail=True, methods=['post'], url_path='wieder-oeffnen')
    def reopen(self, request, pk=None):
        task = self.get_object()
        if not task.is_done:
            raise ValidationError('Diese Aufgabe ist noch offen.')
        return self._run(lambda: services.reopen_task(task))

    @action(detail=True, methods=['get'], url_path='verlauf')
    def history(self, request, pk=None):
        task = self.get_object()
        return Response(TaskHistorySerializer(services.history(task), many=True).data)


class HaushaltOverviewView(APIView):
    """„Heute“ im Haushalt und die Dashboard-Karte in einer Antwort:
    Zusammenfassung (Zählwerte), heute fällige und überfällige Aufgaben
    (höchstens 5), „Demnächst“ (Fristen der nächsten services.UPCOMING_DAYS
    Tage) und der offene Einkauf. Der Haushalt kommt nur aus request.user;
    ohne Haushalt ist alles leer, statt einen Fehler zu liefern. Kind-Konten
    sehen keine Geräte und Verträge (NoChildAccount)."""

    permission_classes = [IsAuthenticated]
    LIMIT = 5
    SHOPPING_PREVIEW = 4

    @staticmethod
    def _summary(**values) -> dict:
        keys = (
            'open_tasks', 'due_today', 'overdue_tasks', 'recurring_tasks', 'done_this_week',
            'open_shopping_items', 'active_lists', 'devices', 'devices_in_repair',
            'contracts', 'contracts_expiring', 'upcoming',
        )
        return {key: values.get(key, 0) for key in keys}

    def get(self, request):
        membership = services.membership_for(request.user)
        if membership is None:
            return Response(
                {
                    'summary': self._summary(),
                    'open_tasks': 0,
                    'overdue_tasks': 0,
                    'today': [],
                    'upcoming': [],
                    'deadlines': [],
                    'shopping': {'open_items': 0, 'preview': [], 'list_id': None},
                    'open_shopping_items': 0,
                    'devices': 0,
                    'device_list': [],
                    'contracts': 0,
                    'contracts_monthly': '0.00',
                    'contract_list': [],
                }
            )
        household = membership.household
        today = timezone.localdate()
        is_child = services.is_child_account(membership)
        open_tasks = Task.objects.filter(household=household, is_done=False, is_paused=False, archived_at__isnull=True)
        due = (
            open_tasks.filter(due_date__lte=today)
            .select_related('assigned_to', 'last_done_by', 'household', 'room_ref')
            .prefetch_related('rotation_members')
            .order_by('due_date', F('due_time').asc(nulls_last=True), 'id')[: self.LIMIT]
        )
        upcoming = (
            open_tasks.filter(Q(due_date__gt=today) | Q(due_date__isnull=True))
            .select_related('assigned_to', 'last_done_by', 'household', 'room_ref')
            .prefetch_related('rotation_members')
            .order_by(F('due_date').asc(nulls_last=True), F('due_time').asc(nulls_last=True), 'id')[: self.LIMIT]
        )

        open_items = ShoppingItem.objects.filter(
            shopping_list__household=household, shopping_list__archived=False, is_checked=False
        )
        default_list = services.active_shopping_list(household)
        shopping = {
            'open_items': open_items.count(),
            'preview': list(open_items.order_by('-created_at', '-id').values_list('name', flat=True)[: self.SHOPPING_PREVIEW]),
            'list_id': default_list.pk,
        }

        devices = []
        contracts = []
        deadlines = []
        contracts_monthly = Decimal('0')
        device_rows = []
        contract_rows = []
        if not is_child:
            entries = list(FolderEntry.objects.filter(household=household))
            contract_rows = [e for e in entries if e.kind == FolderEntry.Kind.CONTRACT]
            device_rows = [e for e in entries if e.kind == FolderEntry.Kind.DEVICE]
            running = [
                e for e in contract_rows
                if services.contract_status(e, today) not in (FolderEntry.Status.CANCELLED, FolderEntry.Status.ENDED)
            ]
            # Nur eigene Beträge zählen (services.can_see_cost) — fremde Vertragskosten bleiben privat.
            contracts_monthly = sum(
                (services.monthly_equivalent(e) or Decimal('0') for e in running if services.can_see_cost(e, request.user)),
                Decimal('0'),
            )
            # Verträge mit der nächsten Kündigungsfrist zuerst, ohne Frist zuletzt.
            # Veraltete Laufzeit (services.term_outdated) zuerst: sie braucht jetzt eine Angabe.
            running.sort(
                key=lambda e: (
                    not services.term_outdated(e, today),
                    services.cancellation_deadline(e) is None,
                    services.cancellation_deadline(e) or today,
                    e.name.lower(),
                )
            )
            contracts = [
                {
                    'id': entry.id,
                    'name': entry.name,
                    'provider': entry.provider,
                    'cost': str(entry.cost) if entry.cost is not None and services.can_see_cost(entry, request.user) else None,
                    'billing_cycle': entry.billing_cycle,
                    'cancellation_deadline': services.cancellation_deadline(entry),
                    'term_outdated': services.term_outdated(entry, today),
                    'effective_status': services.contract_status(entry, today),
                }
                for entry in running[: self.LIMIT]
            ]
            devices = [
                {
                    'id': entry.id,
                    'name': entry.name,
                    'provider': entry.provider,
                    'status': entry.status,
                    'maintenance_due_date': entry.maintenance_due_date,
                    'warranty_end_date': entry.warranty_end_date,
                }
                for entry in sorted(
                    (e for e in device_rows if e.status != FolderEntry.Status.RETIRED), key=lambda e: e.name.lower()
                )[: self.LIMIT]
            ]
            deadlines = [
                {**{k: v for k, v in row.items() if k != 'ref'}, 'date': row['date'].isoformat()}
                for row in services.upcoming_deadlines(household, today)
            ]

        week_start, week_end = services.calendar_week(today)
        summary = self._summary(
            open_tasks=open_tasks.count(),
            due_today=open_tasks.filter(due_date=today).count(),
            overdue_tasks=open_tasks.filter(due_date__lt=today).count(),
            recurring_tasks=Task.objects.filter(household=household)
            .filter(Q(recurrence_days__isnull=False) | Q(recurrence_months__isnull=False))
            .count(),
            done_this_week=TaskCompletion.objects.filter(
                household=household, done_at__date__gte=week_start, done_at__date__lte=week_end
            ).count(),
            open_shopping_items=shopping['open_items'],
            active_lists=ShoppingList.objects.filter(household=household, archived=False).count(),
            devices=sum(1 for e in device_rows if e.status != FolderEntry.Status.RETIRED),
            devices_in_repair=sum(1 for e in device_rows if e.status == FolderEntry.Status.REPAIR),
            contracts=sum(
                1
                for e in contract_rows
                if services.contract_status(e, today) not in (FolderEntry.Status.CANCELLED, FolderEntry.Status.ENDED)
            ),
            contracts_expiring=sum(
                1 for e in contract_rows if services.contract_status(e, today) == FolderEntry.Status.EXPIRING
            ),
            upcoming=len(deadlines),
        )
        return Response(
            {
                'summary': summary,
                'open_tasks': summary['open_tasks'],
                'overdue_tasks': summary['overdue_tasks'],
                'today': TaskSerializer(due, many=True, context={'request': request}).data,
                'upcoming': TaskSerializer(upcoming, many=True, context={'request': request}).data,
                'deadlines': deadlines[: self.LIMIT + 3],
                'shopping': shopping,
                'device_list': devices,
                'contracts': summary['contracts'],
                'contracts_monthly': f'{contracts_monthly:.2f}',
                'contract_list': contracts,
                'open_shopping_items': summary['open_shopping_items'],
                'devices': summary['devices'],
            }
        )


class TaskWeekView(APIView):
    """Kennzahlen für „Aufgaben im Überblick“: erledigt diese Woche (Mo–So) und
    in der Vorwoche, offene Aufgaben gesamt und die der anfragenden Person."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        household = _require_membership(request).household
        return Response(services.week_stats(household, request.user))


class RoutineStatsView(APIView):
    """Erledigungsrate der aktiven Routinen in den letzten vier Wochen."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        household = _require_membership(request).household
        return Response(services.routine_stats(household))


class HaushaltDashboardView(APIView):
    """`dashboard/` (Home Phase 09): die ganze Haushaltsübersicht in einer Antwort, Abschnitte einzeln mit `status`
    (ok · error · hidden). Regeln und Quellen: haushalt/dashboard.py, docs/home/HOME_DASHBOARD_DATA_SOURCES.md."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from haushalt import dashboard

        return Response(dashboard.build(request, TaskSerializer))


class TaskLoadView(APIView):
    """Lastanzeige: wer hat diesen Monat wie viel übernommen — zugleich die
    Mitgliederliste für die Zuweisung im Frontend."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        household = _require_membership(request).household
        return Response({'members': services.month_load(household)})


# ---------------------------------------------------------------------------
# Haushaltsordner
# ---------------------------------------------------------------------------


def _attachment_data(attachment: FolderAttachment, user, can_delete: bool) -> dict:
    return {
        'id': attachment.id, 'name': attachment.name, 'content_type': attachment.content_type, 'size': attachment.size,
        'can_delete': can_delete, 'doc_type': attachment.doc_type, 'coverage_id': attachment.coverage_id,
        'record_id': attachment.maintenance_record_id,
        'created_at': attachment.created_at.isoformat() if attachment.created_at else None,
    }


def _document_meta(entry: FolderEntry, data, partial: bool = False) -> dict:
    """Home Phase 07: Dokumentart und Zuordnung prüfen – Garantie und Wartungsnachweis nur desselben Gegenstands."""
    from .models import AssetCoverage, MaintenanceRecord

    out = {}
    if 'doc_type' in data or not partial:
        doc_type = str(data.get('doc_type') or FolderAttachment.DocType.OTHER)
        if doc_type not in FolderAttachment.DocType.values:
            raise ValidationError({'doc_type': 'Diese Dokumentart gibt es nicht.'})
        out['doc_type'] = doc_type
    for field, model, attr in (('coverage_id', AssetCoverage, 'coverage'), ('record_id', MaintenanceRecord, 'maintenance_record')):
        if field not in data:
            continue
        raw = data.get(field)
        if raw in (None, '', 'null'):
            out[attr] = None
            continue
        try:
            target = model.objects.filter(pk=int(raw), entry=entry).first()
        except (TypeError, ValueError):
            target = None
        if target is None:
            raise ValidationError({field: 'Gehört nicht zu diesem Gegenstand.'})
        out[attr] = target
    return out


class FolderEntryViewSet(_WriteThrottleMixin, ModelViewSet):
    serializer_class = FolderEntrySerializer
    permission_classes = [IsAuthenticated, NoChildAccount, HouseholdScopedPermission]
    household_field = 'household'
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_queryset(self):
        return (
            FolderEntry.objects.select_related('household', 'room_ref', 'category_ref')
            .prefetch_related('attachments', 'coverages', 'maintenance_plans')
            .filter(household=active_household(self.request.user), **self._archive_filter())
            .order_by('kind', 'name')
        )

    def _archive_filter(self) -> dict:
        """Home Phase 07: archivierte Gegenstände nur mit `?archiviert=1` in der Liste (einzeln immer erreichbar)."""
        if self.action != 'list':
            return {}
        return {'archived_at__isnull': self.request.query_params.get('archiviert') != '1'}

    @idempotent('haushalt.folder_entry.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        household = _require_membership(self.request).household
        if FolderEntry.objects.filter(household=household).count() >= services.MAX_FOLDER_ENTRIES:
            raise ValidationError(f'Maximal {services.MAX_FOLDER_ENTRIES} Einträge im Haushaltsordner.')
        extra = {}
        if (
            serializer.validated_data.get('kind') == FolderEntry.Kind.CONTRACT
            and 'reminder_lead_days' not in serializer.initial_data
        ):
            # Haushalt V2: Vorlauf neuer Verträge aus den Haushalt-Einstellungen
            extra['reminder_lead_days'] = stammdaten.settings_for(household).default_reminder_lead_days
        serializer.save(household=household, created_by=self.request.user, **extra)

    # ----- Fotos & PDF (31.10.2026) -----

    @action(detail=True, methods=['post'], url_path='anhaenge')
    def add_attachment(self, request, pk=None):
        """Foto oder PDF anhängen: wer den Eintrag sieht und bearbeiten darf (Mitglied, kein Kind-Konto)."""
        from core import files as file_rules

        entry = self.get_object()
        upload = request.FILES.get('file')
        try:
            content_type, name, content = file_rules.prepare_upload(upload, file_rules.NOTE_TYPES)
        except file_rules.UploadRejected as error:
            raise ValidationError({'file': str(error)})
        doc = _document_meta(entry, request.data)
        limit = inventory.MAX_DOCUMENTS if entry.kind == FolderEntry.Kind.DEVICE else services.MAX_FOLDER_ATTACHMENTS
        with transaction.atomic():
            # Sperre auf den Eintrag: gleichzeitige Uploads überschreiten die Grenzen nicht
            entry = FolderEntry.objects.select_for_update().get(pk=entry.pk)
            if entry.attachments.count() >= limit:
                raise ValidationError({'file': f'An einen Eintrag passen höchstens {limit} Dateien.'})
            used = FolderAttachment.objects.filter(entry__household_id=entry.household_id).aggregate(total=Sum('size'))['total'] or 0
            if used + content.size > services.FOLDER_FILES_QUOTA:
                raise ValidationError({'file': 'Der Speicherplatz des Haushalts (500 MB) reicht dafür nicht mehr.'})
            attachment = FolderAttachment(entry=entry, uploaded_by=request.user, name=name, content_type=content_type,
                                          size=content.size, **doc)
            attachment.file.save('upload', content, save=False)
            # Scheitert die Transaktion danach, fällt die Datei sofort wieder weg (sonst später die Waisensuche)
            stored = (attachment.file.storage, attachment.file.name)
            try:
                attachment.save()
            except Exception:
                inventory.remove_file(*stored)
                raise
            if doc.get('doc_type') == FolderAttachment.DocType.PHOTO and entry.cover_id is None and content_type.startswith('image/'):
                FolderEntry.objects.filter(pk=entry.pk).update(cover=attachment)
        return Response(_attachment_data(attachment, request.user, can_delete=True), status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['get', 'delete', 'patch'], url_path=r'anhaenge/(?P<attachment_id>[0-9]+)')
    def attachment(self, request, pk=None, attachment_id=None):
        """Inhalt ansehen (Mitglieder), Art/Name/Zuordnung ändern (Mitglieder) oder löschen (hochladende Person oder
        Haushalts-Admin). Der Inhalt kommt nie über eine öffentliche URL – nur über diesen Endpunkt mit Rechteprüfung."""
        entry = self.get_object()
        attachment = entry.attachments.filter(pk=attachment_id).first()
        if attachment is None:
            raise NotFound()
        if request.method == 'PATCH':
            changes = _document_meta(entry, request.data, partial=True)
            if 'name' in request.data:
                from core import files as file_rules

                clean = file_rules.clean_name(str(request.data['name']))
                if not clean:
                    raise ValidationError({'name': 'Bitte einen Namen angeben.'})
                changes['name'] = clean[:160]
            for field, value in changes.items():
                setattr(attachment, field, value)
            attachment.save(update_fields=list(changes) or None)
            admin = services.is_household_admin(entry.household_id, request.user)
            return Response(_attachment_data(attachment, request.user, can_delete=admin or attachment.uploaded_by_id == request.user.pk))
        if request.method == 'DELETE':
            if attachment.uploaded_by_id != request.user.pk and not services.is_household_admin(entry.household_id, request.user):
                raise PermissionDenied('Dieses Bild kann nur die Person löschen, die es hochgeladen hat, oder ein Admin.')
            attachment.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        inline = attachment.content_type in {'application/pdf', 'image/png', 'image/jpeg', 'image/webp'} and request.query_params.get('download') != '1'
        response = FileResponse(attachment.file.open('rb'), content_type=attachment.content_type, as_attachment=not inline, filename=attachment.name)
        response['X-Content-Type-Options'] = 'nosniff'
        response['Content-Security-Policy'] = "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"
        response['Cache-Control'] = 'no-store'
        return response

    @action(detail=True, methods=['post'], url_path='wartung-erledigt')
    def maintenance_done(self, request, pk=None):
        entry = self.get_object()
        if entry.kind != FolderEntry.Kind.DEVICE:
            raise ValidationError('Nur Geräte haben Wartungstermine.')
        return Response(self.get_serializer(services.complete_maintenance(entry, request.user)).data)
