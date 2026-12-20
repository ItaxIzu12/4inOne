"""Travel R5 (19.12.2026): eigene Reiseerinnerungen – nur für die Person selbst.

trip-reminders/?trip=<id>   GET  eigene Erinnerungen dieser Reise (nach Zeitpunkt)
trip-reminders/             POST {trip, title, date, time, timezone?, note?}
trip-reminders/<id>/        PATCH, DELETE – nur die eigenen

Wer die Reise sieht, darf eigene Erinnerungen anlegen (wie „Meine Notiz“, auch mit Rolle „Ansehen“). Fremde
Erinnerungen und Reisen ohne Zugriff ergeben 404. Zeitpunkt = Datum und Uhrzeit in `timezone` (Standard: Zone der
Reise, sonst die des Servers); er darf nicht in der Vergangenheit liegen. Zustellung: reisen/push_reminders.py
(`CUSTOM`), Texte für die Glocke: reisen/reminders.py."""

from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import IsAuthenticated

from core.idempotency import idempotent

from .access import trip_id_param, trips_visible_to
from .models import TripReminder
from .view_mixins import PrivateResponseMixin, WriteThrottleMixin

MAX_PER_TRIP = 100
MAX_AHEAD = timedelta(days=3 * 365)


def _zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name or settings.TIME_ZONE)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValidationError({'timezone': 'Unbekannte Zeitzone.'}) from None


class TripReminderSerializer(serializers.ModelSerializer):
    date = serializers.DateField(source='local_date')
    time = serializers.TimeField(source='local_time', format='%H:%M')
    title = serializers.CharField(max_length=120, trim_whitespace=True)
    note = serializers.CharField(max_length=240, required=False, allow_blank=True, trim_whitespace=True)
    timezone = serializers.CharField(max_length=64, required=False, allow_blank=True)

    class Meta:
        model = TripReminder
        fields = ['id', 'trip', 'title', 'date', 'time', 'timezone', 'remind_at', 'note', 'created_at', 'updated_at']
        read_only_fields = ['remind_at', 'created_at', 'updated_at']

    def validate_trip(self, trip):
        if self.instance is not None and trip.pk != self.instance.trip_id:
            raise ValidationError('Die Reise einer Erinnerung lässt sich nicht ändern.')
        if not trips_visible_to(self.context['request'].user).filter(pk=trip.pk).exists():
            raise NotFound()
        return trip

    def validate(self, attrs):
        trip = attrs.get('trip') or self.instance.trip
        day = attrs.get('local_date', self.instance.local_date if self.instance else None)
        clock = attrs.get('local_time', self.instance.local_time if self.instance else None)
        # Immer die tatsächlich verwendete Zone speichern (leer = Zone der Reise, sonst die des Servers), damit Glocke
        # und Push später in derselben Zone rechnen wie hier.
        tz_name = attrs.get('timezone', self.instance.timezone if self.instance else '')
        tz_name = tz_name or trip.timezone or settings.TIME_ZONE
        attrs['timezone'] = tz_name
        at = datetime.combine(day, clock, tzinfo=_zone(tz_name))
        changed = self.instance is None or at != self.instance.remind_at
        now = timezone.now()
        if changed and at <= now:
            raise ValidationError({'time': 'Der Zeitpunkt liegt in der Vergangenheit.'})
        if at > now + MAX_AHEAD:
            raise ValidationError({'date': 'Höchstens drei Jahre im Voraus.'})
        attrs['remind_at'] = at
        return attrs


class TripReminderViewSet(WriteThrottleMixin, PrivateResponseMixin, viewsets.ModelViewSet):
    serializer_class = TripReminderSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        mine = TripReminder.objects.filter(owner=self.request.user, trip__in=trips_visible_to(self.request.user))
        if self.action == 'list':
            trip_id = trip_id_param(self.request.query_params.get('trip'))
            if trip_id is None:
                raise ValidationError({'trip': 'Bitte eine Reise angeben.'})
            mine = mine.filter(trip_id=trip_id)
        return mine.order_by('remind_at', 'id')

    @idempotent('reisen.trip_reminder.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        trip = serializer.validated_data['trip']
        if TripReminder.objects.filter(trip=trip, owner=self.request.user).count() >= MAX_PER_TRIP:
            raise ValidationError({'detail': f'Höchstens {MAX_PER_TRIP} eigene Erinnerungen je Reise.'})
        serializer.save(owner=self.request.user)
