from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.utils import timezone
from rest_framework import serializers
from core import rrule
from core.recurrence import SIMPLE
from .note_format import validate_body
from .models import FileCategory, NoteFolder, PersonalEvent, PersonalFile, PersonalNote, PersonalProject, PersonalTask, Recurrence, Tag, TaskList
from .planner_serializers import OwnedRelatedField


def _clean_title(value: str) -> str:
    value = value.strip()
    if not value:
        raise serializers.ValidationError('Bitte einen Titel eingeben.')
    return value


class PersonalEventSerializer(serializers.ModelSerializer):
    """Termin. Vergangene Termine sind erlaubt (ein Kalender hat Historie).
    In der Zeitraum-Liste (events/?start=&end=) erscheinen wiederkehrende
    Termine einmal pro Vorkommen: starts_at/ends_at sind dann die des
    Vorkommens, series_starts_at der ursprüngliche Beginn."""

    # Gemeinsamer Kalender (31.10.2026): nur die ID; ob die Person dort schreiben darf, prüft die View über
    # organisation/calendars.py — so verrät eine fremde ID nie, ob es den Kalender gibt.
    calendar = serializers.IntegerField(source='calendar_id', allow_null=True, required=False, min_value=1, max_value=2**63 - 1)
    # Freigabe wie Outlook: mit wem (Konten mit Freigabe) dieser Termin geteilt ist. Schreiben nur die Erstellerin/
    # der Ersteller (View prüft); lesen nur sie/er selbst — Empfänger sehen nicht, wer ihn sonst noch sieht.
    shared_with = serializers.ListField(child=serializers.IntegerField(min_value=1, max_value=2**63 - 1), required=False, max_length=50)
    calendar_name = serializers.SerializerMethodField()
    calendar_color = serializers.SerializerMethodField()
    created_by = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()

    class Meta:
        model = PersonalEvent
        fields = [
            'id', 'title', 'starts_at', 'ends_at', 'all_day', 'recurrence', 'rrule', 'timezone', 'start_date', 'end_date',
            'location', 'description', 'category', 'calendar', 'calendar_name', 'calendar_color', 'shared_with', 'created_by',
            'can_edit', 'version', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'version', 'created_at', 'updated_at']
        extra_kwargs = {'starts_at': {'required': False}}

    def _viewer(self):
        request = self.context.get('request')
        return getattr(request, 'user', None)

    def get_calendar_name(self, event) -> str:
        return event.calendar.name if event.calendar_id else ''

    def get_calendar_color(self, event) -> str:
        return event.calendar.color if event.calendar_id else ''

    def to_representation(self, event):
        data = super().to_representation(event)
        viewer = self._viewer()
        own = viewer is not None and event.owner_id == viewer.pk
        data['shared_with'] = sorted(s.user_id for s in event.shares.all()) if own else []
        # Für mich freigegeben (nicht über einen gemeinsamen Kalender): wessen Kalender — zum Ein-/Ausblenden.
        data['shared_by'] = event.owner_id if viewer is not None and not own and not event.calendar_id else None
        return data

    def get_created_by(self, event) -> str:
        """Bei Terminen anderer (Gruppe oder Freigabe): wer ihn eingetragen hat (Anzeigename, nie die E-Mail)."""
        viewer = self._viewer()
        if viewer is None or event.owner_id == viewer.pk:
            return ''
        from core.invitations import display_name

        return display_name(event.owner)

    def get_can_edit(self, event) -> bool:
        viewer = self._viewer()
        if viewer is None:
            return True
        from organisation.calendars import can_edit_event

        return can_edit_event(viewer, event)

    def validate_title(self, value):
        return _clean_title(value)

    def validate_timezone(self, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise serializers.ValidationError('Unbekannte Zeitzone.')
        return value

    def validate_rrule(self, value):
        if not value:
            return ''
        try:
            return rrule.validate(value)
        except rrule.RuleError as error:
            raise serializers.ValidationError(str(error))

    def validate(self, attrs):
        # Wiederholung: eine eigene Regel macht den Termin zu „custom“; ein einfacher Rhythmus löscht die Regel.
        if attrs.get('rrule'):
            attrs['recurrence'] = Recurrence.CUSTOM
        elif 'recurrence' in attrs and attrs['recurrence'] != Recurrence.CUSTOM:
            attrs['rrule'] = ''
        recurrence = attrs.get('recurrence', getattr(self.instance, 'recurrence', ''))
        rule = attrs.get('rrule', getattr(self.instance, 'rrule', ''))
        if recurrence == Recurrence.CUSTOM and not rule:
            raise serializers.ValidationError({'rrule': 'Für eine eigene Wiederholung fehlt die Regel.'})
        # Ganztägig: lokale Daten sind die Quelle; ohne Daten bleibt der alte Weg über starts_at.
        all_day = attrs.get('all_day', getattr(self.instance, 'all_day', False))
        if all_day:
            start_date = attrs.get('start_date', getattr(self.instance, 'start_date', None) if 'starts_at' not in attrs else None)
            end_date = attrs.get('end_date', getattr(self.instance, 'end_date', None) if 'ends_at' not in attrs else None)
            if 'start_date' not in attrs and 'starts_at' in attrs:
                attrs['start_date'] = None
                attrs['end_date'] = None
            if start_date and end_date and end_date < start_date:
                raise serializers.ValidationError({'end_date': 'Das Enddatum liegt vor dem Startdatum.'})
            if start_date is None and attrs.get('starts_at', getattr(self.instance, 'starts_at', None)) is None:
                raise serializers.ValidationError({'start_date': 'Bitte wähle ein Datum.'})
            if start_date is not None:
                attrs['start_date'] = start_date
                attrs['end_date'] = end_date
                # starts_at wird beim Speichern aus dem Datum abgeleitet (services.sync_all_day)
                attrs.setdefault('starts_at', getattr(self.instance, 'starts_at', None) or _placeholder(start_date))
        elif attrs.get('starts_at', getattr(self.instance, 'starts_at', None)) is None:
            raise serializers.ValidationError({'starts_at': 'Bitte wähle einen Beginn.'})
        start = attrs.get('starts_at', getattr(self.instance, 'starts_at', None))
        end = attrs.get('ends_at', getattr(self.instance, 'ends_at', None))
        if all_day and attrs.get('start_date'):
            end = None  # bei ganztägig prüfen die Daten
        if end and start and end < start:
            same_day = end.date() == start.date()
            raise serializers.ValidationError(
                {'ends_at': 'Das Ende liegt vor dem Beginn.' if same_day else 'Das Enddatum liegt vor dem Startdatum.'}
            )
        return attrs


def _placeholder(day):
    from datetime import datetime, time
    from zoneinfo import ZoneInfo as Zone

    from .models import DEFAULT_TIMEZONE

    return datetime.combine(day, time.min, tzinfo=Zone(DEFAULT_TIMEZONE))


class PersonalTaskSerializer(serializers.ModelSerializer):
    """Aufgabe. Vergangene Fälligkeiten sind erlaubt (Grundlage für „Überfällig“).
    `recurrence` (täglich/wöchentlich/monatlich/jährlich) setzt die Intervalle wie im
    Haushalt; null = einmalig."""

    recurrence = serializers.ChoiceField(choices=list(SIMPLE), required=False, allow_null=True, write_only=True)
    repeat = serializers.SerializerMethodField()
    # Planner Phase 02: Verweise nur auf eigene Objekte (fremde IDs = „Nicht gefunden.“)
    project_id = OwnedRelatedField(PersonalProject, source='project_ref', required=False, allow_null=True, active_only=True)
    list_id = OwnedRelatedField(TaskList, source='task_list', required=False, allow_null=True, active_only=True)
    parent_id = OwnedRelatedField(PersonalTask, source='parent', required=False, allow_null=True)
    tag_ids = OwnedRelatedField(Tag, source='tags', many=True, required=False)
    subtasks = serializers.SerializerMethodField()
    # Planner Phase 06: eingeplante Zeit (Summe der Zeitblöcke) und der nächste Block – getrennt von der Schätzung.
    planned = serializers.SerializerMethodField()

    class Meta:
        model = PersonalTask
        fields = [
            'id', 'title', 'description', 'due_date', 'due_time', 'priority', 'status', 'project', 'project_id', 'list_id',
            'parent_id', 'tag_ids', 'subtasks', 'position', 'archived_at', 'version', 'timezone',
            'recurrence', 'repeat', 'recurrence_days', 'recurrence_months', 'last_done_at', 'completed_at',
            'estimated_minutes', 'category', 'planned', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'repeat', 'recurrence_days', 'recurrence_months', 'last_done_at', 'archived_at', 'version',
                            'completed_at', 'planned', 'created_at', 'updated_at']

    def get_planned(self, obj) -> dict:
        blocks = list(obj.time_blocks.all())
        now = timezone.now()
        upcoming = [b for b in blocks if b.ends_at > now]
        nxt = min(upcoming, key=lambda b: b.starts_at) if upcoming else None
        return {
            'count': len(blocks),
            'minutes': sum(int((b.ends_at - b.starts_at).total_seconds() // 60) for b in blocks),
            'next': {'id': nxt.pk, 'starts_at': nxt.starts_at, 'ends_at': nxt.ends_at} if nxt else None,
        }

    def validate_estimated_minutes(self, value):
        if value is not None and not 1 <= value <= PersonalTask.MAX_ESTIMATE_MINUTES:
            raise serializers.ValidationError('Die Schätzung liegt zwischen 1 Minute und 7 Tagen.')
        return value

    def validate_status(self, value):
        current = getattr(self.instance, 'status', None)
        if current is None and value not in (PersonalTask.Status.OPEN, PersonalTask.Status.IN_PROGRESS):
            raise serializers.ValidationError('Neue Aufgaben beginnen offen oder in Bearbeitung.')
        # Ältere Clients öffnen eine erledigte Aufgabe mit OPEN wieder – gemeint ist „Wiedereröffnet“.
        if current == PersonalTask.Status.DONE and value == PersonalTask.Status.OPEN:
            return PersonalTask.Status.REOPENED
        return value

    def validate_timezone(self, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise serializers.ValidationError('Unbekannte Zeitzone.')
        return value

    def get_subtasks(self, obj) -> dict:
        children = [t for t in obj.subtasks.all() if t.archived_at is None]
        return {'total': len(children), 'done': sum(1 for t in children if t.status == PersonalTask.Status.DONE)}

    def get_repeat(self, obj) -> str | None:
        if not (obj.recurrence_days or obj.recurrence_months):
            return None
        for key, interval in SIMPLE.items():
            if (obj.recurrence_days, obj.recurrence_months) == interval:
                return key
        return 'custom'

    def validate_title(self, value):
        return _clean_title(value)

    def validate(self, attrs):
        user = getattr(self.context.get('request'), 'user', None)
        # Alter Vertrag: `project` als Text → eigenes Projekt (gleicher Titel ohne Groß/Klein, sonst neu). Neu: project_id.
        if 'project' in attrs and 'project_ref' not in attrs and user is not None:
            text = attrs['project']
            if text:
                project = PersonalProject.objects.filter(owner=user, title__iexact=text, archived_at__isnull=True).order_by('id').first()
                attrs['project_ref'] = project or PersonalProject.objects.create(owner=user, title=text[:120])
            else:
                attrs['project_ref'] = None
        if 'project_ref' in attrs:
            attrs['project'] = attrs['project_ref'].title[:60] if attrs['project_ref'] else ''
        if 'status' in attrs and self.instance is not None:
            from .services import TASK_TRANSITIONS, check_transition

            check_transition(TASK_TRANSITIONS, self.instance.status, attrs['status'])
        parent = attrs.get('parent', getattr(self.instance, 'parent', None))
        if parent is not None:
            if self.instance is not None and parent.pk == self.instance.pk:
                raise serializers.ValidationError({'parent_id': 'Eine Aufgabe kann nicht ihre eigene Unteraufgabe sein.'})
            if parent.parent_id is not None:
                raise serializers.ValidationError({'parent_id': 'Unteraufgaben haben eine Ebene.'})
            if self.instance is not None and self.instance.subtasks.exists():
                raise serializers.ValidationError({'parent_id': 'Eine Aufgabe mit Unteraufgaben kann keine Unteraufgabe werden.'})
        if 'recurrence' in attrs:
            choice = attrs.pop('recurrence')
            attrs['recurrence_days'], attrs['recurrence_months'] = SIMPLE.get(choice, (None, None)) if choice else (None, None)
        date = attrs.get('due_date', getattr(self.instance, 'due_date', None))
        time = attrs.get('due_time', getattr(self.instance, 'due_time', None))
        if time and not date:
            raise serializers.ValidationError({'due_time': 'Eine Uhrzeit benötigt ein Fälligkeitsdatum.'})
        recurring = attrs.get('recurrence_days', getattr(self.instance, 'recurrence_days', None)) or attrs.get(
            'recurrence_months', getattr(self.instance, 'recurrence_months', None)
        )
        if recurring and not date:
            raise serializers.ValidationError({'due_date': 'Eine wiederkehrende Aufgabe braucht ein Fälligkeitsdatum.'})
        return attrs

    def validate_project(self, value):
        return value.strip()[:60]


class PersonalNoteSerializer(serializers.ModelSerializer):
    # Anhänge (Fotos/PDF) nur als Metadaten; Inhalt über files/{id}/inhalt/, hochladen über files/ mit note=<id>.
    attachments = serializers.SerializerMethodField()
    folder_id = OwnedRelatedField(NoteFolder, source='folder', required=False, allow_null=True, active_only=True)
    project_id = OwnedRelatedField(PersonalProject, source='project_ref', required=False, allow_null=True, active_only=True)
    tag_ids = OwnedRelatedField(Tag, source='tags', many=True, required=False)

    class Meta:
        model = PersonalNote
        fields = ['id', 'title', 'body', 'body_format', 'pinned', 'folder_id', 'project_id', 'tag_ids', 'attachments', 'archived_at',
                  'version', 'created_at', 'updated_at']
        read_only_fields = ['id', 'archived_at', 'version', 'created_at', 'updated_at']
        extra_kwargs = {'title': {'required': False, 'allow_blank': True}}

    def get_attachments(self, note) -> list[dict]:
        files = sorted(note.attachments.all(), key=lambda f: f.id)
        return [{'id': f.id, 'name': f.name, 'content_type': f.content_type, 'size': f.size} for f in files]

    def validate_title(self, value):
        return value.strip()

    def validate(self, attrs):
        # Ein Inhalt genügt; der Titel ist optional. Ganz leer geht nicht.
        title = attrs.get('title', getattr(self.instance, 'title', ''))
        body = attrs.get('body', getattr(self.instance, 'body', ''))
        if not (title or '').strip() and not (body or '').strip():
            raise serializers.ValidationError({'body': 'Bitte schreib etwas in die Notiz.'})
        # Planner Phase 07: Inhalt bereinigen und prüfen (Länge, Link-Ziele). Neue Notizen ohne Angabe sind Markdown;
        # wer nur den Text ändert, behält das bisherige Format.
        if 'body' in attrs or 'body_format' in attrs:
            fmt = attrs.get('body_format') or getattr(self.instance, 'body_format', None) or PersonalNote.Format.MARKDOWN
            attrs['body'] = validate_body(body or '', fmt)
        if self.instance is not None and self.instance.archived_at and set(attrs) - {'pinned'}:
            raise serializers.ValidationError({'detail': 'Archivierte Notizen erst wiederherstellen, dann bearbeiten.'})
        return attrs


class PersonalFileSerializer(serializers.ModelSerializer):
    """Metadaten einer Datei. Der Inhalt kommt nur über files/{id}/inhalt/;
    Pfad und Speichername werden nie ausgeliefert."""

    class Meta:
        model = PersonalFile
        fields = ['id', 'name', 'content_type', 'size', 'category', 'favorite', 'note', 'created_at', 'updated_at', 'used_at']
        read_only_fields = ['id', 'content_type', 'size', 'note', 'created_at', 'updated_at', 'used_at']

    def validate_name(self, value):
        from core.files import clean_name
        return clean_name(value)

    def validate_category(self, value):
        if value not in FileCategory.values:
            raise serializers.ValidationError('Unbekannte Kategorie.')
        return value
