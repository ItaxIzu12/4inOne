"""Konsistenzprüfung und Wiederherstellung der Connection Engine (Planner Phase 09, 17.12.2026).

Im Normalbetrieb räumen die Signale (connections/signals.py, maintenance_planner.py) sofort auf. Reste entstehen nur an
ihnen vorbei: Raw-SQL, `_raw_delete`, abgebrochene Importe, direkte Eingriffe. Diese Prüfung findet sie und repariert auf
Wunsch – ohne je Quelldaten der Bereiche (Zahlungen, Verträge, Reisen, Termine) anzufassen. Repariert wird nur in den
Tabellen der Engine selbst; jede Reparatur ist idempotent (zweimal laufen lassen ändert nichts mehr).

Ablauf: `report = check()` zählt, `check(fix=True)` repariert und zählt dasselbe. Aufruf über
`manage.py check_connections [--fix]`.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field

from django.db import transaction

from connections import services
from connections.models import (
    AutoAction, AutoLink, AutoLinkEvent, HiddenDerivedItem, MaintenanceEventLink, MaintenanceEventStatus,
)
from connections.registry import KINDS

CHUNK = 500  # SQLite begrenzt die Zahl der Parameter


@dataclass
class Report:
    orphan_connections: int = 0
    orphan_auto_links: int = 0
    orphan_hidden_items: int = 0
    stale_maintenance_links: int = 0
    fixed: bool = False
    details: dict[str, list[int]] = field(default_factory=dict)

    @property
    def problems(self) -> int:
        return self.orphan_connections + self.orphan_auto_links + self.orphan_hidden_items + self.stale_maintenance_links

    def as_dict(self) -> dict:
        return {'orphan_connections': self.orphan_connections, 'orphan_auto_links': self.orphan_auto_links,
                'orphan_hidden_items': self.orphan_hidden_items, 'stale_maintenance_links': self.stale_maintenance_links,
                'problems': self.problems, 'fixed': self.fixed}


def _existing(source_type: str, ids: set[int]) -> set[int]:
    """Welche dieser IDs es als Quelle noch gibt (ohne Rechteprüfung – nur zum Aufräumen)."""
    if source_type == 'HOUSEHOLD':
        from core.models import Household

        base = Household._base_manager.all()
    elif source_type in KINDS:
        base = KINDS[source_type].base()
    else:
        return set(ids)  # unbekannte Art: nichts als verwaist melden
    found: set[int] = set()
    ids_list = list(ids)
    for start in range(0, len(ids_list), CHUNK):
        found.update(base.filter(pk__in=ids_list[start:start + CHUNK]).values_list('pk', flat=True))
    return found


def _orphan_auto_links() -> list[AutoLink]:
    from connections.auto_links import SOURCE_TYPE

    by_type: dict[str, set[int]] = defaultdict(set)
    links = list(AutoLink.objects.all().only('id', 'owner_id', 'kind', 'source_id'))
    for link in links:
        by_type[SOURCE_TYPE[link.kind]].add(link.source_id)
    existing = {t: _existing(t, ids) for t, ids in by_type.items()}
    return [l for l in links if l.source_id not in existing[SOURCE_TYPE[l.kind]]]


def _orphan_hidden() -> list[int]:
    by_type: dict[str, set[int]] = defaultdict(set)
    rows = list(HiddenDerivedItem.objects.values_list('id', 'source_type', 'source_id'))
    for _id, source_type, source_id in rows:
        by_type[source_type].add(source_id)
    existing = {t: _existing(t, ids) for t, ids in by_type.items()}
    return [row_id for row_id, source_type, source_id in rows if source_id not in existing[source_type]]


def _stale_maintenance() -> list[MaintenanceEventLink]:
    """Verbindungen Wartung → Termin, deren Termin fehlt, die aber noch als aktiv gelten."""
    from organisation.models import PersonalEvent

    open_states = [s for s in MaintenanceEventStatus.values if s != MaintenanceEventStatus.EVENT_DELETED]
    links = list(MaintenanceEventLink.objects.filter(status__in=open_states, event_id__isnull=False))
    ids = {l.event_id for l in links}
    found: set[int] = set()
    ids_list = list(ids)
    for start in range(0, len(ids_list), CHUNK):
        found.update(PersonalEvent.objects.filter(pk__in=ids_list[start:start + CHUNK]).values_list('pk', flat=True))
    return [l for l in links if l.event_id not in found]


def check(fix: bool = False) -> Report:
    orphan_connections = services.find_orphans()
    orphan_links = _orphan_auto_links()
    orphan_hidden = _orphan_hidden()
    stale = _stale_maintenance()
    report = Report(len(orphan_connections), len(orphan_links), len(orphan_hidden), len(stale), fixed=fix, details={
        'connections': orphan_connections, 'auto_links': [l.pk for l in orphan_links], 'hidden_items': orphan_hidden,
        'maintenance_links': [l.pk for l in stale],
    })
    if not fix:
        return report
    with transaction.atomic():
        services.prune_orphans()
        for link in orphan_links:
            AutoLinkEvent.objects.create(owner_id=link.owner_id, kind=link.kind, source_id=link.source_id,
                                         action=AutoAction.SOURCE_GONE)
        AutoLink.objects.filter(pk__in=[l.pk for l in orphan_links]).delete()
        for start in range(0, len(orphan_hidden), CHUNK):
            HiddenDerivedItem.objects.filter(pk__in=orphan_hidden[start:start + CHUNK]).delete()
    # Termin fehlt: wie beim Löschen im Planner (Status + Protokoll, „Neu eintragen“ wird angeboten)
    from connections import maintenance_planner

    for event_id in {l.event_id for l in stale}:
        maintenance_planner.event_deleted(event_id)
    return report


__all__ = ['Report', 'check']
