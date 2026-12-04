"""Gemeinsames Verhalten aller Reisen-Views (HTTP-Schicht): Schreib-Limit und keine Zwischenspeicherung privater Daten."""

from __future__ import annotations

from rest_framework.permissions import SAFE_METHODS

from core.converters import ID_PATTERN

from .throttling import ReisenWriteRateThrottle


class WriteThrottleMixin:
    """Schreibende Anfragen begrenzen (reisen_write), Lesen nie."""

    def get_throttles(self):
        if self.request.method in SAFE_METHODS:
            return []
        return [ReisenWriteRateThrottle()]


class SafeLookupMixin:
    """IDs in Detail-Adressen nur als 1–18 Ziffern (core/converters.py): manipulierte IDs ergeben 404, nie 500."""

    lookup_value_regex = ID_PATTERN


class PrivateResponseMixin(SafeLookupMixin):
    """Keine Zwischenspeicherung privater Daten (und über SafeLookupMixin sichere Detail-Adressen – jede Reisen-View
    nutzt diesen Mixin)."""

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store'
        return response
