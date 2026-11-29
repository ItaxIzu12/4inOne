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


def rule_hints(user, start, end, today=None) -> dict:
    """FCS § 6.1 Pᵢ und FCS-07 (Spezifikation § 7, `summary/`): Was die Regeln eines Monats zusätzlich sagen.

    - planned_income: offene Vorkommen von Einnahmeregeln im laufenden oder künftigen Monat — nur Anzeige, erhöht nie
      „Noch verfügbar“;
    - not_booked: in vergangenen Monaten fällige, weder bestätigte noch ausgesetzte Vorkommen — Hinweis, zählt nirgends
      (P = 0 für vergangene Monate)."""
    from .recurrence import occurrences_for

    today = today or timezone.localdate()
    occurrences = occurrences_for(user, start, end, today=today)
    if start >= today.replace(day=1):
        income = sum((o.amount for o in occurrences if o.type == 'INCOME' and o.status in ('planned', 'due')), ZERO)
        return {'planned_income': income, 'not_booked': []}
    return {'planned_income': ZERO, 'not_booked': [o for o in occurrences if o.status == 'due']}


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
    # FCS § 6.1: Erstattungen bis heute mindern die tatsächlichen Ausgaben (A = E − F), nie unter 0 (A⁺).
    refunds = rows.filter(type='REFUND', datum__lte=timezone.localdate()).aggregate(total=Sum('amount'))['total'] or ZERO
    planned_items = planned_expenses(user, start, end, rows)
    planned = sum((item['amount'] for item in planned_items), ZERO)
    booked = expense - sum((i['amount'] for i in planned_items if i['kind'] == 'TRANSACTION'), ZERO)
    spent = max(booked - refunds, ZERO)
    return {'rows': rows, 'expense': expense, 'refunds': refunds, 'spent': spent, 'planned': planned,
            'planned_items': planned_items}


def category_spent(rows, today=None) -> dict:
    """Je Kategorie: bis heute gebuchte Ausgaben − Erstattungen (FCS § 6.2), nie unter 0. Erstattungen tragen die
    Kategorie ihrer Ausgabe (beim Speichern übernommen)."""
    today = today or timezone.localdate()
    spent: dict = {}
    for row in rows.filter(type__in=('EXPENSE', 'REFUND'), datum__lte=today).values('category_id', 'type').annotate(total=Sum('amount')):
        sign = 1 if row['type'] == 'EXPENSE' else -1
        spent[row['category_id']] = spent.get(row['category_id'], ZERO) + sign * row['total']
    return {key: max(value, ZERO) for key, value in spent.items()}


def rule_planned(user, start, end) -> list[dict]:
    """Offene Vorkommen wiederkehrender Ausgaben (D21) als „Geplant“ — nur laufender und künftige Monate; gebuchte
    zählen als Transaktion, ausgesetzte gar nicht (FCS § 6.4)."""
    from .recurrence import occurrences_for

    if start < timezone.localdate().replace(day=1):
        return []
    return [{'kind': 'RULE', 'key': f'rule:{o.rule_id}:{o.date.isoformat()}', 'id': None, 'source_id': o.rule_id,
             'title': o.title, 'category': o.category_id, 'amount': o.amount, 'date': o.date}
            for o in occurrences_for(user, start, end) if o.type == 'EXPENSE' and o.status in ('planned', 'due')]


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
    rules = rule_planned(user, start, end)
    # Eine Regel ist wie ein verbundener Vertrag die Quelle: sie ersetzt eine gleichnamige Markierung „wiederkehrend“.
    covered = {item['title'].strip().casefold() for replaces, items in derived if replaces for item in items}
    covered |= {item['title'].strip().casefold() for item in rules}
    recurring = [item for item in recurring_planned(user, start, end, rows) if item['title'].strip().casefold() not in covered]
    items = dated + recurring + rules + [item for _, part in derived for item in part]
    items.sort(key=lambda i: (i['date'], i['title'].lower(), i['id'] or 0))
    return items


def budget_categories(user, figures) -> list[dict]:
    """Kategorie-Budgets eines Monats, serverseitig: Limit, ausgegeben, geplant, verfügbar — eine Abfrage für die
    Ausgaben, die geplanten Posten kommen aus month_figures (kein N+1)."""
    categories = list(Category.objects.filter(owner=user, monthly_goal__gt=0).order_by('name'))
    if not categories:
        return []
    spent = category_spent(figures['rows'])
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


MAX_PERIOD_DAYS = 731


def period_budget_figures(budget, today: date | None = None, with_history: bool = False) -> dict:
    """FCS für Budgets mit eigenem Zeitraum (D28). Nur Ausgaben und Erstattungen der Person im Zeitraum, nur die
    gewählten Kategorien (leer = alle). Jede Transaktion steckt genau einmal in genau einem Topf:

    - verbraucht = max(0, bis heute gebuchte Ausgaben − Erstattungen)  ← nur bestätigte Transaktionen
    - geplant    = Ausgaben mit späterem Datum + offene Vorkommen wiederkehrender Ausgaben im Zeitraum
                   (ab dem laufenden Monat, wie FCS § 6.4)
    - übrig      = Budget − verbraucht − geplant (negativ = darüber)
    Gelöschte Transaktionen zählen nicht (Manager), Kategorieänderungen wirken sofort (alles wird live gerechnet).
    Das Monatsbudget bleibt davon unberührt — die Budgets werden nie addiert."""
    from .recurrence import occurrences_for

    today = today or timezone.localdate()
    category_ids = set(budget.categories.values_list('pk', flat=True))
    end_exclusive = budget.end_date + timedelta(days=1)
    rows = Transaction.objects.filter(owner=budget.owner, currency='EUR', type__in=('EXPENSE', 'REFUND'),
                                      datum__gte=budget.start_date, datum__lt=end_exclusive)
    if category_ids:
        rows = rows.filter(category_id__in=category_ids)
    booked = rows.filter(datum__lte=today)
    expense = booked.filter(type='EXPENSE').aggregate(t=Sum('amount'))['t'] or ZERO
    refunds = booked.filter(type='REFUND').aggregate(t=Sum('amount'))['t'] or ZERO
    spent = max(expense - refunds, ZERO)
    planned = rows.filter(type='EXPENSE', datum__gt=today).aggregate(t=Sum('amount'))['t'] or ZERO
    start_rules = max(budget.start_date, today.replace(day=1))
    if start_rules < end_exclusive:
        for o in occurrences_for(budget.owner, start_rules, end_exclusive):
            if o.type == 'EXPENSE' and o.status in ('planned', 'due') and (not category_ids or o.category_id in category_ids):
                planned += o.amount
    remaining = budget.amount - spent - planned
    used = floor_percent(spent, budget.amount)
    bound = floor_percent(spent + planned, budget.amount)
    if budget.start_date > today:
        state = 'upcoming'
    elif spent > budget.amount:
        state = 'over'
    elif spent + planned > budget.amount:
        state = 'at_risk'
    elif bound >= budget.warn_percent:
        state = 'warning'
    else:
        state = 'ok'
    result = {'spent': spent, 'refunds': refunds, 'planned': planned, 'remaining': remaining, 'used_percent': used,
              'bound_percent': bound, 'state': state, 'finished': budget.end_date < today}
    if with_history:
        result['history'] = _period_history(booked, budget.start_date, min(budget.end_date, today))
    return result


def floor_percent(part: Decimal, whole: Decimal) -> int:
    """FCS § 6.3: ganze Prozent, abgerundet — 100 % erst, wenn wirklich ausgeschöpft."""
    if whole <= 0:
        return 0
    return int((part * 100 / whole).to_integral_value(rounding='ROUND_FLOOR'))


def _period_history(booked_rows, start: date, last: date) -> list[dict]:
    """Verbrauch Tag für Tag aufsummiert (Ausgaben − Erstattungen, nie unter 0) für die Verlaufskurve."""
    if last < start:
        return []
    per_day: dict[date, Decimal] = {}
    for row in booked_rows.values('datum', 'type').annotate(t=Sum('amount')):
        sign = Decimal('1') if row['type'] == 'EXPENSE' else Decimal('-1')
        per_day[row['datum']] = per_day.get(row['datum'], ZERO) + sign * row['t']
    series, total, day = [], ZERO, start
    while day <= last:
        total = max(total + per_day.get(day, ZERO), ZERO)
        series.append({'date': day.isoformat(), 'spent': money(total)})
        day += timedelta(days=1)
    return series


def savings_rates(goal, today: date | None = None) -> dict:
    """FCS für Sparziele: tatsächlich gespart (Summe der Buchungen = `current_amount`, D25) vs. geplante Rate
    (`monthly_amount`) vs. benötigte Rate bis zum Zieltermin. Benötigt = fehlender Betrag / Monate bis einschließlich
    Zielmonat, **aufgerundet** auf Cent (FCS § 6.3: sonst fehlte am Ende ein Rest). Zieltermin vorbei: der ganze Rest."""
    today = today or timezone.localdate()
    missing = max(goal.target_amount - goal.current_amount, ZERO)
    months_left, required = None, None
    if goal.target_date and missing > 0 and goal.status not in ('COMPLETED', 'ARCHIVED'):
        months_left = max(0, (goal.target_date.year - today.year) * 12 + goal.target_date.month - today.month + 1)
        required = missing if months_left == 0 else (missing / months_left).quantize(Decimal('0.01'), rounding='ROUND_UP')
    planned = goal.monthly_amount
    on_track = None if required is None or planned is None else planned >= required
    return {'missing': missing, 'months_left': months_left, 'required_monthly': required, 'on_track': on_track,
            'percent': min(100, floor_percent(goal.current_amount, goal.target_amount))}


TREND_MONTHS = 6
UPCOMING_DAYS = 30


def overview_figures(user, start: date, end: date, figures: dict, today: date | None = None) -> dict:
    """Kennzahlen der Finanz-Übersicht (FCS § 6.2) für den Monat [start, end), auf Basis von month_figures:

    - Einnahmen I und tatsächliche Ausgaben A⁺ (bis heute gebucht, Erstattungen abgezogen),
    - Überschuss = I − A⁺ (nur Tatsächliches),
    - gespart (tatsächlich) = Sparbeiträge − Entnahmen im Monat; Sparquote = gespart / I, abgerundet, ohne Einnahmen leer,
    - reserviert für Sparziele = Sparreservierungen R (inkl. noch nicht eingezahlter Raten, wie „Noch verfügbar“),
    - unverplanter Überschuss = I − A⁺ − geplant − R (negativ = Fehlbetrag),
    - Verlauf der letzten sechs Monate (Einnahmen/Ausgaben je Monat, nur Tatsächliches),
    - anstehende Zahlungen der nächsten 30 Tage (geplant, nie als ausgegeben gezählt),
    - Budgetwarnungen (Kategorie-Budgets ab 80 % mit Geplantem, Budgets mit Zeitraum mit Warnung/Überschreitung).
    Keine Kontostände oder Vermögenswerte: Lumiknot kennt keine Bankguthaben."""
    from .models import PeriodBudget, SavingsContribution

    today = today or timezone.localdate()
    income, spent = figures['income'], figures['spent']
    moves = SavingsContribution.objects.filter(owner=user, date__gte=start, date__lt=end, kind__in=('CONTRIBUTION', 'WITHDRAWAL'))
    saved_actual = moves.aggregate(t=Sum('amount'))['t'] or ZERO
    reserved = figures['saved']
    result = {
        'actual_expenses': spent, 'surplus': income - spent, 'saved_actual': saved_actual,
        'savings_rate': floor_percent(max(saved_actual, ZERO), income) if income > 0 else None,
        'reserved': reserved, 'unallocated': income - spent - figures['planned'] - reserved,
    }
    trend, cursor = [], start
    for _ in range(TREND_MONTHS - 1):  # fünf Monate zurück, dann vorwärts bis zum gewählten Monat
        cursor = (cursor.replace(day=1) - timedelta(days=1)).replace(day=1)
    for _ in range(TREND_MONTHS):
        m_start, m_end = month_bounds(cursor)
        rows = month_rows(user, m_start, m_end).filter(datum__lte=today)
        m_income = rows.filter(type='INCOME').aggregate(t=Sum('amount'))['t'] or ZERO
        m_expense = rows.filter(type='EXPENSE').aggregate(t=Sum('amount'))['t'] or ZERO
        m_refund = rows.filter(type='REFUND').aggregate(t=Sum('amount'))['t'] or ZERO
        trend.append({'month': m_start.strftime('%Y-%m'), 'income': money(m_income), 'expenses': money(max(m_expense - m_refund, ZERO)),
                      'future': m_start > today})
        cursor = _next_month(cursor)
    result['trend'] = trend
    horizon = today + timedelta(days=UPCOMING_DAYS)
    upcoming, cursor = [], today.replace(day=1)
    while cursor <= horizon and len(upcoming) < 50:
        m_start, m_end = month_bounds(cursor)
        for item in planned_expenses(user, m_start, m_end, month_rows(user, m_start, m_end)):
            if today <= item['date'] <= horizon or (item['kind'] == 'RULE' and item['date'] < today and m_start == today.replace(day=1)):
                upcoming.append(item)
        cursor = _next_month(cursor)
    upcoming.sort(key=lambda i: (i['date'], i['title'].lower()))
    result['upcoming'] = upcoming[:8]
    warnings = []
    for c in budget_categories(user, figures):
        limit, used = Decimal(c['limit']), Decimal(c['spent']) + Decimal(c['planned'])
        pct = floor_percent(used, limit)
        if pct >= 80:
            warnings.append({'kind': 'CATEGORY', 'id': c['id'], 'title': c['name'], 'percent': pct,
                             'state': 'over' if Decimal(c['spent']) > limit else 'at_risk' if used > limit else 'warning',
                             'available': c['available']})
    for b in PeriodBudget.objects.filter(owner=user, start_date__lte=today, end_date__gte=today).prefetch_related('categories'):
        f = period_budget_figures(b, today)
        if f['state'] in ('warning', 'at_risk', 'over'):
            warnings.append({'kind': 'PERIOD', 'id': b.pk, 'title': b.title, 'percent': f['bound_percent'], 'state': f['state'],
                             'available': money(f['remaining'])})
    order = {'over': 0, 'at_risk': 1, 'warning': 2}
    result['warnings'] = sorted(warnings, key=lambda w: (order[w['state']], -w['percent']))[:6]
    return result


MAX_RANGE_DAYS_OVERVIEW = 366


def range_figures(user, start: date, end: date, today: date | None = None) -> dict:
    """Kennzahlen für einen beliebigen Zeitraum [start, end) (Tag, Woche, eigener Zeitraum — FCS § 6.2):
    Einnahmen, tatsächliche Ausgaben (bis heute gebucht, Erstattungen ab), Überschuss, gespart (Beiträge − Entnahmen),
    Sparquote und Geplantes im Zeitraum (spätere Ausgaben + offene Vorkommen wiederkehrender Zahlungen ab heute).
    Reserviertes und Unverplantes hängen am Monatsbudget und gibt es nur je Monat (overview_figures)."""
    from .models import SavingsContribution
    from .recurrence import occurrences_for

    today = today or timezone.localdate()
    rows = Transaction.objects.filter(owner=user, currency='EUR', datum__gte=start, datum__lt=end)
    booked = rows.filter(datum__lte=today)
    total = lambda qs, kind: qs.filter(type=kind).aggregate(t=Sum('amount'))['t'] or ZERO  # noqa: E731
    income = total(booked, 'INCOME')
    refunds = total(booked, 'REFUND')
    actual = max(total(booked, 'EXPENSE') - refunds, ZERO)
    saved = SavingsContribution.objects.filter(owner=user, date__gte=start, date__lt=end, kind__in=('CONTRIBUTION', 'WITHDRAWAL')) \
        .aggregate(t=Sum('amount'))['t'] or ZERO
    planned_items = [{'kind': 'TRANSACTION', 'key': f'tx:{t.pk}', 'id': t.pk, 'source_id': None, 'title': t.description.strip(),
                      'category': t.category_id, 'amount': t.amount, 'date': t.datum}
                     for t in rows.filter(type='EXPENSE', datum__gt=today)]
    rule_from = max(start, today)
    if rule_from < end:
        planned_items += [{'kind': 'RULE', 'key': f'rule:{o.rule_id}:{o.date.isoformat()}', 'id': None, 'source_id': o.rule_id,
                           'title': o.title, 'category': o.category_id, 'amount': o.amount, 'date': o.date}
                          for o in occurrences_for(user, rule_from, end) if o.type == 'EXPENSE' and o.status in ('planned', 'due')]
    planned_items.sort(key=lambda i: (i['date'], i['title'].lower()))
    return {'income': income, 'actual_expenses': actual, 'refunds': refunds, 'surplus': income - actual, 'saved_actual': saved,
            'savings_rate': floor_percent(max(saved, ZERO), income) if income > 0 else None,
            'planned': sum((i['amount'] for i in planned_items), ZERO), 'planned_items': planned_items}
