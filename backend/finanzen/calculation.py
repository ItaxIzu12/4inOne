"""Financial Calculation Standard (docs/FINANZEN_V1.md § 6, D22): die EINZIGE Stelle, an der Kennzahlen der privaten
Finanzen entstehen — Monatsübersicht, Jahresstand, „Heute“ (connections/today.py), Sparplan-Warnungen und die Vorschau
vor dem Speichern eines Sparziels. Andere Module rechnen nicht selbst, sondern rufen diese Funktionen auf.

Grundformel eines Monats (BUDGETS_V1, D17): Noch verfügbar = Monatsbudget − ausgegeben − geplant − Sparreservierungen.
Einnahmen erhöhen „Noch verfügbar“ nie. Jede Ausgabe steht in genau EINEM Topf: ausgegeben (bis heute gebucht) oder
geplant (Buchung mit späterem Datum, wiederkehrender Posten, verbundener Vertrag, Reisebudget).

Das Sparmodell selbst (was ein Ziel in einem Monat reserviert) steht in savings.py."""
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Q, Sum
from django.utils import timezone

from .models import Category, MonthlyBudget, Transaction
from .savings import SavingsPlanner, _next_month
from .services import month_bounds

ZERO = Decimal('0.00')


def money(value):
    """Geldbetrag für die API: String mit genau zwei Nachkommastellen."""
    return format(value or ZERO, '.2f')


def recurring_key(note: str, category_id) -> str:
    """Dieselbe Zuordnung wie die Liste „Wiederkehrende Ausgaben“ im Frontend (finance-tabs.ts recurringItems):
    gleiche Notiz (ohne Groß-/Kleinschreibung) und gleiche Kategorie."""
    return f'{(note or "").strip().lower()}|{category_id or ""}'


def recurring_planned(user, start, end, month_rows) -> list[dict]:
    """Geplante wiederkehrende Ausgaben: was als „Kommt jeden Monat wieder“ markiert ist und in diesem Monat noch
    NICHT gebucht wurde, wird als geplant vom Restbudget abgezogen — ohne eine Buchung anzulegen (Regel ≠ Instanz).

    - Nur für den laufenden und künftige Monate; Vergangenes bleibt, wie es war.
    - Es zählt die jüngste Buchung vor diesem Monat je Posten. Ist sie nicht (mehr) als wiederkehrend markiert,
      endet die Vormerkung.
    - Wird der Posten in diesem Monat gebucht (gleiche Notiz und Kategorie), ersetzt die Buchung die Vormerkung —
      nie doppelt gezählt."""
    if start < timezone.localdate().replace(day=1):
        return []
    earlier = Transaction.objects.filter(owner=user, type='EXPENSE', currency='EUR', datum__lt=start)
    marked_rows = list(earlier.filter(recurring=True).values_list('description', 'category_id'))
    marked = {recurring_key(note, cat) for note, cat in marked_rows}
    if not marked:
        return []
    # Nur Buchungen derselben Kategorien laden (inkl. ohne Kategorie), dann je Posten die jüngste.
    categories = {cat for _, cat in marked_rows if cat is not None}
    candidates = earlier.filter(Q(category_id__in=categories) | Q(category__isnull=True)).only(
        'description', 'category_id', 'datum', 'amount', 'recurring'
    )
    latest: dict[str, Transaction] = {}
    for row in candidates:
        key = recurring_key(row.description, row.category_id)
        if key in marked and (key not in latest or (row.datum, row.pk) > (latest[key].datum, latest[key].pk)):
            latest[key] = row
    booked = {recurring_key(note, cat) for note, cat in month_rows.filter(type='EXPENSE').values_list('description', 'category_id')}
    planned = []
    for key, row in latest.items():
        if row.recurring and key not in booked:
            planned.append({'kind': 'RECURRING', 'key': key, 'id': None, 'source_id': row.pk,
                            'title': row.description.strip() or 'Wiederkehrend', 'category': row.category_id,
                            'amount': row.amount, 'date': _same_day_in(start, row.datum)})
    planned.sort(key=lambda item: (-item['amount'], item['title']))
    return planned


def _same_day_in(month_start, source):
    """Erwartetes Datum einer wiederkehrenden Ausgabe: derselbe Tag wie zuletzt, am Monatsende gekappt (31. → 30.).
    Reines Datum — keine Uhrzeit, also keine Zeitzonenverschiebung."""
    _, end = month_bounds(month_start)
    last_day = (end - timedelta(days=1)).day
    return month_start.replace(day=min(source.day, last_day))


def month_rows(user, start, end):
    """Die Buchungen eines Monats, über die alle Summen laufen: nur eigene, nur EUR, ohne gelöschte (Manager)."""
    return Transaction.objects.filter(owner=user, datum__gte=start, datum__lt=end, currency='EUR')


def month_spending(user, start, end, rows=None) -> dict:
    """Der Ausgaben-Teil eines Monats — unabhängig von Budget und Sparzielen, daher für viele Sparplan-Varianten
    wiederverwendbar (goal_change_warning).

    - expense: alle Ausgaben des Monats (auch mit späterem Datum),
    - planned: geplante Posten (planned_expenses: spätere Buchungen, wiederkehrend, Verträge, Reisen),
    - spent: bis heute gebuchte Ausgaben = expense − Buchungen mit späterem Datum.
    Jede Ausgabe steht in genau EINEM der Töpfe spent/planned."""
    rows = month_rows(user, start, end) if rows is None else rows
    expense = rows.filter(type='EXPENSE').aggregate(total=Sum('amount'))['total'] or ZERO
    planned_items = planned_expenses(user, start, end, rows)
    planned = sum((item['amount'] for item in planned_items), ZERO)
    spent = expense - sum((i['amount'] for i in planned_items if i['kind'] == 'TRANSACTION'), ZERO)
    return {'rows': rows, 'expense': expense, 'spent': spent, 'planned': planned, 'planned_items': planned_items}


def month_figures(user, start, end, planner: SavingsPlanner | None = None) -> dict:
    """Die Kennzahlen eines Monats der PRIVATEN Finanzen für Übersicht, Jahresstand und „Heute“.
    Noch verfügbar = Monatsbudget − ausgegeben − geplant − Sparreservierungen; Einnahmen bleiben separat."""
    spending = month_spending(user, start, end)
    rows = spending['rows']
    income = rows.filter(type='INCOME').aggregate(total=Sum('amount'))['total'] or ZERO
    budget = MonthlyBudget.for_month(user, start)
    planner = planner or SavingsPlanner(user)  # mehrere Monate (Jahresstand): einmal laden, mehrfach rechnen
    saved, saved_planned = planner.for_month(start)
    available = available_amount(budget, spending['spent'] + spending['planned'], saved)
    return {**spending, 'income': income, 'budget': budget, 'planner': planner,
            'saved': saved, 'saved_planned': saved_planned, 'available': available}


def available_amount(budget, committed: Decimal, saved: Decimal) -> Decimal | None:
    """FCS § 6.2 „Noch verfügbar“: Budget − (ausgegeben + geplant) − Sparreservierungen; ohne Budget None."""
    return budget.amount - committed - saved if budget else None


def planned_expenses(user, start, end, rows) -> list[dict]:
    """Alle geplanten Ausgaben eines Monats, nach Datum: echte Transaktionen mit Datum nach heute (sie werden an
    ihrem Datum ohne Zutun zu „ausgegeben“) und wiederkehrende Posten (recurring_planned, nur berechnet).

    „Geplant“ ist bewusst NICHT „vorgemerkt/pending“: Das bleibt für echte, noch nicht verbuchte Bankumsätze frei."""
    today = timezone.localdate()
    dated = [
        {'kind': 'TRANSACTION', 'key': recurring_key(t.description, t.category_id), 'id': t.pk, 'source_id': None,
         'title': t.description.strip(), 'category': t.category_id, 'amount': t.amount, 'date': t.datum}
        for t in rows.filter(type='EXPENSE', datum__gt=today).only('description', 'category_id', 'amount', 'datum')
    ]
    from core import registry

    # Abgeleitete Planwerte aus der Connection Engine (angemeldet in connections/apps.py, core/registry.py ›
    # PLANNED_EXPENSES): verbundene Verträge (CON-01) und Reisebudgets (R3) — nur berechnet, nie gebucht.
    # Ein verbundener Vertrag ist die Quelle: er ersetzt eine gleichnamige wiederkehrende Planung (sonst doppelt).
    derived = [source(user, start, end, rows) for source in registry.hooks(registry.PLANNED_EXPENSES)]
    covered = {item['title'].strip().casefold() for replaces, items in derived if replaces for item in items}
    recurring = [item for item in recurring_planned(user, start, end, rows) if item['title'].strip().casefold() not in covered]
    items = dated + recurring + [item for _, part in derived for item in part]
    items.sort(key=lambda i: (i['date'], i['title'].lower(), i['id'] or 0))
    return items


def budget_categories(user, figures) -> list[dict]:
    """Kategorie-Budgets eines Monats, serverseitig: Limit, ausgegeben, geplant, verfügbar — eine Abfrage für die
    Ausgaben, die geplanten Posten kommen aus month_figures (kein N+1)."""
    categories = list(Category.objects.filter(owner=user, monthly_goal__gt=0).order_by('name'))
    if not categories:
        return []
    today = timezone.localdate()
    spent = dict(
        figures['rows'].filter(type='EXPENSE', datum__lte=today).values('category_id')
        .annotate(total=Sum('amount')).values_list('category_id', 'total')
    )
    planned: dict[int, Decimal] = {}
    for item in figures['planned_items']:
        planned[item['category']] = planned.get(item['category'], ZERO) + item['amount']
    result = []
    for category in categories:
        s, p = spent.get(category.pk) or ZERO, planned.get(category.pk, ZERO)
        result.append({'id': category.pk, 'name': category.name, 'color': category.color,
                       'limit': money(category.monthly_goal), 'spent': money(s), 'planned': money(p),
                       'available': money(category.monthly_goal - s - p)})
    return result


PLAN_HORIZON_MONTHS = 12


def available_for_month(owner, month: date, planner: 'SavingsPlanner | None' = None):
    """(Noch verfügbar, davon nur geplante Sparraten) für einen Monat — exakt dieselbe Rechnung wie month_figures.

    Bis 28.11.2026 zog diese Warn-Rechnung nur wiederkehrende Posten ab, nicht verbundene Verträge und Reisebudgets;
    die Sparplan-Warnung konnte dann „passt“ melden, obwohl die Übersicht weniger verfügbar zeigte (FCS § 6.5 Nr. 6).
    Der Ausgaben-Teil hängt nicht an Sparzielen und wird je Monat im Planner zwischengespeichert."""
    planner = planner or SavingsPlanner(owner)
    saved, planned = planner.for_month(month)
    budget = MonthlyBudget.for_month(owner, month)
    if budget is None:
        return None, planned
    first, last = month_bounds(month)
    if first not in planner.committed:
        spending = month_spending(owner, first, last)
        planner.committed[first] = spending['spent'] + spending['planned']
    return available_amount(budget, planner.committed[first], saved), planned


def plan_alert(owner, start: date, planner: SavingsPlanner | None = None, months: int = PLAN_HORIZON_MONTHS):
    """Der erste Monat (ab `start`, höchstens `months` Monate weit), in dem das Monatsbudget nicht
    für alle Sparraten reicht — sonst None.

    Nur Monate, in denen wirklich eine Rate reserviert ist und ein Monatsbudget existiert; ein Minus allein durch
    Ausgaben ist Sache der normalen Überschreitungs-Meldung. Rein zur Warnung: es wird nichts verändert."""
    planner = planner or SavingsPlanner(owner)
    cursor = start
    for _ in range(months):
        available, planned = available_for_month(owner, cursor, planner)
        if planned > 0 and available is not None and available < 0:
            return {'month': cursor.strftime('%Y-%m'), 'over': format(-available, '.2f'), 'planned': format(planned, '.2f')}
        cursor = _next_month(cursor)
    return None


def goal_change_warning(owner, apply):
    """Vorschau: Was würde eine Änderung an einem Sparziel bewirken — bevor sie gespeichert wird?

    `apply` führt die Änderung aus (Ziel anlegen oder ändern, samt Einzahlung). Sie läuft in einer
    Transaktion, die danach IMMER zurückgerollt wird: es bleibt nichts in der Datenbank zurück.

    Gewarnt wird nur, wenn die Änderung die Lage verschlechtert:
    - `month_over`: in einem der nächsten Monate (ab heute) reicht das Restbudget danach nicht,
    - `plan_alert`: in einem der nächsten Monate reicht das Monatsbudget nicht für alle Sparraten.
    Ohne Monatsbudget gibt es keine Deckungsprüfung."""
    from django.db import transaction

    month = timezone.localdate().replace(day=1)
    months = [month]
    for _ in range(PLAN_HORIZON_MONTHS - 1):
        months.append(_next_month(months[-1]))
    # Ein Planner je Stand (vorher/nachher) statt einem je Monat; Ausgaben und geplante Posten hängen nicht am Sparziel
    # und werden für „nachher“ übernommen.
    before_plan = SavingsPlanner(owner)
    before_available = [available_for_month(owner, m, before_plan)[0] for m in months]
    before_alert = plan_alert(owner, month, before_plan)

    class _Rollback(Exception):
        pass

    try:
        with transaction.atomic():
            apply()
            after_plan = SavingsPlanner(owner)
            after_plan.committed = before_plan.committed
            after_rows = [available_for_month(owner, m, after_plan) for m in months]
            after_available = [row[0] for row in after_rows]
            after_planned = [row[1] for row in after_rows]
            after_alert = plan_alert(owner, month, after_plan)
            raise _Rollback
    except _Rollback:
        pass

    # Erster Monat (ab heute), in dem das verfügbare Budget nach der Änderung nicht reicht — und schlechter ist als vorher.
    month_over = None
    for m, before, after, planned in zip(months, before_available, after_available, after_planned):
        if m != month and planned > 0:
            continue  # Monate mit Sparrate meldet die Sparraten-Warnung
        if after is not None and after < 0 and (before is None or after < before):
            month_over = {'month': m.strftime('%Y-%m'), 'over': format(-after, '.2f')}
            break
    alert = None
    if after_alert is not None and (
        before_alert is None
        or Decimal(after_alert['over']) > Decimal(before_alert['over'])
        or after_alert['month'] < before_alert['month']
    ):
        alert = after_alert
    return {'month_over': month_over, 'plan_alert': alert}
