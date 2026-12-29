"""Reisedokumente und eigene Vorlagen (Reisen V2 Stufe 4, D32).

documents/                GET (?trip=<id> Dokumente dieser Reise, sonst alle eigenen), POST (multipart mit optionaler
                          Datei oder JSON)
documents/<id>/           GET, PATCH (nur Eigentümer:in), DELETE (nur Eigentümer:in; Datei wird gelöscht)
documents/<id>/file/      Datei (geprüft, no-store, CSP sandbox; Ausweis/Visum entschlüsselt; ?download=1 als Anhang)
checklist-templates/      eigene Vorlagen (CRUD), POST mit `from_trip` übernimmt die aktuelle Liste
checklist-templates/<id>/duplicate/  Kopie einer Vorlage (docs/travel/TRAVEL_CHECKLIST_TEMPLATES.md)
"""

from __future__ import annotations

from django.db import transaction
from django.db.models import F, Q
from django.http import HttpResponse
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from core import files as file_rules
from core.idempotency import idempotent

from . import documents
from .models import ChecklistTemplate, PackingItem, TravelDocument, TripBooking, TripTask
from .access import trip_id_param, trips_visible_to
from .api_query import OptionalPagination, StrictOrderingFilter, choice_param
from .view_mixins import PrivateResponseMixin, WriteThrottleMixin

MAX_TEMPLATE_ITEMS = 300
MAX_TEMPLATES = 100
MAX_DAYS_BEFORE = 365


MAX_REMIND_DAYS = 365


class TravelDocumentSerializer(serializers.ModelSerializer):
    has_file = serializers.SerializerMethodField()
    # PATCH {remove_file: true}: nur die Datei löschen, Angaben bleiben (z. B. Ausweis-Scan entfernen, Ablaufdatum behalten)
    remove_file = serializers.BooleanField(write_only=True, required=False, default=False)
    mine = serializers.SerializerMethodField()
    trip_title = serializers.CharField(source='trip.title', read_only=True, default='')

    class Meta:
        model = TravelDocument
        fields = ['id', 'trip', 'trip_title', 'booking', 'category', 'custom_category', 'title', 'valid_until', 'remind_days_before',
                  'issuing_country', 'note', 'visibility', 'has_file', 'remove_file', 'file_name', 'content_type', 'size', 'encrypted',
                  'mine', 'created_at']
        read_only_fields = ['id', 'file_name', 'content_type', 'size', 'encrypted', 'created_at']

    def get_has_file(self, obj) -> bool:
        return bool(obj.file)

    def get_mine(self, obj) -> bool:
        request = self.context.get('request')
        return bool(request and obj.owner_id == request.user.id)

    def validate_trip(self, trip):
        request = self.context['request']
        if trip is not None and not trips_visible_to(request.user).filter(pk=trip.pk).exists():
            raise serializers.ValidationError('Reise nicht gefunden.')
        return trip

    def validate_booking(self, booking):
        # Nur Buchungen, die die Person sieht (für Mitreisende oder eigene „Nur ich“)
        request = self.context['request']
        visible = TripBooking.objects.filter(trip__in=trips_visible_to(request.user)).filter(
            Q(visibility=TripBooking.Visibility.TRIP) | Q(created_by=request.user)
        )
        if booking is not None and not visible.filter(pk=booking.pk).exists():
            raise serializers.ValidationError('Buchung nicht gefunden.')
        return booking

    def validate(self, attrs):
        category = attrs.get('category', getattr(self.instance, 'category', 'OTHER'))
        trip = attrs.get('trip', getattr(self.instance, 'trip', None))
        booking = attrs.get('booking', getattr(self.instance, 'booking', None))
        if booking is not None and (trip is None or booking.trip_id != trip.id):
            raise serializers.ValidationError({'booking': 'Die Buchung gehört zu einer anderen Reise.'})
        visibility = attrs.get('visibility', getattr(self.instance, 'visibility', 'PRIVATE'))
        if visibility == TravelDocument.Visibility.TRIP and (category in documents.PRIVATE_CATEGORIES or trip is None):
            raise serializers.ValidationError({'visibility': 'Ausweis- und Visum-Dokumente und Dokumente ohne Reise bleiben privat.'})
        if not attrs.get('title', getattr(self.instance, 'title', '')).strip():
            raise serializers.ValidationError({'title': 'Bitte gib einen Namen an.'})
        valid_until = attrs.get('valid_until', getattr(self.instance, 'valid_until', None))
        remind = attrs.get('remind_days_before', getattr(self.instance, 'remind_days_before', None))
        if remind is not None and not 1 <= remind <= MAX_REMIND_DAYS:
            raise serializers.ValidationError({'remind_days_before': f'Zwischen 1 und {MAX_REMIND_DAYS} Tagen.'})
        if valid_until is None and remind is not None:
            if 'remind_days_before' in attrs:
                raise serializers.ValidationError({'remind_days_before': 'Eine Erinnerung braucht ein Ablaufdatum.'})
            attrs['remind_days_before'] = None  # Ablaufdatum entfernt → Erinnerung entfällt
        return attrs


class TravelDocumentViewSet(WriteThrottleMixin, PrivateResponseMixin, viewsets.ModelViewSet):
    """Eigene Dokumente plus „Für Mitreisende“ freigegebene aus Reisen, die ich sehen darf. Ändern und löschen nur die
    Eigentümer:in (für andere 403 bzw. 404, wenn sie es gar nicht sehen)."""

    serializer_class = TravelDocumentSerializer
    permission_classes = [IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    pagination_class = OptionalPagination
    filter_backends = [StrictOrderingFilter]
    ordering_fields = ['valid_until', 'title', 'category', 'created_at', 'updated_at', 'id']
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        user = self.request.user
        # Geteilt nur, solange auch die Eigentümer:in noch dabei ist (Sicherheitsprüfung 27.12.2026)
        shared = Q(visibility=TravelDocument.Visibility.TRIP, trip__in=trips_visible_to(user)) & (
            Q(trip__owner=F('owner')) | Q(trip__participants__user=F('owner'))
        )
        queryset = TravelDocument.objects.filter(Q(owner=user) | shared).select_related('trip').distinct()
        if self.action == 'list' and (category := choice_param(self.request.query_params, 'category', TravelDocument.Category.values)):
            queryset = queryset.filter(category=category)
        if 'trip' in self.request.query_params:
            return queryset.filter(trip_id=trip_id_param(self.request.query_params['trip']) or 0)
        if self.action == 'list':
            return queryset.filter(owner=user)
        return queryset

    @staticmethod
    def _replace_file(doc, content):
        """Neue Datei ablegen; die alte erst nach dem Commit löschen – scheitert das Speichern, bleibt sie erhalten."""
        storage, old = doc.file.storage, doc.file.name
        doc.file.save('upload', content, save=False)
        if old:
            transaction.on_commit(lambda: storage.delete(old))

    def _attach(self, doc, upload):
        """Datei prüfen (core/files.py), Kontingent, bei Ausweis/Visum verschlüsseln."""
        try:
            content_type, name, content = file_rules.prepare_upload(upload, documents.DOCUMENT_TYPES)
        except file_rules.UploadRejected as error:
            raise ValidationError({'file': str(error)})
        used = documents.used_bytes(self.request.user) - (doc.size if doc.pk else 0)
        if used + content.size > documents.QUOTA:
            raise ValidationError({'file': 'Dein Speicher für Reisedokumente ist voll (250 MB). Lösche ältere Dateien.'})
        from django.core.files.base import ContentFile

        data = content.read()
        encrypted = doc.category in documents.ENCRYPTED_CATEGORIES
        self._replace_file(doc, ContentFile(documents.encrypt(data) if encrypted else data))
        doc.file_name, doc.content_type, doc.size, doc.encrypted = name, content_type, len(data), encrypted

    @idempotent('reisen.document.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        if TravelDocument.objects.filter(owner=self.request.user).count() >= documents.MAX_PER_PERSON:
            raise ValidationError({'detail': f'Höchstens {documents.MAX_PER_PERSON} Reisedokumente je Konto.'})
        serializer.validated_data.pop('remove_file', None)
        with transaction.atomic():
            doc = serializer.save(owner=self.request.user)
            upload = self.request.FILES.get('file')
            if upload is not None:
                self._attach(doc, upload)
                doc.save()

    def _own(self, doc):
        if doc.owner_id != self.request.user.id:
            raise PermissionDenied('Nur wer das Dokument abgelegt hat, kann es ändern.')

    @transaction.atomic
    def perform_update(self, serializer):
        self._own(serializer.instance)
        before = serializer.instance.category
        remove_file = serializer.validated_data.pop('remove_file', False)
        doc = serializer.save()
        upload = self.request.FILES.get('file')
        if remove_file and upload is None and doc.file:
            # Sicher löschen: Datei aus dem privaten Speicher entfernen, erst nach dem Commit (wie beim Löschen)
            storage, name = doc.file.storage, doc.file.name
            transaction.on_commit(lambda: storage.delete(name))
            doc.file = ''
            doc.file_name, doc.content_type, doc.size, doc.encrypted = '', '', 0, False
            doc.save()
            return
        if upload is not None:
            self._attach(doc, upload)
            doc.save()
        elif doc.file and (before in documents.ENCRYPTED_CATEGORIES) != (doc.category in documents.ENCRYPTED_CATEGORIES):
            # Kategorie gewechselt: Datei passend (ent)schlüsseln
            plain = documents.read_plain(doc)
            if plain is not None:
                from django.core.files.base import ContentFile

                encrypt = doc.category in documents.ENCRYPTED_CATEGORIES
                self._replace_file(doc, ContentFile(documents.encrypt(plain) if encrypt else plain))
                doc.encrypted = encrypt
                doc.save()

    def perform_destroy(self, instance):
        self._own(instance)
        instance.delete()  # Datei löscht reisen/file_cleanup.py nach dem Commit

    @action(detail=True, methods=['get'])
    def file(self, request, pk=None):
        doc = self.get_object()
        data = documents.read_plain(doc)
        if data is None:
            raise NotFound()
        inline = doc.content_type in documents.DOCUMENT_TYPES and request.query_params.get('download') != '1'
        response = HttpResponse(data, content_type=doc.content_type or 'application/octet-stream')
        disposition = 'inline' if inline else 'attachment'
        safe = doc.file_name.replace('"', '') or 'dokument'
        response['Content-Disposition'] = f'{disposition}; filename="{safe}"'
        response['X-Content-Type-Options'] = 'nosniff'
        # Vorschau im Browser ohne aktive Inhalte und ohne Referrer (TRAVEL_DOCUMENT_MANAGEMENT.md § 4)
        response['Content-Security-Policy'] = "default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; sandbox"
        response['Referrer-Policy'] = 'no-referrer'
        return response

    @action(detail=False, methods=['get'])
    def usage(self, request):
        return Response({'used': documents.used_bytes(request.user), 'quota': documents.QUOTA})


class ChecklistTemplateSerializer(serializers.ModelSerializer):
    from_trip = serializers.IntegerField(write_only=True, required=False, min_value=1)

    class Meta:
        model = ChecklistTemplate
        fields = ['id', 'kind', 'title', 'items', 'from_trip', 'created_at']
        read_only_fields = ['id', 'created_at']

    def validate_items(self, items):
        if not isinstance(items, list) or len(items) > MAX_TEMPLATE_ITEMS:
            raise serializers.ValidationError(f'Höchstens {MAX_TEMPLATE_ITEMS} Einträge.')
        clean = []
        for item in items:
            title = str((item or {}).get('title', '')).strip()[:120] if isinstance(item, dict) else ''
            if not title:
                continue
            row = {'title': title}
            if isinstance(item, dict) and item.get('category') in PackingItem.Category.values:
                row['category'] = item['category']
            if isinstance(item, dict) and isinstance(item.get('quantity'), int) and not isinstance(item['quantity'], bool) and 1 <= item['quantity'] <= 99:
                row['quantity'] = item['quantity']
            days = item.get('days_before') if isinstance(item, dict) else None
            if isinstance(days, int) and not isinstance(days, bool) and 0 <= days <= MAX_DAYS_BEFORE:
                row['days_before'] = days
            clean.append(row)
        return clean

    def validate(self, attrs):
        trip_id = attrs.pop('from_trip', None)
        if trip_id is not None:
            trip = trips_visible_to(self.context['request'].user).filter(pk=trip_id).first()
            if trip is None:
                raise serializers.ValidationError({'from_trip': 'Reise nicht gefunden.'})
            if attrs.get('kind') == ChecklistTemplate.Kind.PACKING:
                attrs['items'] = [{'title': p.title, 'category': p.category, 'quantity': p.quantity}
                                  for p in PackingItem.objects.filter(trip=trip).order_by('category', 'id')][:MAX_TEMPLATE_ITEMS]
            else:
                attrs['items'] = [_task_row(t, trip) for t in TripTask.objects.filter(trip=trip).order_by('id')][:MAX_TEMPLATE_ITEMS]
        kind = attrs.get('kind', getattr(self.instance, 'kind', None))
        if 'items' in attrs:
            # Packliste: Kategorie und Menge; Reisevorbereitung: Fälligkeit relativ zum Reisebeginn
            keep = ('title', 'category', 'quantity') if kind == ChecklistTemplate.Kind.PACKING else ('title', 'days_before')
            attrs['items'] = [{k: v for k, v in row.items() if k in keep} for row in attrs['items']]
        if not attrs.get('items', getattr(self.instance, 'items', [])):
            raise serializers.ValidationError({'items': 'Die Vorlage braucht mindestens einen Eintrag.'})
        if self.instance is not None and 'kind' in attrs and attrs['kind'] != self.instance.kind:
            raise serializers.ValidationError({'kind': 'Die Art einer Vorlage lässt sich nicht ändern.'})
        return attrs


def _task_row(task, trip) -> dict:
    """Aufgabe → Vorlagen-Eintrag; ein Datum wird relativ zum Reisebeginn gemerkt (14 Tage vorher), nie absolut."""
    row = {'title': task.title}
    if task.due_date and trip.start_date and task.due_date <= trip.start_date:
        days = (trip.start_date - task.due_date).days
        if days <= MAX_DAYS_BEFORE:
            row['days_before'] = days
    return row


class ChecklistTemplateViewSet(WriteThrottleMixin, PrivateResponseMixin, viewsets.ModelViewSet):
    serializer_class = ChecklistTemplateSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = OptionalPagination
    filter_backends = [StrictOrderingFilter]
    ordering_fields = ['kind', 'title', 'created_at', 'updated_at', 'id']
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        queryset = ChecklistTemplate.objects.filter(owner=self.request.user)
        kind = self.request.query_params.get('kind')
        return queryset.filter(kind=kind) if kind in ChecklistTemplate.Kind.values else queryset

    def perform_create(self, serializer):
        if ChecklistTemplate.objects.filter(owner=self.request.user).count() >= MAX_TEMPLATES:
            raise ValidationError({'detail': f'Höchstens {MAX_TEMPLATES} Vorlagen.'})
        serializer.save(owner=self.request.user)

    @action(detail=True, methods=['post'])
    def duplicate(self, request, pk=None):
        """Kopie mit „(Kopie)“ im Namen – eigenständig, Änderungen an der einen ändern die andere nicht."""
        template = self.get_object()
        if ChecklistTemplate.objects.filter(owner=request.user).count() >= MAX_TEMPLATES:
            raise ValidationError({'detail': f'Höchstens {MAX_TEMPLATES} Vorlagen.'})
        title = f'{template.title[:72]} (Kopie)'
        copy = ChecklistTemplate.objects.create(owner=request.user, kind=template.kind, title=title,
                                                items=[dict(row) for row in template.items])
        return Response(self.get_serializer(copy).data, status=201)
