"""Was Sparziele in einem Monat vom Restbudget reservieren.

Zwei Quellen:
- tatsächlich Gespartes (`SavingsContribution`, datiert),
- die geplante Sparrate eines Ziels (`monthly_amount` im Zeitraum `plan_month` ..).

Pro Ziel und Monat zählt der GRÖSSERE der beiden Werte, damit nichts doppelt
abgezogen wird: Hast du im Plan-Monat 80 € statt der geplanten 50 € gespart, zählen
80 €; hast du noch nichts gebucht, bleiben die geplanten 50 € reserviert.

Die Rate endet von selbst, sobald das Ziel erreicht wäre: es wird nie mehr
reserviert als noch fehlt. Das rechnen wir Monat für Monat ab dem Planstart nach
(`_simulate`), so bleiben auch vergangene Monate stabil und ändern sich nicht,
wenn das Ziel später erreicht wird. Erreichte Ziele reservieren nichts mehr
(nur tatsächlich Gespartes zählt). Pausierte Ziele zählen in der Sparplanung gar nicht:
Gespartes und Rate sind frei, bis das Ziel wieder aktiv ist.

Ziele OHNE Rate halten ihr bisher Gespartes in jedem Monat ihres Zeitraums zurück: 450 € gespart,
gültig ab September bis auf Weiteres, zählen in der Sparplanung von September, Oktober, November … je um 450 €.
Endet der Zeitraum, wird das Ziel pausiert oder gelöscht, ist das Geld wieder frei.

Es wird nichts automatisch in „Bereits gespart“ gebucht — die Rate ist eine
sichtbare Reservierung, keine stille Datenänderung."""

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Sum
from django.db.models.functions import TruncMonth

from .models import SavingsContribution, SavingsGoal

ZERO = Decimal('0.00')
MAX_PLAN_MONTHS = 1200  # 100 Jahre — Schutz vor endlosen Schleifen bei kaputten Daten


def _next_month(day: date) -> date:
    return date(day.year + (day.month == 12), day.month % 12 + 1, 1)


def _in_period(goal: SavingsGoal, month: date) -> bool:
    if goal.plan_month is None or month < goal.plan_month:
        return False
    if goal.plan_open_ended:
        return True
    return month <= (goal.plan_end_month or goal.plan_month)


def contribution_date(goal: SavingsGoal, today: date) -> date:
    """Wann eine Einzahlung ins Ziel zählt: heute — aber innerhalb des Zeitraums, für den das Ziel gilt.
    Ein Ziel für Oktober zählt in der Sparplanung im Oktober, auch wenn du es schon im September anlegst."""
    if goal.plan_month is None:
        return today
    if today < goal.plan_month:
        return goal.plan_month
    if not goal.plan_open_ended:
        last_month = goal.plan_end_month or goal.plan_month
        end = _next_month(last_month).replace(day=1)
        if today >= end:
            return end - timedelta(days=1)
    return today


def _simulate(goal: SavingsGoal, by_month: dict[date, Decimal], month: date) -> tuple[Decimal, Decimal]:
    """(Wirkung dieses Monats, davon nur geplant) für ein Ziel mit Sparrate."""
    actual_in_month = by_month.get(month, ZERO)
    if not _in_period(goal, month):
        return actual_in_month, ZERO
    # Bereits Gespartes vor dem Planstart zählt für „wie viel fehlt noch“.
    running = sum((v for m, v in by_month.items() if m < goal.plan_month), ZERO)
    cursor, steps = goal.plan_month, 0
    while steps < MAX_PLAN_MONTHS:
        in_period = _in_period(goal, cursor)
        actual = by_month.get(cursor, ZERO)
        planned = min(goal.monthly_amount, max(goal.target_amount - running, ZERO)) if in_period else ZERO
        effect = max(planned, actual)
        if cursor == month:
            return effect, max(planned - actual, ZERO)
        running += effect
        cursor, steps = _next_month(cursor), steps + 1
    return actual_in_month, ZERO


def _held(goal: SavingsGoal, by_month: dict[date, Decimal], month: date) -> Decimal:
    """Bis Monatsende Gespartes eines Ziels ohne Rate — nur in den Monaten, in denen das Ziel gilt."""
    if not _in_period(goal, month):
        return ZERO
    end = _next_month(month)
    return max(sum((v for m, v in by_month.items() if m < end), ZERO), ZERO)


class SavingsPlanner:
    """Lädt die Sparziele und Einzahlungen einer Person einmal und rechnet damit beliebig
    viele Monate — für die Vorschau über mehrere Monate nötig, ohne jedes Mal neu zu laden."""

    def __init__(self, owner):
        self.monthly: dict[int, dict[date, Decimal]] = defaultdict(dict)
        rows = (
            SavingsContribution.objects.filter(owner=owner)
            .annotate(m=TruncMonth('date'))
            .values('goal_id', 'm')
            .annotate(total=Sum('amount'))
        )
        for row in rows:
            month = row['m'].date() if hasattr(row['m'], 'date') and not isinstance(row['m'], date) else row['m']
            self.monthly[row['goal_id']][month] = row['total']
        self.goals = list(SavingsGoal.objects.filter(owner=owner, currency='EUR'))
        # Ausgegeben + geplant je Monat (calculation.available_for_month) — hängt nur an Ausgaben, nicht an Sparzielen;
        # einmal je Monat rechnen, auch wenn Warnungen denselben Monat mehrfach prüfen.
        self.committed: dict[date, Decimal] = {}

    def for_month(self, month_start: date) -> tuple[Decimal, Decimal]:
        """(insgesamt zurückgelegt, davon nur geplant) für den Monat — Summe über alle Ziele."""
        total, planned_part = ZERO, ZERO
        for goal in self.goals:
            if goal.status in ('PAUSED', 'ARCHIVED'):
                continue  # pausiert: das Geld ist frei, weder Gespartes noch Rate zählen in der Sparplanung
            by_month = self.monthly.get(goal.pk, {})
            if goal.monthly_amount and goal.status == 'ACTIVE':
                effect, planned_only = _simulate(goal, by_month, month_start)
            elif goal.plan_month is not None:
                # Ohne Sparrate hält das Ziel sein Gespartes in JEDEM Monat seines Zeitraums zurück (Stand Monatsende).
                effect = _held(goal, by_month, month_start)
                planned_only = ZERO
            else:
                effect, planned_only = by_month.get(month_start, ZERO), ZERO
            total += effect
            planned_part += planned_only
        return total, planned_part


def reserved_for_month(owner, month_start: date) -> tuple[Decimal, Decimal]:
    return SavingsPlanner(owner).for_month(month_start)
