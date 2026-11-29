"""Personal finance V1. Household finance endpoints remain a separate explicit scope."""
from datetime import date, timedelta
from decimal import Decimal
from django.db import IntegrityError, transaction
from django.db.models import Count, Q, Sum
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.pagination import PageNumberPagination
from .category_colors import UNCATEGORISED_COLOR, color_for_name
from .models import Category, FinanceAttachment, Transaction, MonthlyBudget, SavingsGoal, SavingsContribution
from .calculation import ZERO, budget_categories, goal_change_warning, money, month_figures, plan_alert
from .savings import SavingsPlanner, _next_month, contribution_date
from .services import month_bounds
from core.idempotency import idempotent
from .throttling import FinanceSummaryRateThrottle

# Grenzen gegen Tippfehler (eine Null zu viel, falsches Jahr) — wie im alten
# Haushalts-Finanzmodell (finanzen/serializers.py _MAX_AMOUNT). Frontend:
# private-finance-api.service.ts MAX_AMOUNT / bookingDateBounds.
MAX_AMOUNT = Decimal('999999.99')
BOOKING_YEARS_BACK = 10    # Aufbewahrungsfrist für Steuerunterlagen
BOOKING_YEARS_AHEAD = 1    # geplante Ausgaben, z. B. die Miete nächsten Monat
MAX_RANGE_DAYS = 366     # eigener Zeitraum in der Übersicht: höchstens ein Jahr
CONTRIBUTION_LIMIT = 100   # „Letzte Einzahlungen“ und Monatsverlauf brauchen nicht mehr

def booking_date_bounds(today=None):
    today = today or timezone.localdate()
    def shift(years):
        try:
            return today.replace(year=today.year + years)
        except ValueError:  # 29. Februar
            return today.replace(year=today.year + years, day=28)
    return shift(-BOOKING_YEARS_BACK), shift(BOOKING_YEARS_AHEAD)

MAX_ATTACHMENTS = 5


def attachment_dto(a):
    return {'id': a.id, 'name': a.name, 'content_type': a.content_type, 'size': a.size, 'created_at': a.created_at.isoformat()}


MAX_AMOUNT_MESSAGES = {'max_value': 'Der Betrag darf höchstens 999.999,99 € betragen.'}

class CurrencyMixin(serializers.Serializer):
    # EUR-only V1 deliberately prevents adding incompatible currencies together.
    currency = serializers.ChoiceField(choices=['EUR'], default='EUR')

MAX_CATEGORY_NAME = 40
# Auffang-Kategorie: Buchungen gelöschter Kategorien landen hier, daher nicht lösch- oder umbenennbar.
FALLBACK_CATEGORY = 'Sonstiges'

class PrivateCategorySerializer(serializers.ModelSerializer):
    # Monatslimit der Kategorie („Kategorie-Budgets“) — leer = kein Limit.
    monthly_goal = serializers.DecimalField(
        max_digits=10, decimal_places=2, min_value=Decimal('0'), max_value=MAX_AMOUNT,
        required=False, allow_null=True, error_messages=MAX_AMOUNT_MESSAGES,
    )
    class Meta:
        model = Category
        # color nur lesbar: sie wird beim Anlegen fest vergeben
        # (category_colors.py), damit sie nie von der Listenposition abhängt.
        fields = ['id', 'name', 'color', 'monthly_goal']
        read_only_fields = ['id', 'color']
        validators = []
    def validate_name(self, value):
        # Eigene Kategorien: Name getrimmt, kurz genug für Legende und Auswahl, pro Person
        # nur einmal (ohne Groß/Klein). Die Farbe bleibt beim Umbenennen gleich.
        name = ' '.join(value.split())
        if not name:
            raise ValidationError('Gib der Kategorie einen Namen.')
        if len(name) > MAX_CATEGORY_NAME:
            raise ValidationError(f'Der Name darf höchstens {MAX_CATEGORY_NAME} Zeichen lang sein.')
        if self.instance is not None and self.instance.name == FALLBACK_CATEGORY and name != FALLBACK_CATEGORY:
            raise ValidationError(f'„{FALLBACK_CATEGORY}“ sammelt alles ohne eigene Kategorie und behält seinen Namen.')
        mine = Category.objects.filter(owner=self.context['request'].user, name__iexact=name)
        if self.instance is not None:
            mine = mine.exclude(pk=self.instance.pk)
        if mine.exists():
            raise ValidationError('Diese Kategorie gibt es schon.')
        return name

class PrivateTransactionSerializer(CurrencyMixin, serializers.ModelSerializer):
    category = serializers.PrimaryKeyRelatedField(queryset=Category.objects.none(), required=False, allow_null=True)
    date = serializers.DateField(source='datum')
    note = serializers.CharField(source='description', max_length=255, allow_blank=True, required=False)
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal('.01'), max_value=MAX_AMOUNT, error_messages=MAX_AMOUNT_MESSAGES)
    # Erstattung (D23): nur eigene, nicht gelöschte Ausgaben; die Kategorie wird von dort übernommen.
    refund_of = serializers.PrimaryKeyRelatedField(queryset=Transaction.objects.none(), required=False, allow_null=True)
    attachment_count = serializers.SerializerMethodField()
    class Meta:
        model = Transaction
        fields = ['id', 'amount', 'type', 'category', 'date', 'note', 'currency', 'recurring', 'refund_of', 'source',
                  'rule', 'occurrence_date', 'attachment_count']
        read_only_fields = ['id', 'source', 'rule', 'occurrence_date']
        extra_kwargs = {'recurring': {'required': False}}
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        user = self.context['request'].user
        self.fields['category'].queryset = Category.objects.filter(owner=user)
        self.fields['refund_of'].queryset = Transaction.objects.filter(owner=user, type='EXPENSE')
    def get_attachment_count(self, obj):
        annotated = getattr(obj, 'attachment_total', None)
        return annotated if annotated is not None else obj.attachments.count()
    def validate(self, attrs):
        kind = attrs.get('type', getattr(self.instance, 'type', 'EXPENSE'))
        original = attrs['refund_of'] if 'refund_of' in attrs else getattr(self.instance, 'refund_of', None)
        if original is not None and kind != 'REFUND':
            raise ValidationError({'refund_of': 'Nur eine Erstattung kann sich auf eine Ausgabe beziehen.'})
        if 'category' not in attrs and self.instance is None and original is None:
            raise ValidationError({'category': 'Bitte eine Kategorie wählen.'})
        if original is not None:
            amount = attrs.get('amount', getattr(self.instance, 'amount', ZERO))
            others = original.refunds.exclude(pk=getattr(self.instance, 'pk', None)).aggregate(t=Sum('amount'))['t'] or ZERO
            if others + amount > original.amount:
                left = max(original.amount - others, ZERO)
                raise ValidationError({'amount': f'Erstattungen dürfen die Ausgabe nicht übersteigen (noch {format(left, ".2f").replace(".", ",")} € möglich).'})
            attrs['category'] = original.category  # FCS § 3.4: Erstattung zählt gegen die Kategorie ihrer Ausgabe
        return attrs
    def validate_date(self, value):
        earliest, latest = booking_date_bounds()
        if value < earliest:
            raise ValidationError(f'Das Datum darf höchstens {BOOKING_YEARS_BACK} Jahre zurückliegen.')
        if value > latest:
            raise ValidationError('Das Datum darf höchstens ein Jahr in der Zukunft liegen.')
        return value

class MonthlyBudgetSerializer(CurrencyMixin, serializers.ModelSerializer):
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=ZERO, max_value=MAX_AMOUNT, error_messages=MAX_AMOUNT_MESSAGES)
    class Meta:
        model = MonthlyBudget
        fields = ['id', 'month', 'end_month', 'open_ended', 'amount', 'currency']
        read_only_fields = ['id']
        validators = []
    def validate_month(self, value):
        return value.replace(day=1)
    def validate_end_month(self, value):
        return value.replace(day=1) if value else value
    def validate(self, attrs):
        month = attrs.get('month', getattr(self.instance, 'month', None))
        end_month = attrs['end_month'] if 'end_month' in attrs else getattr(self.instance, 'end_month', None)
        open_ended = attrs.get('open_ended', getattr(self.instance, 'open_ended', False))
        if open_ended:
            attrs['end_month'] = None  # „bis auf Weiteres“ hat kein Ende
            end_month = None
        if end_month is not None and end_month < month:
            raise ValidationError({'end_month': 'Das Ende darf nicht vor dem Startmonat liegen.'})
        qs = MonthlyBudget.objects.filter(owner=self.context['request'].user, month=month, currency='EUR')
        if self.instance: qs = qs.exclude(pk=self.instance.pk)
        if qs.exists(): raise ValidationError('In diesem Monat beginnt bereits ein Budget.')
        return attrs

class SavingsGoalSerializer(CurrencyMixin, serializers.ModelSerializer):
    rates = serializers.SerializerMethodField()

    def get_rates(self, obj):
        from .calculation import savings_rates

        r = savings_rates(obj)
        return {'missing': money(r['missing']), 'months_left': r['months_left'], 'percent': r['percent'], 'on_track': r['on_track'],
                'required_monthly': money(r['required_monthly']) if r['required_monthly'] is not None else None}

    target_amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal('.01'), max_value=MAX_AMOUNT, error_messages=MAX_AMOUNT_MESSAGES)
    current_amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=ZERO, max_value=MAX_AMOUNT, error_messages=MAX_AMOUNT_MESSAGES, default=ZERO)
    class Meta:
        model = SavingsGoal
        fields = ['id', 'title', 'target_amount', 'current_amount', 'target_date', 'status', 'currency',
                  'monthly_amount', 'plan_month', 'plan_end_month', 'plan_open_ended', 'rates']
        read_only_fields = ['id', 'rates']
        extra_kwargs = {'monthly_amount': {'min_value': Decimal('.01'), 'max_value': MAX_AMOUNT, 'error_messages': MAX_AMOUNT_MESSAGES, 'allow_null': True, 'required': False}}
    def validate_plan_month(self, value):
        return value.replace(day=1) if value else value
    def validate_plan_end_month(self, value):
        return value.replace(day=1) if value else value
    def validate(self, attrs):
        attrs = self._validate_plan(attrs)
        attrs = self._validate_cap(attrs)
        return attrs
    def _validate_plan(self, attrs):
        """Jedes Ziel hat einen Zeitraum (Standard: nur der laufende Monat); die Sparrate ist optional."""
        def current(field, default=None):
            return attrs[field] if field in attrs else getattr(self.instance, field, default)
        start = current('plan_month') or timezone.localdate().replace(day=1)
        end = current('plan_end_month')
        open_ended = current('plan_open_ended', False)
        if open_ended:
            end = None
        if end is not None and end < start:
            raise ValidationError({'plan_end_month': 'Das Ende darf nicht vor dem Startmonat liegen.'})
        rate, target = current('monthly_amount'), current('target_amount')
        if rate is not None and target is not None and rate > target:
            raise ValidationError({'monthly_amount': 'Die Sparrate darf nicht höher sein als das Sparziel.'})
        attrs.update(plan_month=start, plan_end_month=end, plan_open_ended=open_ended)
        return attrs
    def _validate_cap(self, attrs):
        # Gespartes darf das Ziel nicht überschreiten — außer das Ziel wird im selben Zug erhöht.
        target = attrs.get('target_amount', getattr(self.instance, 'target_amount', None))
        current = attrs.get('current_amount', getattr(self.instance, 'current_amount', ZERO))
        if target is not None and current > target:
            if 'target_amount' in attrs and 'current_amount' not in attrs:
                raise ValidationError({'target_amount': 'Das Sparziel darf nicht unter dem bereits gesparten Betrag liegen.'})
            raise ValidationError({'current_amount': 'Der gesparte Betrag darf das Sparziel nicht überschreiten. Erhöhe zuerst das Sparziel.'})
        return attrs

class PrivateMixin:
    permission_classes = [IsAuthenticated]
    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store'
        return response

class PrivateViewSet(PrivateMixin, viewsets.ModelViewSet):
    pagination_class = None
    def get_queryset(self):
        return self.queryset.filter(owner=self.request.user)
    def perform_create(self, serializer):
        try:
            with transaction.atomic(): serializer.save(owner=self.request.user)
        except IntegrityError:
            raise ValidationError('Dieser Eintrag besteht bereits oder ist ungültig.')
    def perform_update(self, serializer):
        try:
            with transaction.atomic(): serializer.save()
        except IntegrityError:
            raise ValidationError('Dieser Eintrag besteht bereits oder ist ungültig.')

IMPORT_MAX_ROWS = 1000


class ImportRowSerializer(serializers.Serializer):
    """Eine Zeile aus einem Kontoauszug (CSV), schon im Browser gelesen. Es gelten dieselben Grenzen wie beim
    Buchen von Hand; die Kategorie kommt als Name und wird nur unter den EIGENEN Kategorien gesucht."""

    date = serializers.DateField()
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal('.01'), max_value=MAX_AMOUNT, error_messages=MAX_AMOUNT_MESSAGES)
    type = serializers.ChoiceField(choices=['INCOME', 'EXPENSE'])
    note = serializers.CharField(max_length=255, allow_blank=True, required=False, default='')
    category = serializers.CharField(max_length=MAX_CATEGORY_NAME, allow_blank=True, required=False, default='')

    def validate_date(self, value):
        return PrivateTransactionSerializer.validate_date(self, value)


class TransactionImportSerializer(serializers.Serializer):
    rows = serializers.ListField(child=serializers.DictField(), allow_empty=False, max_length=IMPORT_MAX_ROWS,
                                 error_messages={'max_length': f'Höchstens {IMPORT_MAX_ROWS} Transaktionen auf einmal.'})
    dry_run = serializers.BooleanField(default=False)


class TransactionPagination(PageNumberPagination):
    """Seiten nur auf Wunsch (`page` oder `page_size`): ohne Parameter bleibt die Liste vollständig wie bisher, damit
    bestehende Ansichten weiter funktionieren."""
    page_size = 50
    page_size_query_param = 'page_size'
    max_page_size = 200

    def paginate_queryset(self, queryset, request, view=None):
        if 'page' not in request.query_params and 'page_size' not in request.query_params:
            return None
        return super().paginate_queryset(queryset, request, view)


TRANSACTION_ORDERING = {
    'date': ('datum', 'id'), '-date': ('-datum', '-id'),
    'amount': ('amount', 'id'), '-amount': ('-amount', '-id'),
    'title': ('description', 'id'), '-title': ('-description', '-id'),
}
EXPORT_LIMIT = 20000


def filter_transactions(queryset, params):
    """Suche, Filter und Sortierung der Transaktionsliste (gleich für Liste und CSV-Export). Unbekannte Werte werden
    abgelehnt statt still ignoriert."""
    kind = params.get('type')
    if kind:
        if kind not in Transaction.Type.values:
            raise ValidationError({'type': 'Unbekannte Art.'})
        queryset = queryset.filter(type=kind)
    status = params.get('status')
    if status:
        today = timezone.localdate()
        if status == 'booked':
            queryset = queryset.filter(datum__lte=today)
        elif status == 'planned':
            queryset = queryset.filter(datum__gt=today)
        else:
            raise ValidationError({'status': 'Erlaubt sind booked oder planned.'})
    category = params.get('category')
    if category:
        if not category.isdigit():
            raise ValidationError({'category': 'Ungültige Kategorie.'})
        queryset = queryset.filter(category_id=int(category))
    for name, lookup in (('from', 'datum__gte'), ('to', 'datum__lte')):
        raw = params.get(name)
        if raw:
            try:
                value = parse_date(raw)
            except ValueError:
                value = None
            if value is None:
                raise ValidationError({name: 'Bitte ein Datum im Format JJJJ-MM-TT angeben.'})
            queryset = queryset.filter(**{lookup: value})
    query = (params.get('q') or '').strip()
    if query:
        queryset = queryset.filter(Q(description__icontains=query[:100]) | Q(category__name__icontains=query[:100]))
    ordering = params.get('ordering', '-date')
    if ordering not in TRANSACTION_ORDERING:
        raise ValidationError({'ordering': 'Unbekannte Sortierung.'})
    return queryset.order_by(*TRANSACTION_ORDERING[ordering])


class PrivateTransactionViewSet(PrivateViewSet):
    queryset = Transaction.objects.order_by('-datum', '-id')
    serializer_class = PrivateTransactionSerializer
    pagination_class = TransactionPagination

    def get_queryset(self):
        queryset = super().get_queryset().select_related('category').annotate(attachment_total=Count('attachments'))
        if self.action == 'list':
            queryset = filter_transactions(queryset, self.request.query_params)
        return queryset

    @action(detail=False, methods=['get'], url_path='export')
    def export(self, request):
        """CSV-Export der eigenen Transaktionen mit denselben Filtern wie die Liste. Semikolon und UTF-8 mit BOM für
        Excel; jede Textzelle, die mit = + - @ Tab oder CR beginnt, bekommt ein führendes ' (Schutz vor Formel-
        Injektion, reports._text_cell)."""
        import csv
        import io
        from django.http import HttpResponse
        from .reports import _text_cell

        rows = filter_transactions(Transaction.objects.filter(owner=request.user, currency='EUR').select_related('category'), request.query_params)
        buffer = io.StringIO()
        writer = csv.writer(buffer, delimiter=';')
        writer.writerow(['Datum', 'Art', 'Kategorie', 'Text', 'Betrag (EUR)', 'Status', 'Herkunft'])
        today = timezone.localdate()
        for row in rows[:EXPORT_LIMIT]:
            writer.writerow([
                row.datum.isoformat(), row.get_type_display(), _text_cell(row.category.name) if row.category else '',
                _text_cell(row.description), format(row.amount, '.2f').replace('.', ','),
                'Geplant' if row.datum > today else 'Gebucht', row.get_source_display(),
            ])
        response = HttpResponse(('\ufeff' + buffer.getvalue()).encode('utf-8'), content_type='text/csv; charset=utf-8')
        response['Content-Disposition'] = f'attachment; filename="lumiknot-transaktionen-{today.isoformat()}.csv"'
        response['Cache-Control'] = 'no-store'
        return response

    @action(detail=True, methods=['get', 'post'], url_path='belege')
    def attachments(self, request, pk=None):
        """Belege einer eigenen Transaktion auflisten oder hochladen (Foto/PDF, D26)."""
        from core import files as file_rules

        tx = self.get_object()
        if request.method == 'GET':
            return Response([attachment_dto(a) for a in tx.attachments.all()])
        try:
            content_type, name, content = file_rules.prepare_upload(request.FILES.get('file'), file_rules.NOTE_TYPES)
        except file_rules.UploadRejected as error:
            raise ValidationError({'file': str(error)})
        with transaction.atomic():
            tx = Transaction.objects.select_for_update().get(pk=tx.pk)
            if tx.attachments.count() >= MAX_ATTACHMENTS:
                raise ValidationError({'file': f'An eine Transaktion passen höchstens {MAX_ATTACHMENTS} Belege.'})
            used = FinanceAttachment.objects.filter(owner=request.user).aggregate(total=Sum('size'))['total'] or 0
            if used + content.size > file_rules.QUOTA:
                raise ValidationError({'file': 'Dein Speicherplatz für Belege (500 MB) reicht dafür nicht mehr.'})
            attachment = FinanceAttachment(owner=request.user, transaction=tx, name=name, content_type=content_type, size=content.size)
            attachment.file.save('upload', content, save=False)
            attachment.save()
        return Response(attachment_dto(attachment), status=201)

    @action(detail=True, methods=['get', 'delete'], url_path=r'belege/(?P<attachment_id>[0-9]+)')
    def attachment(self, request, pk=None, attachment_id=None):
        """Beleg ansehen/herunterladen oder löschen — nur die Eigentümerin der Transaktion."""
        from django.http import FileResponse
        from rest_framework.exceptions import NotFound

        tx = self.get_object()
        attachment = tx.attachments.filter(pk=attachment_id).first()
        if attachment is None:
            raise NotFound()
        if request.method == 'DELETE':
            attachment.delete()
            return Response(status=204)
        inline = request.query_params.get('download') != '1'
        response = FileResponse(attachment.file.open('rb'), content_type=attachment.content_type, as_attachment=not inline, filename=attachment.name)
        response['X-Content-Type-Options'] = 'nosniff'
        response['Content-Security-Policy'] = "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"
        response['Cache-Control'] = 'no-store'
        return response

    # Doppelt gesendet (Retry, erneutes Absenden nach Verbindungsfehler) = eine Transaktion, nicht zwei.
    @idempotent('finanzen.transaction.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    @action(detail=False, methods=['post'], url_path='import')
    @idempotent('finanzen.transaction.import')
    def import_rows(self, request):
        """Kontoauszug übernehmen. Jede Zeile wird wie eine Buchung von Hand geprüft. Dubletten (gleiches Datum,
        gleicher Betrag, gleiche Art und gleicher Text — schon vorhanden oder doppelt in der Datei) werden
        übersprungen, fehlerhafte Zeilen gemeldet. Unbekannte oder leere Kategorien landen in „Sonstiges“; neue
        Kategorien entstehen aus einer Datei nie. Mit dry_run wird nur geprüft (Vorschau), sonst alles Gültige
        in einem Schritt gespeichert."""
        payload = TransactionImportSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        user = request.user
        categories = {c.name.casefold(): c for c in Category.objects.filter(owner=user)}
        seen = set()
        results, valid = [], []
        for index, raw in enumerate(payload.validated_data['rows'], start=1):
            row = ImportRowSerializer(data=raw)
            if not row.is_valid():
                field, messages = next(iter(row.errors.items()))
                label = {'date': 'Datum', 'amount': 'Betrag', 'type': 'Art', 'note': 'Text', 'category': 'Kategorie'}.get(field, field)
                results.append({'row': index, 'status': 'invalid', 'message': f'{label}: {messages[0]}'})
                continue
            data = row.validated_data
            note = data['note'].strip()
            key = (data['date'], data['amount'], data['type'], note.casefold())
            if key in seen or Transaction.objects.filter(owner=user, datum=data['date'], amount=data['amount'], type=data['type'], description__iexact=note).exists():
                results.append({'row': index, 'status': 'duplicate', 'message': 'Schon vorhanden'})
                continue
            seen.add(key)
            category = categories.get(data['category'].strip().casefold()) if data['category'] else None
            results.append({'row': index, 'status': 'new', 'message': '', 'category': category.name if category else FALLBACK_CATEGORY})
            valid.append((data, note, category))
        summary = {
            'new': len(valid),
            'duplicates': sum(1 for r in results if r['status'] == 'duplicate'),
            'invalid': sum(1 for r in results if r['status'] == 'invalid'),
            'rows': results,
        }
        if payload.validated_data['dry_run'] or not valid:
            return Response({**summary, 'created': 0})
        with transaction.atomic():
            fallback = None
            if any(category is None for _, _, category in valid):
                fallback, _ = Category.objects.get_or_create(owner=user, name=FALLBACK_CATEGORY, defaults={'color': color_for_name(FALLBACK_CATEGORY)})
            Transaction.objects.bulk_create([
                Transaction(owner=user, created_by=user, datum=data['date'], amount=data['amount'], type=data['type'],
                            description=note, category=category or fallback, currency='EUR', source=Transaction.Source.IMPORT)
                for data, note, category in valid
            ])
        return Response({**summary, 'created': len(valid)}, status=201)

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user, created_by=self.request.user)
    def perform_update(self, serializer):
        serializer.save(updated_by=self.request.user)
    def perform_destroy(self, instance):
        instance.soft_delete()

    # Ü1: „Rückgängig“ nach dem Löschen – die weich gelöschte Buchung kommt mit derselben ID zurück (nichts wird neu
    # angelegt). Nur eigene Buchungen und nur kurz nach dem Löschen; danach bleibt sie gelöscht (Aufbewahrung wie bisher).
    RESTORE_WINDOW = timedelta(minutes=10)

    @action(detail=True, methods=['post'], url_path='wiederherstellen')
    def restore(self, request, pk=None):
        try:
            pk_value = int(pk)
        except (TypeError, ValueError):
            return Response({'detail': 'Nicht gefunden.'}, status=404)
        row = Transaction.all_objects.filter(
            owner=request.user, pk=pk_value, deleted_at__isnull=False,
            deleted_at__gte=timezone.now() - self.RESTORE_WINDOW,
        ).first()
        if row is None:
            return Response({'detail': 'Diese Transaktion lässt sich nicht mehr wiederherstellen.'}, status=404)
        row.deleted_at = None
        try:
            with transaction.atomic():
                row.save(update_fields=['deleted_at'])
        except IntegrityError:
            return Response({'detail': 'Diese Zahlung wurde inzwischen erneut bestätigt.'}, status=409)
        return Response(self.get_serializer(row).data)

class PrivateCategoryViewSet(PrivateViewSet):
    queryset = Category.objects.order_by('name')
    serializer_class = PrivateCategorySerializer
    # PATCH für Name und Monatslimit; DELETE verschiebt Buchungen nach „Sonstiges“.
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']
    def perform_create(self, serializer):
        try:
            with transaction.atomic():
                name = serializer.validated_data['name']
                serializer.save(owner=self.request.user, color=color_for_name(name))
        except IntegrityError:
            raise ValidationError('Diese Kategorie gibt es schon.')

    @action(detail=True, methods=['get'], url_path='impact')
    def impact(self, request, pk=None):
        """Wie viele Buchungen hängen an der Kategorie? Nur zur Anzeige vor dem Löschen."""
        category = self.get_object()
        return Response({'transactions': category.transactions.count(), 'fallback': FALLBACK_CATEGORY})

    def perform_destroy(self, instance):
        if instance.name == FALLBACK_CATEGORY:
            raise ValidationError(f'„{FALLBACK_CATEGORY}“ sammelt alles ohne eigene Kategorie und kann nicht gelöscht werden.')
        with transaction.atomic():
            # Keine Buchung geht verloren: alles wandert in die Auffang-Kategorie (bei Bedarf neu angelegt).
            if instance.transactions.exists():
                fallback, _ = Category.objects.get_or_create(
                    owner=self.request.user, name=FALLBACK_CATEGORY,
                    defaults={'color': color_for_name(FALLBACK_CATEGORY)},
                )
                instance.transactions.update(category=fallback)
            instance.delete()

class MonthlyBudgetViewSet(PrivateViewSet):
    queryset = MonthlyBudget.objects.all()
    serializer_class = MonthlyBudgetSerializer

    @action(detail=True, methods=['get'], url_path='impact')
    def impact(self, request, pk=None):
        """Was hängt an diesem Budget? Zählt Buchungen und Sparziele in den Monaten, die OHNE dieses Budget gar kein
        Budget mehr hätten (Monate, in denen ein anderes Budget gilt, zählen nicht). Nur zur Anzeige vor dem Löschen."""
        budget = self.get_object()
        others = MonthlyBudget.objects.filter(owner=request.user, currency=budget.currency).exclude(pk=budget.pk)
        months, cursor = [], budget.month
        for _ in range(120):  # bei „bis auf Weiteres“ zehn Jahre voraus
            if not budget.covers(cursor):
                break
            if MonthlyBudget.for_month(request.user, cursor, budget.currency) == budget and not any(o.covers(cursor) for o in others):
                months.append(cursor)
            cursor = _next_month(cursor)
        transactions = goals = 0
        if months:
            first, last = months[0], months[-1]
            wanted = {(m.year, m.month) for m in months}
            dates = Transaction.objects.filter(owner=request.user, currency='EUR', datum__gte=first, datum__lt=_next_month(last)).values_list('datum', flat=True)
            transactions = sum(1 for d in dates if (d.year, d.month) in wanted)
            for goal in SavingsGoal.objects.filter(owner=request.user, currency='EUR').exclude(status__in=('PAUSED', 'ARCHIVED')):
                if (goal.current_amount > ZERO or goal.monthly_amount is not None) and any(goal.covers(m) for m in months):
                    goals += 1
        return Response({'transactions': transactions, 'goals': goals})

class SavingsGoalViewSet(PrivateViewSet):
    queryset = SavingsGoal.objects.all()
    serializer_class = SavingsGoalSerializer

    @idempotent('finanzen.goal.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def get_queryset(self):
        queryset = super().get_queryset()
        month = self.request.query_params.get('month')
        if self.action == 'list':
            # Archivierte Ziele nur auf Wunsch (?archiv=1) — sonst stünden abgelegte Ziele in jeder Monatsliste.
            queryset = queryset.filter(status='ARCHIVED') if self.request.query_params.get('archiv') == '1' else queryset.exclude(status='ARCHIVED')
        if self.action == 'list' and month:
            # Nur die Ziele, die in diesem Monat gelten. Einzelzugriffe (ändern, löschen) bleiben ungefiltert.
            try:
                start = date.fromisoformat(month + '-01')
            except ValueError:
                raise ValidationError({'month': 'Bitte einen Monat im Format JJJJ-MM angeben.'})
            return SavingsGoal.covering(queryset, start)
        return queryset

    @staticmethod
    def _record(goal, change, kind):
        # Jede Änderung des gesparten Betrags ist eine Buchung (D25) und zählt in dem Monat, in dem sie passiert.
        if change:
            SavingsContribution.objects.create(owner=goal.owner, goal=goal, amount=change, kind=kind,
                                               date=contribution_date(goal, timezone.localdate()))
    def perform_create(self, serializer):
        with transaction.atomic():
            super().perform_create(serializer)
            self._record(serializer.instance, serializer.instance.current_amount, SavingsContribution.Kind.OPENING)
    def perform_update(self, serializer):
        before = serializer.instance.current_amount
        with transaction.atomic():
            super().perform_update(serializer)
            self._record(serializer.instance, serializer.instance.current_amount - before, SavingsContribution.Kind.CORRECTION)

    @action(detail=True, methods=['post'], url_path='buchen')
    @idempotent('finanzen.goal.booking')
    def book(self, request, pk=None):
        """Beiträge und Entnahmen mit positivem Betrag, Korrektur als Differenz oder neuer Sparstand."""
        goal = self.get_object()
        kind = request.data.get('kind')
        if kind not in ('CONTRIBUTION', 'WITHDRAWAL', 'CORRECTION'):
            raise ValidationError({'kind': 'Erlaubt sind Sparbeitrag, Entnahme oder Korrektur.'})
        as_balance = 'new_balance' in request.data
        if as_balance and (kind != 'CORRECTION' or 'amount' in request.data):
            raise ValidationError({'amount': 'Ein neuer Sparstand ist nur als Korrektur möglich.'})
        field = 'new_balance' if as_balance else 'amount'
        try:
            amount = Decimal(str(request.data.get(field, '')).replace(',', '.'))
        except Exception:
            raise ValidationError({'amount': 'Bitte einen gültigen Betrag angeben.'})
        if not amount.is_finite() or abs(amount) > MAX_AMOUNT or amount != amount.quantize(Decimal('0.01')):
            raise ValidationError({'amount': 'Bitte einen gültigen Betrag mit höchstens zwei Nachkommastellen angeben.'})
        if as_balance and amount < 0:
            raise ValidationError({'amount': 'Der Sparstand darf nicht negativ sein.'})
        if not as_balance and (amount == 0 or (kind != 'CORRECTION' and amount < 0)):
            raise ValidationError({'amount': 'Bitte einen Betrag zwischen 0,01 € und 999.999,99 € angeben.'})
        try:
            day = parse_date(request.data.get('date') or '') or timezone.localdate()
        except ValueError:
            raise ValidationError({'date': 'Bitte ein gültiges Datum angeben.'})
        if day > timezone.localdate():
            raise ValidationError({'date': 'Erfasse Sparbeiträge erst, wenn sie passiert sind.'})
        note = str(request.data.get('note') or '').strip()[:160]
        with transaction.atomic():
            goal = SavingsGoal.objects.select_for_update().get(pk=goal.pk)
            if goal.status == 'ARCHIVED':
                raise ValidationError({'detail': 'Das Sparziel ist archiviert. Hole es zuerst aus dem Archiv.'})
            if as_balance:
                balance = amount
                change = balance - goal.current_amount
                if change == 0:
                    raise ValidationError({'amount': 'Der Sparstand ist unverändert.'})
            else:
                change = -amount if kind == 'WITHDRAWAL' else amount
                balance = goal.current_amount + change
            if balance < 0:
                raise ValidationError({'amount': f'Es sind nur {format(goal.current_amount, ".2f").replace(".", ",")} € gespart.'})
            if balance > goal.target_amount:
                raise ValidationError({'amount': 'Damit wäre mehr gespart als das Ziel. Erhöhe zuerst den Zielbetrag.'})
            SavingsContribution.objects.create(owner=goal.owner, goal=goal, amount=change, kind=kind, note=note,
                                               date=contribution_date(goal, day))
            goal.current_amount = balance
            if balance >= goal.target_amount and goal.status == 'ACTIVE':
                goal.status = 'COMPLETED'
            elif balance < goal.target_amount and goal.status == 'COMPLETED':
                goal.status = 'ACTIVE'
            goal.save(update_fields=['current_amount', 'status'])
        return Response(self.get_serializer(goal).data, status=201)

    @action(detail=True, methods=['get'], url_path='buchungen')
    def bookings(self, request, pk=None):
        """Verlauf eines Sparziels: alle Buchungen mit Art, neueste zuerst, und der Stand danach."""
        goal = self.get_object()
        rows = list(goal.contributions.order_by('date', 'id'))
        running, out = ZERO, []
        for c in rows:
            running += c.amount
            out.append({'id': c.id, 'date': c.date.isoformat(), 'amount': money(c.amount), 'kind': c.kind, 'note': c.note,
                        'balance': money(running)})
        return Response(list(reversed(out)))

    @action(detail=False, methods=['get'], url_path='einzahlungen')
    def contributions(self, request):
        """Die letzten Einzahlungen (und Entnahmen) in die eigenen Sparziele,
        neueste zuerst — für „Letzte Einzahlungen“ und den Monatsverlauf.

        Mit ?von=JJJJ-MM-TT&bis=JJJJ-MM-TT alle Einzahlungen in diesem Zeitraum (beide Tage eingeschlossen,
        höchstens ein Jahr) — für die Zeitraumansichten der Übersicht (Heute, Woche, eigener Zeitraum)."""
        rows = SavingsContribution.objects.filter(owner=request.user).select_related('goal').order_by('-date', '-id')
        start, end = request.query_params.get('von'), request.query_params.get('bis')
        if start or end:
            start_date, end_date = parse_date(start or ''), parse_date(end or '')
            if not start_date or not end_date:
                raise ValidationError({'von': 'Bitte gib Beginn und Ende als Datum an (JJJJ-MM-TT).'})
            if end_date < start_date:
                raise ValidationError({'bis': 'Das Ende darf nicht vor dem Beginn liegen.'})
            if (end_date - start_date).days > MAX_RANGE_DAYS:
                raise ValidationError({'bis': 'Der Zeitraum darf höchstens ein Jahr umfassen.'})
            rows = rows.filter(date__gte=start_date, date__lte=end_date)
        else:
            rows = rows[:CONTRIBUTION_LIMIT]
        return Response([
            {'id': c.id, 'goal': c.goal_id, 'goal_title': c.goal.title, 'amount': money(c.amount), 'date': c.date.isoformat(), 'kind': c.kind}
            for c in rows
        ])

    @action(detail=False, methods=['post'], url_path='preview', throttle_classes=[FinanceSummaryRateThrottle])
    def preview_new(self, request):
        return self._preview(request, None)
    @action(detail=True, methods=['post'], url_path='preview', throttle_classes=[FinanceSummaryRateThrottle])
    def preview_existing(self, request, pk=None):
        return self._preview(request, self.get_object())
    def _preview(self, request, instance):
        """Zeigt vor dem Speichern, ob die Änderung das Budget sprengt. Speichert nichts."""
        serializer = self.get_serializer(instance, data=request.data, partial=instance is not None)
        serializer.is_valid(raise_exception=True)
        apply = (lambda: self.perform_update(serializer)) if instance is not None else (lambda: self.perform_create(serializer))
        return Response(goal_change_warning(request.user, apply))

DEFAULT_CATEGORIES = ['Wohnen', 'Lebensmittel', 'Mobilität', 'Freizeit', 'Gesundheit', 'Reisen', FALLBACK_CATEGORY]
class SetupCategoriesView(PrivateMixin, APIView):
    def post(self, request):
        # Explicit idempotent write, never create rows as a side effect of GET.
        with transaction.atomic():
            for name in DEFAULT_CATEGORIES:
                if not Category.objects.filter(owner=request.user, name=name).exists():
                    Category.objects.create(owner=request.user, name=name, color=color_for_name(name))
        return Response(PrivateCategorySerializer(Category.objects.filter(owner=request.user).order_by('name'), many=True).data)

class PrivateYearSummaryView(PrivateMixin, APIView):
    throttle_classes = [FinanceSummaryRateThrottle]
    """Das Budgetjahr auf einen Blick: je Monat Budget und — bis zum laufenden Monat — dieselben Kennzahlen wie
    summary/ (month_figures), damit „im Budget geblieben“ hier nie etwas anderes sagt als im Monat selbst.
    Künftige Monate tragen nur das geplante Budget. Nur lesend, nur eigene Daten."""

    def get(self, request):
        raw = request.query_params.get('year', str(timezone.localdate().year))
        if not (raw.isdigit() and len(raw) == 4 and 2000 <= int(raw) <= 2100):
            raise ValidationError({'year': 'Bitte ein Jahr zwischen 2000 und 2100 angeben.'})
        year = int(raw)
        current = timezone.localdate().replace(day=1)
        planner = SavingsPlanner(request.user)  # Ziele und Einzahlungen einmal laden statt zwölfmal
        months = []
        for number in range(1, 13):
            start, end = month_bounds(date(year, number, 1))
            row = {'month': start.strftime('%Y-%m'), 'budget': None, 'expenses': None, 'saved': None,
                   'available': None, 'has_data': False, 'state': 'future' if start > current else 'past'}
            if start == current:
                row['state'] = 'current'
            if start > current:
                budget = MonthlyBudget.for_month(request.user, start)
                row['budget'] = money(budget.amount) if budget else None
            else:
                figures = month_figures(request.user, start, end, planner)
                budget = figures['budget']
                row.update({'budget': money(budget.amount) if budget else None,
                            'expenses': money(figures['expense']), 'saved': money(figures['saved']),
                            'available': money(figures['available']) if budget else None,
                            # Nur echte Bewegungen: Buchungen oder Einzahlungen im Monat. figures['saved'] enthält auch
                            # geplante Raten und gehaltenes Erspartes — ein Monat ohne jede Buchung wäre sonst „gehalten“.
                            'has_data': figures['rows'].exists() or SavingsContribution.objects.filter(
                                owner=request.user, date__gte=start, date__lt=end).exists()})
            months.append(row)
        return Response({'year': raw, 'currency': 'EUR', 'months': months})


class PrivateRangeSummaryView(PrivateMixin, APIView):
    """Kennzahlen für Tag, Woche oder eigenen Zeitraum: ?from=JJJJ-MM-TT&to=JJJJ-MM-TT (beide eingeschlossen, höchstens
    ein Jahr). Dieselbe Rechenstelle wie die Monatsübersicht (calculation.range_figures)."""
    throttle_classes = [FinanceSummaryRateThrottle]

    def get(self, request):
        from .calculation import MAX_RANGE_DAYS_OVERVIEW, range_figures

        try:
            start, last = parse_date(request.query_params.get('from') or ''), parse_date(request.query_params.get('to') or '')
        except ValueError:
            start = last = None
        if not start or not last:
            raise ValidationError({'from': 'Bitte Beginn und Ende als Datum angeben (JJJJ-MM-TT).'})
        if last < start:
            raise ValidationError({'to': 'Das Ende darf nicht vor dem Beginn liegen.'})
        if (last - start).days >= MAX_RANGE_DAYS_OVERVIEW:
            raise ValidationError({'to': 'Der Zeitraum darf höchstens ein Jahr umfassen.'})
        f = range_figures(request.user, start, last + timedelta(days=1))
        return Response({
            'from': start.isoformat(), 'to': last.isoformat(),
            **{k: money(f[k]) for k in ('income', 'actual_expenses', 'refunds', 'surplus', 'saved_actual', 'planned')},
            'savings_rate': f['savings_rate'],
            'planned_items': [{'kind': i['kind'], 'key': i['key'], 'id': i['id'], 'source_id': i['source_id'], 'title': i['title'],
                               'category': i['category'], 'amount': money(i['amount']), 'date': i['date'].isoformat()}
                              for i in f['planned_items'][:20]],
        })


class PrivateSummaryView(PrivateMixin, APIView):
    throttle_classes = [FinanceSummaryRateThrottle]

    def get(self, request):
        raw = request.query_params.get('month', timezone.localdate().strftime('%Y-%m'))
        try:
            selected = date.fromisoformat(raw+'-01')
            start, end = month_bounds(selected)
        except (ValueError, OverflowError):
            raise ValidationError({'month': 'Bitte einen Monat im Format JJJJ-MM angeben.'})
        figures = month_figures(request.user, start, end)
        rows, income, expense, budget = figures['rows'], figures['income'], figures['expense'], figures['budget']
        # Nach Betrag sortiert, deshalb gehört die Farbe zur Kategorie selbst
        # (category__color) und nie zur Position in dieser Liste.
        # Erstattungen bis heute mindern ihre Kategorie (FCS § 6.2); eine Kategorie fällt nie unter 0.
        refunds = dict(rows.filter(type='REFUND', datum__lte=timezone.localdate()).values('category_id')
                       .annotate(total=Sum('amount')).values_list('category_id', 'total'))
        categories = sorted(
            ({**c, 'amount': max(c['amount'] - refunds.get(c['category_id'], ZERO), ZERO)}
             for c in rows.filter(type='EXPENSE').values('category_id', 'category__name', 'category__color').annotate(amount=Sum('amount'))),
            key=lambda c: (-c['amount'], c['category__name'] or ''))
        categories = [c for c in categories if c['amount'] > 0]
        planner, saved, saved_planned = figures['planner'], figures['saved'], figures['saved_planned']
        goals = SavingsGoal.covering(SavingsGoal.objects.filter(owner=request.user, currency='EUR'), start)  # nur Ziele dieses Monats
        total = goals.exclude(status__in=('PAUSED', 'ARCHIVED')).aggregate(target=Sum('target_amount'), current=Sum('current_amount'))
        from .calculation import rule_hints

        overview = self._overview(request.user, start, end, figures)
        hints = rule_hints(request.user, start, end)
        return Response({'month':raw, 'currency':'EUR', 'budget':money(budget.amount) if budget else None,
                         # total bleibt als API-Feld erhalten und bezeichnet ausschließlich das Ausgabenlimit.
                         'total':money(budget.amount) if budget else None,
                         'saved':money(saved),'saved_planned':money(saved_planned),
                         # Aufschlüsselung: verfügbar = Monatsbudget − ausgegeben − geplant − gespart (ohne Budget: null).
                         'spent':money(figures['spent']),'planned':money(figures['planned']),
                         'planned_items':[{'kind':i['kind'],'key':i['key'],'id':i['id'],'source_id':i['source_id'],
                                           'title':i['title'],'category':i['category'],'amount':money(i['amount']),
                                           'date':i['date'].isoformat()} for i in figures['planned_items']],
                         'budget_categories':budget_categories(request.user,figures),
                         # Erster Monat (ab hier, 12 Monate voraus), in dem die Sparraten das Budget sprengen — sonst null.
                         'plan_alert':plan_alert(request.user,start,planner),
                         'available':money(figures['available']) if budget else None,
                         'income':money(income),'expenses':money(expense),
                         'categories':[{'id':c['category_id'],'name':c['category__name'] or 'Sonstiges',
                                        'color':c['category__color'] or UNCATEGORISED_COLOR,'amount':money(c['amount'])} for c in categories],
                         'savings_target':money(total['target']),'savings_current':money(total['current']),
                         'has_data':bool(budget or rows.exists() or goals.exists()),
                         # die fünf jüngsten Buchungen (wie die Demo: Datum, dann ID absteigend — ohne Sortierung lieferte
                         # PostgreSQL beliebige fünf); Belegzahl als Annotation statt einer Abfrage je Zeile (29.11.2026)
                         'recent':PrivateTransactionSerializer(rows.select_related('category').annotate(attachment_total=Count('attachments'))
                                                               .order_by('-datum', '-id')[:5],
                                                               many=True,context={'request':request}).data,
                         'overview':overview,
                         # Spezifikation § 7 (Abschluss-Review 29.11.2026), additiv: tatsächliche Ausgaben und Erstattungen
                         # des Monats, geplante Einnahmen (nur Anzeige), unverplanter Überschuss, nicht gebuchte Vorkommen
                         'actual_expenses':money(figures['spent']),'refunds':money(figures['refunds']),
                         'planned_income':money(hints['planned_income']),'unallocated_surplus':overview['unallocated'],
                         'not_booked':[{'rule':o.rule_id,'title':o.title,'type':o.type,'date':o.date.isoformat(),
                                        'amount':money(o.amount)} for o in hints['not_booked']]})

    @staticmethod
    def _overview(user, start, end, figures):
        """Übersicht (FCS § 6.2): Tatsächliches und Geplantes getrennt, keine Kontostände."""
        from .calculation import overview_figures

        o = overview_figures(user, start, end, figures)
        item = lambda i: {'kind': i['kind'], 'id': i['id'], 'source_id': i['source_id'], 'title': i['title'], 'category': i['category'],
                          'amount': money(i['amount']), 'date': i['date'].isoformat()}
        return {'actual_expenses': money(o['actual_expenses']), 'surplus': money(o['surplus']), 'saved_actual': money(o['saved_actual']),
                'savings_rate': o['savings_rate'], 'reserved': money(o['reserved']), 'unallocated': money(o['unallocated']),
                'trend': o['trend'], 'upcoming': [item(i) for i in o['upcoming']], 'warnings': o['warnings']}
