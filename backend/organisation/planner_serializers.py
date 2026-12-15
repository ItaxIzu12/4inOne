"""Planner Phase 02 (08.12.2026): Serializer für Listen, Tags, Ordner, Projekte/Ziele, Meilensteine, Erinnerungen und
Termin-Ausnahmen – plus die gemeinsamen Felder, die auf eigene Objekte verweisen.

Isolation: Jeder Verweis (`*_id`) wird nur gegen die Objekte der anfragenden Person aufgelöst
(`OwnedRelatedField`). Eine fremde ID verhält sich genau wie eine nicht vorhandene – die Antwort verrät nie, ob es
das Objekt gibt."""

from __future__ import annotations

from datetime import timedelta

from django.utils import timezone
from rest_framework import serializers

from . import services
from .models import (
    DailyFocus, EventException, Milestone, NoteFolder, PersonalEvent, PersonalProject, PersonalTask, Reminder, Tag,
    TaskCompletion, TaskList, TaskTimeBlock,
)

NOT_FOUND = 'Nicht gefunden.'
_ONE_DAY = timedelta(days=1)


def _user(serializer):
    request = serializer.context.get('request')
    return getattr(request, 'user', None)


class OwnedRelatedField(serializers.PrimaryKeyRelatedField):
    """PrimaryKeyRelatedField, das nur Objekte der anfragenden Person kennt (`owner_path` = Weg zum Eigentümer)."""

    default_error_messages = {
        'does_not_exist': NOT_FOUND,
        'incorrect_type': NOT_FOUND,
    }

    def __init__(self, model, owner_path='owner', active_only=False, **kwargs):
        self.model = model
        self.owner_path = owner_path
        self.active_only = active_only
        kwargs.setdefault('queryset', model.objects.none())
        super().__init__(**kwargs)

    def get_queryset(self):
        user = _user(self.parent.parent if isinstance(self.parent, serializers.ManyRelatedField) else self.parent)
        if user is None or not user.is_authenticated:
            return self.model.objects.none()
        queryset = self.model.objects.filter(**{self.owner_path: user})
        if self.active_only:
            queryset = queryset.filter(archived_at__isnull=True)
        return queryset


def _clean(value: str, field: str = 'title') -> str:
    value = (value or '').strip()
    if not value:
        raise serializers.ValidationError('Bitte gib einen Namen ein.' if field == 'name' else 'Bitte gib einen Titel ein.')
    return value


class TaskListSerializer(serializers.ModelSerializer):
    open_task_count = serializers.SerializerMethodField()

    class Meta:
        model = TaskList
        fields = ['id', 'name', 'color', 'position', 'archived_at', 'open_task_count', 'version', 'created_at', 'updated_at']
        read_only_fields = ['id', 'archived_at', 'version', 'created_at', 'updated_at']

    def get_open_task_count(self, obj) -> int:
        return sum(1 for t in obj.tasks.all() if t.status in PersonalTask.ACTIVE_STATUSES and t.archived_at is None and t.parent_id is None)

    def validate_name(self, value):
        value = _clean(value, 'name')
        clash = TaskList.objects.filter(owner=_user(self), name__iexact=value, archived_at__isnull=True)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError('Eine Liste mit diesem Namen gibt es schon.')
        return value


class TagSerializer(serializers.ModelSerializer):
    class Meta:
        model = Tag
        fields = ['id', 'name', 'color', 'created_at']
        read_only_fields = ['id', 'created_at']

    def validate_name(self, value):
        value = _clean(value, 'name').lstrip('#').strip()
        if not value:
            raise serializers.ValidationError('Bitte gib einen Namen ein.')
        clash = Tag.objects.filter(owner=_user(self), name__iexact=value)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError('Dieses Schlagwort gibt es schon.')
        return value


class NoteFolderSerializer(serializers.ModelSerializer):
    note_count = serializers.SerializerMethodField()

    class Meta:
        model = NoteFolder
        fields = ['id', 'name', 'position', 'archived_at', 'note_count', 'version', 'created_at', 'updated_at']
        read_only_fields = ['id', 'archived_at', 'version', 'created_at', 'updated_at']

    def get_note_count(self, obj) -> int:
        return sum(1 for n in obj.notes.all() if n.archived_at is None)

    def validate_name(self, value):
        value = _clean(value, 'name')
        clash = NoteFolder.objects.filter(owner=_user(self), name__iexact=value, archived_at__isnull=True)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError('Einen Ordner mit diesem Namen gibt es schon.')
        return value


class MilestoneSerializer(serializers.ModelSerializer):
    project_id = OwnedRelatedField(PersonalProject, source='project', owner_path='owner')
    done = serializers.BooleanField(required=False, write_only=True)

    class Meta:
        model = Milestone
        fields = ['id', 'project_id', 'title', 'due_date', 'done', 'done_at', 'weight', 'position', 'version', 'created_at', 'updated_at']
        read_only_fields = ['id', 'done_at', 'version', 'created_at', 'updated_at']

    def validate_title(self, value):
        return _clean(value)

    def validate_weight(self, value):
        if not 1 <= value <= Milestone.MAX_WEIGHT:
            raise serializers.ValidationError(f'Gewicht von 1 bis {Milestone.MAX_WEIGHT}.')
        return value

    def validate(self, attrs):
        if self.instance is not None and 'project' in attrs and attrs['project'] != self.instance.project:
            raise serializers.ValidationError({'project_id': 'Ein Meilenstein bleibt bei seinem Projekt.'})
        project = attrs.get('project') or getattr(self.instance, 'project', None)
        if project is not None and project.archived_at is not None:
            # Planner Phase 08: archivierte Projekte sind nur lesbar (docs/planner/08-projects.md › Archiv)
            raise serializers.ValidationError({'project_id': 'Das Projekt ist archiviert. Stell es zuerst wieder her.'})
        if 'done' in attrs:
            done = attrs.pop('done')
            current = self.instance.done_at if self.instance else None
            attrs['done_at'] = (current or timezone.now()) if done else None
        return attrs

    def to_representation(self, obj):
        data = super().to_representation(obj)
        data['done'] = obj.done_at is not None
        return data


class ProjectSerializer(serializers.ModelSerializer):
    progress = serializers.SerializerMethodField()
    next_milestone = serializers.SerializerMethodField()
    # Planner Phase 08 (Ausbau): ein Projekt kann einem eigenen Ziel dienen; fremde oder archivierte Ziele gibt es nicht
    goal_id = OwnedRelatedField(PersonalProject, source='goal', active_only=True, required=False, allow_null=True)
    goal_title = serializers.CharField(source='goal.title', read_only=True, default=None)
    metric_start = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True, coerce_to_string=False)
    metric_target = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True, coerce_to_string=False)
    metric_current = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True, coerce_to_string=False)

    class Meta:
        model = PersonalProject
        fields = [
            'id', 'kind', 'title', 'description', 'motivation', 'success_criteria', 'status', 'start_date', 'target_date',
            'completed_at', 'color', 'position', 'archived_at', 'goal_id', 'goal_title', 'progress_mode', 'metric_unit',
            'metric_start', 'metric_target', 'metric_current', 'manual_progress', 'manual_progress_at', 'progress',
            'next_milestone', 'version', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'completed_at', 'archived_at', 'manual_progress_at', 'version', 'created_at', 'updated_at']

    def get_progress(self, obj) -> dict:
        return services.project_progress(obj)

    def get_next_milestone(self, obj) -> dict | None:
        """Planner Phase 08: erster offener Meilenstein in der gespeicherten Reihenfolge („Nächster Schritt“)."""
        step = next((m for m in obj.milestones.all() if m.done_at is None), None)
        return {'id': step.id, 'title': step.title, 'due_date': step.due_date} if step else None

    def validate_title(self, value):
        return _clean(value)

    def validate(self, attrs):
        if self.instance is not None and self.instance.archived_at is not None:
            raise serializers.ValidationError({'detail': 'Archivierte Projekte lassen sich nur wiederherstellen, nicht bearbeiten.'})
        start = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        target = attrs.get('target_date', getattr(self.instance, 'target_date', None))
        if start and target and target < start:
            raise serializers.ValidationError({'target_date': 'Das Zieldatum liegt vor dem Start.'})
        self._validate_goal(attrs)
        self._validate_progress(attrs)
        if 'status' in attrs:
            if self.instance is None:
                # Neu angelegt wird geplant oder aktiv – fertig oder abgebrochen ergibt beim Anlegen keinen Sinn
                if attrs['status'] not in (PersonalProject.Status.PLANNED, PersonalProject.Status.ACTIVE):
                    raise serializers.ValidationError({'status': 'Neu angelegt wird ein Vorhaben geplant oder aktiv.'})
            else:
                services.check_transition(services.PROJECT_TRANSITIONS, self.instance.status, attrs['status'])
            if attrs['status'] == PersonalProject.Status.COMPLETED:
                attrs['completed_at'] = getattr(self.instance, 'completed_at', None) or timezone.now()
            else:
                attrs['completed_at'] = None
        return attrs

    def _validate_goal(self, attrs):
        kind = attrs.get('kind', getattr(self.instance, 'kind', PersonalProject.Kind.PROJECT))
        goal = attrs.get('goal', getattr(self.instance, 'goal', None))
        if goal is None:
            return
        if kind != PersonalProject.Kind.PROJECT:
            raise serializers.ValidationError({'goal_id': 'Nur ein Projekt kann einem Ziel dienen.'})
        if goal.kind != PersonalProject.Kind.GOAL:
            raise serializers.ValidationError({'goal_id': 'Zuordnen lässt sich nur ein Ziel.'})
        if self.instance is not None and goal.pk == self.instance.pk:
            raise serializers.ValidationError({'goal_id': 'Ein Vorhaben kann sich nicht selbst zugeordnet sein.'})

    def _validate_progress(self, attrs):
        if self.instance is not None and attrs.get('kind') == PersonalProject.Kind.PROJECT \
                and self.instance.kind == PersonalProject.Kind.GOAL and self.instance.projects.exists():
            raise serializers.ValidationError({'kind': 'Diesem Ziel sind Projekte zugeordnet. Löse sie zuerst.'})
        if 'manual_progress' in attrs:
            value = attrs['manual_progress']
            if value is not None and value > 100:
                raise serializers.ValidationError({'manual_progress': 'Höchstens 100 %.'})
            # Der selbst eingeschätzte Wert trägt seinen Zeitpunkt – so bleibt sichtbar, wie aktuell er ist
            attrs['manual_progress_at'] = timezone.now() if value is not None else None
        unit = attrs.get('metric_unit')
        if unit is not None:
            attrs['metric_unit'] = unit.strip()
        start = attrs.get('metric_start', getattr(self.instance, 'metric_start', None))
        target = attrs.get('metric_target', getattr(self.instance, 'metric_target', None))
        if target is not None and start is not None and target == start:
            raise serializers.ValidationError({'metric_target': 'Zielwert und Startwert sind gleich – so lässt sich kein Fortschritt messen.'})


class ReminderSerializer(serializers.ModelSerializer):
    event_id = serializers.PrimaryKeyRelatedField(source='event', queryset=PersonalEvent.objects.none(), required=False, allow_null=True,
                                                  error_messages={'does_not_exist': NOT_FOUND, 'incorrect_type': NOT_FOUND})
    task_id = OwnedRelatedField(PersonalTask, source='task', required=False, allow_null=True)
    due_at = serializers.SerializerMethodField()

    class Meta:
        model = Reminder
        fields = ['id', 'event_id', 'task_id', 'minutes_before', 'due_at', 'created_at']
        read_only_fields = ['id', 'created_at']

    def get_fields(self):
        fields = super().get_fields()
        user = _user(self)
        if user is not None and user.is_authenticated:
            from .calendars import visible_events

            fields['event_id'].queryset = visible_events(user)
        return fields

    def get_due_at(self, obj):
        moment = services.reminder_due_at(obj)
        return moment.isoformat() if moment else None

    def validate_minutes_before(self, value):
        if value > Reminder.MAX_MINUTES:
            raise serializers.ValidationError('Höchstens vier Wochen vorher.')
        return value

    def validate(self, attrs):
        event = attrs.get('event', getattr(self.instance, 'event', None))
        task = attrs.get('task', getattr(self.instance, 'task', None))
        if bool(event) == bool(task):
            raise serializers.ValidationError({'event_id': 'Eine Erinnerung gehört zu genau einem Termin oder einer Aufgabe.'})
        if task is not None and task.due_date is None:
            raise serializers.ValidationError({'task_id': 'Die Aufgabe braucht ein Fälligkeitsdatum.'})
        minutes = attrs.get('minutes_before', getattr(self.instance, 'minutes_before', 0))
        clash = Reminder.objects.filter(owner=_user(self), event=event, task=task, minutes_before=minutes)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError({'minutes_before': 'Diese Erinnerung gibt es schon.'})
        return attrs


class EventExceptionSerializer(serializers.ModelSerializer):
    """Ausnahme eines Vorkommens. `event_id` muss eine Serie sein, die die Person bearbeiten darf (prüft die View)."""

    event_id = serializers.PrimaryKeyRelatedField(source='event', queryset=PersonalEvent.objects.none(),
                                                  error_messages={'does_not_exist': NOT_FOUND, 'incorrect_type': NOT_FOUND})

    class Meta:
        model = EventException
        fields = ['id', 'event_id', 'original_start', 'cancelled', 'title', 'starts_at', 'ends_at', 'location', 'description',
                  'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_fields(self):
        fields = super().get_fields()
        user = _user(self)
        if user is not None and user.is_authenticated:
            from .calendars import visible_events

            fields['event_id'].queryset = visible_events(user)
        return fields

    def validate(self, attrs):
        event = attrs.get('event', getattr(self.instance, 'event', None))
        if self.instance is not None:
            for field in ('event', 'original_start'):
                if field in attrs and attrs[field] != getattr(self.instance, field):
                    raise serializers.ValidationError({f'{field}_id' if field == 'event' else field: 'Lässt sich nicht ändern.'})
        if not event.recurrence:
            raise serializers.ValidationError({'event_id': 'Nur Serien haben Ausnahmen.'})
        original = attrs.get('original_start', getattr(self.instance, 'original_start', None))
        if self.instance is None:
            tz = services.event_zone(event)
            local = original.astimezone(tz).date()
            hits = services.occurrences_for_event(event, local - _ONE_DAY, local + _ONE_DAY, tz)
            if not any(o.original_start == original for o in hits):
                raise serializers.ValidationError({'original_start': 'Zu diesem Zeitpunkt gibt es kein Vorkommen.'})
        start = attrs.get('starts_at', getattr(self.instance, 'starts_at', None))
        end = attrs.get('ends_at', getattr(self.instance, 'ends_at', None))
        if start and end and end < start:
            raise serializers.ValidationError({'ends_at': 'Das Ende liegt vor dem Beginn.'})
        if 'title' in attrs and attrs['title'] is not None:
            attrs['title'] = _clean(attrs['title'])
        return attrs



class FocusTaskSerializer(serializers.ModelSerializer):
    """Was der Tagesfokus von der Aufgabe zeigt – gelesen, nie kopiert."""

    class Meta:
        model = PersonalTask
        fields = ['id', 'title', 'status', 'priority', 'due_date', 'due_time', 'project', 'archived_at', 'version']
        read_only_fields = fields


class DailyFocusSerializer(serializers.ModelSerializer):
    """Tagesfokus (Planner Phase 04). Anlegen mit {day, task_id}; die Reihenfolge ergibt sich aus dem Hinzufügen.
    Höchstens drei je Tag, jede Aufgabe einmal, nur eigene, nicht archivierte und nicht erledigte Aufgaben."""

    task_id = OwnedRelatedField(PersonalTask, source='task', active_only=True)
    task = FocusTaskSerializer(read_only=True)

    class Meta:
        model = DailyFocus
        fields = ['id', 'day', 'task_id', 'task', 'position', 'created_at']
        read_only_fields = ['id', 'position', 'created_at']

    def validate(self, attrs):
        task, day = attrs['task'], attrs['day']
        if task.status not in PersonalTask.ACTIVE_STATUSES:
            raise serializers.ValidationError({'task_id': 'Erledigte Aufgaben kommen nicht in den Tagesfokus.'})
        entries = DailyFocus.objects.filter(owner=_user(self), day=day)
        if entries.filter(task=task).exists():
            raise serializers.ValidationError({'task_id': 'Diese Aufgabe ist schon im Tagesfokus.'})
        if entries.count() >= DailyFocus.MAX_PER_DAY:
            raise serializers.ValidationError({'task_id': f'Höchstens {DailyFocus.MAX_PER_DAY} Aufgaben im Tagesfokus.'})
        return attrs


# ---------------------------------------------------------------------------- Planner Phase 06: Aufgaben


class TaskCompletionSerializer(serializers.ModelSerializer):
    """Eine Erledigung, nur lesend (Verlauf wiederkehrender Aufgaben)."""

    class Meta:
        model = TaskCompletion
        fields = ['id', 'occurrence_date', 'completed_at']
        read_only_fields = fields


class BlockTaskSerializer(serializers.ModelSerializer):
    """Was ein Zeitblock von seiner Aufgabe zeigt – gelesen, nie kopiert (Titel, Erledigt-Status, Fälligkeit)."""

    class Meta:
        model = PersonalTask
        fields = ['id', 'title', 'status', 'priority', 'due_date', 'due_time', 'estimated_minutes', 'category']
        read_only_fields = fields


class TaskTimeBlockSerializer(serializers.ModelSerializer):
    """Zeitblock (Time Blocking). Anlegen mit {task_id, starts_at, ends_at}; nur für eigene, nicht archivierte
    Aufgaben. Ende nach Beginn, höchstens 24 Stunden."""

    task_id = OwnedRelatedField(PersonalTask, source='task', active_only=True)
    task = BlockTaskSerializer(read_only=True)

    class Meta:
        model = TaskTimeBlock
        fields = ['id', 'task_id', 'task', 'starts_at', 'ends_at', 'timezone', 'version', 'created_at', 'updated_at']
        read_only_fields = ['id', 'version', 'created_at', 'updated_at']

    def validate_timezone(self, value):
        services.zone(value)
        return value

    def validate(self, attrs):
        if self.instance is not None and 'task' in attrs and attrs['task'].pk != self.instance.task_id:
            raise serializers.ValidationError({'task_id': 'Ein Zeitblock bleibt bei seiner Aufgabe.'})
        starts = attrs.get('starts_at', getattr(self.instance, 'starts_at', None))
        ends = attrs.get('ends_at', getattr(self.instance, 'ends_at', None))
        if starts and ends and ends <= starts:
            raise serializers.ValidationError({'ends_at': 'Das Ende liegt vor dem Beginn.'})
        if starts and ends and ends - starts > timedelta(hours=TaskTimeBlock.MAX_HOURS):
            raise serializers.ValidationError({'ends_at': f'Ein Zeitblock dauert höchstens {TaskTimeBlock.MAX_HOURS} Stunden.'})
        return attrs


class TaskBulkSerializer(serializers.Serializer):
    """Mehrfachauswahl: eine Aktion für bis zu 200 eigene Aufgaben, alles oder nichts.
    `update` nimmt entweder `changes` (für alle gleich) oder `items` [{id, changes}] (z. B. Rückgängig)."""

    MAX = 200
    ACTIONS = ('complete', 'uncomplete', 'reopen', 'start', 'archive', 'restore', 'delete', 'update')
    UPDATE_FIELDS = ('due_date', 'due_time', 'priority', 'list_id', 'project_id', 'category', 'status', 'tag_ids', 'estimated_minutes', 'position')

    action = serializers.ChoiceField(choices=ACTIONS)
    ids = serializers.ListField(child=serializers.IntegerField(min_value=1), required=False, max_length=MAX)
    changes = serializers.DictField(required=False)
    items = serializers.ListField(child=serializers.DictField(), required=False, max_length=MAX)

    def validate(self, attrs):
        if attrs.get('items') is not None:
            if attrs['action'] != 'update':
                raise serializers.ValidationError({'items': 'Einzelne Änderungen gibt es nur bei „update“.'})
            attrs['ids'] = []
            for item in attrs['items']:
                if not isinstance(item.get('id'), int) or not isinstance(item.get('changes', {}), dict):
                    raise serializers.ValidationError({'items': 'Jeder Eintrag braucht id und changes.'})
                attrs['ids'].append(item['id'])
        if not attrs.get('ids'):
            raise serializers.ValidationError({'ids': 'Keine Aufgaben gewählt.'})
        if len(set(attrs['ids'])) != len(attrs['ids']):
            raise serializers.ValidationError({'ids': 'Jede Aufgabe nur einmal.'})
        if attrs['action'] == 'update':
            changes = [attrs.get('changes') or {}] if attrs.get('items') is None else [i.get('changes', {}) for i in attrs['items']]
            for change in changes:
                unknown = set(change) - set(self.UPDATE_FIELDS)
                if unknown or not change:
                    raise serializers.ValidationError({'changes': f'Erlaubt: {", ".join(self.UPDATE_FIELDS)}.'})
        return attrs
