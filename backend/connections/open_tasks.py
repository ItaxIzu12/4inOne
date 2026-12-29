"""Offene Aufgaben je Bereich – eine Auswahl und eine Zeilenform für „Heute“ (today.py) und „Plan“ (plan.py).

Beide Seiten haken im Bereich selbst ab. `can_complete` sagt vorher, ob er das zulässt: Wer eine Reise nur ansehen darf,
sieht die eigene Aufgabe, kann sie dort aber nicht ändern. Der Rhythmus einer Routine steht dabei, weil sie sich nicht
vorarbeiten lässt (tasks-logic › notYetCompletable).
"""

from django.db.models import Q

from haushalt.models import Task as HouseholdTask, TaskCompletion as HouseholdCompletion
from organisation.models import PersonalTask, TaskCompletion
from reisen.access import trips_editable_by
from reisen.due_rules import task_audience_q
from reisen.models import TripTask


def clock(value):
    return value.strftime('%H:%M') if value else None


def _row(domain, task, **more) -> dict:
    return {'domain': domain, 'id': task.pk, 'title': task.title, 'context': '', 'due_date': task.due_date.isoformat() if task.due_date else None,
            'due_time': clock(task.due_time), 'can_complete': True, **more}


def personal(user):
    """Eigene offene Aufgaben."""
    return PersonalTask.objects.filter(owner=user, status__in=PersonalTask.ACTIVE_STATUSES, archived_at__isnull=True).select_related('parent')


def personal_rows(tasks) -> list[dict]:
    return [_row('organisation', t, context=t.parent.title if t.parent else t.project) for t in tasks]


def household(user, home):
    """Haushaltsaufgaben für mich oder niemanden."""
    return HouseholdTask.objects.filter(household=home, is_done=False, is_paused=False, archived_at__isnull=True).filter(
        Q(assigned_to=user) | Q(assigned_to__isnull=True)
    )


def household_rows(user, tasks) -> list[dict]:
    return [
        _row('haushalt', t, recurrence_days=t.recurrence_days, recurrence_months=t.recurrence_months, mine=t.assigned_to_id == user.pk)
        for t in tasks
    ]


def travel(user, trips):
    """Reiseaufgaben für mich, oder niemandem zugeteilt und ich darf die Reise bearbeiten (reisen/due_rules.py)."""
    return TripTask.objects.filter(trip__in=trips, status=TripTask.Status.OPEN).filter(task_audience_q(user)).select_related('trip')


def travel_rows(user, tasks) -> list[dict]:
    tasks = list(tasks)
    editable = set(trips_editable_by(user).filter(pk__in={t.trip_id for t in tasks}).values_list('pk', flat=True)) if tasks else set()
    return [_row('reisen', t, trip_id=t.trip_id, context=t.trip.title, can_complete=t.trip_id in editable) for t in tasks]


# ---------------------------------------------------------------------------
# Zuletzt erledigt (nur „Plan“)
# ---------------------------------------------------------------------------
# Quelle sind die Verläufe der Bereiche: Eine Routine rückt beim Abhaken weiter und gilt selbst nie als erledigt, ihr
# Eintrag im Verlauf schon. Nur ansehen – zurückgenommen wird im Bereich, darum `can_complete` False.


def _done_row(domain, task, done_on, due, **more) -> dict:
    return {'domain': domain, 'id': task.pk, 'title': task.title, 'context': '', 'due_date': due.isoformat() if due else None, 'due_time': None,
            'can_complete': False, 'done_on': done_on.isoformat() if done_on else None, **more}


def _latest_if_once(entries, recurring) -> list:
    """Wieder geöffnet und erneut erledigt ergibt zwei Einträge im Verlauf – bei einmaligen Aufgaben zählt der neueste."""
    seen, rows = set(), []
    for entry in entries:
        if not recurring(entry.task):
            if entry.task_id in seen:
                continue
            seen.add(entry.task_id)
        rows.append(entry)
    return rows


def personal_done(user, since, limit, tz) -> list[dict]:
    entries = TaskCompletion.objects.filter(owner=user, completed_at__gte=since, task__archived_at__isnull=True).filter(
        Q(task__status=PersonalTask.Status.DONE) | Q(task__recurrence_days__isnull=False) | Q(task__recurrence_months__isnull=False)
    ).select_related('task__parent').order_by('-completed_at', '-id')[:limit]
    return [
        _done_row('organisation', e.task, e.completed_at.astimezone(tz).date(), e.occurrence_date,
                  context=e.task.parent.title if e.task.parent else e.task.project)
        for e in _latest_if_once(entries, lambda t: t.recurrence_days or t.recurrence_months)
    ]


def household_done(user, home, since, limit, tz) -> list[dict]:
    """Nur was ich selbst erledigt habe – was andere getan haben, steht im Verlauf des Haushalts."""
    entries = HouseholdCompletion.objects.filter(
        household=home, done_by=user, done_at__gte=since, kind=HouseholdCompletion.Kind.DONE, task__isnull=False, task__archived_at__isnull=True
    ).filter(
        Q(task__is_done=True) | ~Q(task__recurrence_mode='')
    ).select_related('task').order_by('-done_at', '-id')[:limit]
    return [
        _done_row('haushalt', e.task, e.done_at.astimezone(tz).date(), e.occurrence_date)
        for e in _latest_if_once(entries, lambda t: t.recurrence_mode)
    ]


def travel_done(user, trips, since, limit) -> list[dict]:
    tasks = TripTask.objects.filter(trip__in=trips, status=TripTask.Status.DONE, updated_at__gte=since).filter(
        task_audience_q(user)).select_related('trip').order_by('-updated_at', '-id')[:limit]
    return [_done_row('reisen', t, None, t.due_date, trip_id=t.trip_id, context=t.trip.title) for t in tasks]
