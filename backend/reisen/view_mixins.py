"""Gemeinsames Verhalten aller Reisen-Views (HTTP-Schicht): Schreib-Limit und keine Zwischenspeicherung privater Daten."""

from __future__ import annotations

from rest_framework.permissions import SAFE_METHODS

from .throttling import ReisenWriteRateThrottle


class WriteThrottleMixin:
    """Schreibende Anfragen begrenzen (reisen_write), Lesen nie."""

    def get_throttles(self):
        if self.request.method in SAFE_METHODS:
            return []
        return [ReisenWriteRateThrottle()]


class PrivateResponseMixin:
    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store'
        return response
