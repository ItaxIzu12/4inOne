"""Planner Phase 02 (08.12.2026): REST-Endpunkte für Aufgabenlisten, Schlagwörter, Notizordner, Projekte/Ziele,
Meilensteine, Erinnerungen und Termin-Ausnahmen. Alles privat: jede Abfrage filtert nach der anfragenden Person,
fremde IDs liefern 404 (Detail) bzw. „Nicht gefunden.“ (Verweis im Body). Gemeinsame Regeln: organisation/api_common.py."""

from __future__ import annotations

from datetime import date, datetime, time

from django.db import transaction
from django.db.models import Prefetch
from django.utils import timezone
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core.idempotency import idempotent

from . import calendars, services
from .api_common import SEARCH_FILTERS, ArchiveMixin, OptionalPagination, VersionedMixin
from .models import DEFAULT_TIMEZONE, DailyFocus, EventException, Milestone, NoteFolder, PersonalNote, PersonalProject, PersonalTask, Reminder, Tag, TaskList, TaskTimeBlock
from .planner_serializers import (
    TaskTimeBlockSerializer,
    DailyFocusSerializer, EventExceptionSerializer, MilestoneSerializer, NoteFolderSerializer, ProjectSerializer, ReminderSerializer, TagSerializer,
    TaskListSerializer,
)
from .views import OwnedViewSet, PrivateResponseMixin, _day, _int


class TaskListViewSet(VersionedMixin, ArchiveMixin, OwnedViewSet):
    """Aufgabenlisten. Löschen lässt die Aufgaben ohne Liste zurück (SET_NULL)."""

    queryset = TaskList.objects.all()
    serializer_class = TaskListSerializer
    filter_backends = SEARCH_FILTERS
    search_fields = ['name']
    ordering_fields = ['position', 'name', 'created_at']

    def get_queryset(self):
        return self.filter_archived(super().get_queryset().prefetch_related('tasks'))


class TagViewSet(OwnedViewSet):
    """Schlagwörter. Löschen entfernt sie von Aufgaben und Notizen, die Einträge bleiben."""

    queryset = Tag.objects.all()
    serializer_class = TagSerializer
    filter_backends = SEARCH_FILTERS
    search_fields = ['name']
    ordering_fields = ['name', 'created_at']


class NoteFolderViewSet(VersionedMixin, ArchiveMixin, OwnedViewSet):
    """Notizordner. Löschen lässt die Notizen ohne Ordner zurück (SET_NULL)."""

    queryset = NoteFolder.objects.all()
    serializer_class = NoteFolderSerializer
    filter_backends = SEARCH_FILTERS
    search_fields = ['name']
    ordering_fields = ['position', 'name', 'created_at']

    def get_queryset(self):
        return self.filter_archived(super().get_queryset().prefetch_related(Prefetch('notes', queryset=PersonalNote.objects.only('id', 'folder_id', 'archived_at'))))


class ProjectViewSet(VersionedMixin, ArchiveMixin, OwnedViewSet):
    """Projekte und Ziele. Filter ?kind=PROJECT|GOAL, ?status=, ?archived=, ?search=, ?ordering=, ?page=.
    Löschen entfernt Meilensteine; Aufgaben und Notizen bleiben ohne Projekt erhalten."""

    queryset = PersonalProject.objects.all()
    serializer_class = ProjectSerializer
    pagination_class = OptionalPagination
    filter_backends = SEARCH_FILTERS
    search_fields = ['title', 'description']
    ordering_fields = ['position', 'target_date', 'title', 'created_at', 'updated_at']

    def get_queryset(self):
        queryset = super().get_queryset().select_related('goal').prefetch_related(
            'milestones', Prefetch('tasks', queryset=PersonalTask.objects.only('id', 'project_ref_id', 'parent_id', 'status', 'archived_at')),
        )
        if self.action != 'list':
            return queryset
        queryset = self.filter_archived(queryset)
        params = self.request.query_params
        for param in ('kind', 'status'):
            if params.get(param):
                queryset = queryset.filter(**{param: params[param]})
        return queryset


class MilestoneViewSet(VersionedMixin, OwnedViewSet):
    """Meilensteine. Eigentum über das Projekt; ?project=<id> filtert."""

    queryset = Milestone.objects.all()
    serializer_class = MilestoneSerializer
    ordering_fields = ['position', 'due_date']

    def get_queryset(self):
        queryset = Milestone.objects.filter(project__owner=self.request.user).select_related('project')
        if self.action == 'list' and self.request.query_params.get('project'):
            queryset = queryset.filter(project_id=_int(self.request.query_params['project'], 'project'))
        return queryset

    @idempotent('organisation.milestone.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        serializer.save()

    def perform_destroy(self, instance):
        if instance.project.archived_at is not None:
            raise ValidationError({'project_id': 'Das Projekt ist archiviert. Stell es zuerst wieder her.'})
        instance.delete()

    @action(detail=False, methods=['post'])
    def reorder(self, request):
        """Planner Phase 08: neue Reihenfolge der Meilensteine eines Projekts in einem Schritt.
        Körper `{project_id, ids: [...]}`; die Liste muss genau die Meilensteine des Projekts enthalten."""
        project_id = _int(request.data.get('project_id'), 'project_id')
        project = PersonalProject.objects.filter(owner=request.user, pk=project_id).first()
        if project is None:
            raise NotFound()
        if project.archived_at is not None:
            raise ValidationError({'project_id': 'Das Projekt ist archiviert. Stell es zuerst wieder her.'})
        ids = request.data.get('ids')
        if not isinstance(ids, list) or not all(isinstance(i, int) and not isinstance(i, bool) for i in ids):
            raise ValidationError({'ids': 'Bitte eine Liste von Meilenstein-Ids.'})
        milestones = {m.id: m for m in project.milestones.all()}
        if len(ids) != len(set(ids)) or set(ids) != set(milestones):
            raise ValidationError({'ids': 'Die Liste muss genau die Meilensteine dieses Projekts enthalten.'})
        with transaction.atomic():
            for position, pk in enumerate(ids):
                m = milestones[pk]
                if m.position != position:
                    m.position = position
                    m.version += 1
                    m.save(update_fields=['position', 'version', 'updated_at'])
        ordered = Milestone.objects.filter(project=project).order_by('position', 'due_date', 'id')
        return Response(self.get_serializer(ordered, many=True).data)


class ReminderViewSet(OwnedViewSet):
    """Erinnerungen an eigene Aufgaben oder sichtbare Termine (auch aus gemeinsamen Kalendern). ?event=<id>, ?task=<id>.
    Versand gibt es in Phase 02 noch nicht; `due_at` zeigt den nächsten Zeitpunkt."""

    queryset = Reminder.objects.all()
    serializer_class = ReminderSerializer

    def get_queryset(self):
        queryset = super().get_queryset().select_related('event', 'task')
        if self.action == 'list':
            for param in ('event', 'task'):
                if self.request.query_params.get(param):
                    queryset = queryset.filter(**{f'{param}_id': _int(self.request.query_params[param], param)})
        return queryset


class EventExceptionViewSet(OwnedViewSet):
    """Ausnahmen einzelner Vorkommen einer Serie (absagen oder ändern). Lesen: alle sichtbaren Serien; anlegen, ändern,
    löschen: nur wer die Serie bearbeiten darf. ?event=<id> filtert. Löschen stellt das Vorkommen wieder her."""

    queryset = EventException.objects.all()
    serializer_class = EventExceptionSerializer

    def get_queryset(self):
        queryset = EventException.objects.filter(event__in=calendars.visible_events(self.request.user)).select_related('event')
        if self.action == 'list' and self.request.query_params.get('event'):
            queryset = queryset.filter(event_id=_int(self.request.query_params['event'], 'event'))
        return queryset

    def _check(self, event):
        if not calendars.can_edit_event(self.request.user, event):
            raise PermissionDenied('Diesen Termin kannst du nur ansehen.')

    def perform_create(self, serializer):
        self._check(serializer.validated_data['event'])
        with transaction.atomic():
            event = type(serializer.validated_data['event']).objects.select_for_update().get(pk=serializer.validated_data['event'].pk)
            if event.exceptions.filter(original_start=serializer.validated_data['original_start']).exists():
                raise ValidationError({'original_start': 'Für dieses Vorkommen gibt es schon eine Ausnahme.'})
            serializer.save()
            event.version += 1
            event.save(update_fields=['version', 'updated_at'])

    def perform_update(self, serializer):
        self._check(serializer.instance.event)
        serializer.save()

    def perform_destroy(self, instance):
        self._check(instance.event)
        instance.delete()


class DailyFocusViewSet(OwnedViewSet):
    """Tagesfokus (Planner Phase 04). GET ?day=JJJJ-MM-TT (ohne: heute in ?timezone=, Vorgabe Europe/Berlin) liefert
    die höchstens drei Einträge des Tages mit Aufgabe. POST {day, task_id} hängt an, DELETE nimmt heraus (die Aufgabe
    bleibt). Kein Ändern: zum Umstellen herausnehmen und neu wählen."""

    queryset = DailyFocus.objects.all()
    serializer_class = DailyFocusSerializer
    http_method_names = ['get', 'post', 'delete', 'head', 'options']

    def get_queryset(self):
        queryset = super().get_queryset().select_related('task')
        if self.action != 'list':
            return queryset
        raw = self.request.query_params.get('day')
        if raw:
            try:
                day = date.fromisoformat(raw)
            except ValueError:
                raise ValidationError({'day': 'Datum im Format JJJJ-MM-TT angeben.'})
        else:
            day = timezone.now().astimezone(services.zone(self.request.query_params.get('timezone', 'Europe/Berlin'))).date()
        return queryset.filter(day=day)

    def perform_create(self, serializer):
        with transaction.atomic():
            # Sperre auf die Einträge des Tages, damit zwei gleichzeitige Klicks nicht vier ergeben.
            existing = list(DailyFocus.objects.select_for_update().filter(owner=self.request.user, day=serializer.validated_data['day']))
            if len(existing) >= DailyFocus.MAX_PER_DAY:
                raise ValidationError({'task_id': f'Höchstens {DailyFocus.MAX_PER_DAY} Aufgaben im Tagesfokus.'})
            position = max((e.position for e in existing), default=-1) + 1
            serializer.save(owner=self.request.user, position=position)


class TaskTimeBlockViewSet(VersionedMixin, OwnedViewSet):
    """Zeitblöcke für Aufgaben (Time Blocking, Planner Phase 06). ?start=JJJJ-MM-TT&end=JJJJ-MM-TT (höchstens 400 Tage,
    Tage in ?timezone=) liefert die Blöcke, die den Zeitraum berühren; ?task=<id> die einer Aufgabe. Löschen entfernt nur
    den Block, nie die Aufgabe. Blöcke archivierter Aufgaben erscheinen im Kalender nicht."""

    queryset = TaskTimeBlock.objects.all()
    serializer_class = TaskTimeBlockSerializer

    def get_queryset(self):
        queryset = super().get_queryset().select_related('task')
        if self.action != 'list':
            return queryset
        params = self.request.query_params
        if params.get('task'):
            return queryset.filter(task_id=_int(params['task'], 'task'))
        queryset = queryset.filter(task__archived_at__isnull=True)
        if params.get('start') or params.get('end'):
            start, end = _day(params.get('start'), 'start'), _day(params.get('end'), 'end')
            if end < start or (end - start).days > services.MAX_RANGE_DAYS:
                raise ValidationError({'end': f'Zeitraum höchstens {services.MAX_RANGE_DAYS} Tage.'})
            tz = services.zone(params.get('timezone', DEFAULT_TIMEZONE))
            lower = datetime.combine(start, time.min, tzinfo=tz)
            upper = datetime.combine(end, time.max, tzinfo=tz)
            queryset = queryset.filter(starts_at__lte=upper, ends_at__gt=lower)
        return queryset

    @idempotent('organisation.task_block.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        extra = {}
        name = self.request.query_params.get('timezone')
        if name and 'timezone' not in serializer.validated_data:
            services.zone(name)
            extra['timezone'] = name
        serializer.save(owner=self.request.user, **extra)


class DeadlinesView(PrivateResponseMixin, APIView):
    """Fristen aus Projekten & Zielen (Planner Phase 09): GET ?start=JJJJ-MM-TT&end=JJJJ-MM-TT (beide nötig, höchstens
    400 Tage). Zieldaten laufender Projekte/Ziele und offene Meilensteine – nur lesend, nur eigene, für Kalender und
    Übersicht. Gespeichert wird nichts (services.project_deadlines)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        params = request.query_params
        start, end = _day(params.get('start'), 'start'), _day(params.get('end'), 'end')
        if end < start or (end - start).days > services.MAX_RANGE_DAYS:
            raise ValidationError({'end': f'Zeitraum höchstens {services.MAX_RANGE_DAYS} Tage.'})
        return Response(services.project_deadlines(request.user, start, end))
