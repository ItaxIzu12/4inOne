"""Home Phase 07 (13.12.2026): Inventar, Garantie/Gewährleistung, Wartung und Dokumente.

Verbindlich beschrieben in docs/home/HOME_INVENTORY_MANAGEMENT.md, HOME_WARRANTY_MANAGEMENT.md,
HOME_MAINTENANCE_MANAGEMENT.md und HOME_DOCUMENT_SECURITY.md.

- Ein Gegenstand ist ein `FolderEntry` der Art „geraet“ (Möbel, Haushaltsgerät, Elektronik, Sonstiges).
- Fristen (`AssetCoverage`) werden so gespeichert, wie die Person sie einträgt. Lumiknot rechnet keine gesetzliche
  Gewährleistung aus und sagt nie, ob ein Anspruch besteht.
- Wartungen (`MaintenancePlan`) nutzen die Wiederholungsregeln aus Home Phase 04 (haushalt/recurrence.py).
- Die früheren Felder am Gerät (`warranty_end_date`, `maintenance_*`, `last_maintenance`) sind Spiegel: `sync_mirrors`
  schreibt sie aus den neuen Tabellen, `apply_legacy` übersetzt Schreibzugriffe der alten API in einen „Altplan“ bzw.
  eine „Altgarantie“ (`legacy=True`). So lesen Heute, Verbindungen und Finanzen unverändert weiter.
"""

from __future__ import annotations

import logging
import os
import time
import uuid
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Max, Min
from django.utils import timezone

from core.currencies import CURRENCIES

from . import recurrence
from .models import AssetCoverage, FolderAttachment, FolderEntry, MaintenancePlan, MaintenanceRecord

logger = logging.getLogger(__name__)

MAX_PRICE = Decimal('99999999.99')
MAX_COVERAGES = 20  # je Gegenstand
MAX_PLANS = 20  # je Gegenstand
MAX_DOCUMENTS = 30  # je Gegenstand (vorher 10 Fotos/PDF)
MAX_INTERVAL_DAYS = 730
MAX_INTERVAL_MONTHS = 120  # z. B. Schornstein alle 5 Jahre, Elektroprüfung alle 10 Jahre
MAX_BACKDATE_YEARS = 30
COVERAGE_WARN_DAYS = 60
MAINTENANCE_WARN_DAYS = 14
ORPHAN_MIN_AGE_SECONDS = 3600  # frische Dateien eines laufenden Uploads nie anfassen


class InventoryError(ValueError):
    def __init__(self, message: str, field: str = 'non_field_errors', code: str = 'invalid'):
        super().__init__(message)
        self.message, self.field, self.code = message, field, code


# ---------------------------------------------------------------------------
# Prüfungen
# ---------------------------------------------------------------------------


def validate_price(value: Decimal | None, field: str = 'purchase_price') -> Decimal | None:
    if value is None:
        return None
    if value < 0:
        raise InventoryError('Der Betrag darf nicht negativ sein.', field)
    if value > MAX_PRICE:
        raise InventoryError('Der Betrag ist zu groß.', field)
    if value != value.quantize(Decimal('0.01')):
        raise InventoryError('Bitte höchstens zwei Nachkommastellen angeben.', field)
    return value


def validate_currency(code: str, field: str = 'purchase_currency') -> str:
    code = (code or '').strip().upper()
    if code and code not in CURRENCIES:
        raise InventoryError('Diese Währung kennt Lumiknot nicht.', field)
    return code


def validate_past_day(value: date | None, field: str, label: str) -> date | None:
    """Kauf- und Erledigungsdaten: nicht in der Zukunft, nicht unplausibel weit zurück."""
    if value is None:
        return None
    today = timezone.localdate()
    if value > today:
        raise InventoryError(f'{label} darf nicht in der Zukunft liegen.', field)
    if value.year < today.year - MAX_BACKDATE_YEARS:
        raise InventoryError(f'{label} liegt zu weit zurück.', field)
    return value


def validate_interval(mode: str, days: int | None, months: int | None) -> tuple[int | None, int | None]:
    if mode == MaintenancePlan.Mode.ONCE:
        return None, None
    if bool(days) == bool(months):
        raise InventoryError('Bitte genau ein Intervall angeben (Tage oder Monate).', 'interval')
    if days and not 1 <= days <= MAX_INTERVAL_DAYS:
        raise InventoryError(f'Das Intervall muss zwischen 1 und {MAX_INTERVAL_DAYS} Tagen liegen.', 'interval')
    if months and not 1 <= months <= MAX_INTERVAL_MONTHS:
        raise InventoryError(f'Das Intervall muss zwischen 1 und {MAX_INTERVAL_MONTHS} Monaten liegen.', 'interval')
    return days or None, months or None


# ---------------------------------------------------------------------------
# Zustände
# ---------------------------------------------------------------------------


def coverage_state(coverage: AssetCoverage, today: date | None = None) -> str:
    """'abgelaufen' (Ende vor heute) · 'bald' (bis 60 Tage) · 'aktiv' · 'kuenftig' (Beginn in der Zukunft)."""
    today = today or timezone.localdate()
    if coverage.end_date < today:
        return 'abgelaufen'
    if coverage.start_date and coverage.start_date > today:
        return 'kuenftig'
    return 'bald' if (coverage.end_date - today).days <= COVERAGE_WARN_DAYS else 'aktiv'


def maintenance_state(plan: MaintenancePlan, today: date | None = None) -> str:
    """'ueberfaellig' · 'bald' (bis 14 Tage) · 'geplant' · 'erledigt' (einmalig und erledigt) · 'ohne_termin'."""
    today = today or timezone.localdate()
    if plan.next_due is None:
        return 'erledigt' if plan.last_done else 'ohne_termin'
    if plan.next_due < today:
        return 'ueberfaellig'
    return 'bald' if (plan.next_due - today).days <= MAINTENANCE_WARN_DAYS else 'geplant'


def is_active(entry: FolderEntry) -> bool:
    return entry.archived_at is None and entry.status != FolderEntry.Status.RETIRED


# ---------------------------------------------------------------------------
# Spiegel der früheren Felder
# ---------------------------------------------------------------------------


def sync_mirrors(entry: FolderEntry) -> None:
    """Früheste offene Wartung, letzte Wartung, Intervall des Altplans und späteste Herstellergarantie zurück an das
    Gerät schreiben – nur wenn sich etwas ändert."""
    plans = MaintenancePlan.objects.filter(entry=entry, archived_at__isnull=True)
    aggregate = plans.aggregate(due=Min('next_due'), last=Max('last_done'))
    legacy = plans.filter(legacy=True).first()
    warranty = AssetCoverage.objects.filter(entry=entry, kind=AssetCoverage.Kind.GUARANTEE).aggregate(end=Max('end_date'))['end']
    values = {
        'maintenance_due_date': aggregate['due'],
        'last_maintenance': aggregate['last'],
        'maintenance_interval_months': legacy.interval_months if legacy else None,
        'warranty_end_date': warranty,
    }
    changed = [field for field, value in values.items() if getattr(entry, field) != value]
    if changed:
        for field in changed:
            setattr(entry, field, values[field])
        FolderEntry.objects.filter(pk=entry.pk).update(**{f: values[f] for f in changed})


def apply_legacy(entry: FolderEntry, data: dict, user) -> None:
    """Schreibzugriffe der alten Felder (alte Oberfläche, Datenimport, ältere Clients) in Altplan/Altgarantie
    übersetzen. Wer die neuen Tabellen nutzt, schickt diese Felder nicht."""
    if entry.kind != FolderEntry.Kind.DEVICE:
        return
    if 'warranty_end_date' in data:
        end = data['warranty_end_date']
        legacy = AssetCoverage.objects.filter(entry=entry, legacy=True).first()
        if end is None and legacy is not None:
            legacy.delete()
        elif end is not None and legacy is not None:
            legacy.end_date = end
            legacy.save(update_fields=['end_date', 'updated_at'])
        elif end is not None:
            AssetCoverage.objects.create(entry=entry, kind=AssetCoverage.Kind.GUARANTEE, title='Garantie', end_date=end,
                                         start_date=entry.purchase_date if entry.purchase_date and entry.purchase_date <= end else None,
                                         legacy=True, created_by=user)
    keys = {'maintenance_interval_months', 'maintenance_due_date', 'last_maintenance'}
    if keys & set(data):
        legacy = MaintenancePlan.objects.filter(entry=entry, legacy=True).first()
        months = data.get('maintenance_interval_months', legacy.interval_months if legacy else None)
        due = data.get('maintenance_due_date', legacy.next_due if legacy else None)
        last = data.get('last_maintenance', legacy.last_done if legacy else None)
        if not months and not due:
            if legacy is not None:
                legacy.archived_at = timezone.now()
                legacy.legacy = False
                legacy.save(update_fields=['archived_at', 'legacy', 'updated_at'])
        else:
            mode = MaintenancePlan.Mode.COMPLETION if months else MaintenancePlan.Mode.ONCE
            if legacy is None:
                legacy = MaintenancePlan(entry=entry, title='Wartung', legacy=True, created_by=user)
            legacy.mode, legacy.interval_months, legacy.interval_days = mode, months or None, None
            legacy.next_due, legacy.last_done = due, last
            legacy.save()
    sync_mirrors(entry)


# ---------------------------------------------------------------------------
# Wartung
# ---------------------------------------------------------------------------


def next_after_completion(plan: MaintenancePlan, done_on: date) -> date | None:
    """Nächste Fälligkeit nach einer Erledigung (Regeln aus Home Phase 04)."""
    if plan.mode == MaintenancePlan.Mode.ONCE:
        return None
    if plan.mode == MaintenancePlan.Mode.COMPLETION:
        return recurrence.after_completion(done_on, plan.interval_days, plan.interval_months)
    # Nach Kalender: nächster regulärer Termin nach dem späteren von bisheriger Fälligkeit und Erledigungstag –
    # verspätetes Erledigen verschiebt die Serie nicht, verpasste Termine werden nicht nachgeholt.
    start = plan.start_date or plan.next_due or done_on
    after = max(plan.next_due or done_on, done_on)
    return recurrence.next_calendar(start, '', plan.interval_days, plan.interval_months, after)


def preview(plan: MaintenancePlan, count: int = 3) -> list[date]:
    if plan.mode == MaintenancePlan.Mode.ONCE or plan.next_due is None:
        return [plan.next_due] if plan.next_due else []
    mode = recurrence.CALENDAR if plan.mode == MaintenancePlan.Mode.CALENDAR else recurrence.COMPLETION
    return recurrence.preview(plan.start_date or plan.next_due, '', plan.interval_days, plan.interval_months, mode,
                              plan.next_due, min(plan.next_due, timezone.localdate()), count)


@dataclass
class Completion:
    record: MaintenanceRecord
    created: bool


def complete(plan_id: int, household_id: int, user, *, done_on: date, cost: Decimal | None, currency: str,
             performed_by: str, note: str, request_id: uuid.UUID | None) -> Completion:
    """Wartung erledigt: Historieneintrag + nächste Fälligkeit, unter Sperre des Plans. Dieselbe `request_id` noch
    einmal liefert den vorhandenen Eintrag (Doppeltipp, Netzabbruch)."""
    if request_id is not None:
        known = MaintenanceRecord.objects.filter(household_id=household_id, request_id=request_id).first()
        if known is not None:
            return Completion(known, False)
    try:
        with transaction.atomic():
            plan = (MaintenancePlan.objects.select_for_update(of=('self',)).select_related('entry')
                    .get(pk=plan_id, entry__household_id=household_id))
            if plan.archived_at is not None:
                raise InventoryError('Diese Wartung ist archiviert.', code='archived')
            if plan.entry.archived_at is not None:
                raise InventoryError('Der Gegenstand ist archiviert.', code='archived')
            record = MaintenanceRecord.objects.create(
                household_id=household_id, entry=plan.entry, plan=plan, plan_title=plan.title, done_on=done_on,
                due_date=plan.next_due, cost=cost, currency=currency if cost is not None else '', performed_by=performed_by,
                note=note, request_id=request_id, previous_next_due=plan.next_due, previous_last_done=plan.last_done,
                created_by=user, created_by_name=(getattr(user, 'first_name', '') or getattr(user, 'email', ''))[:150],
            )
            plan.last_done = max(plan.last_done, done_on) if plan.last_done else done_on
            plan.next_due = next_after_completion(plan, done_on)
            plan.version += 1
            plan.save(update_fields=['last_done', 'next_due', 'version', 'updated_at'])
            sync_mirrors(plan.entry)
            record.refresh_from_db()  # Betrag in Speicherform (2 Nachkommastellen)
            return Completion(record, True)
    except IntegrityError:
        if request_id is None:
            raise
        known = MaintenanceRecord.objects.filter(household_id=household_id, request_id=request_id).first()
        if known is None:
            raise
        return Completion(known, False)


def undo(record: MaintenanceRecord) -> None:
    """Historieneintrag entfernen. War es der jüngste des Plans, gilt dessen Stand von davor wieder."""
    with transaction.atomic():
        plan = None
        if record.plan_id is not None:
            plan = MaintenancePlan.objects.select_for_update(of=('self',)).get(pk=record.plan_id)
        latest = (MaintenanceRecord.objects.filter(plan_id=record.plan_id).order_by('-created_at', '-id').first()
                  if plan is not None else None)
        entry = record.entry
        was_latest = latest is not None and latest.pk == record.pk  # vor delete(): danach ist record.pk None
        record.delete()
        if plan is not None and was_latest:
            plan.next_due = record.previous_next_due
            plan.last_done = record.previous_last_done
            plan.version += 1
            plan.save(update_fields=['next_due', 'last_done', 'version', 'updated_at'])
        sync_mirrors(entry)


# ---------------------------------------------------------------------------
# Fristen für Heute / Verbindungen
# ---------------------------------------------------------------------------


def deadlines(entry: FolderEntry) -> list[dict]:
    """Garantie-/Gewährleistungsenden und Wartungen eines aktiven Gegenstands. Ohne neue Zeilen (z. B. direkt per
    ORM angelegte Altgeräte) gelten die Spiegelfelder."""
    if not is_active(entry):
        return []
    out = []
    coverages = list(entry.coverages.all())
    plans = [p for p in entry.maintenance_plans.all() if p.archived_at is None]
    if coverages:
        for c in coverages:
            label = {'garantie': 'Garantie endet', 'gewaehrleistung': 'Gewährleistung endet'}.get(c.kind, c.title or 'Frist endet')
            if c.kind == AssetCoverage.Kind.CUSTOM and c.title:
                label = f'{c.title} endet'
            out.append({'art': 'garantie', 'datum': c.end_date, 'titel': f'{label}: {entry.name}', 'ref': f'c{c.pk}'})
    elif entry.warranty_end_date is not None:
        out.append({'art': 'garantie', 'datum': entry.warranty_end_date, 'titel': f'Garantie endet: {entry.name}'})
    if plans:
        for p in plans:
            if p.next_due is not None:
                title = f'Wartung: {entry.name}' if p.legacy or p.title == 'Wartung' else f'{p.title}: {entry.name}'
                out.append({'art': 'wartung', 'datum': p.next_due, 'titel': title, 'ref': f'p{p.pk}'})
    elif entry.maintenance_due_date is not None:
        out.append({'art': 'wartung', 'datum': entry.maintenance_due_date, 'titel': f'Wartung: {entry.name}'})
    return out


# ---------------------------------------------------------------------------
# Dateien
# ---------------------------------------------------------------------------


def remove_file(storage, name: str) -> None:
    try:
        storage.delete(name)
    except OSError:
        # Ohne Pfad im Log: der Speichername enthält die Haushalts-ID
        logger.warning('Datei eines gelöschten Haushaltsdokuments ließ sich nicht entfernen')


def orphaned_files(storage, min_age_seconds: int = ORPHAN_MIN_AGE_SECONDS) -> list[str]:
    """Dateien unter haushalt/ im privaten Speicher, zu denen es keinen Datensatz mehr gibt (z. B. aus einem
    abgebrochenen Upload oder aus der Zeit vor der automatischen Löschung). Frische Dateien bleiben unangetastet."""
    root = 'haushalt'
    try:
        households, _ = storage.listdir(root)
    except (FileNotFoundError, NotADirectoryError):
        return []
    known = set(FolderAttachment.objects.values_list('file', flat=True))
    cutoff = time.time() - min_age_seconds
    out = []
    for household in households:
        try:
            _, names = storage.listdir(f'{root}/{household}')
        except (FileNotFoundError, NotADirectoryError):
            continue
        for name in names:
            path = f'{root}/{household}/{name}'
            if path in known:
                continue
            try:
                if os.path.getmtime(storage.path(path)) > cutoff:
                    continue
            except OSError:
                continue
            out.append(path)
    return out


def remove_orphans(storage, dry_run: bool = False) -> int:
    found = orphaned_files(storage)
    if not dry_run:
        for path in found:
            remove_file(storage, path)
    return len(found)


def upcoming_maintenance(household_id: int, today: date | None = None, days: int = 30) -> list[MaintenancePlan]:
    today = today or timezone.localdate()
    return list(
        MaintenancePlan.objects.filter(
            entry__household_id=household_id, entry__archived_at__isnull=True, archived_at__isnull=True,
            next_due__isnull=False, next_due__lte=today + timedelta(days=days),
        ).exclude(entry__status=FolderEntry.Status.RETIRED).select_related('entry').order_by('next_due', 'id')
    )
