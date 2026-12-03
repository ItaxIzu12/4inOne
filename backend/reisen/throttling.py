from core.throttling import LocalCacheThrottle


class ReisenWriteRateThrottle(LocalCacheThrottle):
    """Grenze für schreibende Reisen-Endpunkte (Bestandsanalyse 30.11.2026, Risiko R5) — wie
    haushalt.throttling.HaushaltWriteRateThrottle vor allem Schutz vor einem Frontend-Bug (Endlosschleife), nicht vor
    Angreifern. Großzügig, weil beim Packen viele Häkchen schnell hintereinander gesetzt werden. Pro Nutzer."""

    scope = 'reisen_write'

    def get_cache_key(self, request, view):
        ident = request.user.pk if request.user.is_authenticated else self.get_ident(request)
        return self.cache_format % {'scope': self.scope, 'ident': ident}
