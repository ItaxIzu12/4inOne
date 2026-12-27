"""Rate-Limits für Organisation/Planner (Audit R2, 09.12.2026) – je Person, Zustand im 'throttle'-Cache.

- `organisation_write`: alle schreibenden Anfragen (Termine, Aufgaben, Notizen, Dateien, Listen, Projekte …). Wie bei
  Haushalt und Reisen vor allem Schutz vor einem Frontend-Bug (Endlosschleife), großzügig fürs schnelle Abhaken.
- `organisation_import`: ICS-Import (bis 1000 Zeilen je Anfrage, auch als Vorschau) – eigener, enger Satz.
"""

from rest_framework.permissions import SAFE_METHODS

from core.throttling import LocalCacheThrottle


class _PerUserThrottle(LocalCacheThrottle):
    def get_cache_key(self, request, view):
        ident = request.user.pk if request.user.is_authenticated else self.get_ident(request)
        return self.cache_format % {'scope': self.scope, 'ident': ident}


class OrganisationWriteThrottle(_PerUserThrottle):
    scope = 'organisation_write'


class OrganisationImportThrottle(_PerUserThrottle):
    scope = 'organisation_import'


class WriteThrottleMixin:
    """Lesen bleibt frei; schreiben zählt gegen `organisation_write`. Aktionen können eigene Throttles setzen
    (`throttle_classes` im @action), dann gelten beide."""

    def get_throttles(self):
        own = super().get_throttles()
        if self.request.method in SAFE_METHODS:
            return own
        return [*own, OrganisationWriteThrottle()]
