"""Planner Phase 02 (08.12.2026): gemeinsame API-Regeln für Organisation.

- Pagination nur auf Wunsch (`?page=` oder `?page_size=`): ohne diese Parameter bleibt die Antwort eine Liste wie bisher
  (bestehender API-Vertrag). Mit ihnen: {count, next, previous, results}, höchstens 200 je Seite.
- Suche `?search=` und Sortierung `?ordering=` (nur freigegebene Felder) über die DRF-Filter.
- Archiv: Listen zeigen ohne Angabe nur Aktives; `?archived=1` nur Archiviertes, `?archived=all` alles. Aktionen
  `POST …/{id}/archive/` und `…/restore/`.
- Konkurrierende Änderungen: Wer `version` mitschickt, ändert nur, wenn sie noch aktuell ist – sonst 409 mit
  `current_version`. Ohne `version` gilt „letzte Änderung gewinnt“ (bisheriges Verhalten). Jede Änderung zählt hoch.
- Fehlerformat: unverändert DRF (`{"feld": ["Meldung"]}` bzw. `{"detail": "…"}`); 409 ergänzt `current_version`.
"""

from __future__ import annotations

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import filters, status
from rest_framework.decorators import action
from rest_framework.exceptions import APIException, ErrorDetail, ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response


class OptionalPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = 'page_size'
    max_page_size = 200

    def paginate_queryset(self, queryset, request, view=None):
        if 'page' not in request.query_params and 'page_size' not in request.query_params:
            return None
        return super().paginate_queryset(queryset, request, view)


class VersionConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = 'Der Eintrag wurde inzwischen geändert. Bitte lade ihn neu.'
    default_code = 'version_conflict'

    def __init__(self, current_version: int):
        super().__init__()
        # Zahl bleibt Zahl (DRF würde Details sonst in Text umwandeln)
        self.detail = {'detail': ErrorDetail(self.default_detail, self.default_code), 'current_version': current_version}


SEARCH_FILTERS = [filters.SearchFilter, filters.OrderingFilter]


def next_version(model, instance, request) -> int:
    """Sperrt die Zeile (innerhalb einer Transaktion), prüft eine mitgeschickte `version` und gibt die nächste zurück."""
    current = model.objects.select_for_update().only('version').get(pk=instance.pk).version
    expected = request.data.get('version') if hasattr(request.data, 'get') else None
    if expected not in (None, ''):
        try:
            expected = int(expected)
        except (TypeError, ValueError):
            raise ValidationError({'version': 'Ungültige Version.'})
        if expected != current:
            raise VersionConflict(current)
    return current + 1


class VersionedMixin:
    """perform_update mit Versionsprüfung. Viewsets mit eigener Speicherlogik rufen `save_versioned` auf."""

    def save_versioned(self, serializer, **kwargs):
        with transaction.atomic():
            version = next_version(serializer.Meta.model, serializer.instance, self.request)
            return serializer.save(version=version, **kwargs)

    def perform_update(self, serializer):
        self.save_versioned(serializer)


class ArchiveMixin:
    """Archivieren statt Löschen; Wiederherstellen prüft eindeutige Namen erneut (Datenbank-Constraint)."""

    def filter_archived(self, queryset):
        if self.action != 'list':
            return queryset
        mode = self.request.query_params.get('archived', '')
        if mode == 'all':
            return queryset
        if mode in ('1', 'true'):
            return queryset.filter(archived_at__isnull=False)
        return queryset.filter(archived_at__isnull=True)

    def _set_archived(self, request, value):
        obj = self.get_object()
        with transaction.atomic():
            version = next_version(type(obj), obj, request)
            obj.archived_at = value
            obj.version = version
            try:
                with transaction.atomic():
                    obj.save(update_fields=['archived_at', 'version', 'updated_at'] if hasattr(obj, 'updated_at') else ['archived_at', 'version'])
            except IntegrityError:
                raise ValidationError({'name': 'Ein aktiver Eintrag mit diesem Namen existiert schon.'})
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=['post'])
    def archive(self, request, pk=None):
        return self._set_archived(request, timezone.now())

    @action(detail=True, methods=['post'])
    def restore(self, request, pk=None):
        return self._set_archived(request, None)
