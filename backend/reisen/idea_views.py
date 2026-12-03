"""Entdecken (Reisen V2 Stufe 5): persönliche Reiseideen.

ideas/                GET (?category=, ?kind=), POST (JSON oder multipart mit `image`)
ideas/<id>/           GET, PATCH (auch `image`, `remove_image`, `trip` = in diese Reise übernommen), DELETE
ideas/<id>/image/     eigenes Foto (geprüft, no-store)
Nur die eigenen Ideen; Links werden gespeichert, aber nie vom Server abgerufen.
"""

from __future__ import annotations

from django.db import transaction
from django.http import HttpResponse
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated

from core import files as file_rules

from . import documents
from .models import TripIdea
from .views import PrivateResponseMixin, WriteThrottleMixin, trips_visible_to

MAX_IDEAS = 1000
IMAGE_TYPES = {'image/png', 'image/jpeg', 'image/webp'}


class TripIdeaSerializer(serializers.ModelSerializer):
    has_image = serializers.SerializerMethodField()
    trip_title = serializers.CharField(source='trip.title', read_only=True, default='')
    remove_image = serializers.BooleanField(write_only=True, required=False)

    class Meta:
        model = TripIdea
        fields = ['id', 'kind', 'title', 'place', 'country', 'category', 'custom_category', 'url', 'note', 'season',
                  'has_image', 'trip', 'trip_title', 'remove_image', 'created_at']
        read_only_fields = ['id', 'created_at']

    def get_has_image(self, obj) -> bool:
        return bool(obj.image)

    def validate_url(self, value):
        # Nur http(s) – kein javascript:, data:, file: (der Link wird in der Oberfläche als normaler Link gezeigt)
        if value and not value.lower().startswith(('http://', 'https://')):
            raise serializers.ValidationError('Bitte eine Adresse mit http:// oder https:// angeben.')
        return value

    def validate_trip(self, trip):
        if trip is not None and not trips_visible_to(self.context['request'].user).filter(pk=trip.pk).exists():
            raise serializers.ValidationError('Reise nicht gefunden.')
        return trip

    def validate(self, attrs):
        if not attrs.get('title', getattr(self.instance, 'title', '')).strip():
            raise serializers.ValidationError({'title': 'Bitte gib einen Namen an.'})
        return attrs


class TripIdeaViewSet(WriteThrottleMixin, PrivateResponseMixin, viewsets.ModelViewSet):
    serializer_class = TripIdeaSerializer
    permission_classes = [IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    pagination_class = None
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        queryset = TripIdea.objects.filter(owner=self.request.user).select_related('trip')
        category = self.request.query_params.get('category')
        kind = self.request.query_params.get('kind')
        if category in TripIdea.Category.values:
            queryset = queryset.filter(category=category)
        if kind in TripIdea.Kind.values:
            queryset = queryset.filter(kind=kind)
        return queryset

    def _attach(self, idea, upload):
        try:
            content_type, _, content = file_rules.prepare_upload(upload, IMAGE_TYPES)
        except file_rules.UploadRejected as error:
            raise ValidationError({'image': str(error).replace('Fotos (JPG, PNG, WebP) und PDF', 'Fotos (JPG, PNG, WebP)')})
        if content_type not in IMAGE_TYPES:
            raise ValidationError({'image': 'Bitte ein Foto (JPG, PNG, WebP) wählen.'})
        used = documents.used_bytes(self.request.user) - idea.image_size
        if used + content.size > documents.QUOTA:
            raise ValidationError({'image': 'Dein Speicher in Reisen ist voll (250 MB). Lösche ältere Dateien oder Fotos.'})
        if idea.image:
            idea.image.delete(save=False)
        idea.image.save('foto', content, save=False)
        idea.image_type, idea.image_size = content_type, content.size

    def perform_create(self, serializer):
        if TripIdea.objects.filter(owner=self.request.user).count() >= MAX_IDEAS:
            raise ValidationError({'detail': f'Höchstens {MAX_IDEAS} Ideen.'})
        serializer.validated_data.pop('remove_image', None)
        with transaction.atomic():
            idea = serializer.save(owner=self.request.user)
            if (upload := self.request.FILES.get('image')) is not None:
                self._attach(idea, upload)
                idea.save()

    def perform_update(self, serializer):
        remove = serializer.validated_data.pop('remove_image', False)
        with transaction.atomic():
            idea = serializer.save()
            if (upload := self.request.FILES.get('image')) is not None:
                self._attach(idea, upload)
                idea.save()
            elif remove and idea.image:
                idea.image.delete(save=False)
                idea.image_type, idea.image_size = '', 0
                idea.save()

    def perform_destroy(self, instance):
        if instance.image:
            instance.image.delete(save=False)
        instance.delete()

    @action(detail=True, methods=['get'])
    def image(self, request, pk=None):
        idea = self.get_object()
        if not idea.image:
            raise NotFound()
        try:
            with idea.image.open('rb') as handle:
                data = handle.read()
        except (FileNotFoundError, OSError):
            raise NotFound()
        response = HttpResponse(data, content_type=idea.image_type or 'application/octet-stream')
        response['Content-Disposition'] = 'inline; filename="foto"'
        response['X-Content-Type-Options'] = 'nosniff'
        return response
