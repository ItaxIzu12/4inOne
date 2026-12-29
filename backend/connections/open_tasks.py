"""Offene Aufgaben je Bereich – eine Auswahl und eine Zeilenform für „Heute“ (today.py) und „Plan“ (plan.py).

Beide Seiten haken im Bereich selbst ab. `can_complete` sagt vorher, ob er das zulässt: Wer eine Reise nur ansehen darf,
sieht die eigene Aufgabe, kann sie dort aber nicht ändern. Der Rhythmus einer Routine steht dabei, weil sie sich nicht
vorarbeiten lässt (tasks-logic › notYetCompletable).
"""

from django.db.models import Q

from haushalt.models import Task as HouseholdTask
from organisation.models import PersonalTask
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
