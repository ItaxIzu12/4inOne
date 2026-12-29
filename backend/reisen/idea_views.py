"""Entdecken (Reisen V2 Stufe 5): persönliche Reiseideen.

ideas/                GET (?category=, ?kind=, ?from=me|household, ?favorite=true, ?tag=, ?search=), POST (JSON oder
                      multipart mit `image`)
ideas/<id>/           GET, PATCH (auch `image`, `remove_image`, `trip` = in diese Reise übernommen), DELETE
ideas/<id>/image/     Foto (geprüft, no-store)
ideas/<id>/copy/      POST: eine im Haushalt geteilte Idee in die eigenen übernehmen (ohne Foto, ohne Reise)
ideas/<id>/adopt/     POST: kontrollierte Übernahme als Programmpunkt, geplante Unterkunft oder Entwurf – mit Herkunft
                      (`source_idea`) und Dublettenschutz (409 mit `existing`, „Trotzdem übernehmen“ = `force`)
docs/travel/TRAVEL_DISCOVERY_SYSTEM.md
Eigene Ideen plus (E9, D36) Ideen, die Mitglieder meines aktiven Haushalts dort ausdrücklich teilen – diese nur lesen;
Reise/Entwurf der anderen bleibt unsichtbar, das Foto nur mit `share_image`. Links werden nie vom Server abgerufen.
"""

from __future__ import annotations

from urllib.parse import urlsplit

from django.conf import settings
from django.db import transaction
from django.db.models import Max, Q
from django.http import HttpResponse
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from core import files as file_rules
from core.households import active_household
from core.idempotency import idempotent
from core.invitations import display_name
from core.models import HouseholdMembership

from . import documents
from .models import Trip, TripBooking, TripEvent, TripIdea
from .access import trips_editable_by, trips_visible_to
from .api_query import OptionalPagination, StrictOrderingFilter
from .view_mixins import PrivateResponseMixin, WriteThrottleMixin

MAX_IDEAS = 1000
IMAGE_TYPES = {'image/png', 'image/jpeg', 'image/webp'}
MAX_TAGS = 8
MAX_TAG_LENGTH = 30


def clean_url(value: str) -> str:
    """Gespeicherte Links sind nicht vertrauenswürdig: nur http(s) mit Rechnername, keine Zugangsdaten in der Adresse
    (`https://nutzer:pw@…` täuscht Ziele vor), keine Leer- oder Steuerzeichen. Abgerufen wird der Link nie."""
    value = (value or '').strip()
    if not value:
        return ''
    if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in value):
        raise serializers.ValidationError('Die Adresse darf keine Leer- oder Steuerzeichen enthalten.')
    try:
        parts = urlsplit(value)
    except ValueError:
        raise serializers.ValidationError('Bitte eine gültige Adresse angeben.')
    if parts.scheme.lower() not in ('http', 'https'):
        raise serializers.ValidationError('Bitte eine Adresse mit http:// oder https:// angeben.')
    if not parts.hostname:
        raise serializers.ValidationError('Bitte eine gültige Adresse angeben.')
    if parts.username is not None or parts.password is not None:
        raise serializers.ValidationError('Adressen mit Zugangsdaten werden nicht gespeichert.')
    return value


def clean_tags(value) -> list[str]:
    """Freie Tags: Text, getrimmt, ohne „#“ vorn, ohne Dubletten (Groß/klein egal), höchstens 8 zu je 30 Zeichen."""
    if value in (None, ''):
        return []
    if not isinstance(value, list) or not all(isinstance(tag, str) for tag in value):
        raise serializers.ValidationError('Tags bitte als Liste von Wörtern.')
    tags: list[str] = []
    for raw in value:
        tag = ' '.join(raw.replace('#', ' ').split())
        if not tag:
            continue
        if len(tag) > MAX_TAG_LENGTH:
            raise serializers.ValidationError(f'Ein Tag darf höchstens {MAX_TAG_LENGTH} Zeichen haben.')
        if tag.casefold() not in {t.casefold() for t in tags}:
            tags.append(tag)
    if len(tags) > MAX_TAGS:
        raise serializers.ValidationError(f'Höchstens {MAX_TAGS} Tags je Idee.')
    return tags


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
    tags = serializers.JSONField(required=False)
    adoptions = serializers.SerializerMethodField()

    class Meta:
        model = TripIdea
        fields = ['id', 'kind', 'title', 'place', 'country', 'category', 'custom_category', 'url', 'note', 'season',
                  'has_image', 'trip', 'trip_title', 'trip_is_draft', 'remove_image', 'shared_household', 'share_image',
                  'mine', 'owner_name', 'favorite', 'tags', 'adoptions', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']

    def _is_mine(self, obj) -> bool:
        return obj.owner_id == self.context['request'].user.pk

    def get_mine(self, obj) -> bool:
        return self._is_mine(obj)

    def get_owner_name(self, obj) -> str:
        return '' if self._is_mine(obj) else display_name(obj.owner)

    def to_representation(self, obj):
        data = super().to_representation(obj)
        if not self._is_mine(obj):
            # Geteilt heißt: die Idee selbst – nicht, in welche Reise oder welchen Entwurf sie gehört, und nicht, ob sie
            # für die andere Person ein Favorit ist
            data.update(trip=None, trip_title='', trip_is_draft=False, has_image=bool(obj.image) and obj.share_image,
                        favorite=False, adoptions=[])
        return data

    def get_adoptions(self, obj) -> list[dict]:
        """Wohin die Idee übernommen wurde (Herkunft): Programmpunkte und Unterkünfte in Reisen, die ich noch sehe."""
        if not self._is_mine(obj):
            return []
        visible = self.context.get('visible_trip_ids')
        if visible is None:
            visible = self.context['visible_trip_ids'] = set(trips_visible_to(self.context['request'].user).values_list('pk', flat=True))
        rows = [{'type': 'event', 'id': e.pk, 'trip': e.trip_id, 'trip_title': e.trip.title, 'title': e.title}
                for e in obj.adopted_events.all() if e.trip_id in visible]
        rows += [{'type': 'stay', 'id': b.pk, 'trip': b.trip_id, 'trip_title': b.trip.title, 'title': b.title}
                 for b in obj.adopted_bookings.all() if b.trip_id in visible]
        return rows

    def validate_tags(self, value):
        return clean_tags(value)

    def get_has_image(self, obj) -> bool:
        return bool(obj.image)

    def get_trip_is_draft(self, obj) -> bool:
        return obj.trip is not None and obj.trip.status == Trip.Status.DRAFT

    def validate_url(self, value):
        # Nur http(s) – kein javascript:, data:, file: (der Link wird in der Oberfläche als normaler Link gezeigt)
        return clean_url(value)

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
        queryset = visible_ideas(self.request.user).select_related('trip', 'owner').prefetch_related(
            'adopted_events__trip', 'adopted_bookings__trip')
        params = self.request.query_params
        category = params.get('category')
        kind = params.get('kind')
        origin = params.get('from')
        if params.get('favorite') in ('true', '1'):
            queryset = queryset.filter(owner=self.request.user, favorite=True)
        if search := ' '.join(params.get('search', '').split())[:80]:
            queryset = queryset.filter(Q(title__icontains=search) | Q(place__icontains=search) | Q(country__icontains=search)
                                       | Q(note__icontains=search) | Q(custom_category__icontains=search) | Q(tags__icontains=search))
        if tag := params.get('tag', '').strip()[:MAX_TAG_LENGTH]:
            # JSON-Listen sind in SQLite/PostgreSQL unterschiedlich abfragbar – darum hier in Python, höchstens 1000 je Person
            ids = [pk for pk, tags in queryset.values_list('id', 'tags') if any(t.casefold() == tag.casefold() for t in (tags or []))]
            queryset = queryset.filter(pk__in=ids)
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
        storage, old = idea.image.storage, idea.image.name
        idea.image.save('foto', content, save=False)
        if old:  # altes Foto erst nach dem Commit löschen – scheitert das Speichern, bleibt es erhalten
            transaction.on_commit(lambda: storage.delete(old))
        idea.image_type, idea.image_size = content_type, content.size

    @idempotent('reisen.idea.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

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
                storage, old = idea.image.storage, idea.image.name
                transaction.on_commit(lambda: storage.delete(old))
                idea.image, idea.image_type, idea.image_size = '', '', 0
                idea.save()

    def perform_destroy(self, instance):
        instance.delete()  # Foto löscht reisen/file_cleanup.py nach dem Commit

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
            tags=list(idea.tags or []),
        )
        return Response(TripIdeaSerializer(copy, context={'request': request}).data, status=201)

    @action(detail=True, methods=['post'])
    def adopt(self, request, pk=None):
        """Kontrollierte Übernahme (immer erst nach Bestätigung in der Oberfläche): als Programmpunkt, als geplante
        Unterkunft (nie gebucht) oder als Entwurf. Steht die Idee dort schon – übernommen oder mit gleichem Namen –,
        antwortet die API mit 409 und `existing`; erst `force` legt trotzdem an. Nichts wird extern gebucht."""
        idea = self.get_object()  # nur die eigene Idee (get_object lehnt fremde beim Schreiben ab)
        params = IdeaAdoptSerializer(data=request.data)
        params.is_valid(raise_exception=True)
        target, force = params.validated_data['target'], params.validated_data['force']
        with transaction.atomic():
            if target == 'draft':
                created = self._adopt_as_draft(idea, force)
            else:
                trip = trips_editable_by(request.user).exclude(status=Trip.Status.CANCELLED).filter(
                    pk=params.validated_data.get('trip') or 0).first()
                if trip is None:
                    raise ValidationError({'trip': 'Reise nicht gefunden oder ohne Recht zum Bearbeiten.'})
                if not force and (existing := adopted_duplicate(idea, trip, target)) is not None:
                    return Response({'detail': 'Steht schon in dieser Reise.', 'existing': existing}, status=409)
                created = (self._adopt_as_event(idea, trip, params.validated_data) if target == 'event'
                           else self._adopt_as_stay(idea, trip))
            idea.trip_id = created['trip']
            idea.save(update_fields=['trip', 'updated_at'])
        idea = self.get_queryset().get(pk=idea.pk)
        return Response({'idea': TripIdeaSerializer(idea, context=self.get_serializer_context()).data, 'created': created}, status=201)

    def _adopt_as_event(self, idea, trip, params) -> dict:
        from .serializers import TripEventSerializer

        if params.get('date') is None:
            raise ValidationError({'date': 'Bitte einen Tag wählen.'})
        clock = params.get('time')
        untimed = clock is None
        position = 0
        if untimed:
            position = (TripEvent.objects.filter(trip=trip, untimed=True).aggregate(top=Max('position'))['top'] or 0) + 1
        data = {
            'trip': trip.pk, 'title': idea.title, 'kind': 'FOOD' if idea.category == TripIdea.Category.FOOD else 'ACTIVITY',
            'location': idea.place[:240], 'note': adoption_note(idea), 'timezone': trip.timezone or settings.TIME_ZONE,
            'starts_local': f"{params['date'].isoformat()}T{(clock.strftime('%H:%M') if clock else '12:00')}",
            'untimed': untimed, 'position': position,
        }
        serializer = TripEventSerializer(data=data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        event = serializer.save(source_idea=idea)
        return {'type': 'event', 'id': event.pk, 'trip': trip.pk, 'trip_title': trip.title}

    def _adopt_as_stay(self, idea, trip) -> dict:
        from .serializers import TripBookingSerializer

        data = {
            'trip': trip.pk, 'kind': 'STAY', 'title': idea.title, 'status': 'PLANNED', 'visibility': 'TRIP',
            'address': ', '.join(v for v in (idea.place.strip(), idea.country.strip()) if v)[:240],
            'start_date': trip.start_date.isoformat(), 'end_date': trip.end_date.isoformat(), 'note': adoption_note(idea),
        }
        serializer = TripBookingSerializer(data=data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        booking = serializer.save(created_by=self.request.user, source_idea=idea)
        return {'type': 'stay', 'id': booking.pk, 'trip': trip.pk, 'trip_title': trip.title}

    def _adopt_as_draft(self, idea, force: bool) -> dict:
        from .draft_views import MAX_DRAFTS
        from .serializers import TripDraftSerializer

        if idea.trip is not None and not force:
            kind = 'draft' if idea.trip.status == Trip.Status.DRAFT else 'trip'
            raise AdoptConflict({'type': kind, 'id': idea.trip_id, 'trip': idea.trip_id, 'trip_title': idea.trip.title})
        owner = self.request.user
        if Trip.with_drafts.filter(owner=owner, status=Trip.Status.DRAFT).count() >= MAX_DRAFTS:
            raise ValidationError({'detail': f'Höchstens {MAX_DRAFTS} Entwürfe.'})
        notes = '\n'.join(v for v in (idea.note.strip(), f'Reisezeit: {idea.season}' if idea.season.strip() else '',
                                       idea.url) if v)[:5000]
        where = ', '.join(v for v in (idea.place.strip(), idea.country.strip()) if v)
        serializer = TripDraftSerializer(data={'title': idea.title, 'destination': where[:160], 'notes': notes},
                                         context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        draft = serializer.save(owner=owner, status=Trip.Status.DRAFT, start_date=None, end_date=None)
        return {'type': 'draft', 'id': draft.pk, 'trip': draft.pk, 'trip_title': draft.title}

    def handle_exception(self, exc):
        if isinstance(exc, AdoptConflict):
            return Response({'detail': 'Diese Idee ist schon eine Reise oder ein Entwurf.', 'existing': exc.existing}, status=409)
        return super().handle_exception(exc)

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


class AdoptConflict(Exception):
    def __init__(self, existing: dict):
        super().__init__('adopt conflict')
        self.existing = existing


class IdeaAdoptSerializer(serializers.Serializer):
    target = serializers.ChoiceField(choices=['event', 'stay', 'draft'])
    trip = serializers.IntegerField(required=False, min_value=1)
    date = serializers.DateField(required=False)
    time = serializers.TimeField(required=False, allow_null=True, input_formats=['%H:%M'])
    force = serializers.BooleanField(default=False)


def adoption_note(idea) -> str:
    """Notiz und Link der Idee für den Programmpunkt/die Buchung (je höchstens 500 Zeichen) – der Link bleibt ganz."""
    url = idea.url if len(idea.url) < 480 else ''
    room = 500 - (len(url) + 1 if url else 0)
    note = idea.note.strip()
    if len(note) > room:
        note = note[: room - 1].rstrip() + '…'
    return '\n'.join(v for v in (note, url) if v)


def adopted_duplicate(idea, trip, target: str) -> dict | None:
    """Gibt es das in der Reise schon? Aus dieser Idee übernommen – oder ein Eintrag mit gleichem Namen."""
    if target == 'event':
        found = TripEvent.objects.filter(trip=trip).filter(Q(source_idea=idea) | Q(title__iexact=idea.title.strip())).order_by('starts_at').first()
        if found:
            return {'type': 'event', 'id': found.pk, 'trip': trip.pk, 'trip_title': trip.title, 'title': found.title,
                    'from_idea': found.source_idea_id == idea.pk}
        return None
    found = (TripBooking.objects.filter(trip=trip, kind=TripBooking.Kind.STAY)
             .exclude(status=TripBooking.Status.CANCELLED)
             .filter(Q(source_idea=idea) | Q(title__iexact=idea.title.strip()))
             .filter(Q(visibility=TripBooking.Visibility.TRIP) | Q(created_by=idea.owner)).first())
    if found:
        return {'type': 'stay', 'id': found.pk, 'trip': trip.pk, 'trip_title': trip.title, 'title': found.title,
                'from_idea': found.source_idea_id == idea.pk}
    return None
