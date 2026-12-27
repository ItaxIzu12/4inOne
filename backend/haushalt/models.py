import uuid

from django.conf import settings
from django.db import models
from django.db.models.functions import Lower
from django.utils import timezone

from core.models import Household


class Section(models.TextChoices):
    """Ladenbereiche für den Einkaufsmodus — die Liste wird beim Einkaufen
    nach diesen Bereichen gruppiert, in der Reihenfolge, in der man sie in
    einem typischen Supermarkt abläuft (siehe SECTION_ORDER)."""

    PRODUCE = 'obst_gemuese', 'Obst & Gemüse'
    BAKERY = 'backwaren', 'Brot & Backwaren'
    DAIRY = 'kuehlregal', 'Kühlregal'
    MEAT = 'fleisch_fisch', 'Fleisch & Fisch'
    FROZEN = 'tiefkuehl', 'Tiefkühl'
    PANTRY = 'vorrat', 'Vorrat'
    DRINKS = 'getraenke', 'Getränke'
    TOILETRIES = 'drogerie', 'Drogerie'
    HOUSEHOLD = 'haushalt', 'Haushalt'
    CLOTHING = 'kleidung', 'Kleidung'
    OTHER = 'sonstiges', 'Sonstiges'


SECTION_ORDER = [choice.value for choice in Section]


class Room(models.TextChoices):
    """Räume der Wohnung — für Aufgaben und Geräte, nur zum Ordnen und
    Filtern, keine eigene Raumverwaltung."""

    KITCHEN = 'kueche', 'Küche'
    BATH = 'bad', 'Badezimmer'
    LIVING = 'wohnzimmer', 'Wohnzimmer'
    BEDROOM = 'schlafzimmer', 'Schlafzimmer'
    KIDS = 'kinderzimmer', 'Kinderzimmer'
    LAUNDRY = 'waschkueche', 'Waschküche'
    HALL = 'flur', 'Flur'
    OFFICE = 'arbeitszimmer', 'Arbeitszimmer'
    OUTSIDE = 'aussen', 'Außenbereich'
    EVERYWHERE = 'alle', 'Alle Räume'


class ShoppingList(models.Model):
    """Eine Einkaufsliste, gemeinsam bearbeitbar für den ganzen Haushalt
    (GESAMTKONZEPT.md §5). Ein Haushalt kann mehrere Listen führen
    (Wocheneinkauf, Drogerie, Baumarkt …); die erste wird beim ersten Zugriff
    angelegt (haushalt/services.py active_shopping_list) und ist die
    Standardliste für Übersicht und Dashboard."""

    class Icon(models.TextChoices):
        CART = 'wagen', 'Einkaufswagen'
        DRUGSTORE = 'drogerie', 'Drogerie'
        HARDWARE = 'baumarkt', 'Baumarkt'
        DRINKS = 'getraenke', 'Getränke'
        PARTY = 'party', 'Party'

    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='shopping_lists')
    name = models.CharField(max_length=120, default='Einkaufsliste')
    description = models.CharField(max_length=200, blank=True, default='')
    icon = models.CharField(max_length=12, choices=Icon.choices, default=Icon.CART)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    # „Zuletzt bearbeitet“: rückt bei jeder Änderung an der Liste oder ihren
    # Einträgen vor (services.touch_list), nicht nur beim Speichern der Liste.
    updated_at = models.DateTimeField(default=timezone.now)
    # Archivierte Listen bleiben erhalten, sind aber ausgeblendet und nie Standardliste.
    archived = models.BooleanField(default=False)

    def __str__(self) -> str:
        return f'{self.name} ({self.household})'


class ShoppingItem(models.Model):
    """Ein einzelner Eintrag auf einer Einkaufsliste.

    Abgehakte Einträge bleiben auf der Liste, bis der Einkauf abgeschlossen
    wird (ShoppingTrip) — erst dann werden sie entfernt. So lässt sich ein
    versehentliches Abhaken im Laden einfach rückgängig machen."""

    shopping_list = models.ForeignKey(ShoppingList, on_delete=models.CASCADE, related_name='items')
    name = models.CharField(max_length=120)
    quantity = models.CharField(max_length=40, blank=True, default='')
    section = models.CharField(max_length=20, choices=Section.choices, default=Section.OTHER)
    is_checked = models.BooleanField(default=False)
    checked_at = models.DateTimeField(null=True, blank=True)
    checked_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    added_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)
    notes = models.CharField(max_length=200, blank=True, default='')
    # Home Phase 05 (docs/home/HOME_SHOPPING_LISTS.md): Menge als Zahl + Einheit (Schlüssel aus haushalt/units.py,
    # eigene Einheiten „u<id>“). `quantity` bleibt der lesbare Text („2 l“) und wird daraus gebildet; ältere Einträge
    # mit freiem Text („eine Handvoll“) behalten ihn ohne Zahl.
    amount = models.DecimalField(max_digits=12, decimal_places=3, null=True, blank=True)
    unit = models.CharField(max_length=12, blank=True, default='')
    # Vom Gerät vergebene ID, damit ein offline angelegter Eintrag beim Übertragen nie doppelt entsteht.
    client_id = models.UUIDField(null=True, blank=True)

    # Home Phase 08 (docs/home/HOME_CONNECTION_ENGINE.md § 3): woher der Eintrag kommt und für welches Vorratsprodukt
    # er steht. Damit verhindert der Vorschlag „Niedriger Vorrat“ doppelte offene Einträge, und der Einkauf weiß später,
    # in welches Produkt er übernommen werden kann.
    class Source(models.TextChoices):
        MANUAL = 'manuell', 'Von Hand'
        PANTRY = 'vorrat', 'Aus den Vorräten'
        PANTRY_AUTO = 'vorrat_auto', 'Automatisch aus den Vorräten'

    source = models.CharField(max_length=12, choices=Source.choices, default=Source.MANUAL)
    pantry_product = models.ForeignKey(
        'PantryProduct', on_delete=models.SET_NULL, null=True, blank=True, related_name='shopping_items'
    )

    class Meta:
        indexes = [models.Index(fields=['pantry_product', 'is_checked'], name='haushalt_item_product_idx')]
        constraints = [
            models.UniqueConstraint(
                fields=['shopping_list', 'client_id'],
                condition=models.Q(client_id__isnull=False),
                name='haushalt_item_unique_client_id',
            )
        ]

    def __str__(self) -> str:
        return self.name


class ItemMemory(models.Model):
    """Was dieser Haushalt schon einmal eingekauft hat — Grundlage für die
    Schnellauswahl ("zuletzt gekauft", ein Tippen statt neu tippen) und dafür,
    dass ein bekannter Artikel automatisch im richtigen Ladenbereich landet.

    Pro Haushalt und Name (ohne Groß-/Kleinschreibung) genau ein Eintrag."""

    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='item_memories')
    name = models.CharField(max_length=120)
    section = models.CharField(max_length=20, choices=Section.choices, default=Section.OTHER)
    use_count = models.PositiveIntegerField(default=0)
    last_used_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.UniqueConstraint(Lower('name'), 'household', name='unique_item_memory_per_household'),
        ]

    def __str__(self) -> str:
        return f'{self.name} ({self.use_count}×)'


class ShoppingTrip(models.Model):
    """Ein abgeschlossener Einkauf — der "Einkauf-zu-Ausgabe-Moment"
    (GESAMTKONZEPT.md §5.1). Hält fest, wie viele Artikel gekauft wurden und
    was der Einkauf gekostet hat; aus dem Verhältnis beider Werte über alle
    bisherigen Einkäufe schätzt haushalt/services.py den Betrag des nächsten.

    amount ist optional: wer den Einkauf ohne Betrag abschließt (z. B. ein
    Kind-Konto ohne Finanzzugriff), erzeugt keine Ausgabe."""

    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='shopping_trips')
    completed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    completed_at = models.DateTimeField(default=timezone.now)
    item_count = models.PositiveIntegerField()
    item_names = models.JSONField(default=list)
    # Der beim Abschließen gebuchte Betrag, nur zur Nachvollziehbarkeit. Für
    # Berechnungen zählt der aktuelle Betrag der Buchung (transaction), weil
    # er in Finanzen nachträglich korrigiert werden kann.
    amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    # Die in Finanzen erzeugte Ausgabe. SET_NULL: Transaktionen werden
    # ohnehin nur weich gelöscht, aber der Einkauf soll auch dann bestehen
    # bleiben, wenn es die Buchung nicht mehr gibt.
    transaction = models.ForeignKey(
        'finanzen.Transaction', on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    # Home Phase 08: wann die Buchung verknüpft wurde und ob sie hier entstand (beim Lösen wird nur eine hier
    # entstandene Buchung weich gelöscht, eine nur verknüpfte bleibt). Zuständig: connections/home_finance.py.
    transaction_linked_at = models.DateTimeField(null=True, blank=True)
    transaction_created_here = models.BooleanField(default=True)
    # Home Phase 05 (docs/home/HOME_SHOPPING_WORKFLOW.md) ------------------------------------------------------------
    # Stabile Ursprungsreferenz für spätere Übernahmen (Vorräte, Finanzen; Prompt 08) – ändert sich nie.
    uid = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    # Schutz vor doppeltem Abschluss: dieselbe Anfrage-ID (vom Gerät) ergibt denselben Einkauf.
    request_id = models.UUIDField(null=True, blank=True)
    # Aus welcher Liste – mit Namen als Momentaufnahme, damit die Historie auch nach Umbenennen/Löschen stimmt.
    shopping_list = models.ForeignKey(
        ShoppingList, on_delete=models.SET_NULL, null=True, blank=True, related_name='trips'
    )
    list_name = models.CharField(max_length=120, blank=True, default='')
    purchased_on = models.DateField(null=True, blank=True)
    store = models.CharField(max_length=80, blank=True, default='')

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['household', 'request_id'],
                condition=models.Q(request_id__isnull=False),
                name='haushalt_trip_unique_request',
            ),
            # Home Phase 08: eine Buchung gehört höchstens zu einem Einkauf (nie doppelt zugeordnet)
            models.UniqueConstraint(
                fields=['transaction'], condition=models.Q(transaction__isnull=False), name='haushalt_trip_unique_transaction',
            ),
        ]
        indexes = [models.Index(fields=['household', '-completed_at'], name='haushalt_trip_recent_idx')]

    def __str__(self) -> str:
        return f'Einkauf {self.completed_at:%Y-%m-%d} ({self.item_count} Artikel)'


class ShoppingTripItem(models.Model):
    """Ein gekaufter Artikel eines abgeschlossenen Einkaufs – eine unveränderliche Momentaufnahme (Name, Menge,
    Bereich so, wie sie beim Abschluss waren). Spätere Änderungen an der Liste ändern die Historie nicht."""

    trip = models.ForeignKey(ShoppingTrip, on_delete=models.CASCADE, related_name='items')
    uid = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    name = models.CharField(max_length=120)
    amount = models.DecimalField(max_digits=12, decimal_places=3, null=True, blank=True)
    unit = models.CharField(max_length=12, blank=True, default='')
    quantity = models.CharField(max_length=40, blank=True, default='')
    # Was auf der Liste stand, falls beim Abschluss eine andere Menge bestätigt wurde.
    planned_quantity = models.CharField(max_length=40, blank=True, default='')
    section = models.CharField(max_length=20, choices=Section.choices, default=Section.OTHER)
    notes = models.CharField(max_length=200, blank=True, default='')
    # ID des Listeneintrags (der danach von der Liste verschwindet) – nur zur Nachvollziehbarkeit, kein Fremdschlüssel.
    source_item_id = models.PositiveBigIntegerField(null=True, blank=True)
    # Home Phase 08: Vorratsprodukt des Listeneintrags (Vorschlag für die Übernahme in die Vorräte)
    pantry_product = models.ForeignKey(
        'PantryProduct', on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ['sort_order', 'id']

    def __str__(self) -> str:
        return self.name


class ShoppingTemplate(models.Model):
    """Wiederverwendbare Einkaufsvorlage („Wochenbasis“, „Grillabend“) – fügt ihre Artikel auf Knopfdruck einer
    Liste hinzu. Gehört dem Haushalt."""

    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='shopping_templates')
    name = models.CharField(max_length=120)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    last_used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['name', 'id']
        constraints = [
            models.UniqueConstraint(Lower('name'), 'household', name='haushalt_template_unique_name'),
        ]

    def __str__(self) -> str:
        return self.name


class ShoppingTemplateItem(models.Model):
    template = models.ForeignKey(ShoppingTemplate, on_delete=models.CASCADE, related_name='items')
    name = models.CharField(max_length=120)
    amount = models.DecimalField(max_digits=12, decimal_places=3, null=True, blank=True)
    unit = models.CharField(max_length=12, blank=True, default='')
    quantity = models.CharField(max_length=40, blank=True, default='')
    section = models.CharField(max_length=20, choices=Section.choices, default=Section.OTHER)
    notes = models.CharField(max_length=200, blank=True, default='')
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ['sort_order', 'id']

    def __str__(self) -> str:
        return self.name


class Task(models.Model):
    """Eine Haushaltsaufgabe (Putzplan, Wartung, o. Ä.), optional verknüpft
    mit einem Kalendereintrag — Grundlage für die modulübergreifende
    Verknüpfung aus GESAMTKONZEPT.md §5 ("wiederkehrende Haushaltsaufgaben
    erscheinen automatisch im Organisations-Kalender").

    Wiederkehrende Aufgaben (recurrence_days gesetzt) werden nie "erledigt",
    sondern rücken beim Abhaken um das Intervall weiter und wechseln — falls
    rotate — zur nächsten Person der Rotation. Einmalige Aufgaben werden
    beim Abhaken auf is_done gesetzt."""

    class Effort(models.IntegerChoices):
        SMALL = 1, 'Klein'
        MEDIUM = 2, 'Mittel'
        LARGE = 3, 'Groß'

    Room = Room

    class Priority(models.TextChoices):
        LOW = 'niedrig', 'Niedrig'
        MEDIUM = 'mittel', 'Normal'
        HIGH = 'hoch', 'Hoch'

    class RecurrenceMode(models.TextChoices):
        """Home Phase 04 (docs/home/HOME_RECURRENCE_RULES.md). Leer = einmalig."""

        NONE = '', 'Einmalig'
        CALENDAR = 'kalender', 'Nach Kalender'
        COMPLETION = 'erledigung', 'Nach Erledigung'

    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='tasks')
    title = models.CharField(max_length=120)
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    is_done = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    description = models.CharField(max_length=500, blank=True, default='')
    due_date = models.DateField(null=True, blank=True)
    # Optionale Uhrzeit; der Kalendertermin bleibt ganztägig (kein
    # Zeitzonen-Sonderfall in V1).
    due_time = models.TimeField(null=True, blank=True)
    # None = einmalige Aufgabe, sonst Wiederholung alle N Tage ...
    recurrence_days = models.PositiveSmallIntegerField(null=True, blank=True)
    # ... oder alle N Kalendermonate ("monatlich"). Höchstens eines von beiden.
    recurrence_months = models.PositiveSmallIntegerField(null=True, blank=True)
    effort = models.PositiveSmallIntegerField(choices=Effort.choices, default=Effort.SMALL)
    # Optional: Raum (leer = ohne Raum), geschätzte Dauer in Minuten und Priorität.
    room = models.CharField(max_length=20, choices=Room.choices, blank=True, default='')
    # Haushalt V2 (Stammdaten): Verweis auf den Raum des Haushalts. Quelle der Wahrheit; `room` bleibt als
    # kompatibler Spiegel (Schlüssel eines vorbelegten Raums, leer bei eigenen Räumen, „alle“ = ganze Wohnung).
    room_ref = models.ForeignKey(
        'HouseholdRoom', on_delete=models.RESTRICT, null=True, blank=True, related_name='tasks'
    )
    duration_minutes = models.PositiveSmallIntegerField(null=True, blank=True)
    priority = models.CharField(max_length=10, choices=Priority.choices, default=Priority.MEDIUM)
    # Reihum wechselnde Zuständigkeit: nach jedem Erledigen übernimmt die
    # nächste Person aus rotation_members (sortiert nach ID).
    rotate = models.BooleanField(default=False)
    rotation_members = models.ManyToManyField(settings.AUTH_USER_MODEL, blank=True, related_name='+')
    # Pausierte Routinen bleiben erhalten, erscheinen aber nicht unter „Heute“
    # und lassen sich nicht abhaken — beim Fortsetzen startet sie ab heute.
    is_paused = models.BooleanField(default=False)
    last_done_at = models.DateTimeField(null=True, blank=True)
    last_done_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    # Home Phase 04 (12.12.2026) – Wiederholungsmodell, Kategorie, Archiv, Erinnerung.
    # Kalender: Termine aus einer festen Regel ab `recurrence_start` (einfach über recurrence_days/-months oder eine
    # RFC-5545-Regel in `rrule`); `series_date` ist der reguläre Termin des aktuellen Vorkommens, `due_date` kann davon
    # abweichen (verschoben). Erledigung: nächster Termin = Erledigungstag + Intervall (recurrence_days/-months).
    recurrence_mode = models.CharField(max_length=10, choices=RecurrenceMode.choices, blank=True, default='')
    rrule = models.CharField(max_length=200, blank=True, default='')
    recurrence_start = models.DateField(null=True, blank=True)
    series_date = models.DateField(null=True, blank=True)
    category_ref = models.ForeignKey(
        'HomeCategory', on_delete=models.RESTRICT, null=True, blank=True, related_name='tasks'
    )
    archived_at = models.DateTimeField(null=True, blank=True)
    # Erinnerung: Minuten vor der Fälligkeit (Uhrzeit oder 09:00), None = keine. Empfänger: zuständige Person, sonst
    # wer sie gesetzt hat (docs/home/HOME_REMINDER_BEHAVIOR.md).
    reminder_offset_minutes = models.PositiveIntegerField(null=True, blank=True)
    reminder_set_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(rrule='') | models.Q(recurrence_mode='kalender'),
                name='haushalt_task_rrule_only_calendar',
            ),
            models.CheckConstraint(
                condition=~(models.Q(recurrence_days__isnull=False) & models.Q(recurrence_months__isnull=False)),
                name='haushalt_task_one_interval',
            ),
        ]
        indexes = [models.Index(fields=['household', 'is_done', 'archived_at', 'due_date'], name='haushalt_task_open_idx')]

    def save(self, *args, **kwargs):
        # Bestand und direkt angelegte Zeilen (Demo, Tests, andere Bereiche): ein Intervall ohne Modus ist „Nach
        # Kalender“ wie vor Phase 04; Kalenderserien haben immer Startpunkt und regulären Termin.
        if not self.recurrence_mode and (self.recurrence_days or self.recurrence_months or self.rrule):
            self.recurrence_mode = self.RecurrenceMode.CALENDAR
        if self.recurrence_mode == self.RecurrenceMode.CALENDAR and self.due_date:
            self.recurrence_start = self.recurrence_start or self.due_date
            self.series_date = self.series_date or self.due_date
        update_fields = kwargs.get('update_fields')
        if update_fields is not None:
            kwargs['update_fields'] = set(update_fields) | {'recurrence_mode', 'recurrence_start', 'series_date'}
        super().save(*args, **kwargs)

    @property
    def is_recurring(self) -> bool:
        return bool(self.recurrence_mode)

    @property
    def is_archived(self) -> bool:
        return self.archived_at is not None

    @property
    def recurrence(self) -> str | None:
        """Die einfachen Wiederholungen; andere Intervalle (z. B. alle 3 Tage,
        aus älteren Aufgaben) bleiben über recurrence_days erhalten."""
        if self.recurrence_months == 1:
            return 'monthly'
        if self.recurrence_months == 12:
            return 'yearly'
        return {1: 'daily', 7: 'weekly'}.get(self.recurrence_days)

    def __str__(self) -> str:
        return self.title


class TaskCompletion(models.Model):
    """Protokoll jeder Erledigung — Grundlage der Lastanzeige ("wer hat
    diesen Monat wie viel übernommen"). effort wird beim Erledigen
    festgeschrieben, damit eine spätere Änderung des Aufwands die
    Vergangenheit nicht umschreibt."""

    task = models.ForeignKey(Task, on_delete=models.SET_NULL, null=True, related_name='completions')
    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='task_completions')
    title = models.CharField(max_length=120)
    done_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    done_at = models.DateTimeField(default=timezone.now)
    effort = models.PositiveSmallIntegerField(choices=Task.Effort.choices)

    class Kind(models.TextChoices):
        DONE = 'erledigt', 'Erledigt'
        SKIPPED = 'uebersprungen', 'Übersprungen'

    # Home Phase 04: Übersprungen zählt nicht in die Last, steht aber im Verlauf. `occurrence_date` = der Termin, der
    # erledigt/übersprungen wurde; die previous_*-Felder machen den Schritt rückgängig (genau der letzte Eintrag).
    kind = models.CharField(max_length=14, choices=Kind.choices, default=Kind.DONE)
    occurrence_date = models.DateField(null=True, blank=True)
    resulting_due_date = models.DateField(null=True, blank=True)
    previous_due_date = models.DateField(null=True, blank=True)
    previous_series_date = models.DateField(null=True, blank=True)
    previous_assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    previous_last_done_at = models.DateTimeField(null=True, blank=True)
    previous_last_done_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )

    class Meta:
        indexes = [models.Index(fields=['task', '-done_at'], name='haushalt_completion_task_idx')]

    def __str__(self) -> str:
        return f'{self.title} · {self.done_at:%Y-%m-%d}'


class FolderEntry(models.Model):
    """Ein Eintrag im Haushaltsordner: ein Vertrag (Strom, Internet,
    Versicherung …) oder ein Gerät (Heizung, Waschmaschine, Rauchmelder …).

    Die Fristen (Kündigung, Garantieende, nächste Wartung) werden NICHT als
    Kopie in einen Kalender geschrieben, sondern von „Heute“ direkt gelesen
    (services.folder_deadlines). Die Kosten gehören dem Haushalt und stehen
    hier selbst — sie werden nicht in Finanzen übertragen — die alten Haushaltsfinanzen (feste Abzüge) sind
    eingefroren (ADR-001)."""

    class Kind(models.TextChoices):
        CONTRACT = 'vertrag', 'Vertrag'
        DEVICE = 'geraet', 'Gerät'

    class Status(models.TextChoices):
        # Gemeinsame Spalte; welche Werte erlaubt sind, hängt von der Art ab
        # (CONTRACT_STATUSES / DEVICE_STATUSES). EXPIRING wird nie gespeichert,
        # sondern berechnet (services.contract_status).
        ACTIVE = 'ACTIVE', 'Aktiv'
        EXPIRING = 'EXPIRING', 'Läuft aus'
        CANCELLED = 'CANCELLED', 'Gekündigt'
        ENDED = 'ENDED', 'Beendet'
        REPAIR = 'REPAIR', 'In Reparatur'
        RETIRED = 'RETIRED', 'Außer Betrieb'

    class BillingCycle(models.TextChoices):
        MONTHLY = 'MONTHLY', 'Monatlich'
        QUARTERLY = 'QUARTERLY', 'Vierteljährlich'
        YEARLY = 'YEARLY', 'Jährlich'
        ONE_TIME = 'ONE_TIME', 'Einmalig'

    CONTRACT_STATUSES = (Status.ACTIVE, Status.CANCELLED, Status.ENDED)
    DEVICE_STATUSES = (Status.ACTIVE, Status.REPAIR, Status.RETIRED)

    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='folder_entries')
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    kind = models.CharField(max_length=10, choices=Kind.choices)
    name = models.CharField(max_length=120)
    # Vertrag: Anbieter; Gerät: Hersteller.
    provider = models.CharField(max_length=120, blank=True, default='')
    category = models.CharField(max_length=60, blank=True, default='')
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.ACTIVE)
    notes = models.TextField(max_length=1000, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    # --- Vertrag ---
    cost = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    billing_cycle = models.CharField(max_length=10, choices=BillingCycle.choices, default=BillingCycle.MONTHLY)
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    notice_period_days = models.PositiveSmallIntegerField(null=True, blank=True)
    # Frist in Monaten („1 Monat zum Vertragsende“) — kalendarisch gerechnet, nicht als 30 Tage. Gesetzt ist höchstens
    # eins von beiden (serializers.FolderEntrySerializer.validate).
    notice_period_months = models.PositiveSmallIntegerField(null=True, blank=True)
    auto_renewal = models.BooleanField(default=False)
    # Sensibel: nur in der Detailansicht (serializers.FolderEntrySerializer).
    contract_number = models.CharField(max_length=60, blank=True, default='')
    # Kündigungserinnerung zusätzlich so viele Tage vor der Frist (0 = nur am Fristtag; erlaubt 0/7/14/30).
    reminder_lead_days = models.PositiveSmallIntegerField(default=14)
    # Angekündigte Preisänderung: ab `next_cost_from` gilt `next_cost` (privat wie `cost`). Ist der Tag erreicht, wird
    # der neue Preis beim nächsten Speichern übernommen; bis dahin rechnet services.cost_on mit dem passenden Preis.
    next_cost = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    next_cost_from = models.DateField(null=True, blank=True)

    # --- Gerät ---
    purchase_date = models.DateField(null=True, blank=True)
    warranty_end_date = models.DateField(null=True, blank=True)
    maintenance_interval_months = models.PositiveSmallIntegerField(null=True, blank=True)
    maintenance_due_date = models.DateField(null=True, blank=True)
    last_maintenance = models.DateField(null=True, blank=True)
    # Modell und Raum nur zum Erkennen und Filtern.
    model = models.CharField(max_length=120, blank=True, default='')
    # Sensibel wie die Vertragsnummer: nur in der Detailansicht (serializers.FolderEntrySerializer).
    serial_number = models.CharField(max_length=60, blank=True, default='')
    room = models.CharField(max_length=20, choices=Room.choices, blank=True, default='')
    # Haushalt V2 (Stammdaten): Raum (nur Geräte) und Kategorie als Verweis. `room` und `category` bleiben als
    # kompatible Spiegel (Finanzen liest `category` über core_hooks.contract_sources).
    room_ref = models.ForeignKey(
        'HouseholdRoom', on_delete=models.RESTRICT, null=True, blank=True, related_name='folder_entries'
    )
    category_ref = models.ForeignKey(
        'HomeCategory', on_delete=models.RESTRICT, null=True, blank=True, related_name='folder_entries'
    )

    # --- Home Phase 07: Inventar (docs/home/HOME_INVENTORY_MANAGEMENT.md) ---
    # Ein „Gerät“ ist seitdem jeder langlebige Gegenstand. `warranty_end_date` und die Wartungsfelder oben sind
    # Spiegel der neuen Tabellen (inventory.sync_mirrors) – Heute, Verbindungen und die alte API lesen sie weiter.
    class ItemType(models.TextChoices):
        FURNITURE = 'moebel', 'Möbel'
        APPLIANCE = 'haushaltsgeraet', 'Haushaltsgerät'
        ELECTRONICS = 'elektronik', 'Elektronik'
        OTHER = 'sonstiges', 'Sonstiges'

    class Condition(models.TextChoices):
        NEW = 'neu', 'Neu'
        GOOD = 'gut', 'Gut'
        USED = 'gebraucht', 'Gebrauchsspuren'
        DEFECT = 'defekt', 'Defekt'

    item_type = models.CharField(max_length=16, choices=ItemType.choices, default=ItemType.APPLIANCE)
    purchase_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    purchase_currency = models.CharField(max_length=3, blank=True, default='')
    retailer = models.CharField(max_length=120, blank=True, default='')
    condition = models.CharField(max_length=10, choices=Condition.choices, blank=True, default='')
    archived_at = models.DateTimeField(null=True, blank=True)
    cover = models.ForeignKey(
        'FolderAttachment', on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(purchase_price__isnull=True) | models.Q(purchase_price__gte=0),
                name='haushalt_entry_price_not_negative',
            ),
        ]
        indexes = [models.Index(fields=['household', 'kind', 'archived_at'], name='haushalt_entry_inventory_idx')]

    def __str__(self) -> str:
        return f'{self.get_kind_display()}: {self.name}'


def folder_file_path(instance, filename):
    # Zufälliger Speichername je Haushalt; der Originalname wird nie als Pfad verwendet.
    return f'haushalt/{instance.entry.household_id}/{uuid.uuid4().hex}'


def _private_storage():
    from core.files import private_storage

    return private_storage()


class FolderAttachment(models.Model):
    """Foto oder PDF zu einem Gerät oder Vertrag (31.10.2026): Typenschild, Kassenbon, Vertragsseite.

    Sichtbar für alle erwachsenen Haushaltsmitglieder wie der Eintrag selbst (Kind-Konten haben keinen Zugriff auf den
    Ordner). Anhängen darf, wer den Eintrag bearbeiten darf; löschen nur, wer hochgeladen hat, und Haushalts-Admins.
    Prüfung, Neukodierung ohne Fotodaten und Grenzen: core/files.py."""

    class DocType(models.TextChoices):
        INVOICE = 'rechnung', 'Rechnung'
        RECEIPT = 'kaufbeleg', 'Kaufbeleg'
        MANUAL = 'anleitung', 'Bedienungsanleitung'
        WARRANTY = 'garantie', 'Garantiedokument'
        MAINTENANCE = 'wartung', 'Wartungsnachweis'
        PHOTO = 'bild', 'Produktbild'
        OTHER = 'sonstiges', 'Sonstiges'

    entry = models.ForeignKey(FolderEntry, on_delete=models.CASCADE, related_name='attachments')
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    file = models.FileField(storage=_private_storage, upload_to=folder_file_path, max_length=200)
    name = models.CharField(max_length=160)
    content_type = models.CharField(max_length=100)
    size = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
    # Home Phase 07: Art des Dokuments und optionale Zuordnung zu einer Garantie oder einem Wartungsnachweis
    doc_type = models.CharField(max_length=10, choices=DocType.choices, default=DocType.OTHER)
    coverage = models.ForeignKey('AssetCoverage', on_delete=models.SET_NULL, null=True, blank=True, related_name='documents')
    maintenance_record = models.ForeignKey(
        'MaintenanceRecord', on_delete=models.SET_NULL, null=True, blank=True, related_name='documents'
    )

    class Meta:
        ordering = ['id']


# ---------------------------------------------------------------------------
# Home Phase 07 – Garantie, Gewährleistung, Wartung (docs/home/HOME_WARRANTY_MANAGEMENT.md,
# HOME_MAINTENANCE_MANAGEMENT.md)
# ---------------------------------------------------------------------------


class AssetCoverage(models.Model):
    """Eine Frist zu einem Gegenstand: freiwillige Herstellergarantie, gesetzliche Gewährleistung (wie die Person sie
    einträgt – Lumiknot rechnet keine Fristen nach Land oder Kaufart aus) oder eine eigene Frist."""

    class Kind(models.TextChoices):
        GUARANTEE = 'garantie', 'Herstellergarantie'
        STATUTORY = 'gewaehrleistung', 'Gesetzliche Gewährleistung'
        CUSTOM = 'eigene', 'Eigene Frist'

    entry = models.ForeignKey(FolderEntry, on_delete=models.CASCADE, related_name='coverages')
    kind = models.CharField(max_length=16, choices=Kind.choices)
    title = models.CharField(max_length=80, blank=True, default='')
    provider = models.CharField(max_length=120, blank=True, default='')
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField()
    terms = models.TextField(max_length=2000, blank=True, default='')
    # Aus dem früheren Feld warranty_end_date übernommen (Migration 0019 / alte API) – wird von dort weiter gepflegt
    legacy = models.BooleanField(default=False)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['end_date', 'id']
        constraints = [
            models.CheckConstraint(
                condition=models.Q(start_date__isnull=True) | models.Q(end_date__gte=models.F('start_date')),
                name='haushalt_coverage_end_after_start',
            ),
            models.UniqueConstraint(fields=['entry'], condition=models.Q(legacy=True), name='haushalt_coverage_one_legacy'),
        ]


class MaintenancePlan(models.Model):
    """Eine Wartung eines Gegenstands (Filter wechseln, Entkalken, Heizungswartung). Einmalig oder wiederkehrend nach
    den Regeln aus Home Phase 04 (haushalt/recurrence.py): „Nach Kalender“ (feste Termine ab `start_date`) oder „Nach
    Erledigung“ (Erledigungstag + Intervall)."""

    class Mode(models.TextChoices):
        ONCE = 'einmalig', 'Einmalig'
        CALENDAR = 'kalender', 'Nach Kalender'
        COMPLETION = 'erledigung', 'Nach Erledigung'

    entry = models.ForeignKey(FolderEntry, on_delete=models.CASCADE, related_name='maintenance_plans')
    title = models.CharField(max_length=80)
    mode = models.CharField(max_length=10, choices=Mode.choices, default=Mode.COMPLETION)
    interval_days = models.PositiveSmallIntegerField(null=True, blank=True)
    interval_months = models.PositiveSmallIntegerField(null=True, blank=True)
    start_date = models.DateField(null=True, blank=True)
    next_due = models.DateField(null=True, blank=True)
    last_done = models.DateField(null=True, blank=True)
    # Push-Erinnerung so viele Tage vor der Fälligkeit (Thema „Haushalt“); None = keine
    reminder_days = models.PositiveSmallIntegerField(null=True, blank=True)
    notes = models.TextField(max_length=1000, blank=True, default='')
    archived_at = models.DateTimeField(null=True, blank=True)
    version = models.PositiveIntegerField(default=1)
    legacy = models.BooleanField(default=False)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['next_due', 'id']
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(mode='einmalig', interval_days__isnull=True, interval_months__isnull=True)
                    | (~models.Q(mode='einmalig') & (
                        models.Q(interval_days__isnull=False, interval_months__isnull=True)
                        | models.Q(interval_days__isnull=True, interval_months__isnull=False)
                    ))
                ),
                name='haushalt_maintenance_interval_matches_mode',
            ),
            models.UniqueConstraint(fields=['entry'], condition=models.Q(legacy=True), name='haushalt_maintenance_one_legacy'),
        ]
        indexes = [models.Index(fields=['next_due'], name='haushalt_maintenance_due_idx')]


class MaintenanceRecord(models.Model):
    """Eine erledigte Wartung (Historie). Hält den Stand des Plans davor fest, damit „Rückgängig“ ihn genau
    wiederherstellt. Kosten sind privat wie Beträge im Haushaltsordner (nur wer sie erfasst hat)."""

    uid = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='+')
    entry = models.ForeignKey(FolderEntry, on_delete=models.CASCADE, related_name='maintenance_records')
    plan = models.ForeignKey(MaintenancePlan, on_delete=models.SET_NULL, null=True, blank=True, related_name='records')
    plan_title = models.CharField(max_length=80)
    done_on = models.DateField()
    due_date = models.DateField(null=True, blank=True)
    cost = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    currency = models.CharField(max_length=3, blank=True, default='')
    performed_by = models.CharField(max_length=120, blank=True, default='')
    note = models.TextField(max_length=1000, blank=True, default='')
    request_id = models.UUIDField(null=True, blank=True)
    previous_next_due = models.DateField(null=True, blank=True)
    previous_last_done = models.DateField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_by_name = models.CharField(max_length=150, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-done_on', '-id']
        constraints = [
            models.UniqueConstraint(
                fields=['household', 'request_id'], condition=models.Q(request_id__isnull=False),
                name='haushalt_maintenance_record_request_unique',
            ),
            models.CheckConstraint(
                condition=models.Q(cost__isnull=True) | models.Q(cost__gte=0), name='haushalt_maintenance_cost_not_negative'
            ),
        ]
        indexes = [models.Index(fields=['entry', '-done_on'], name='haushalt_maint_record_idx')]


# ---------------------------------------------------------------------------
# Haushalt V2 – Stammdaten (docs/home/HOME_DATA_MODEL.md)
# ---------------------------------------------------------------------------


class _MasterData(models.Model):
    """Gemeinsame Felder aller Stammdaten: gehören dem Haushalt (nicht einer Person), lassen sich archivieren statt
    löschen, haben Zeitstempel. Archivierte Einträge bleiben an bestehenden Verweisen sichtbar, werden aber nicht mehr
    neu zugeordnet (haushalt/stammdaten.py)."""

    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='+')
    name = models.CharField(max_length=60)
    sort_order = models.PositiveSmallIntegerField(default=0)
    archived_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True

    @property
    def is_archived(self) -> bool:
        return self.archived_at is not None

    def __str__(self) -> str:
        return self.name


class HouseholdRoom(_MasterData):
    """Ein Raum des Haushalts (Küche, Bad, Hobbykeller …). Vorbelegt mit den früheren festen Räumen
    (`legacy_key` = alter Schlüssel aus `Room`), danach frei umbenenn-, erweiter- und archivierbar."""

    class Icon(models.TextChoices):
        KITCHEN = 'utensils', 'Küche'
        BATH = 'bath', 'Bad'
        SOFA = 'sofa', 'Wohnen'
        BED = 'bed', 'Schlafen'
        BLOCKS = 'blocks', 'Kinder'
        WASHER = 'washer', 'Wäsche'
        DOOR = 'door', 'Flur'
        DESK = 'desk', 'Arbeiten'
        TREE = 'tree', 'Draußen'
        HOUSE = 'household', 'Allgemein'

    icon = models.CharField(max_length=12, choices=Icon.choices, default=Icon.HOUSE)
    legacy_key = models.CharField(max_length=20, blank=True, default='')

    class Meta:
        ordering = ['sort_order', 'id']
        constraints = [
            models.UniqueConstraint(Lower('name'), 'household', name='haushalt_room_unique_name'),
            models.UniqueConstraint(
                fields=['household', 'legacy_key'], condition=~models.Q(legacy_key=''), name='haushalt_room_unique_legacy'
            ),
        ]
        indexes = [models.Index(fields=['household', 'archived_at'], name='haushalt_room_active_idx')]


class StorageLocation(_MasterData):
    """Ein Lagerort (Vorratsschrank, Kühlschrank, Kellerregal …), optional in einem Raum. Vorbereitet für Vorräte
    und Inventar (spätere Phase)."""

    room = models.ForeignKey(HouseholdRoom, on_delete=models.RESTRICT, null=True, blank=True, related_name='storage_locations')

    class Meta:
        ordering = ['sort_order', 'id']
        constraints = [models.UniqueConstraint(Lower('name'), 'household', name='haushalt_storage_unique_name')]
        indexes = [models.Index(fields=['household', 'archived_at'], name='haushalt_storage_active_idx')]


class HomeCategory(_MasterData):
    """Kategorie für einen Zweck (`scope`): Verträge und Geräte heute, Vorräte und Inventar vorbereitet. Die
    Ladenbereiche des Einkaufs (`Section`) und die Finanzkategorien sind bewusst getrennt."""

    class Scope(models.TextChoices):
        CONTRACT = 'vertrag', 'Verträge'
        DEVICE = 'geraet', 'Geräte'
        SUPPLY = 'vorrat', 'Vorräte'
        INVENTORY = 'inventar', 'Inventar'
        TASK = 'aufgabe', 'Aufgaben'  # Home Phase 04

    scope = models.CharField(max_length=10, choices=Scope.choices)

    class Meta:
        ordering = ['scope', 'sort_order', 'id']
        constraints = [
            models.UniqueConstraint(Lower('name'), 'household', 'scope', name='haushalt_category_unique_name')
        ]
        indexes = [models.Index(fields=['household', 'scope', 'archived_at'], name='haushalt_category_active_idx')]


class HomeUnit(_MasterData):
    """Eigene Mengeneinheit („Packung à 500 g“, „Kiste à 6“). Jede Einheit gehört zu einer Größe (`dimension`) und
    entspricht `factor` Basiseinheiten (Stück, g, ml). Größe und Faktor sind nach dem Anlegen fest, damit gespeicherte
    Mengen ihre Bedeutung behalten; die Standardeinheiten stehen im Code (haushalt/units.py)."""

    class Dimension(models.TextChoices):
        COUNT = 'COUNT', 'Anzahl'
        MASS = 'MASS', 'Gewicht'
        VOLUME = 'VOLUME', 'Volumen'

    symbol = models.CharField(max_length=12)
    dimension = models.CharField(max_length=6, choices=Dimension.choices)
    factor = models.DecimalField(max_digits=12, decimal_places=3)

    class Meta:
        ordering = ['sort_order', 'id']
        constraints = [
            models.UniqueConstraint(Lower('name'), 'household', name='haushalt_unit_unique_name'),
            models.UniqueConstraint(Lower('symbol'), 'household', name='haushalt_unit_unique_symbol'),
            models.CheckConstraint(condition=models.Q(factor__gt=0), name='haushalt_unit_factor_positive'),
        ]


class HouseholdSettings(models.Model):
    """Einstellungen des Bereichs Haushalt je Haushalt (eine Zeile, beim ersten Zugriff angelegt)."""

    household = models.OneToOneField(Household, on_delete=models.CASCADE, related_name='haushalt_settings')
    # Vorlauf der Kündigungserinnerung für NEUE Verträge (0/7/14/30 Tage; bestehende behalten ihren Wert).
    default_reminder_lead_days = models.PositiveSmallIntegerField(default=14)
    # Standard-Einkaufsliste; leer, archiviert oder gelöscht → die älteste aktive Liste (services.active_shopping_list).
    default_shopping_list = models.ForeignKey(
        ShoppingList, on_delete=models.SET_NULL, null=True, blank=True, related_name='haushalt_default_for'
    )
    # Die früheren festen Räume wurden einmal angelegt; danach entscheidet der Haushalt (auch über Löschen).
    rooms_seeded = models.BooleanField(default=False)
    # Home Phase 04: Standard-Kategorien für Aufgaben einmal angelegt (stammdaten.ensure_task_categories)
    task_categories_seeded = models.BooleanField(default=False)
    # Home Phase 06: Start-Lagerorte und Vorratskategorien einmal angelegt (stammdaten.ensure_pantry_defaults)
    pantry_seeded = models.BooleanField(default=False)
    # Home Phase 06: „bald ablaufend“ = Haltbarkeit endet in höchstens so vielen Tagen (docs/home/HOME_EXPIRATION_RULES.md)
    expiry_warning_days = models.PositiveSmallIntegerField(default=3)
    # Home Phase 08: „Niedriger Vorrat automatisch auf die Einkaufsliste“ – leer = aus (Standard). Archivierte oder
    # gelöschte Liste schaltet die Automatik ab (haushalt/pantry_shopping.py).
    pantry_auto_list = models.ForeignKey(
        ShoppingList, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    updated_at = models.DateTimeField(auto_now=True)


# ---------------------------------------------------------------------------
# Home Phase 06 – Vorräte (docs/home/HOME_PANTRY_MANAGEMENT.md, HOME_STOCK_MOVEMENT_RULES.md)
# ---------------------------------------------------------------------------


class PantryProduct(models.Model):
    """Produkt-Stammdaten („Milch“): was es ist, nicht wie viel da ist. Der Bestand steckt in den Chargen
    (`PantryBatch`) und wird immer aus ihnen berechnet. `unit` ist die Standardeinheit (Schlüssel wie beim Einkauf:
    stueck|g|kg|ml|l|u<id>); Chargen dürfen jede Einheit derselben Größe nutzen. `version` steigt bei jeder Änderung
    der Stammdaten – wer mit einem älteren Stand speichert, bekommt 409 statt still überschrieben zu werden."""

    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='pantry_products')
    name = models.CharField(max_length=80)
    category = models.ForeignKey(
        HomeCategory, on_delete=models.RESTRICT, null=True, blank=True, related_name='pantry_products'
    )
    unit = models.CharField(max_length=12, default='stueck')
    description = models.CharField(max_length=500, blank=True, default='')
    # Mindestbestand in der Standardeinheit; leer = keine Grenze
    min_stock = models.DecimalField(max_digits=12, decimal_places=3, null=True, blank=True)
    preferred_location = models.ForeignKey(
        StorageLocation, on_delete=models.RESTRICT, null=True, blank=True, related_name='preferred_for_products'
    )
    archived_at = models.DateTimeField(null=True, blank=True)
    version = models.PositiveIntegerField(default=1)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name', 'id']
        constraints = [
            models.UniqueConstraint(Lower('name'), 'household', name='haushalt_pantry_product_unique_name'),
            models.CheckConstraint(
                condition=models.Q(min_stock__isnull=True) | models.Q(min_stock__gte=0),
                name='haushalt_pantry_min_stock_not_negative',
            ),
        ]
        indexes = [models.Index(fields=['household', 'archived_at'], name='haushalt_pantry_active_idx')]

    @property
    def is_archived(self) -> bool:
        return self.archived_at is not None

    def __str__(self) -> str:
        return self.name


class PantryBatch(models.Model):
    """Eine Bestandsposition (Charge): eine Menge eines Produkts an einem Lagerort mit einer Haltbarkeit („Milch,
    1 l, Kühlschrank, MHD 10.12.“). Die Menge steht in Basiseinheiten (Stück, g, ml) mit sechs Nachkommastellen,
    damit Umrechnungen nie runden müssen, und ist immer die Summe der Bewegungen dieser Charge. Aufgebrauchte
    Chargen bleiben für die Historie (`emptied_at`) und werden in der Übersicht ausgeblendet."""

    class Expiry(models.TextChoices):
        BEST_BEFORE = 'mhd', 'Mindesthaltbarkeitsdatum'
        USE_BY = 'verbrauch', 'Verbrauchsdatum'
        NONE = 'keine', 'Unbekannt oder nicht relevant'

    product = models.ForeignKey(PantryProduct, on_delete=models.PROTECT, related_name='batches')
    location = models.ForeignKey(
        StorageLocation, on_delete=models.RESTRICT, null=True, blank=True, related_name='pantry_batches'
    )
    quantity = models.DecimalField(max_digits=18, decimal_places=6)
    # Einheit, in der die Charge erfasst wurde (Anzeige „2 l“ statt „2000 ml“)
    unit = models.CharField(max_length=12)
    expiry_kind = models.CharField(max_length=10, choices=Expiry.choices, default=Expiry.NONE)
    expiry_date = models.DateField(null=True, blank=True)
    note = models.CharField(max_length=200, blank=True, default='')
    emptied_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = [models.F('expiry_date').asc(nulls_last=True), 'created_at', 'id']
        constraints = [
            models.CheckConstraint(condition=models.Q(quantity__gte=0), name='haushalt_pantry_batch_not_negative'),
            models.CheckConstraint(
                condition=models.Q(expiry_kind='keine', expiry_date__isnull=True)
                | (~models.Q(expiry_kind='keine') & models.Q(expiry_date__isnull=False)),
                name='haushalt_pantry_batch_expiry_consistent',
            ),
        ]
        indexes = [models.Index(fields=['product', 'emptied_at'], name='haushalt_pantry_batch_open_idx')]

    def __str__(self) -> str:
        return f'{self.product} ({self.quantity})'


class StockOperation(models.Model):
    """Ein Vorgang, wie ihn eine Person ausgelöst hat (eine Anfrage): Zugang, Verbrauch, Entsorgung, Korrektur,
    Umlagerung oder das Zurücknehmen eines Vorgangs. Er fasst die Bewegungen zusammen (ein Verbrauch kann mehrere
    Chargen treffen, eine Umlagerung bucht aus und ein). `request_id` vom Gerät macht ihn wiederholungsfest;
    `origin_type`/`origin_ref` halten den Ursprung fest (z. B. später ein gekaufter Artikel aus dem Einkauf)."""

    class Kind(models.TextChoices):
        ADD = 'zugang', 'Zugang'
        CONSUME = 'verbrauch', 'Verbrauch'
        DISCARD = 'entsorgung', 'Entsorgung'
        CORRECT = 'korrektur', 'Bestandskorrektur'
        MOVE = 'umlagerung', 'Umlagerung'
        REVERSAL = 'storno', 'Zurückgenommen'

    class Origin(models.TextChoices):
        MANUAL = 'manuell', 'Von Hand'
        SHOPPING = 'einkauf', 'Einkauf'

    uid = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='stock_operations')
    product = models.ForeignKey(PantryProduct, on_delete=models.PROTECT, related_name='operations')
    kind = models.CharField(max_length=12, choices=Kind.choices)
    request_id = models.UUIDField(null=True, blank=True)
    origin_type = models.CharField(max_length=10, choices=Origin.choices, default=Origin.MANUAL)
    origin_ref = models.CharField(max_length=64, blank=True, default='')
    # Bei Verbrauch/Entsorgung: Charge von Hand gewählt statt Vorschlag (früheste Haltbarkeit zuerst)
    manual_choice = models.BooleanField(default=False)
    note = models.CharField(max_length=200, blank=True, default='')
    reverses = models.OneToOneField(
        'self', on_delete=models.PROTECT, null=True, blank=True, related_name='reversed_by'
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    created_by_name = models.CharField(max_length=150, blank=True, default='')
    occurred_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ['-occurred_at', '-id']
        constraints = [
            models.UniqueConstraint(
                fields=['household', 'request_id'],
                condition=models.Q(request_id__isnull=False),
                name='haushalt_stock_op_unique_request',
            ),
            models.UniqueConstraint(
                fields=['household', 'origin_type', 'origin_ref'],
                condition=~models.Q(origin_ref=''),
                name='haushalt_stock_op_unique_origin',
            ),
        ]
        indexes = [
            models.Index(fields=['household', '-occurred_at'], name='haushalt_stock_op_recent_idx'),
            models.Index(fields=['product', '-occurred_at'], name='haushalt_stock_op_product_idx'),
        ]


class StockMovement(models.Model):
    """Eine Bestandsänderung genau einer Charge, mit Vorzeichen in Basiseinheiten (+ Zugang, − Verbrauch). Wird nie
    geändert oder gelöscht: Fehler korrigiert man mit einem neuen Vorgang. Lagerort und eingegebene Menge sind als
    Momentaufnahme gespeichert, damit der Verlauf auch nach Umbenennen oder Umlagern stimmt."""

    operation = models.ForeignKey(StockOperation, on_delete=models.CASCADE, related_name='movements')
    batch = models.ForeignKey(PantryBatch, on_delete=models.PROTECT, related_name='movements')
    delta = models.DecimalField(max_digits=18, decimal_places=6)
    # Menge so, wie sie eingegeben wurde (Betrag ohne Vorzeichen) und in welcher Einheit
    amount = models.DecimalField(max_digits=18, decimal_places=6)
    unit = models.CharField(max_length=12)
    location_name = models.CharField(max_length=60, blank=True, default='')
    quantity_after = models.DecimalField(max_digits=18, decimal_places=6)

    class Meta:
        ordering = ['id']
