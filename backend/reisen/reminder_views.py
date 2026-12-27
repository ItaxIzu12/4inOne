"""Travel R4 (18.12.2026): Einstellungen der eigenen Reise-Erinnerungen.

reminder-settings/  GET   {kinds: [{key, label, hint}], settings: {art: {inapp, push}}}
                    PATCH {art: {inapp?, push?}, …} → wie GET

Nur die eigene Person; Werte und Standards in reisen/reminder_prefs.py."""

from __future__ import annotations

from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core.push_views import PushWriteThrottle

from . import reminder_prefs
from .view_mixins import PrivateResponseMixin


def _payload(user) -> dict:
    return {
        'kinds': [{'key': key, 'label': label, 'hint': hint} for key, (label, hint, _, _) in reminder_prefs.KINDS.items()],
        'settings': reminder_prefs.settings_for(user),
    }


class ReminderSettingsView(PrivateResponseMixin, APIView):
    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        return [PushWriteThrottle()] if self.request.method == 'PATCH' else []

    def get(self, request):
        return Response(_payload(request.user))

    def patch(self, request):
        try:
            changes = reminder_prefs.validate(request.data)
        except ValueError as error:
            raise ValidationError({'detail': str(error)}) from None
        reminder_prefs.update(request.user, changes)
        return Response(_payload(request.user))
