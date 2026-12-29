"""Termine, die ein anderer Bereich im Namen der Person anlegt (Home Phase 08: Wartung → Planner).

Organisation bleibt Eigentümer seiner Daten: angelegt, verschoben und gelöscht wird nur hier. Es sind ganz normale
ganztägige Termine im eigenen Kalender der Person – sie kann sie im Planner ändern oder löschen wie jeden anderen.
Wer sie mit seiner Quelle zusammenhält (und Änderungen von Hand respektiert), steht in connections/maintenance_planner.py.
"""

from __future__ import annotations

from datetime import date

from organisation.models import EventCategory, PersonalEvent

TITLE_MAX = 120


def create_all_day_event(owner, title: str, day: date, description: str = '') -> PersonalEvent:
    title = (title or 'Termin').strip()
    if len(title) > TITLE_MAX:
        title = title[: TITLE_MAX - 1] + '…'
    event = PersonalEvent(owner=owner, title=title, all_day=True, start_date=day, description=description[:5000],
                          category=EventCategory.OTHER)
    event.save()
    return event


def own_event(owner, event_id: int | None) -> PersonalEvent | None:
    if event_id is None:
        return None
    return PersonalEvent.objects.filter(owner=owner, pk=event_id).first()


def own_events(owner, event_ids) -> dict[int, PersonalEvent]:
    return {event.pk: event for event in PersonalEvent.objects.filter(owner=owner, pk__in=event_ids)}


def event_day(event: PersonalEvent) -> date | None:
    """Der (erste) Tag des Termins – ganztägig aus start_date, sonst aus dem Beginn in seiner Zone."""
    if event.all_day and event.start_date:
        return event.start_date
    from organisation.services import event_zone

    return event.starts_at.astimezone(event_zone(event)).date() if event.starts_at else None


def move_all_day_event(event: PersonalEvent, day: date) -> PersonalEvent:
    """Auf einen anderen Tag legen (bleibt ganztägig, Dauer 1 Tag); erhöht die Version wie jede Änderung im Planner."""
    event.all_day = True
    event.start_date = day
    event.end_date = None
    event.version = (event.version or 1) + 1
    event.save()
    return event


def delete_own_event(owner, event_id: int | None) -> bool:
    if event_id is None:
        return False
    deleted, _ = PersonalEvent.objects.filter(owner=owner, pk=event_id).delete()
    return deleted > 0
