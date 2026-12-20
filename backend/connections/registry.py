"""Welche Objekte sich wie verbinden lassen — der EINZIGE Ort, der die
Domains kennt. Neue Typen kommen hier dazu, nicht in Views oder Serializern.

Sichtbarkeit (`visible`) ist dieselbe Regel wie in den Domain-APIs
(ADR-001): Organisation und Finanzen gehören einer Person (`owner`),
Haushaltsaufgaben dem Haushalt (Mitgliedschaft), Reisen ihrer Eigentümer:in
und den Teilnehmenden. Eine Verbindung erweitert diese Regeln nie.

Verknüpfen und Lösen ist Schreiben (`editable`): dieselbe Regel wie beim
Bearbeiten des Objekts in seiner Domain. Bei Reisen heißt das Ersteller:in
oder Teilnehmende mit Rolle OWNER/EDITOR (reisen.permissions) — eine reine
VIEWER-Teilnahme darf die Reise sehen, aber nichts an sie hängen."""

from dataclasses import dataclass
from decimal import Decimal
from typing import Callable

from django.db.models import Model, Q, QuerySet
from django.utils import timezone

from connections.models import ObjectType, RelationType
from finanzen.models import PaymentRule, SavingsGoal, Transaction
from core.models import HouseholdMembership
from haushalt.models import FolderEntry, Task as HouseholdTask
from organisation.models import PersonalEvent, PersonalNote, PersonalProject, PersonalTask
from reisen.models import Trip


def _visible_trips(user):
    # Dieselbe Regel wie die Reisen-API (reisen/access.py) — importiert statt
    # nachgebaut, damit beide nie auseinanderlaufen.
    from reisen.access import trips_visible_to

    return trips_visible_to(user)


def _editable_trips(user):
    # Wie reisen.permissions.TripContentAccessPermission für Schreibzugriffe.
    from reisen.access import trips_editable_by

    return trips_editable_by(user)


def _date(value) -> str:
    return value.strftime('%d.%m.%Y')


def _euro(value: Decimal) -> str:
    text = f'{value:,.2f}'.replace(',', 'X').replace('.', ',').replace('X', '.')
    return f'{text} €'


def _task_subtitle(task: PersonalTask) -> str:
    if task.status == PersonalTask.Status.DONE:
        return 'Erledigt'
    if task.status == PersonalTask.Status.ARCHIVED:
        return 'Archiviert'
    if not task.due_date:
        return 'Ohne Datum'
    when = _date(task.due_date)
    return f'Fällig {when}, {task.due_time:%H:%M} Uhr' if task.due_time else f'Fällig {when}'


def _event_subtitle(event: PersonalEvent) -> str:
    start = timezone.localtime(event.starts_at)
    return f'{_date(start)}, {start:%H:%M} Uhr'


def _goal_subtitle(goal: SavingsGoal) -> str:
    return f'{_euro(goal.current_amount)} von {_euro(goal.target_amount)}'


def _household_task_subtitle(task: HouseholdTask) -> str:
    if task.is_done:
        return 'Erledigt'
    return f'Fällig {_date(task.due_date)}' if task.due_date else 'Ohne Datum'


def _folder_entries(kind: str):
    """Haushaltsordner wie in der Haushalt-API: Mitglieder des Haushalts, aber keine Kind-Konten
    (haushalt.views.NoChildAccount — der Ordner enthält Vertragskosten)."""

    def visible(user):
        adult_households = HouseholdMembership.objects.filter(user=user).exclude(
            role=HouseholdMembership.Role.CHILD_ACCOUNT
        ).values('household')
        return FolderEntry.objects.filter(kind=kind, household__in=adult_households)

    return visible


def _device_subtitle(entry: FolderEntry) -> str:
    # Keine Kosten in der Vorschau — nur, was das Gerät beschreibt.
    parts = [part for part in (entry.provider, entry.model) if part]
    return ' · '.join(parts) or entry.get_status_display()


def _contract_subtitle(entry: FolderEntry) -> str:
    return entry.provider or entry.category or entry.get_status_display()


def _trip_subtitle(trip: Trip) -> str:
    when = f'{_date(trip.start_date)} – {_date(trip.end_date)}'
    return f'{trip.destination}, {when}' if trip.destination else when


@dataclass(frozen=True)
class Kind:
    key: str
    label: str
    domain: str
    model: type[Model]
    visible: Callable[[object], QuerySet]
    subtitle: Callable[[Model], str]
    # Was der Nutzer verknüpfen/lösen darf; ohne Angabe dasselbe wie `visible`
    # (eigene Objekte bzw. Haushaltsaufgaben, die jedes Mitglied bearbeiten darf).
    editable: Callable[[object], QuerySet] | None = None
    # Feld mit dem Namen (für Anzeige und Suche) und fester Grundfilter, falls sich mehrere
    # Arten ein Modell teilen (Gerät und Vertrag liegen beide in FolderEntry).
    title_field: str = 'title'
    base_filter: tuple[tuple[str, object], ...] = ()
    # Planner Phase 07: Anzeigename, wenn das Titelfeld leer sein darf (Notiz ohne Titel), und weitere Suchfelder.
    title_func: Callable[[Model], str] | None = None
    search_fields: tuple[str, ...] = ()

    def search_q(self, query: str) -> Q:
        q = Q(**{f'{self.title_field}__icontains': query})
        for field in self.search_fields:
            q |= Q(**{f'{field}__icontains': query})
        return q

    def editable_for(self, user) -> QuerySet:
        return (self.editable or self.visible)(user)

    def base(self) -> QuerySet:
        """Alle Objekte dieser Art, ohne Rechteprüfung — nur zum Aufräumen von Waisen. Bewusst der Basis-Manager:
        eine weich gelöschte Transaktion lässt sich wiederherstellen und behält so ihre Verbindungen."""
        return self.model._base_manager.filter(**dict(self.base_filter))

    def title_of(self, obj) -> str:
        return self.title_func(obj) if self.title_func else getattr(obj, self.title_field)

    def summary(self, obj) -> dict:
        return {
            'type': self.key,
            'id': obj.pk,
            'title': self.title_of(obj),
            'subtitle': self.subtitle(obj),
            'domain': self.domain,
        }


def _project_subtitle(project) -> str:
    parts = [project.get_kind_display(), project.get_status_display()]
    if project.target_date:
        parts.append(f'bis {_date(project.target_date)}')
    return ' · '.join(parts)


def _note_title(note) -> str:
    """Titel oder die erste Inhaltszeile ohne Markdown-Zeichen – nur ein kurzer Name, nie der Inhalt."""
    if note.title.strip():
        return note.title.strip()
    for line in note.body.split('\n'):
        line = line.strip().lstrip('#').strip().removeprefix('- [ ] ').removeprefix('- [x] ').removeprefix('- ').replace('**', '').replace('\\', '')
        if line:
            return line[:60] + ('…' if len(line) > 60 else '')
    return 'Notiz'


def _note_subtitle(note) -> str:
    parts = ['Notiz']
    if note.folder_id:
        parts.append(note.folder.name)
    if note.archived_at:
        parts.append('Archiviert')
    return ' · '.join(parts)


def _transaction_subtitle(tx):
    kind = {'EXPENSE': 'Ausgabe', 'INCOME': 'Einnahme', 'REFUND': 'Erstattung'}.get(tx.type, tx.type)
    amount = format(tx.amount, '.2f').replace('.', ',')
    return f'{kind} · {amount} € · {tx.datum.strftime("%d.%m.%Y")}'


def _rule_subtitle(rule):
    amount = format(rule.amount, '.2f').replace('.', ',')
    return f'{rule.get_frequency_display()} · {amount} €'


KINDS: dict[str, Kind] = {
    ObjectType.TASK: Kind(
        ObjectType.TASK, 'Aufgabe', 'organisation', PersonalTask,
        lambda user: PersonalTask.objects.filter(owner=user), _task_subtitle,
    ),
    ObjectType.CALENDAR_EVENT: Kind(
        ObjectType.CALENDAR_EVENT, 'Termin', 'organisation', PersonalEvent,
        lambda user: PersonalEvent.objects.filter(owner=user), _event_subtitle,
    ),
    ObjectType.SAVINGS_GOAL: Kind(
        ObjectType.SAVINGS_GOAL, 'Sparziel', 'finanzen', SavingsGoal,
        lambda user: SavingsGoal.objects.filter(owner=user), _goal_subtitle,
    ),
    ObjectType.HOUSEHOLD_TASK: Kind(
        ObjectType.HOUSEHOLD_TASK, 'Haushaltsaufgabe', 'haushalt', HouseholdTask,
        lambda user: HouseholdTask.objects.filter(household__members=user), _household_task_subtitle,
    ),
    ObjectType.TRIP: Kind(
        ObjectType.TRIP, 'Reise', 'reisen', Trip, _visible_trips, _trip_subtitle, _editable_trips,
    ),
    ObjectType.DEVICE: Kind(
        ObjectType.DEVICE, 'Gerät', 'haushalt', FolderEntry, _folder_entries(FolderEntry.Kind.DEVICE),
        _device_subtitle, title_field='name', base_filter=(('kind', FolderEntry.Kind.DEVICE),),
    ),
    ObjectType.CONTRACT: Kind(
        ObjectType.CONTRACT, 'Vertrag', 'haushalt', FolderEntry, _folder_entries(FolderEntry.Kind.CONTRACT),
        _contract_subtitle, title_field='name', base_filter=(('kind', FolderEntry.Kind.CONTRACT),),
    ),
    # Finance V1 (29.11.2026): nur eigene, nicht gelöschte Transaktionen (Manager) und eigene Zahlungsregeln.
    ObjectType.TRANSACTION: Kind(
        ObjectType.TRANSACTION, 'Transaktion', 'finanzen', Transaction,
        lambda user: Transaction.objects.filter(owner=user), _transaction_subtitle, title_field='description',
    ),
    ObjectType.PAYMENT_RULE: Kind(
        ObjectType.PAYMENT_RULE, 'Wiederkehrende Zahlung', 'finanzen', PaymentRule,
        lambda user: PaymentRule.objects.filter(owner=user), _rule_subtitle,
    ),
    # Planner Phase 07 (10.12.2026): eigene Notizen; verknüpft wird mit einem stabilen Verweis (ID), nie mit Inhalt.
    ObjectType.NOTE: Kind(
        ObjectType.NOTE, 'Notiz', 'organisation', PersonalNote,
        lambda user: PersonalNote.objects.filter(owner=user).select_related('folder'), _note_subtitle,
        editable=lambda user: PersonalNote.objects.filter(owner=user, archived_at__isnull=True),
        title_func=_note_title, search_fields=('body',),
    ),
    # Planner Phase 02 (08.12.2026): Projekte und Ziele, nur eigene und nicht archivierte.
    ObjectType.PROJECT: Kind(
        ObjectType.PROJECT, 'Projekt', 'organisation', PersonalProject,
        lambda user: PersonalProject.objects.filter(owner=user, archived_at__isnull=True), _project_subtitle,
    ),
}

# Erlaubte Paare in der festen Richtung (Quelle, Ziel) → erlaubte Relationen,
# die erste ist der Standard. Bewusst nur wenige konkrete Beziehungen.
ALLOWED_PAIRS: dict[tuple[str, str], tuple[str, ...]] = {
    (ObjectType.SAVINGS_GOAL, ObjectType.TASK): (RelationType.TASK_FOR, RelationType.RELATED_TO),
    (ObjectType.TASK, ObjectType.CALENDAR_EVENT): (RelationType.SCHEDULED_AS, RelationType.RELATED_TO),
    (ObjectType.HOUSEHOLD_TASK, ObjectType.CALENDAR_EVENT): (RelationType.SCHEDULED_AS, RelationType.RELATED_TO),
    # „Reise planen“: Wovon wird sie bezahlt, und was im Haushalt betrifft sie?
    (ObjectType.TRIP, ObjectType.SAVINGS_GOAL): (RelationType.FUNDED_BY, RelationType.RELATED_TO),
    (ObjectType.TRIP, ObjectType.HOUSEHOLD_TASK): (RelationType.AFFECTS, RelationType.RELATED_TO),
    # Suggestions V1: Reise ↔ eigene Aufgabe/Termin, Gerät ↔ Sparziel, Vertrag ↔ Aufgabe.
    (ObjectType.TRIP, ObjectType.TASK): (RelationType.TASK_FOR, RelationType.RELATED_TO),
    (ObjectType.TRIP, ObjectType.CALENDAR_EVENT): (RelationType.SCHEDULED_AS, RelationType.RELATED_TO),
    (ObjectType.DEVICE, ObjectType.SAVINGS_GOAL): (RelationType.FUNDED_BY, RelationType.RELATED_TO),
    (ObjectType.CONTRACT, ObjectType.TASK): (RelationType.TASK_FOR, RelationType.RELATED_TO),
    # 14.11.2026 (Nutzerentscheidung): Pflege und Erledigungen rund ums Gerät, Verträge für die Reise (Versicherung)
    (ObjectType.DEVICE, ObjectType.HOUSEHOLD_TASK): (RelationType.TASK_FOR, RelationType.RELATED_TO),
    (ObjectType.DEVICE, ObjectType.TASK): (RelationType.TASK_FOR, RelationType.RELATED_TO),
    (ObjectType.TRIP, ObjectType.CONTRACT): (RelationType.RELATED_TO,),
    # Finance V1 (29.11.2026): Reisekosten und Erstattungen einer Reise, Kauf einer Anschaffung (Gerät).
    (ObjectType.TRIP, ObjectType.TRANSACTION): (RelationType.FUNDED_BY, RelationType.RELATED_TO),
    (ObjectType.DEVICE, ObjectType.TRANSACTION): (RelationType.FUNDED_BY, RelationType.RELATED_TO),
    # Home Phase 08 (13.12.2026): Wartung → Planner legt einen echten Termin an und verbindet ihn mit dem Gegenstand.
    (ObjectType.DEVICE, ObjectType.CALENDAR_EVENT): (RelationType.SCHEDULED_AS, RelationType.RELATED_TO),
    # Planner Phase 02 (08.12.2026): Ein Projekt/Ziel verweist auf seine Reise oder sein Sparziel – Eigentum bleibt dort.
    (ObjectType.PROJECT, ObjectType.TRIP): (RelationType.RELATED_TO,),
    (ObjectType.PROJECT, ObjectType.SAVINGS_GOAL): (RelationType.FUNDED_BY, RelationType.RELATED_TO),
    # Planner Phase 08 (Ausbau 14.12.2026): relevante Termine eines Vorhabens und Haushaltsaufgaben (z. B. Wartungen) eines
    # Haushaltsprojekts. Termin und Haushaltsaufgabe bleiben in ihrem Bereich; das Projekt verweist nur darauf.
    (ObjectType.PROJECT, ObjectType.CALENDAR_EVENT): (RelationType.RELATED_TO,),
    (ObjectType.PROJECT, ObjectType.HOUSEHOLD_TASK): (RelationType.RELATED_TO,),
    # Planner Phase 07: eine Notiz gehört zu Aufgabe, Termin, Projekt/Ziel, Reise, Gerät oder Vertrag.
    (ObjectType.NOTE, ObjectType.TASK): (RelationType.RELATED_TO,),
    (ObjectType.NOTE, ObjectType.CALENDAR_EVENT): (RelationType.RELATED_TO,),
    (ObjectType.NOTE, ObjectType.PROJECT): (RelationType.RELATED_TO,),
    (ObjectType.NOTE, ObjectType.TRIP): (RelationType.RELATED_TO,),
    (ObjectType.NOTE, ObjectType.DEVICE): (RelationType.RELATED_TO,),
    (ObjectType.NOTE, ObjectType.CONTRACT): (RelationType.RELATED_TO,),
}


def canonical_pair(type_a: str, type_b: str) -> tuple[str, str] | None:
    """Die Richtung, in der das Paar gespeichert wird; None = nicht erlaubt."""
    if (type_a, type_b) in ALLOWED_PAIRS:
        return type_a, type_b
    if (type_b, type_a) in ALLOWED_PAIRS:
        return type_b, type_a
    return None


def partner_types(object_type: str) -> list[str]:
    """Womit sich dieser Typ verbinden lässt."""
    partners = []
    for source, target in ALLOWED_PAIRS:
        if source == object_type:
            partners.append(target)
        elif target == object_type:
            partners.append(source)
    return partners
