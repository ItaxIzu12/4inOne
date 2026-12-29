from datetime import datetime, time, timezone as dt_timezone
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from django.db import transaction
from django.db.models import Sum
from django.http import FileResponse, HttpResponse
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.exceptions import NotFound, PermissionDenied
from . import calendars
from core import files as file_rules
from core.idempotency import idempotent
from . import services
from .throttling import OrganisationImportThrottle, WriteThrottleMixin
import re
from urllib.parse import quote
from .note_format import escape_markdown, markdown_to_text
from .api_common import SEARCH_FILTERS, ArchiveMixin, OptionalPagination, VersionedMixin, next_version
from .models import DEFAULT_TIMEZONE, FileCategory, PersonalEvent, PersonalFile, PersonalNote, PersonalTask
from .serializers import PersonalEventSerializer, PersonalFileSerializer, PersonalNoteSerializer, PersonalTaskSerializer


def _int(value: str, field: str) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise ValidationError({field: 'Bitte eine Zahl angeben.'})
    if not 0 < number < 2**63:
        raise ValidationError({field: 'Bitte eine Zahl angeben.'})
    return number


def _day(value: str | None, field: str):
    try:
        return datetime.strptime(value or '', '%Y-%m-%d').date()
    except ValueError:
        raise ValidationError({field: 'Bitte ein Datum im Format JJJJ-MM-TT angeben.'})


class PrivateResponseMixin:
    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store'
        return response


class OwnedViewSet(WriteThrottleMixin, PrivateResponseMixin, viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated]
    pagination_class = None
    http_method_names = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        return self.queryset.filter(owner=self.request.user)

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)


IMPORT_MAX_EVENTS = 1000
IMPORT_LABELS = {'title': 'Titel', 'starts_at': 'Beginn', 'ends_at': 'Ende', 'recurrence': 'Wiederholung', 'location': 'Ort', 'description': 'Beschreibung', 'all_day': 'Ganztägig'}


class EventViewSet(VersionedMixin, OwnedViewSet):
    """Termine. Mit ?start=JJJJ-MM-TT&end=JJJJ-MM-TT (höchstens 400 Tage) nur der
    Zeitraum, wiederkehrende Termine einmal pro Vorkommen (series_starts_at = Beginn
    der Serie). Ohne Zeitraum: alle eigenen Termine wie gespeichert."""

    queryset = PersonalEvent.objects.all()
    serializer_class = PersonalEventSerializer

    # ---- Gemeinsame Kalender (31.10.2026): sehen = eigene private + Kalender, in denen ich Mitglied bin ----
    def get_queryset(self):
        return calendars.visible_events(self.request.user).select_related('calendar', 'owner').prefetch_related('shares')

    @staticmethod
    def _rule(error: calendars.CalendarRuleError):
        detail = {error.field: [error.message]} if error.field and error.status == 400 else error.message
        if error.status == 404:
            return NotFound(detail)
        if error.status == 403:
            return PermissionDenied(detail)
        return ValidationError(detail)

    def _target_calendar(self, serializer, default=None):
        if 'calendar_id' not in serializer.validated_data:
            return default
        try:
            return calendars.writable_calendar(self.request.user, serializer.validated_data.pop('calendar_id'))
        except calendars.CalendarRuleError as error:
            raise self._rule(error)

    def _audience(self, serializer):
        return serializer.validated_data.pop('shared_with', None)

    def _apply_audience(self, event, audience):
        if audience is None:
            return
        try:
            calendars.set_audience(self.request.user, event, audience)
        except calendars.CalendarRuleError as error:
            raise self._rule(error)

    def perform_create(self, serializer):
        audience = self._audience(serializer)
        with transaction.atomic():
            event = serializer.save(owner=self.request.user, calendar=self._target_calendar(serializer))
            self._apply_audience(event, audience)

    # Doppelt gesendet (Retry nach Verbindungsfehler) = ein Termin; ebenso Aufgaben und Notizen (Schnellerfassung, D42)
    @idempotent('organisation.event.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def perform_update(self, serializer):
        event = serializer.instance
        if not calendars.can_edit_event(self.request.user, event):
            raise PermissionDenied('Diesen Termin kannst du nur ansehen.')
        audience = self._audience(serializer)
        target = self._target_calendar(serializer, default=event.calendar)
        try:
            calendars.check_move(self.request.user, event, target)
        except calendars.CalendarRuleError as error:
            raise self._rule(error)
        before = services.series_snapshot(event)
        with transaction.atomic():
            self.save_versioned(serializer, calendar=target)
            self._apply_audience(event, audience)
            # Planner: Ausnahmen wandern mit der Serie; was kein Vorkommen mehr hat, entfällt (Anzahl in der Antwort)
            self._dropped_exceptions = services.realign_exceptions(event, before)

    def update(self, request, *args, **kwargs):
        self._dropped_exceptions = 0
        response = super().update(request, *args, **kwargs)
        if self._dropped_exceptions:
            response.data['dropped_exceptions'] = self._dropped_exceptions
        return response

    @action(detail=True, methods=['post'])
    def split(self, request, pk=None):
        """„Dieses und alle folgenden ändern“: {original_start, …Änderungen}. Die alte Serie endet vor dem Vorkommen,
        die neue beginnt dort mit den Änderungen. Antwort: die neue Serie (201)."""
        event = self.get_object()
        if not calendars.can_edit_event(request.user, event):
            raise PermissionDenied('Diesen Termin kannst du nur ansehen.')
        raw = request.data.get('original_start')
        moment = serializers.DateTimeField().to_internal_value(raw) if raw else None
        if moment is None:
            raise ValidationError({'original_start': 'Bitte gib das Vorkommen an.'})
        changes = {k: v for k, v in request.data.items() if k not in ('original_start', 'version', 'calendar', 'shared_with')}
        with transaction.atomic():
            next_version(PersonalEvent, event, request)  # sperrt die Zeile und prüft eine mitgeschickte version
            successor = services.split_series(event, moment.astimezone(dt_timezone.utc))
            if changes:
                serializer = self.get_serializer(successor, data=changes, partial=True)
                serializer.is_valid(raise_exception=True)
                serializer.save()
        return Response(self.get_serializer(successor).data, status=201)

    def perform_destroy(self, instance):
        if not calendars.can_edit_event(self.request.user, instance):
            raise PermissionDenied('Diesen Termin kannst du nur ansehen.')
        instance.delete()

    @action(detail=False, methods=['get'], url_path='export', throttle_classes=[OrganisationImportThrottle])
    def export_events(self, request):
        """Planner Phase 05: eigene Termine als ICS-Datei (organisation/ics_export.py) – zum Mitnehmen in eine andere
        Kalender-App, ohne Konto-Verbindung. Nur selbst angelegte Termine, nie die anderer."""
        from . import ics_export

        response = HttpResponse(ics_export.export(request.user), content_type='text/calendar; charset=utf-8')
        response['Content-Disposition'] = f'attachment; filename="lumiknot-kalender-{timezone.localdate().isoformat()}.ics"'
        return response

    @action(detail=False, methods=['post'], url_path='import', throttle_classes=[OrganisationImportThrottle])
    def import_events(self, request):
        """Kalenderdatei (ICS) übernehmen — die Termine wurden im Browser gelesen. Jede Zeile durchläuft denselben
        Serializer wie ein Termin von Hand. Dubletten (gleicher Titel und Beginn, schon vorhanden oder doppelt in
        der Datei) werden übersprungen. Mit dry_run nur prüfen (Vorschau), sonst alles Gültige in einem Schritt."""
        rows = request.data.get('rows')
        if not isinstance(rows, list) or not rows:
            raise ValidationError({'rows': 'Die Datei enthält keine Termine.'})
        if len(rows) > IMPORT_MAX_EVENTS:
            raise ValidationError({'rows': f'Höchstens {IMPORT_MAX_EVENTS} Termine auf einmal.'})
        dry_run = request.data.get('dry_run') is True
        seen, results, valid = set(), [], []
        for index, raw in enumerate(rows, start=1):
            data = {k: raw.get(k) for k in ('title', 'starts_at', 'ends_at', 'all_day', 'recurrence', 'location', 'description')} if isinstance(raw, dict) else {}
            serializer = PersonalEventSerializer(data={k: v for k, v in data.items() if v is not None or k == 'ends_at'})
            if not serializer.is_valid():
                field, messages = next(iter(serializer.errors.items()))
                message = messages[0] if isinstance(messages, list) else messages
                results.append({'row': index, 'status': 'invalid', 'message': f'{IMPORT_LABELS.get(field, field)}: {message}'})
                continue
            attrs = serializer.validated_data
            event = PersonalEvent(owner=request.user, **attrs)
            services.sync_all_day(event)  # bulk_create ruft save() nicht auf: ganztägige Daten hier ableiten
            key = (event.title.casefold(), event.starts_at)
            if key in seen:
                results.append({'row': index, 'status': 'duplicate', 'message': 'Schon im Kalender'})
                continue
            seen.add(key)
            results.append({'row': index, 'status': 'new', 'message': '', '_key': key})
            valid.append(event)
        # Dubletten gegen den Bestand: eine Abfrage für alle Zeilen statt einer je Zeile
        existing = {
            (title.casefold(), start) for title, start in PersonalEvent.objects.filter(
                owner=request.user, starts_at__in={key[1] for key in seen},
            ).values_list('title', 'starts_at')
        }
        for row in results:
            key = row.pop('_key', None)
            if key is not None and key in existing:
                row.update(status='duplicate', message='Schon im Kalender')
        valid = [event for event in valid if (event.title.casefold(), event.starts_at) not in existing]
        summary = {
            'new': len(valid),
            'duplicates': sum(1 for r in results if r['status'] == 'duplicate'),
            'invalid': sum(1 for r in results if r['status'] == 'invalid'),
            'rows': results,
        }
        if dry_run or not valid:
            return Response({**summary, 'created': 0})
        with transaction.atomic():
            PersonalEvent.objects.bulk_create(valid)
        return Response({**summary, 'created': len(valid)}, status=201)

    def list(self, request, *args, **kwargs):
        if 'start' not in request.query_params and 'end' not in request.query_params:
            return super().list(request, *args, **kwargs)
        start = _day(request.query_params.get('start'), 'start')
        end = _day(request.query_params.get('end'), 'end')
        if end < start:
            raise ValidationError({'end': 'Das Ende des Zeitraums liegt vor dem Beginn.'})
        if (end - start).days > services.MAX_RANGE_DAYS:
            raise ValidationError({'end': 'Der Zeitraum ist zu lang.'})
        tz = services.zone(request.query_params.get('timezone', 'Europe/Berlin'))
        rows = []
        for occ in services.occurrences_between(request.user, start, end, tz):
            data = self.get_serializer(occ.event).data
            data['series_starts_at'] = data['starts_at']
            data['starts_at'] = occ.starts_at.isoformat()
            data['ends_at'] = occ.ends_at.isoformat() if occ.ends_at else None
            # Planner Phase 02: Schlüssel des Vorkommens (für Ausnahmen) und geänderte Felder einer Ausnahme
            data['original_start'] = occ.original_start.isoformat() if occ.original_start else None
            data['exception_id'] = occ.exception.pk if occ.exception else None
            if occ.exception is not None:
                for field in ('title', 'location', 'description'):
                    if getattr(occ.exception, field) is not None:
                        data[field] = getattr(occ.exception, field)
            if occ.event.all_day:
                data['start_date'] = occ.starts_at.date().isoformat()
                data['end_date'] = occ.ends_at.date().isoformat() if occ.ends_at else None
            rows.append(data)
        return Response(rows)


class TaskViewSet(VersionedMixin, ArchiveMixin, OwnedViewSet):
    """Aufgaben. Filter: ?status=OPEN|DONE, ?due_date=JJJJ-MM-TT, ?overdue=1, ?recurring=1; seit Planner Phase 02 auch
    ?project=<id>, ?list=<id>, ?tag=<id>, ?parent=<id>|none, ?priority=, ?archived=, ?search=, ?ordering=, ?page=.
    Wird eine wiederkehrende Aufgabe auf DONE gesetzt, rückt sie stattdessen weiter."""

    queryset = PersonalTask.objects.all()
    serializer_class = PersonalTaskSerializer
    pagination_class = OptionalPagination
    filter_backends = SEARCH_FILTERS
    search_fields = ['title', 'description']
    ordering_fields = ['due_date', 'priority', 'created_at', 'updated_at', 'position', 'title']

    def get_queryset(self):
        queryset = super().get_queryset().select_related('project_ref').prefetch_related('tags', 'subtasks', 'time_blocks')
        if self.action != 'list':
            return queryset
        params = self.request.query_params
        if params.get('view'):
            # Planner Phase 06: Inbox · Heute · Anstehend · Überfällig · Alle · Erledigt · Archiv; „heute“ aus ?timezone=
            today = timezone.now().astimezone(services.zone(params.get('timezone', DEFAULT_TIMEZONE))).date()
            queryset = services.filter_task_view(queryset, params['view'], today)
        else:
            queryset = self.filter_archived(queryset)
        for param, field in (('project', 'project_ref_id'), ('list', 'task_list_id'), ('tag', 'tags')):
            if params.get(param):
                queryset = queryset.filter(**{field: _int(params[param], param)})
        if params.get('parent') == 'none':
            queryset = queryset.filter(parent__isnull=True)
        elif params.get('parent'):
            queryset = queryset.filter(parent_id=_int(params['parent'], 'parent'))
        if params.get('priority'):
            queryset = queryset.filter(priority=params['priority'])
        if params.get('status'):
            queryset = queryset.filter(status=params['status'])
        if params.get('due_date'):
            queryset = queryset.filter(due_date=_day(params['due_date'], 'due_date'))
        if params.get('overdue') == '1':
            # „heute“ der Person (?timezone=, wie today/ und summary/), nicht die Server-Zone
            today = timezone.now().astimezone(services.zone(params.get('timezone', DEFAULT_TIMEZONE))).date()
            queryset = queryset.filter(due_date__lt=today, status__in=PersonalTask.ACTIVE_STATUSES)
        if params.get('recurring') == '1':
            queryset = queryset.filter(Q(recurrence_days__isnull=False) | Q(recurrence_months__isnull=False))
        return queryset

    def perform_create(self, serializer):
        # Ohne Angabe im Body gilt die Zone der Anfrage (?timezone=), sonst DEFAULT_TIMEZONE.
        extra = {}
        name = self.request.query_params.get('timezone')
        if name and 'timezone' not in serializer.validated_data:
            services.zone(name)
            extra['timezone'] = name
        serializer.save(owner=self.request.user, **extra)

    @idempotent('organisation.task.create')
    def create(self, request, *args, **kwargs):
        with transaction.atomic():  # ein Projekt aus dem alten Textfeld entsteht nur, wenn die Aufgabe gespeichert wird
            return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        with transaction.atomic():
            return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        self._save_task(serializer, lambda: self.save_versioned(serializer))

    @staticmethod
    def _save_task(serializer, save):
        """Speichern mit Status-Folgen: DONE erledigt über complete_task (wiederkehrend rückt weiter), ARCHIVED archiviert
        samt Unteraufgaben, REOPENED löscht den Abschlusszeitpunkt."""
        task = serializer.instance
        new = serializer.validated_data.get('status')
        finishing = new == PersonalTask.Status.DONE and task.status != PersonalTask.Status.DONE
        archiving = new == PersonalTask.Status.ARCHIVED and task.status != PersonalTask.Status.ARCHIVED
        if finishing or archiving:
            serializer.validated_data.pop('status')
        if new == PersonalTask.Status.REOPENED:
            serializer.validated_data['completed_at'] = None
        task = save()
        if finishing:
            services.complete_task(task)
        if archiving:
            services.archive_task(task)
            task.save()

    # ---- Planner Phase 06: Archiv mit Status, Rückgängig, Verlauf, Mehrfachauswahl ----

    def _versioned(self, request, task, change):
        with transaction.atomic():
            task.version = next_version(PersonalTask, task, request)
            change(task)
            task.save()
        return Response(self.get_serializer(PersonalTask.objects.prefetch_related('tags', 'subtasks', 'time_blocks').get(pk=task.pk)).data)

    @action(detail=True, methods=['post'])
    def archive(self, request, pk=None):
        task = self.get_object()
        if task.archived_at:
            return Response(self.get_serializer(task).data)
        return self._versioned(request, task, services.archive_task)

    @action(detail=True, methods=['post'])
    def restore(self, request, pk=None):
        task = self.get_object()
        if not task.archived_at:
            return Response(self.get_serializer(task).data)
        if task.parent_id and task.parent.archived_at:
            raise ValidationError({'parent_id': 'Erst die Hauptaufgabe wiederherstellen.'})
        return self._versioned(request, task, services.restore_task)

    @action(detail=True, methods=['post'])
    def uncomplete(self, request, pk=None):
        """Rückgängig für die letzte Erledigung (auch das Weiterrücken einer wiederkehrenden Aufgabe)."""
        task = self.get_object()
        return self._versioned(request, task, services.uncomplete_task)

    @action(detail=True, methods=['get'])
    def completions(self, request, pk=None):
        from .planner_serializers import TaskCompletionSerializer

        task = self.get_object()
        return Response(TaskCompletionSerializer(task.completions.all()[:100], many=True).data)

    @action(detail=False, methods=['post'])
    def bulk(self, request):
        """Mehrfachauswahl (docs/planner/06-tasks.md › API). Alle IDs müssen eigene Aufgaben sein, sonst 404 und keine
        Änderung. Antwort: {tasks: [...], deleted: [ids]}."""
        from .planner_serializers import TaskBulkSerializer

        body = TaskBulkSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        action_name, ids = body.validated_data['action'], body.validated_data['ids']
        with transaction.atomic():
            tasks = {t.pk: t for t in PersonalTask.objects.select_for_update().filter(owner=request.user, pk__in=ids)}
            if len(tasks) != len(ids):
                raise NotFound('Nicht gefunden.')
            if action_name == 'delete':
                PersonalTask.objects.filter(pk__in=ids).delete()
                return Response({'tasks': [], 'deleted': ids})
            changes = {item['id']: item.get('changes', {}) for item in body.validated_data.get('items') or []}
            for pk in ids:
                self._bulk_one(tasks[pk], action_name, changes.get(pk, body.validated_data.get('changes') or {}))
        fresh = PersonalTask.objects.filter(pk__in=ids).select_related('project_ref').prefetch_related('tags', 'subtasks', 'time_blocks')
        order = {pk: i for i, pk in enumerate(ids)}
        return Response({'tasks': self.get_serializer(sorted(fresh, key=lambda t: order[t.pk]), many=True).data, 'deleted': []})

    def _bulk_one(self, task, action_name, changes):
        S = PersonalTask.Status
        if action_name == 'complete':
            if task.status in PersonalTask.ACTIVE_STATUSES:
                services.complete_task(task)
        elif action_name == 'uncomplete':
            services.uncomplete_task(task)
        elif action_name in ('reopen', 'start'):
            target = S.REOPENED if action_name == 'reopen' else S.IN_PROGRESS
            if task.status != target:
                services.check_transition(services.TASK_TRANSITIONS, task.status, target)
                task.status = target
                if target == S.REOPENED:
                    task.completed_at = None
        elif action_name == 'archive':
            if not task.archived_at:
                services.archive_task(task)
        elif action_name == 'restore':
            if task.archived_at:
                services.restore_task(task)
        elif action_name == 'update':
            serializer = self.get_serializer(task, data=changes, partial=True)
            serializer.is_valid(raise_exception=True)
            self._save_task(serializer, lambda: serializer.save(version=task.version + 1))
            return
        task.version += 1
        task.save()


class NoteViewSet(VersionedMixin, ArchiveMixin, OwnedViewSet):
    """Notizen. Seit Planner Phase 02: ?folder=<id>|none, ?project=<id>, ?tag=<id>, ?pinned=1, ?archived=, ?search=,
    ?ordering=, ?page=."""

    queryset = PersonalNote.objects.all()
    serializer_class = PersonalNoteSerializer
    pagination_class = OptionalPagination
    filter_backends = SEARCH_FILTERS
    search_fields = ['title', 'body']
    ordering_fields = ['updated_at', 'created_at', 'title']

    @idempotent('organisation.note.create')
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    def get_queryset(self):
        queryset = super().get_queryset().prefetch_related('attachments', 'tags')
        if self.action != 'list':
            return queryset
        queryset = self.filter_archived(queryset)
        params = self.request.query_params
        if params.get('folder') == 'none':
            queryset = queryset.filter(folder__isnull=True)
        elif params.get('folder'):
            queryset = queryset.filter(folder_id=_int(params['folder'], 'folder'))
        for param, field in (('project', 'project_ref_id'), ('tag', 'tags')):
            if params.get(param):
                queryset = queryset.filter(**{field: _int(params[param], param)})
        if params.get('pinned') == '1':
            queryset = queryset.filter(pinned=True)
        return queryset

    @action(detail=True, methods=['post'])
    def restore(self, request, pk=None):
        """Wiederherstellen (Planner Phase 07): zurück in den Ordner, wenn es ihn noch aktiv gibt – sonst ohne Ordner."""
        note = self.get_object()
        if note.folder_id and note.folder.archived_at:
            note.folder = None
            note.save(update_fields=['folder', 'updated_at'])
        return self._set_archived(request, None)

    @action(detail=True, methods=['get'])
    def export(self, request, pk=None):
        """Eine Notiz als Markdown (`?as=md`, Standard) oder Klartext (`?as=txt`) herunterladen. Nicht `?format=` –
        den Parameter nutzt DRF selbst für die Antwortart."""
        note = self.get_object()
        fmt = request.query_params.get('as', 'md')
        if fmt not in ('md', 'txt'):
            raise ValidationError({'as': 'Nur md oder txt.'})
        body = note.body if note.body_format == PersonalNote.Format.MARKDOWN else escape_markdown(note.body)
        if fmt == 'txt':
            body = markdown_to_text(body)
            text = f'{note.title}\n\n{body}' if note.title else body
        else:
            text = f'# {escape_markdown(note.title)}\n\n{body}' if note.title else body
        name = re.sub(r'[^\w\- ]+', '', note.title or 'notiz', flags=re.UNICODE).strip()[:60] or 'notiz'
        response = HttpResponse(text.rstrip('\n') + '\n', content_type=f'text/{"markdown" if fmt == "md" else "plain"}; charset=utf-8')
        response['Content-Disposition'] = f"attachment; filename*=UTF-8''{quote(name)}.{fmt}"
        response['X-Content-Type-Options'] = 'nosniff'
        return response


class FileViewSet(OwnedViewSet):
    """Private Dateien: Hochladen (multipart, Feld „file“), Metadaten ändern
    (Name, Kategorie, Favorit), Löschen und der Inhalt über …/inhalt/.
    Fremde IDs liefern 404 wie überall in Organisation."""

    queryset = PersonalFile.objects.all()
    serializer_class = PersonalFileSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def create(self, request, *args, **kwargs):
        upload = request.FILES.get('file')
        if upload is not None and upload.size <= file_rules.MAX_FILE_SIZE:
            used = PersonalFile.objects.filter(owner=request.user).aggregate(total=Sum('size'))['total'] or 0
            if used + upload.size > file_rules.QUOTA:
                raise ValidationError({'file': 'Dein Speicherplatz (500 MB) reicht dafür nicht mehr.'})
        note_id = request.data.get('note')
        try:
            # Fotos ohne Standort- und Kameradaten neu speichern; was sich nicht als Bild lesen lässt, wird abgelehnt.
            content_type, name, content = file_rules.prepare_upload(
                upload, file_rules.NOTE_TYPES if note_id not in (None, '') else None
            )
        except file_rules.UploadRejected as error:
            raise ValidationError({'file': str(error)})
        category = request.data.get('category') or (FileCategory.IMAGE if content_type.startswith('image/') else FileCategory.OTHER)
        if category not in FileCategory.values:
            raise ValidationError({'category': 'Unbekannte Kategorie.'})
        with transaction.atomic():
            note = None
            if note_id not in (None, ''):
                if not str(note_id).isdigit():
                    raise NotFound()
                # Sperre auf die Notiz: gleichzeitige Uploads überschreiten die Grenze nicht
                note = PersonalNote.objects.select_for_update().filter(owner=request.user, pk=int(note_id)).first()
                if note is None:
                    raise NotFound()
                if note.attachments.count() >= file_rules.MAX_NOTE_FILES:
                    raise ValidationError({'file': f'An eine Notiz passen höchstens {file_rules.MAX_NOTE_FILES} Dateien.'})
            entry = PersonalFile(owner=request.user, name=name, content_type=content_type, size=content.size, category=category, note=note)
            entry.file.save('upload', content, save=False)
            entry.save()
        return Response(self.get_serializer(entry).data, status=201)

    def perform_destroy(self, instance):
        instance.delete()

    @action(detail=False, methods=['get'], url_path='speicher')
    def storage(self, request):
        used = PersonalFile.objects.filter(owner=request.user).aggregate(total=Sum('size'))['total'] or 0
        return Response({'used': used, 'quota': file_rules.QUOTA})

    @action(detail=True, methods=['get'], url_path='inhalt')
    def content(self, request, pk=None):
        entry = self.get_object()
        PersonalFile.objects.filter(pk=entry.pk).update(used_at=timezone.now())
        inline = entry.content_type in file_rules.INLINE_TYPES and request.query_params.get('download') != '1'
        response = FileResponse(entry.file.open('rb'), content_type=entry.content_type, as_attachment=not inline, filename=entry.name)
        # Nie als etwas anderes deuten und keine aktiven Inhalte zulassen.
        response['X-Content-Type-Options'] = 'nosniff'
        response['Content-Security-Policy'] = "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"
        response['Cache-Control'] = 'no-store'
        return response


def today_data(user, tz_name):
    tz = services.zone(tz_name)
    today = timezone.now().astimezone(tz).date()
    # Termine, die heute berühren (auch mehrtägige und wiederkehrende Vorkommen).
    events = services.events_between(user, today, today, tz)
    tasks = PersonalTask.objects.filter(owner=user, due_date__lte=today, status__in=PersonalTask.ACTIVE_STATUSES, archived_at__isnull=True)
    items = []
    for event, occ_start, _occ_end in events:
        items.append({'kind': 'event', 'id': event.pk, 'title': event.title,
                      'at': occ_start.isoformat(), 'overdue': False,
                      'location': event.location, 'all_day': event.all_day})
    for task in tasks:
        at = datetime.combine(task.due_date, task.due_time or time.min, tzinfo=tz)
        items.append({'kind': 'task', 'id': task.pk, 'title': task.title,
                      'at': at.isoformat(), 'overdue': task.due_date < today,
                      'all_day': task.due_time is None, 'status': task.status, 'priority': task.priority})
    items.sort(key=lambda item: (datetime.fromisoformat(item['at']), item['kind'], item['id']))
    return {'date': today.isoformat(), 'timezone': tz_name, 'items': items,
            'event_count': len(events),
            'open_task_count': PersonalTask.objects.filter(owner=user, status__in=PersonalTask.ACTIVE_STATUSES, archived_at__isnull=True).count(),
            'overdue_count': tasks.filter(due_date__lt=today).count()}


class SummaryView(PrivateResponseMixin, APIView):
    """Kennzahlen für das Dashboard: Termine heute, Aufgaben heute, überfällige Aufgaben."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(services.summary(request.user, request.query_params.get('timezone', 'Europe/Berlin')))


class TodayView(PrivateResponseMixin, APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(today_data(request.user, request.query_params.get('timezone', 'Europe/Berlin')))
