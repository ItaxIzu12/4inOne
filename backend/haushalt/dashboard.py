"""Haushalt › Übersicht als handlungsorientiertes Dashboard (Home Phase 09, docs/home/HOME_DASHBOARD_DATA_SOURCES.md).

Eine Antwort für die ganze Übersicht statt fünf Aufrufe: Heute (fällige und überfällige Aufgaben, Tagesfortschritt,
Monatsverteilung), Räume, anstehende Routinen, Einkaufslisten, Vorräte, Inventar und Verträge. Jeder Abschnitt wird
für sich berechnet: Schlägt einer fehl, meldet er `status: "error"` und die übrigen bleiben gültig (teilweise
fehlgeschlagen statt leer). Kind-Konten bekommen Inventar und Verträge als `hidden` (wie überall im Haushalt).

Nur gezählte oder vorhandene Daten, nie geschätzt. Abfragen sind je Abschnitt fest (Aggregate, `select_related`,
`prefetch_related`) – unabhängig von der Zahl der Aufgaben, Listen oder Produkte. Liest nur, legt nichts an (auch
keine Standardliste und keine Vorrats-Stammdaten). Der Tag ist `timezone.localdate()` wie überall im Haushalt.
"""

from __future__ import annotations

import logging
from datetime import timedelta

from django.db.models import Count, F, IntegerField, Min, Prefetch, Q, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from haushalt import inventory, pantry, services
from haushalt.models import (
    AssetCoverage,
    FolderEntry,
    HouseholdSettings,
    MaintenancePlan,
    PantryBatch,
    PantryProduct,
    ShoppingItem,
    ShoppingList,
    Task,
    TaskCompletion,
)

logger = logging.getLogger(__name__)

DUE_LIMIT = 8
ROUTINE_LIMIT = 5
PANTRY_LIMIT = 6
INVENTORY_LIMIT = 5
ROUTINE_DAYS = 14
MAINTENANCE_DAYS = 30
# Schwere der Vorratshinweise: zuerst, was nicht mehr verbraucht werden sollte, dann Leeres, dann bald Ablaufendes
PANTRY_ORDER = ('verbrauch_ueberschritten', 'mhd_ueberschritten', 'leer', 'bald', 'niedrig')


def _section(name: str, build):
    try:
        return {'status': 'ok', **build()}
    except Exception:  # noqa: BLE001 – ein Abschnitt darf die Übersicht nie ganz kippen
        logger.exception('Haushalt-Übersicht: Abschnitt %s fehlgeschlagen', name)
        return {'status': 'error'}


def _hidden() -> dict:
    return {'status': 'hidden'}


def _open_tasks(household):
    return Task.objects.filter(household=household, is_done=False, is_paused=False, archived_at__isnull=True)


def _for_serializer(queryset):
    """Wie die Aufgabenliste (TaskViewSet.get_queryset): Serie und jüngster Verlaufseintrag vorgeladen, nie je Aufgabe."""
    since = timezone.now() - timedelta(days=services.STREAK_LOOKBACK_DAYS)
    return queryset.select_related('assigned_to', 'last_done_by', 'household', 'room_ref', 'category_ref').prefetch_related(
        'rotation_members',
        Prefetch('completions', queryset=TaskCompletion.objects.filter(done_at__gte=since, kind=TaskCompletion.Kind.DONE)
                 .only('task_id', 'done_at'), to_attr='recent_completions'),
        Prefetch('completions', queryset=TaskCompletion.objects.order_by('-done_at', '-id')[:1], to_attr='latest_entries'),
    )


def _tasks(household, today, request, serializer) -> dict:
    open_tasks = _open_tasks(household)
    counts = open_tasks.aggregate(
        due_today=Count('id', filter=Q(due_date=today)),
        overdue=Count('id', filter=Q(due_date__lt=today)),
        minutes=Coalesce(Sum('duration_minutes', filter=Q(due_date__lte=today)), Value(0), output_field=IntegerField()),
    )
    due = _for_serializer(open_tasks.filter(due_date__lte=today)).order_by('due_date', F('due_time').asc(nulls_last=True), 'id')[:DUE_LIMIT]
    # Heute erledigt: je Aufgabe einmal, auch wenn eine Serie heute zweimal abgehakt wurde; Überspringen zählt nicht
    done_today = (
        TaskCompletion.objects.filter(household=household, kind=TaskCompletion.Kind.DONE, done_at__date=today)
        .values('task_id').distinct().count()
    )
    open_today = counts['due_today'] + counts['overdue']
    members = services.month_load(household)
    return {
        'due': serializer(due, many=True, context={'request': request}).data,
        'due_today': counts['due_today'],
        'overdue': counts['overdue'],
        'done_today': done_today,
        # Tagesfortschritt: erledigt / (erledigt + noch offen heute oder überfällig) – ohne Aufgaben heute kein Wert
        'progress': {'done': done_today, 'total': done_today + open_today},
        'minutes': counts['minutes'],
        'members': [{'user_id': m['user_id'], 'name': m['name'], 'count': m['count']} for m in members],
    }


def _rooms(household, today) -> dict:
    rows = (
        _open_tasks(household)
        .exclude(room_ref__isnull=True, room__in=('', 'alle'))
        .values('room', 'room_ref_id', 'room_ref__name', 'room_ref__icon')
        .annotate(
            open=Count('id'),
            overdue=Count('id', filter=Q(due_date__lt=today)),
            due_today=Count('id', filter=Q(due_date=today)),
        )
    )
    next_due = {
        (r['room'], r['room_ref_id']): r['next']
        for r in _open_tasks(household).filter(due_date__gt=today).values('room', 'room_ref_id').annotate(next=Min('due_date'))
    }
    result = []
    for r in rows:
        nxt = next_due.get((r['room'], r['room_ref_id']))
        result.append({
            'room': r['room'], 'room_id': r['room_ref_id'], 'room_name': r['room_ref__name'], 'room_icon': r['room_ref__icon'],
            'open': r['open'], 'overdue': r['overdue'], 'due_today': r['due_today'],
            'next_in_days': (nxt - today).days if nxt else None,
        })
    return {'rooms': result}


def _routines(household, today, request, serializer) -> dict:
    recurring = _open_tasks(household).exclude(recurrence_mode='')
    upcoming = _for_serializer(recurring.filter(due_date__gt=today, due_date__lte=today + timedelta(days=ROUTINE_DAYS))) \
        .order_by('due_date', F('due_time').asc(nulls_last=True), 'id')[:ROUTINE_LIMIT]
    return {
        'upcoming': serializer(upcoming, many=True, context={'request': request}).data,
        'total': recurring.count(),
        'days': ROUTINE_DAYS,
    }


def _default_list_id(household) -> int | None:
    settings = HouseholdSettings.objects.filter(household=household).select_related('default_shopping_list').first()
    chosen = settings.default_shopping_list if settings else None
    if chosen is not None and not chosen.archived:
        return chosen.pk
    first = ShoppingList.objects.filter(household=household, archived=False).order_by('id').values_list('pk', flat=True).first()
    return first


def _shopping(household) -> dict:
    lists = list(
        ShoppingList.objects.filter(household=household, archived=False)
        .annotate(open_items=Count('items', filter=Q(items__is_checked=False)))
        .order_by('-updated_at', 'id')
    )
    last_used = lists[0] if lists else None
    preview = []
    if last_used is not None and last_used.open_items:
        preview = list(
            ShoppingItem.objects.filter(shopping_list=last_used, is_checked=False)
            .order_by('-created_at', '-id').values_list('name', flat=True)[:4]
        )
    return {
        'lists': [
            {'id': sl.pk, 'name': sl.name, 'icon': sl.icon, 'open_items': sl.open_items,
             'updated_at': sl.updated_at.isoformat() if sl.updated_at else None}
            for sl in lists
        ],
        'list_count': len(lists),
        'open_items': sum(sl.open_items for sl in lists),
        'last_used_id': last_used.pk if last_used else None,
        'last_used_preview': preview,
        'default_list_id': _default_list_id(household),
    }


def _pantry(household, today, is_child) -> dict:
    from haushalt.pantry_api import UnitCache, product_data

    products = list(
        PantryProduct.objects.filter(household=household, archived_at__isnull=True)
        .select_related('category', 'preferred_location')
        .prefetch_related(Prefetch('batches', queryset=PantryBatch.objects.filter(emptied_at__isnull=True).select_related('location'),
                                   to_attr='open_batches'))
    )
    units, warn_days = UnitCache(household), pantry.warning_days(household)
    counts = dict.fromkeys(PANTRY_ORDER, 0)
    flagged = []
    for product in products:
        data = product_data(product, units, today, warn_days)
        states = [s for s in (data['expiry_state'], data['stock_state']) if s in counts]
        for s in states:
            counts[s] += 1
        if states:
            rank = min(PANTRY_ORDER.index(s) for s in states)
            flagged.append((rank, data['next_expiry']['date'] if data['next_expiry'] else '9999', data['name'].lower(), data, states))
    flagged.sort(key=lambda row: row[:3])
    on_list = set(
        ShoppingItem.objects.filter(shopping_list__household=household, shopping_list__archived=False, is_checked=False,
                                    pantry_product_id__in=[row[3]['id'] for row in flagged[:PANTRY_LIMIT]])
        .values_list('pantry_product_id', flat=True)
    )
    return {
        'counts': counts,
        'items': [
            {'id': d['id'], 'name': d['name'], 'states': states, 'total_text': d['total_text'], 'next_expiry': d['next_expiry'],
             'locations': d['locations'], 'on_list': d['id'] in on_list}
            for _, _, _, d, states in flagged[:PANTRY_LIMIT]
        ],
        'flagged': len(flagged),
        'products': len(products),
        'warn_days': warn_days,
        'can_manage': not is_child,
    }


def _inventory(household, today) -> dict:
    plans = (
        MaintenancePlan.objects.filter(
            entry__household=household, entry__archived_at__isnull=True, archived_at__isnull=True,
            next_due__isnull=False, next_due__lte=today + timedelta(days=MAINTENANCE_DAYS),
        ).exclude(entry__status=FolderEntry.Status.RETIRED).select_related('entry').order_by('next_due', 'id')
    )
    plan_counts = plans.aggregate(overdue=Count('id', filter=Q(next_due__lt=today)), upcoming=Count('id', filter=Q(next_due__gte=today)))
    coverages = (
        AssetCoverage.objects.filter(
            entry__household=household, entry__archived_at__isnull=True, end_date__gte=today,
            end_date__lte=today + timedelta(days=inventory.COVERAGE_WARN_DAYS),
        ).exclude(entry__status=FolderEntry.Status.RETIRED).select_related('entry').order_by('end_date', 'id')
    )
    items = FolderEntry.objects.filter(household=household, kind=FolderEntry.Kind.DEVICE, archived_at__isnull=True) \
        .exclude(status=FolderEntry.Status.RETIRED).count()
    return {
        'maintenance': [
            {'id': p.pk, 'entry_id': p.entry_id, 'entry_name': p.entry.name, 'title': p.title,
             'next_due': p.next_due.isoformat(), 'state': inventory.maintenance_state(p, today), 'days': (p.next_due - today).days}
            for p in plans[:INVENTORY_LIMIT]
        ],
        'overdue': plan_counts['overdue'],
        'upcoming': plan_counts['upcoming'],
        'coverages': [
            {'id': c.pk, 'entry_id': c.entry_id, 'entry_name': c.entry.name, 'kind': c.kind, 'title': c.title,
             'end_date': c.end_date.isoformat(), 'days_left': (c.end_date - today).days}
            for c in coverages[:INVENTORY_LIMIT]
        ],
        'coverage_count': coverages.count(),
        'items': items,
        'maintenance_days': MAINTENANCE_DAYS,
        'coverage_days': inventory.COVERAGE_WARN_DAYS,
    }


def _contracts(household, today) -> dict:
    rows = list(FolderEntry.objects.filter(household=household, kind=FolderEntry.Kind.CONTRACT))
    statuses = [services.contract_status(e, today) for e in rows]
    return {
        'running': sum(1 for s in statuses if s not in (FolderEntry.Status.CANCELLED, FolderEntry.Status.ENDED)),
        'expiring': sum(1 for s in statuses if s == FolderEntry.Status.EXPIRING),
    }


def build(request, serializer) -> dict:
    """Die ganze Übersicht für `request.user`; ohne Haushalt alle Abschnitte leer (kein Fehler)."""
    today = timezone.localdate()
    base = {'today': today.isoformat(), 'generated_at': timezone.now().isoformat()}
    membership = services.membership_for(request.user)
    if membership is None:
        return {**base, 'has_household': False, 'is_child': False}
    household = membership.household
    is_child = services.is_child_account(membership)
    return {
        **base,
        'has_household': True,
        'is_child': is_child,
        'tasks': _section('tasks', lambda: _tasks(household, today, request, serializer)),
        'rooms': _section('rooms', lambda: _rooms(household, today)),
        'routines': _section('routines', lambda: _routines(household, today, request, serializer)),
        'shopping': _section('shopping', lambda: _shopping(household)),
        'pantry': _section('pantry', lambda: _pantry(household, today, is_child)),
        'inventory': _hidden() if is_child else _section('inventory', lambda: _inventory(household, today)),
        'contracts': _hidden() if is_child else _section('contracts', lambda: _contracts(household, today)),
    }

