import uuid

from django.conf import settings
from django.db import models
from django.db.models.functions import Lower

from core.models import Household


class CalendarEvent(models.Model):
    """Ein Termin im gemeinsamen Haushaltskalender (GESAMTKONZEPT.md §5).

    Bewusst schlank gehalten für den MVP — kein eigener Kalender-Unterbau,
    Fokus liegt auf Verknüpfung mit Finanzen/Haushalt statt Konkurrenz zu
    etablierten Kalender-Apps (siehe GESAMTKONZEPT.md §5 zu Organisation).
    """

    class Source(models.TextChoices):
        # Woher ein Termin stammt — automatisch erzeugte Termine (Haushalts-
        # aufgaben, Fristen aus dem Haushaltsordner) werden ausschließlich
        # von haushalt/services.py gepflegt und dürfen im Kalender nicht wie
        # ein manueller Termin behandelt werden (sonst überschreibt die
        # nächste Synchronisation eine Handänderung stillschweigend).
        MANUAL = 'manuell', 'Manuell'
        TASK = 'aufgabe', 'Haushaltsaufgabe'
        FOLDER = 'ordner', 'Haushaltsordner'

    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='calendar_events')
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    title = models.CharField(max_length=120)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField(null=True, blank=True)
    # Ganztägig: Aufgaben und Fristen haben ein Datum, keine Uhrzeit —
    # starts_at ist dann Mitternacht (lokale Zeit) dieses Tages.
    all_day = models.BooleanField(default=False)
    source = models.CharField(max_length=10, choices=Source.choices, default=Source.MANUAL)
    # Stabiler Schlüssel für automatisch erzeugte Termine (z. B.
    # "ordner:12:garantie"), damit eine erneute Synchronisation denselben
    # Termin aktualisiert statt einen zweiten anzulegen. Leer bei manuellen
    # Terminen.
    source_key = models.CharField(max_length=60, blank=True, default='')

    class Meta:
        indexes = [models.Index(fields=['household', 'source_key'])]

    def __str__(self) -> str:
        return f'{self.title} ({self.starts_at:%Y-%m-%d})'


class EventCategory(models.TextChoices):
    HEALTH = 'gesundheit', 'Gesundheit'
    SPORT = 'sport', 'Sport'
    FAMILY = 'familie', 'Familie'
    WORK = 'arbeit', 'Arbeit'
    LEISURE = 'freizeit', 'Freizeit'
    OTHER = 'sonstiges', 'Sonstiges'


class Recurrence(models.TextChoices):
    """Wiederholung eines Termins — berechnet über core/recurrence.py, es
    entstehen keine Datensätze pro Vorkommen."""
    NONE = '', 'Einmalig'
    DAILY = 'daily', 'Täglich'
    WEEKLY = 'weekly', 'Wöchentlich'
    MONTHLY = 'monthly', 'Monatlich'
    YEARLY = 'yearly', 'Jährlich'
    # Planner Phase 02 (08.12.2026): eigene RFC-5545-Regel in PersonalEvent.rrule (core/rrule.py)
    CUSTOM = 'custom', 'Eigene Regel'


DEFAULT_TIMEZONE = 'Europe/Berlin'


class CalendarColor(models.TextChoices):
    """Farbe eines gemeinsamen Kalenders — eine feste Auswahl, keine freien Farbwerte."""
    AMBER = 'amber', 'Bernstein'
    BLUE = 'blue', 'Blau'
    GREEN = 'green', 'Grün'
    ROSE = 'rose', 'Rosé'
    VIOLET = 'violet', 'Violett'
    SLATE = 'slate', 'Schiefer'


class SharedCalendar(models.Model):
    """Ein gemeinsamer Kalender (31.10.2026), z. B. „Familie“ oder „WG“.

    Regeln (organisation/calendars.py, docs/AUTH_AND_PERMISSIONS.md › Gemeinsame Kalender):
    - Sehen: nur Mitglieder (CalendarMember). Private Termine (calendar=None) sieht nie jemand außer der Person,
      die sie angelegt hat — auch nicht als „beschäftigt“.
    - Mitglied wird man nur über eine angenommene Einladung (core/invitations.py, Scope CALENDAR).
    - Wird der Kalender gelöscht, werden seine Termine wieder private Termine der Person, die sie angelegt hat
      (on_delete=SET_NULL am Termin) — nichts geht verloren, nichts wird für andere sichtbar."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='owned_calendars')
    name = models.CharField(max_length=60)
    color = models.CharField(max_length=8, choices=CalendarColor.choices, default=CalendarColor.AMBER)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name', 'id']

    def __str__(self) -> str:
        return f'Kalender {self.pk}: {self.name}'


class CalendarMember(models.Model):
    class Role(models.TextChoices):
        OWNER = 'OWNER', 'Besitzer:in'
        EDITOR = 'EDITOR', 'Kann bearbeiten'
        VIEWER = 'VIEWER', 'Kann ansehen'

    calendar = models.ForeignKey(SharedCalendar, on_delete=models.CASCADE, related_name='members')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='calendar_memberships')
    role = models.CharField(max_length=6, choices=Role.choices, default=Role.VIEWER)
    added_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['added_at', 'id']
        constraints = [models.UniqueConstraint(fields=['calendar', 'user'], name='one_membership_per_calendar')]
        indexes = [models.Index(fields=['user', 'calendar'])]


class CalendarShare(models.Model):
    """Freigabe des eigenen Kalenders für eine Person (wie Outlook, 31.10.2026).

    Die Person sieht danach NUR die Termine, die `owner` ausdrücklich mit ihr teilt (EventShare) — private Termine
    bleiben unsichtbar, auch nicht als „beschäftigt“. Entsteht ausschließlich über eine angenommene Einladung
    (core/invitations.py, Scope MY_CALENDAR). Rolle: VIEWER sieht, EDITOR darf geteilte Termine auch ändern.
    Endet die Freigabe, verschwinden alle geteilten Termine sofort (EventShare-Zeilen werden gelöscht)."""

    class Role(models.TextChoices):
        EDITOR = 'EDITOR', 'Kann bearbeiten'
        VIEWER = 'VIEWER', 'Kann ansehen'

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='calendar_shares_given')
    grantee = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='calendar_shares_received')
    role = models.CharField(max_length=6, choices=Role.choices, default=Role.VIEWER)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']
        constraints = [
            models.UniqueConstraint(fields=['owner', 'grantee'], name='one_calendar_share_per_pair'),
            models.CheckConstraint(condition=~models.Q(owner=models.F('grantee')), name='calendar_share_not_self'),
        ]


class PersonalEvent(models.Model):
    """Privater Termin, getrennt vom alten gemeinsamen Haushaltskalender (CalendarEvent).

    Zeit (Planner Phase 02, 08.12.2026): starts_at/ends_at sind Zeitpunkte in UTC (USE_TZ). `timezone` (IANA) ist die
    Zone, in der der Termin gedacht ist; Wiederholungen behalten dort ihre Uhrzeit (core/rrule.py). Ganztägig zählen
    start_date/end_date (lokale Daten, end_date einschließlich, None = eintägig); starts_at/ends_at bleiben für den
    bestehenden API-Vertrag Mitternacht dieser Tage in `timezone` und werden beim Speichern abgeleitet."""
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='personal_events')
    title = models.CharField(max_length=120)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField(null=True, blank=True)
    location = models.CharField(max_length=240, blank=True)
    description = models.TextField(blank=True, max_length=5000)
    # Art des Termins — färbt ihn im Kalender und lässt sich filtern.
    category = models.CharField(max_length=12, choices=EventCategory.choices, default=EventCategory.OTHER)
    all_day = models.BooleanField(default=False)
    recurrence = models.CharField(max_length=8, choices=Recurrence.choices, blank=True, default='')
    # Eigene Regel nach RFC 5545 (nur bei recurrence='custom'), normalisiert über core.rrule.validate.
    rrule = models.CharField(max_length=500, blank=True, default='')
    timezone = models.CharField(max_length=64, default=DEFAULT_TIMEZONE)
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    # Schutz vor konkurrierenden Änderungen: jede Änderung zählt hoch; wer `version` mitschickt, bekommt bei Abweichung 409.
    version = models.PositiveIntegerField(default=1)
    # Gemeinsamer Kalender oder None = privat (nur `owner`). `owner` bleibt immer die Person, die den Termin angelegt
    # hat; wird der Kalender gelöscht, ist der Termin wieder ihr privater Termin.
    calendar = models.ForeignKey(SharedCalendar, on_delete=models.SET_NULL, null=True, blank=True, related_name='events')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['starts_at', 'id']
        indexes = [models.Index(fields=['owner', 'starts_at']), models.Index(fields=['calendar', 'starts_at']),
                   models.Index(fields=['owner', 'recurrence'])]
        constraints = [
            models.CheckConstraint(condition=models.Q(ends_at__isnull=True) | models.Q(ends_at__gte=models.F('starts_at')), name='personal_event_end_after_start'),
            models.CheckConstraint(condition=models.Q(end_date__isnull=True) | models.Q(end_date__gte=models.F('start_date')), name='personal_event_end_date_after_start'),
            models.CheckConstraint(
                condition=(models.Q(recurrence='custom') & ~models.Q(rrule='')) | (~models.Q(recurrence='custom') & models.Q(rrule='')),
                name='personal_event_rrule_only_custom',
            ),
        ]

    def save(self, *args, **kwargs):
        from organisation.services import sync_all_day

        sync_all_day(self)
        super().save(*args, **kwargs)


class EventException(models.Model):
    """Ausnahme für ein einzelnes Vorkommen einer Serie (RFC 5545: EXDATE bzw. RECURRENCE-ID). `original_start` ist der
    berechnete Beginn des Vorkommens (UTC). Abgesagt = fällt aus; sonst ersetzen die gesetzten Felder die der Serie
    (None = wie die Serie). Es entstehen nie Datensätze für alle Vorkommen."""

    event = models.ForeignKey(PersonalEvent, on_delete=models.CASCADE, related_name='exceptions')
    original_start = models.DateTimeField()
    cancelled = models.BooleanField(default=False)
    title = models.CharField(max_length=120, null=True, blank=True)
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    location = models.CharField(max_length=240, null=True, blank=True)
    description = models.TextField(max_length=5000, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['original_start', 'id']
        constraints = [
            models.UniqueConstraint(fields=['event', 'original_start'], name='event_exception_unique_occurrence'),
            models.CheckConstraint(
                condition=models.Q(ends_at__isnull=True) | models.Q(starts_at__isnull=True) | models.Q(ends_at__gte=models.F('starts_at')),
                name='event_exception_end_after_start',
            ),
        ]


class EventShare(models.Model):
    """Ein Termin, den `event.owner` mit einer Person teilt, für die der eigene Kalender freigegeben ist.
    Sichtbar nur, solange die Freigabe (CalendarShare owner → user) besteht — die Prüfung macht
    organisation/calendars.py, nicht diese Zeile allein."""

    event = models.ForeignKey(PersonalEvent, on_delete=models.CASCADE, related_name='shares')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='shared_events')

    class Meta:
        constraints = [models.UniqueConstraint(fields=['event', 'user'], name='one_share_per_event_and_user')]
        indexes = [models.Index(fields=['user', 'event'])]


class TaskList(models.Model):
    """Eigene Aufgabenliste („Einkauf“, „Beruf“) – privat. Archivierte Listen behalten ihre Aufgaben."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='task_lists')
    name = models.CharField(max_length=60)
    color = models.CharField(max_length=8, choices=CalendarColor.choices, default=CalendarColor.VIOLET)
    position = models.PositiveIntegerField(default=0)
    archived_at = models.DateTimeField(null=True, blank=True)
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['position', 'name', 'id']
        indexes = [models.Index(fields=['owner', 'archived_at'])]
        constraints = [models.UniqueConstraint(Lower('name'), 'owner', condition=models.Q(archived_at__isnull=True), name='task_list_unique_active_name')]


class Tag(models.Model):
    """Schlagwort für Aufgaben und Notizen – privat, Name je Person eindeutig (ohne Groß/Klein)."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='planner_tags')
    name = models.CharField(max_length=40)
    color = models.CharField(max_length=8, choices=CalendarColor.choices, default=CalendarColor.SLATE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name', 'id']
        constraints = [models.UniqueConstraint(Lower('name'), 'owner', name='tag_unique_name')]


class NoteFolder(models.Model):
    """Ordner für Notizen (eine Ebene) – privat. Löschen lässt die Notizen ohne Ordner zurück."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='note_folders')
    name = models.CharField(max_length=60)
    position = models.PositiveIntegerField(default=0)
    archived_at = models.DateTimeField(null=True, blank=True)
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['position', 'name', 'id']
        indexes = [models.Index(fields=['owner', 'archived_at'])]
        constraints = [models.UniqueConstraint(Lower('name'), 'owner', condition=models.Q(archived_at__isnull=True), name='note_folder_unique_active_name')]


class PersonalProject(models.Model):
    """Projekt oder Ziel (ein Modell, Art über `kind`) – privat. Geldziele bleiben finanzen.SavingsGoal und werden nur
    über die Connection Engine verknüpft. Projekt = organisiertes Vorhaben, Ziel = angestrebtes Ergebnis; ein Projekt
    kann einem Ziel dienen (`goal`), muss aber nicht. Fortschritt nach der gewählten Art `progress_mode` – genau eine
    Quelle, nie gemischt (organisation/services.py › project_progress, docs/planner/08-projects.md › Fortschritt)."""

    class Kind(models.TextChoices):
        PROJECT = 'PROJECT', 'Projekt'
        GOAL = 'GOAL', 'Ziel'

    class Status(models.TextChoices):
        PLANNED = 'PLANNED', 'Geplant'
        ACTIVE = 'ACTIVE', 'Aktiv'
        PAUSED = 'PAUSED', 'Pausiert'
        COMPLETED = 'COMPLETED', 'Abgeschlossen'
        CANCELLED = 'CANCELLED', 'Abgebrochen'

    class ProgressMode(models.TextChoices):
        """Woraus der Fortschritt kommt – immer genau eine Quelle (keine Doppelzählung von Aufgaben und Meilensteinen)."""
        MILESTONES = 'MILESTONES', 'Erledigte Meilensteine'
        WEIGHTED = 'WEIGHTED', 'Gewichtete Meilensteine'
        METRIC = 'METRIC', 'Messwert'
        TASKS = 'TASKS', 'Erledigte Aufgaben'
        MANUAL = 'MANUAL', 'Selbst eingeschätzt'

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='planner_projects')
    kind = models.CharField(max_length=7, choices=Kind.choices, default=Kind.PROJECT)
    title = models.CharField(max_length=120)
    description = models.TextField(blank=True, max_length=5000)
    status = models.CharField(max_length=9, choices=Status.choices, default=Status.ACTIVE)
    start_date = models.DateField(null=True, blank=True)
    target_date = models.DateField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    color = models.CharField(max_length=8, choices=CalendarColor.choices, default=CalendarColor.VIOLET)
    position = models.PositiveIntegerField(default=0)
    archived_at = models.DateTimeField(null=True, blank=True)
    # Planner Phase 08 (Ausbau 14.12.2026): Ziele mit Motivation und messbaren Kriterien, Fortschrittsart, Ziel-Zuordnung
    motivation = models.TextField(blank=True, max_length=2000)
    success_criteria = models.TextField(blank=True, max_length=2000)
    progress_mode = models.CharField(max_length=10, choices=ProgressMode.choices, default=ProgressMode.MILESTONES)
    metric_unit = models.CharField(max_length=20, blank=True)
    metric_start = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    metric_target = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    metric_current = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    manual_progress = models.PositiveSmallIntegerField(null=True, blank=True)
    manual_progress_at = models.DateTimeField(null=True, blank=True)
    goal = models.ForeignKey('self', on_delete=models.SET_NULL, null=True, blank=True, related_name='projects')
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['position', 'target_date', 'id']
        indexes = [models.Index(fields=['owner', 'status']), models.Index(fields=['owner', 'archived_at'])]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(target_date__isnull=True) | models.Q(start_date__isnull=True) | models.Q(target_date__gte=models.F('start_date')),
                name='project_target_after_start',
            ),
            models.CheckConstraint(
                condition=models.Q(status='COMPLETED', completed_at__isnull=False) | (~models.Q(status='COMPLETED') & models.Q(completed_at__isnull=True)),
                name='project_completed_at_matches_status',
            ),
            models.CheckConstraint(
                condition=models.Q(manual_progress__isnull=True) | models.Q(manual_progress__lte=100),
                name='project_manual_progress_max_100',
            ),
        ]


class Milestone(models.Model):
    """Meilenstein eines Projekts oder Ziels. Gehört über das Projekt der Person; wird mit dem Projekt gelöscht."""

    project = models.ForeignKey(PersonalProject, on_delete=models.CASCADE, related_name='milestones')
    MAX_WEIGHT = 10

    title = models.CharField(max_length=120)
    due_date = models.DateField(null=True, blank=True)
    done_at = models.DateTimeField(null=True, blank=True)
    # Planner Phase 08 (Ausbau): Gewicht 1–10, zählt nur bei progress_mode=WEIGHTED
    weight = models.PositiveSmallIntegerField(default=1)
    position = models.PositiveIntegerField(default=0)
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['position', 'due_date', 'id']
        indexes = [models.Index(fields=['project', 'position'])]


class PersonalTask(models.Model):
    class Status(models.TextChoices):
        OPEN = 'OPEN', 'Offen'
        IN_PROGRESS = 'IN_PROGRESS', 'In Bearbeitung'
        DONE = 'DONE', 'Erledigt'
        # Planner Phase 06: nach dem Erledigen wieder geöffnet (zählt wie offen); archiviert = aus allen Listen, ohne
        # Löschen. Erlaubte Übergänge: services.TASK_TRANSITIONS, Doku docs/planner/06-tasks.md › Statusmodell.
        REOPENED = 'REOPENED', 'Wiedereröffnet'
        ARCHIVED = 'ARCHIVED', 'Archiviert'

    # Offen im Sinn von „noch zu tun“ (Listen, Zähler, Erinnerungen, Überfällig)
    ACTIVE_STATUSES = (Status.OPEN, Status.IN_PROGRESS, Status.REOPENED)
    MAX_ESTIMATE_MINUTES = 60 * 24 * 7

    class Priority(models.TextChoices):
        LOW = 'LOW', 'Niedrig'
        MEDIUM = 'MEDIUM', 'Normal'
        HIGH = 'HIGH', 'Hoch'

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='personal_tasks')
    title = models.CharField(max_length=120)
    description = models.TextField(blank=True, max_length=5000)
    due_date = models.DateField(null=True, blank=True)
    due_time = models.TimeField(null=True, blank=True)
    priority = models.CharField(max_length=6, choices=Priority.choices, default=Priority.MEDIUM)
    status = models.CharField(max_length=11, choices=Status.choices, default=Status.OPEN)
    # Freies Projekt („Familie“, „Hausbau“) zum Gruppieren und Filtern; leer = ohne Projekt. Seit Planner Phase 02
    # Altfeld: Quelle ist project_ref, `project` wird beim Speichern auf dessen Titel gesetzt (eine Version lang erhalten).
    project = models.CharField(max_length=60, blank=True, default='')
    project_ref = models.ForeignKey(PersonalProject, on_delete=models.SET_NULL, null=True, blank=True, related_name='tasks')
    task_list = models.ForeignKey(TaskList, on_delete=models.SET_NULL, null=True, blank=True, related_name='tasks')
    # Unteraufgabe (eine Ebene); wird mit der Hauptaufgabe gelöscht.
    parent = models.ForeignKey('self', on_delete=models.CASCADE, null=True, blank=True, related_name='subtasks')
    tags = models.ManyToManyField(Tag, blank=True, related_name='tasks')
    position = models.PositiveIntegerField(default=0)
    # Zone der Person, in der „heute“, „überfällig“, das Weiterrücken und die 09:00-Erinnerung gemeint sind (IANA).
    timezone = models.CharField(max_length=64, default=DEFAULT_TIMEZONE)
    archived_at = models.DateTimeField(null=True, blank=True)
    version = models.PositiveIntegerField(default=1)
    # Wiederholung wie im Haushalt (core/recurrence.py): alle N Tage ODER alle N Monate.
    # Erledigen rückt die Fälligkeit weiter, die Aufgabe bleibt offen.
    recurrence_days = models.PositiveSmallIntegerField(null=True, blank=True)
    recurrence_months = models.PositiveSmallIntegerField(null=True, blank=True)
    last_done_at = models.DateTimeField(null=True, blank=True)
    # Planner Phase 06: wann zuletzt endgültig erledigt (nur einmalige Aufgaben; Wiederkehrende bleiben offen und
    # führen ihre Erledigungen in TaskCompletion). Geschätzte Dauer in Minuten (≠ eingeplante Zeit = TaskTimeBlock).
    completed_at = models.DateTimeField(null=True, blank=True)
    estimated_minutes = models.PositiveIntegerField(null=True, blank=True)
    category = models.CharField(max_length=12, choices=EventCategory.choices, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['due_date', 'due_time', 'id']
        indexes = [models.Index(fields=['owner', 'status', 'due_date']), models.Index(fields=['owner', 'archived_at']),
                   models.Index(fields=['parent', 'position'])]
        constraints = [
            models.CheckConstraint(condition=models.Q(due_time__isnull=True) | models.Q(due_date__isnull=False), name='personal_task_time_requires_date'),
            models.CheckConstraint(condition=models.Q(parent__isnull=True) | ~models.Q(parent=models.F('id')), name='personal_task_not_own_parent'),
            models.CheckConstraint(condition=models.Q(estimated_minutes__isnull=True) | models.Q(estimated_minutes__gte=1, estimated_minutes__lte=60 * 24 * 7),
                                   name='personal_task_estimate_range'),
        ]

    def save(self, *args, **kwargs):
        if self.project_ref_id:
            self.project = self.project_ref.title[:60]
        super().save(*args, **kwargs)


class TaskCompletion(models.Model):
    """Eine Erledigung (Planner Phase 06). Einmalige Aufgaben haben höchstens eine offene Erledigung, wiederkehrende
    eine je erledigtem Vorkommen (`occurrence_date` = die Fälligkeit, die erledigt wurde). Merkt sich den Stand davor,
    damit „Rückgängig“ (tasks/{id}/uncomplete/) genau ihn wiederherstellt. Wird mit der Aufgabe gelöscht."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='planner_task_completions')
    task = models.ForeignKey(PersonalTask, on_delete=models.CASCADE, related_name='completions')
    occurrence_date = models.DateField(null=True, blank=True)
    completed_at = models.DateTimeField()
    previous_status = models.CharField(max_length=11, choices=PersonalTask.Status.choices)
    previous_due_date = models.DateField(null=True, blank=True)
    previous_last_done_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-completed_at', '-id']
        indexes = [models.Index(fields=['task', 'completed_at'])]


class TaskTimeBlock(models.Model):
    """Eingeplante Arbeitszeit für eine Aufgabe im Kalender (Time Blocking, Planner Phase 06). Eine Aufgabe kann
    mehrere Blöcke haben, ohne kopiert zu werden; einen Block löschen lässt die Aufgabe stehen (die Aufgabe löschen
    nimmt ihre Blöcke mit). Fälligkeit, geschätzte Dauer und Erledigt-Status bleiben Eigenschaften der Aufgabe."""

    MAX_HOURS = 24

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='planner_time_blocks')
    task = models.ForeignKey(PersonalTask, on_delete=models.CASCADE, related_name='time_blocks')
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    timezone = models.CharField(max_length=64, default=DEFAULT_TIMEZONE)
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['starts_at', 'id']
        indexes = [models.Index(fields=['owner', 'starts_at']), models.Index(fields=['task', 'starts_at'])]
        constraints = [models.CheckConstraint(condition=models.Q(ends_at__gt=models.F('starts_at')), name='task_time_block_end_after_start')]


class PersonalNote(models.Model):
    """Private Notiz — nur für die eigene Person sichtbar wie Termine und Aufgaben.
    Der Titel ist optional; ohne Titel zeigt die Liste die erste Zeile des Inhalts."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='personal_notes')
    class Format(models.TextChoices):
        # Planner Phase 07: eingeschränktes Markdown (organisation/note_format.py); ältere Notizen bleiben Klartext,
        # bis sie im Editor gespeichert werden.
        TEXT = 'text', 'Klartext'
        MARKDOWN = 'markdown', 'Markdown'

    title = models.CharField(max_length=120, blank=True, default='')
    body = models.TextField(blank=True, max_length=50000)
    body_format = models.CharField(max_length=8, choices=Format.choices, default=Format.MARKDOWN)
    # In der Oberfläche seit Phase 07 „Favorit“ (Stern); der Feldname bleibt für bestehende Clients.
    pinned = models.BooleanField(default=False)
    folder = models.ForeignKey(NoteFolder, on_delete=models.SET_NULL, null=True, blank=True, related_name='notes')
    project_ref = models.ForeignKey(PersonalProject, on_delete=models.SET_NULL, null=True, blank=True, related_name='notes')
    tags = models.ManyToManyField(Tag, blank=True, related_name='notes')
    archived_at = models.DateTimeField(null=True, blank=True)
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-pinned', '-updated_at', '-id']
        indexes = [models.Index(fields=['owner', 'updated_at']), models.Index(fields=['owner', 'archived_at'])]


class Reminder(models.Model):
    """Erinnerung an einen Termin oder eine Aufgabe, `minutes_before` vor Beginn bzw. Fälligkeit. Gehört der Person,
    die sie gesetzt hat – auch an einem Termin eines gemeinsamen Kalenders, den sie sehen darf. Phase 02 legt nur Daten
    und Berechnung an (services.reminder_due_at); einen Versand gibt es noch nicht."""

    MAX_MINUTES = 60 * 24 * 28

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='planner_reminders')
    event = models.ForeignKey(PersonalEvent, on_delete=models.CASCADE, null=True, blank=True, related_name='reminders')
    task = models.ForeignKey(PersonalTask, on_delete=models.CASCADE, null=True, blank=True, related_name='reminders')
    minutes_before = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['minutes_before', 'id']
        indexes = [models.Index(fields=['owner', 'event']), models.Index(fields=['owner', 'task'])]
        constraints = [
            models.CheckConstraint(
                condition=(models.Q(event__isnull=False) & models.Q(task__isnull=True)) | (models.Q(event__isnull=True) & models.Q(task__isnull=False)),
                name='reminder_exactly_one_target',
            ),
            models.CheckConstraint(condition=models.Q(minutes_before__lte=60 * 24 * 28), name='reminder_minutes_max'),
            models.UniqueConstraint(fields=['owner', 'event', 'minutes_before'], condition=models.Q(event__isnull=False), name='reminder_unique_event_offset'),
            models.UniqueConstraint(fields=['owner', 'task', 'minutes_before'], condition=models.Q(task__isnull=False), name='reminder_unique_task_offset'),
        ]


class DailyFocus(models.Model):
    """Tagesfokus (Planner Phase 04, 09.12.2026): bis zu drei bewusst gewählte Aufgaben für einen Tag. Nur ein Verweis
    – Titel, Status und Fortschritt kommen aus der Aufgabe selbst (keine Kopie, keine Bewertung). Privat; verschwindet
    mit der Aufgabe. Höchstens drei je Tag prüft der Serializer unter Sperre (organisation/planner_serializers.py)."""

    MAX_PER_DAY = 3

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='planner_focus')
    day = models.DateField()
    task = models.ForeignKey(PersonalTask, on_delete=models.CASCADE, related_name='focus_entries')
    position = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['day', 'position', 'id']
        indexes = [models.Index(fields=['owner', 'day'])]
        constraints = [models.UniqueConstraint(fields=['owner', 'day', 'task'], name='daily_focus_task_once_per_day')]


# Private Ablage: core/files.py. Der Name bleibt hier, weil Migration 0004 auf organisation.models.private_storage zeigt.
def private_storage():
    from core.files import private_storage as storage

    return storage()


def private_file_path(instance, filename):
    # Zufälliger Speichername; der Originalname wird nie als Pfad verwendet.
    return f'organisation/{instance.owner_id}/{uuid.uuid4().hex}'


class FileCategory(models.TextChoices):
    TRAVEL = 'reise', 'Reisedokumente'
    BOOKING = 'buchung', 'Buchungen'
    PERSONAL = 'persoenlich', 'Persönliches'
    CHECKLIST = 'checkliste', 'Checklisten'
    IMAGE = 'bild', 'Bilder'
    OTHER = 'sonstiges', 'Sonstiges'


class PersonalFile(models.Model):
    """Eine private Datei (Unterlagen, Bilder, Checklisten). Typ wird beim
    Hochladen am Inhalt geprüft, nicht am Dateinamen (core/files.py)."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='personal_files')
    file = models.FileField(storage=private_storage, upload_to=private_file_path, max_length=200)
    # Nur zur Anzeige, bereinigt — nie als Pfad oder Header ungeprüft verwendet.
    name = models.CharField(max_length=160)
    content_type = models.CharField(max_length=100)
    size = models.PositiveIntegerField()
    category = models.CharField(max_length=12, choices=FileCategory.choices, default=FileCategory.OTHER)
    favorite = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    # „Zuletzt verwendet“: Öffnen oder Herunterladen rückt die Datei nach vorn.
    used_at = models.DateTimeField(auto_now_add=True)
    # Anhang einer Notiz (31.10.2026). Notiz gelöscht → Datei gelöscht (Speicher räumt organisation/signals.py auf).
    note = models.ForeignKey('PersonalNote', on_delete=models.CASCADE, null=True, blank=True, related_name='attachments')

    class Meta:
        ordering = ['-used_at', '-id']
        indexes = [models.Index(fields=['owner', 'used_at'])]


class CalendarSubscription(models.Model):
    """O3 (22.11.2026): Ein fremder Kalender (z. B. Google, Outlook, iCloud, Schulferien), nur lesend per ICS-Link
    abonniert. Der Server ruft ihn regelmäßig ab (organisation/subscriptions.py, Befehl refresh_calendar_subscriptions);
    Änderungen in Lumiknot gehen nie zurück. Nur die Person, die abonniert hat, sieht die Termine. Der Link ist oft
    geheim (er enthält einen Schlüssel) – er wird nie vollständig zurückgegeben, nur der Rechnername."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='calendar_subscriptions')
    name = models.CharField(max_length=60)
    url = models.URLField(max_length=1000)
    color = models.CharField(max_length=8, choices=CalendarColor.choices, default=CalendarColor.SLATE)
    last_synced_at = models.DateTimeField(null=True, blank=True)
    last_error = models.CharField(max_length=240, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name', 'id']


class SubscribedEvent(models.Model):
    """Ein Termin aus einem abonnierten Kalender – wird bei jedem Abruf vollständig ersetzt, nie von Hand geändert."""

    subscription = models.ForeignKey(CalendarSubscription, on_delete=models.CASCADE, related_name='events')
    uid = models.CharField(max_length=255, blank=True, default='')
    title = models.CharField(max_length=120)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField(null=True, blank=True)
    all_day = models.BooleanField(default=False)
    location = models.CharField(max_length=240, blank=True, default='')
    recurrence = models.CharField(max_length=8, choices=Recurrence.choices, blank=True, default='')

    class Meta:
        ordering = ['starts_at', 'id']
        indexes = [models.Index(fields=['subscription', 'starts_at'])]
