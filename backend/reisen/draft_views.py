"""Reise-Entwürfe ohne Zeitraum (Reisen V2 E5, docs/DECISIONS.md D36).

drafts/              GET, POST
drafts/<id>/         GET, PATCH, DELETE
drafts/<id>/plan/    POST {start_date, end_date, timezone?} → aus dem Entwurf wird eine Reise (Antwort: die Reise)

Nur die eigenen Entwürfe (fremde: 404). Ein Entwurf hat keine Teilnehmer und keinen Inhalt; erst „Zeitraum festlegen“
macht ihn zur Reise – mit der ersten Teilnahme wie beim Anlegen. Gemerkte Ideen können schon am Entwurf hängen
(TripIdea.trip) und bleiben beim Planen dort.
"""

from __future__ import annotations

from django.db import transaction
from django.db.models import Count
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import Trip, TripParticipant
from .serializers import TripDraftPlanSerializer, TripDraftSerializer, TripSerializer
from .view_mixins import PrivateResponseMixin, WriteThrottleMixin

MAX_DRAFTS = 100


class TripDraftViewSet(WriteThrottleMixin, PrivateResponseMixin, viewsets.ModelViewSet):
    serializer_class = TripDraftSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        return (Trip.with_drafts.filter(owner=self.request.user, status=Trip.Status.DRAFT)
                .annotate(n_ideas=Count('ideas')).order_by('-updated_at', '-id'))

    def perform_create(self, serializer):
        if Trip.with_drafts.filter(owner=self.request.user, status=Trip.Status.DRAFT).count() >= MAX_DRAFTS:
            raise ValidationError({'detail': f'Höchstens {MAX_DRAFTS} Entwürfe.'})
        serializer.save(owner=self.request.user, status=Trip.Status.DRAFT, start_date=None, end_date=None)

    def perform_destroy(self, instance):
        # Ideen bleiben erhalten (TripIdea.trip → SET_NULL), nur der Entwurf verschwindet
        instance.delete()

    @action(detail=True, methods=['post'])
    def plan(self, request, pk=None):
        draft = self.get_object()
        data = TripDraftPlanSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        if not draft.destination.strip():
            raise ValidationError({'destination': 'Bitte gib zuerst ein Reiseziel an – eine Reise braucht ein Ziel.'})
        with transaction.atomic():
            draft.start_date = data.validated_data['start_date']
            draft.end_date = data.validated_data['end_date']
            if data.validated_data.get('timezone'):
                draft.timezone = data.validated_data['timezone']
            draft.status = Trip.Status.PLANNED
            draft.save()
            TripParticipant.objects.get_or_create(trip=draft, user=request.user, defaults={'role': TripParticipant.Role.OWNER})
        trip = Trip.objects.get(pk=draft.pk)
        return Response(TripSerializer(trip, context={'request': request}).data, status=200)
