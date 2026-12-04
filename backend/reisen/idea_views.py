"""Entdecken (Reisen V2 Stufe 5): persönliche Reiseideen.

ideas/                GET (?category=, ?kind=, ?from=me|household), POST (JSON oder multipart mit `image`)
ideas/<id>/           GET, PATCH (auch `image`, `remove_image`, `trip` = in diese Reise übernommen), DELETE
ideas/<id>/image/     Foto (geprüft, no-store)
ideas/<id>/copy/      POST: eine im Haushalt geteilte Idee in die eigenen übernehmen (ohne Foto, ohne Reise)
Eigene Ideen plus (E9, D36) Ideen, die Mitglieder meines aktiven Haushalts dort ausdrücklich teilen – diese nur lesen;
Reise/Entwurf der anderen bleibt unsichtbar, das Foto nur mit `share_image`. Links werden nie vom Server abgerufen.
"""

from __future__ import annotations

from django.db import transaction
from django.http import HttpResponse
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from core import files as file_rules
from core.households import active_household
from core.invitations import display_name
from core.models import HouseholdMembership

from . import documents
from .models import Trip, TripIdea
from .access import trips_visible_to
from .api_query import OptionalPagination, StrictOrderingFilter
from .view_mixins import PrivateResponseMixin, WriteThrottleMixin

MAX_IDEAS = 1000
IMAGE_TYPES = {'image/png', 'image/jpeg', 'image/webp'}


def household_owner_ids(user) -> list[int]:
    """Andere Personen, deren AKTIVER Haushalt derselbe ist wie meiner – nur deren geteilte Ideen sehe ich (wer in
    mehreren Haushalten ist, teilt nur mit dem aktuellen; wer austritt, verschwindet sofort)."""
    household = active_household(user)
    if household is None:
        return []
    members = HouseholdMembership.objects.filter(household=household).exclude(user=user).values_list('user_id', flat=True)
    return [uid for uid in members if getattr(active_household_by_id(uid), 'pk', None) == household.pk]


def active_household_by_id(user_id: int):
    membership = HouseholdMembership.objects.select_related('household').filter(user_id=user_id).order_by('-id').first()
    return membership.household if membership else None


def visible_ideas(user):
    """Eigene Ideen und die im Haushalt geteilten der anderen."""
    from django.db.models import Q

    return TripIdea.objects.filter(Q(owner=user) | Q(owner_id__in=household_owner_ids(user), shared_household=True))


class TripIdeaSerializer(serializers.ModelSerializer):
    has_image = serializers.SerializerMethodField()
    trip_title = serializers.CharField(source='trip.title', read_only=True, default='')
    remove_image = serializers.BooleanField(write_only=True, required=False)
    # Auch eigene Entwürfe (E5) – Trip.objects allein kennt sie nicht
    trip = serializers.PrimaryKeyRelatedField(queryset=Trip.with_drafts.all(), required=False, allow_null=True)
    trip_is_draft = serializers.SerializerMethodField()
    mine = serializers.SerializerMethodField()
    owner_name = serializers.SerializerMethodField()

    class Meta:
        model = TripIdea
        fields = ['id', 'kind', 'title', 'place', 'country', 'category', 'custom_category', 'url', 'note', 'season',
                  'has_image', 'trip', 'trip_title', 'trip_is_draft', 'remove_image', 'shared_household', 'share_image',
                  'mine', 'owner_name', 'created_at']
        read_only_fields = ['id', 'created_at']

    def _is_mine(self, obj) -> bool:
        return obj.owner_id == self.context['request'].user.pk

    def get_mine(self, obj) -> bool:
        return self._is_mine(obj)

    def get_owner_name(self, obj) -> str:
        return '' if self._is_mine(obj) else display_name(obj.owner)

    def to_representation(self, obj):
        data = super().to_representation(obj)
        if not self._is_mine(obj):
            # Geteilt heißt: die Idee selbst – nicht, in welche Reise oder welchen Entwurf sie gehört
            data.update(trip=None, trip_title='', trip_is_draft=False, has_image=bool(obj.image) and obj.share_image)
        return data

    def get_has_image(self, obj) -> bool:
        return bool(obj.image)

    def get_trip_is_draft(self, obj) -> bool:
        return obj.trip is not None and obj.trip.status == Trip.Status.DRAFT

    def validate_url(self, value):
        # Nur http(s) – kein javascript:, data:, file: (der Link wird in der Oberfläche als normaler Link gezeigt)
        if value and not value.lower().startswith(('http://', 'https://')):
            raise serializers.ValidationError('Bitte eine Adresse mit http:// oder https:// angeben.')
        return value

    def validate_trip(self, trip):
        user = self.context['request'].user
        if trip is None:
            return trip
        own_draft = trip.status == Trip.Status.DRAFT and trip.owner_id == user.pk
        if not own_draft and not trips_visible_to(user).filter(pk=trip.pk).exists():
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
    pagination_class = OptionalPagination
    filter_backends = [StrictOrderingFilter]
    ordering_fields = ['title', 'category', 'created_at', 'updated_at', 'id']
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        queryset = visible_ideas(self.request.user).select_related('trip', 'owner')
        category = self.request.query_params.get('category')
        kind = self.request.query_params.get('kind')
        origin = self.request.query_params.get('from')
        if category in TripIdea.Category.values:
            queryset = queryset.filter(category=category)
        if kind in TripIdea.Kind.values:
            queryset = queryset.filter(kind=kind)
        if origin == 'me':
            queryset = queryset.filter(owner=self.request.user)
        elif origin == 'household':
            queryset = queryset.exclude(owner=self.request.user)
        return queryset

    def get_object(self):
        idea = super().get_object()
        if idea.owner_id != self.request.user.pk and self.request.method not in ('GET', 'HEAD', 'OPTIONS') and self.action != 'copy':
            raise PermissionDenied('Nur wer die Idee gemerkt hat, kann sie ändern. Übernimm sie in deine Ideen, um sie anzupassen.')
        return idea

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

    @action(detail=True, methods=['post'])
    def copy(self, request, pk=None):
        """Eine geteilte Idee in die eigenen übernehmen – ohne Foto und ohne Reise; danach gehört die Kopie mir."""
        idea = self.get_object()
        if idea.owner_id == request.user.pk:
            raise ValidationError({'detail': 'Diese Idee gehört dir schon.'})
        if TripIdea.objects.filter(owner=request.user).count() >= MAX_IDEAS:
            raise ValidationError({'detail': f'Höchstens {MAX_IDEAS} Ideen.'})
        copy = TripIdea.objects.create(
            owner=request.user, kind=idea.kind, title=idea.title, place=idea.place, country=idea.country,
            category=idea.category, custom_category=idea.custom_category, url=idea.url, note=idea.note, season=idea.season,
        )
        return Response(TripIdeaSerializer(copy, context={'request': request}).data, status=201)

    @action(detail=True, methods=['get'])
    def image(self, request, pk=None):
        idea = self.get_object()
        if not idea.image or (idea.owner_id != request.user.pk and not idea.share_image):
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
