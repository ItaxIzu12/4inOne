from django.conf import settings
from django.db import models
from django.db.models import Q


class ObjectType(models.TextChoices):
    """Verbindbare Objekte. Der Schlüssel ist bewusst fachlich, nicht der
    Modellname: TASK ist die persönliche Aufgabe aus Organisation,
    CALENDAR_EVENT der persönliche Termin, HOUSEHOLD_TASK die Aufgabe eines
    Haushalts. Welches Modell dahinter steckt, steht nur in registry.py."""

    TASK = 'TASK', 'Aufgabe'
    CALENDAR_EVENT = 'CALENDAR_EVENT', 'Termin'
    SAVINGS_GOAL = 'SAVINGS_GOAL', 'Sparziel'
    HOUSEHOLD_TASK = 'HOUSEHOLD_TASK', 'Haushaltsaufgabe'
    TRIP = 'TRIP', 'Reise'
    DEVICE = 'DEVICE', 'Gerät'
    CONTRACT = 'CONTRACT', 'Vertrag'
    # Finance V1 (29.11.2026): eine private Transaktion (Reisekosten, Erstattung, Anschaffung) und eine wiederkehrende
    # Zahlung (Quelle für Zahlungstermine im Kalender). Stabile Kennung = Primärschlüssel des eigenen Datensatzes.
    TRANSACTION = 'TRANSACTION', 'Transaktion'
    PAYMENT_RULE = 'PAYMENT_RULE', 'Wiederkehrende Zahlung'
    # Vorgesehen, noch in keinem erlaubten Paar.
    BUDGET = 'BUDGET', 'Budget'
    # Planner Phase 02 (08.12.2026): Projekt oder Ziel aus Organisation (organisation.PersonalProject).
    PROJECT = 'PROJECT', 'Projekt'
    # Planner Phase 07 (10.12.2026): private Notiz aus Organisation (organisation.PersonalNote).
    NOTE = 'NOTE', 'Notiz'


class RelationType(models.TextChoices):
    RELATED_TO = 'RELATED_TO', 'Gehört zusammen'
    TASK_FOR = 'TASK_FOR', 'Aufgabe für'
    SCHEDULED_AS = 'SCHEDULED_AS', 'Eingeplant als'
    FUNDED_BY = 'FUNDED_BY', 'Finanziert durch'
    AFFECTS = 'AFFECTS', 'Betrifft'


class Origin(models.TextChoices):
    MANUAL = 'MANUAL', 'Manuell'
    SUGGESTED = 'SUGGESTED', 'Vorgeschlagen'
    AUTOMATED = 'AUTOMATED', 'Automatisch'


class Connection(models.Model):
    """„Diese zwei Dinge gehören zusammen.“ Mehr nicht.

    Keine Fremdschlüssel in die Domains: Finanzen, Haushalt und Organisation
    bleiben unabhängig. Dafür gibt es keine referentielle Integrität — das
    Aufräumen gelöschter Objekte übernimmt signals.py.

    Eine Verbindung gewährt NIE Zugriff. Wer sie sehen will, muss beide
    Seiten sehen dürfen (services.py).

    Die Richtung ist pro Typpaar festgelegt (registry.ALLOWED_PAIRS), so dass
    A→B und B→A nie beide existieren können; die Oberfläche zeigt die
    Verbindung trotzdem auf beiden Seiten."""

    source_type = models.CharField(max_length=20, choices=ObjectType.choices)
    source_id = models.PositiveBigIntegerField()
    target_type = models.CharField(max_length=20, choices=ObjectType.choices)
    target_id = models.PositiveBigIntegerField()
    relation_type = models.CharField(max_length=20, choices=RelationType.choices, default=RelationType.RELATED_TO)
    origin = models.CharField(max_length=10, choices=Origin.choices, default=Origin.MANUAL)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['source_type', 'source_id']),
            models.Index(fields=['target_type', 'target_id']),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['source_type', 'source_id', 'target_type', 'target_id'], name='unique_connection_pair'
            ),
            models.CheckConstraint(
                condition=~(Q(source_type=models.F('target_type')) & Q(source_id=models.F('target_id'))),
                name='connection_not_self',
            ),
            models.CheckConstraint(condition=Q(source_type__in=ObjectType.values), name='connection_source_type_valid'),
            models.CheckConstraint(condition=Q(target_type__in=ObjectType.values), name='connection_target_type_valid'),
            models.CheckConstraint(condition=Q(relation_type__in=RelationType.values), name='connection_relation_valid'),
            models.CheckConstraint(condition=Q(origin__in=Origin.values), name='connection_origin_valid'),
        ]

    def __str__(self) -> str:
        return f'{self.source_type}#{self.source_id} → {self.target_type}#{self.target_id} ({self.relation_type})'


class SuggestionDismissal(models.Model):
    """„Diesen Vorschlag will ich nicht.“ Vorschläge selbst werden nie
    gespeichert — sie werden bei jedem Aufruf aus den echten Daten berechnet
    (connections/suggestions.py). Gespeichert wird nur, was die Person
    abgelehnt hat, damit derselbe Vorschlag nicht wiederkommt."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    key = models.CharField(max_length=80)
    dismissed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'key'], name='unique_suggestion_dismissal')]

    def __str__(self) -> str:
        return f'{self.user_id}: {self.key}'


# --------------------------------------------------------------------------- Connection Engine V2 (01.11.2026)


class AutoKind(models.TextChoices):
    """Abgeleitete Verbindungen (docs/CONNECTION_ENGINE_V2_AUDIT.md). Jede hat genau EINE Quelle; was in Finanzen
    oder Organisation erscheint, wird bei jedem Lesen aus der Quelle berechnet — es entsteht keine Kopie."""

    CONTRACT_FINANCE = 'CONTRACT_FINANCE', 'Vertrag in Finanzen planen'            # CON-01
    CONTRACT_REMINDER = 'CONTRACT_REMINDER', 'Kündigungserinnerung'                # CON-02
    HOUSEHOLD_TASKS = 'HOUSEHOLD_TASKS', 'Haushaltsaufgaben in Organisation'       # CON-03
    DEVICE_MAINTENANCE = 'DEVICE_MAINTENANCE', 'Wartungserinnerung'                # CON-04
    TRIP_CALENDAR = 'TRIP_CALENDAR', 'Reisezeitraum im Kalender'                   # CON-07
    TRIP_ITINERARY = 'TRIP_ITINERARY', 'Tagesablauf im Kalender'                   # Programmpunkte mit Uhrzeit
    TRIP_FINANCE = 'TRIP_FINANCE', 'Reisebudget in Finanzen planen'                # R3 (22.11.2026)
    SAVINGS_REMINDER = 'SAVINGS_REMINDER', 'Sparziel-Erinnerung'                   # CON-10
    PAYMENT_CALENDAR = 'PAYMENT_CALENDAR', 'Zahlungstermine im Kalender'           # Finance V1 (29.11.2026)
    TRIP_ABSENCE = 'TRIP_ABSENCE', 'Abwesenheit im Haushalt'                       # Reisen V2 Stufe 6 (02.12.2026)


class AutoStatus(models.TextChoices):
    ACTIVE = 'ACTIVE', 'Aktiv'
    PAUSED = 'PAUSED', 'Pausiert'


class AutoLink(models.Model):
    """„Zeige diese Quelle auch dort.“ Gehört genau einer Person (owner): die abgeleiteten Einträge erscheinen nur in
    IHREN privaten Bereichen. Gibt nie Zugang — beim Lesen wird die Quelle jedes Mal gegen ihre eigene Regel
    geprüft (auto_links.py). Pausiert = nichts erscheint, die Einstellung bleibt."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='auto_links')
    kind = models.CharField(max_length=20, choices=AutoKind.choices)
    source_id = models.PositiveBigIntegerField()
    status = models.CharField(max_length=6, choices=AutoStatus.choices, default=AutoStatus.ACTIVE)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['id']
        indexes = [models.Index(fields=['owner', 'kind', 'status'])]
        constraints = [
            # Idempotenz und Gleichzeitigkeit: je Person, Art und Quelle höchstens eine Zeile
            models.UniqueConstraint(fields=['owner', 'kind', 'source_id'], name='unique_auto_link'),
            models.CheckConstraint(condition=Q(kind__in=AutoKind.values), name='auto_link_kind_valid'),
            models.CheckConstraint(condition=Q(status__in=AutoStatus.values), name='auto_link_status_valid'),
        ]


class AutoAction(models.TextChoices):
    CREATE = 'CREATE', 'Angelegt'
    PAUSE = 'PAUSE', 'Pausiert'
    RESUME = 'RESUME', 'Fortgesetzt'
    UNLINK = 'UNLINK', 'Aufgehoben'
    SOURCE_GONE = 'SOURCE_GONE', 'Quelle gelöscht'


class AutoLinkEvent(models.Model):
    """Protokoll (AUDIT): wer hat wann was an einer abgeleiteten Verbindung getan. Bewusst OHNE Inhalte — keine
    Titel, Beträge oder Daten, nur Art, Quelle (ID) und Aktion. Bleibt nach dem Aufheben erhalten."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    kind = models.CharField(max_length=20, choices=AutoKind.choices)
    source_id = models.PositiveBigIntegerField()
    action = models.CharField(max_length=12, choices=AutoAction.choices)
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-at', '-id']
        indexes = [models.Index(fields=['owner', 'at'])]


class HiddenDerivedItem(models.Model):
    """Planner Phase 09 (Cross-Domain, 17.12.2026): „Diesen abgeleiteten Eintrag in MEINEM Kalender nicht zeigen.“
    Blendet nur die Anzeige aus – die Quelle (Zahlung, Vertrag, Buchung …) bleibt unverändert, die Verbindung aktiv.
    `key` ist der stabile Schlüssel des Eintrags (z. B. `booking-in:42`, `payment:7:2026-12-01`); `source_type` und
    `source_id` stammen aus dem berechneten Eintrag (nie aus der Anfrage) und dienen nur dem Aufräumen. Keine Inhalte."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    key = models.CharField(max_length=80)
    source_type = models.CharField(max_length=20)
    source_id = models.PositiveBigIntegerField()
    hidden_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-hidden_at', '-id']
        indexes = [models.Index(fields=['owner', 'source_type', 'source_id'])]
        constraints = [models.UniqueConstraint(fields=['owner', 'key'], name='unique_hidden_derived_item')]


# --------------------------------------------------------------------------- Reisen V2 E11 (03.12.2026, D36)


class TripExpenseBooking(models.Model):
    """„Diese Reiseausgabe steht in meinen Finanzen als diese Buchung.“ Je Person und Ausgabe höchstens eine, je
    Buchung höchstens eine Ausgabe – so kann nichts doppelt gebucht oder doppelt zugeordnet werden. Wie Connection
    ohne Fremdschlüssel in die Domains (Aufräumen in signals.py); gibt nie Zugriff. `created_transaction`: die Buchung
    ist hier entstanden (beim Rückgängigmachen wird sie weich gelöscht) statt nur mit einer vorhandenen verknüpft."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    trip_id = models.PositiveBigIntegerField()
    expense_id = models.PositiveBigIntegerField()
    transaction_id = models.PositiveBigIntegerField()
    created_transaction = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['id']
        indexes = [models.Index(fields=['owner', 'trip_id'])]
        constraints = [
            models.UniqueConstraint(fields=['owner', 'expense_id'], name='unique_trip_expense_booking'),
            models.UniqueConstraint(fields=['owner', 'transaction_id'], name='unique_trip_expense_transaction'),
        ]

    def __str__(self) -> str:
        return f'{self.owner_id}: Ausgabe {self.expense_id} → Buchung {self.transaction_id}'


# --------------------------------------------------------------------------- Home Phase 08 (13.12.2026)
# docs/home/HOME_CONNECTION_ENGINE.md: Lumiknot Home in der Connection Engine. Wie TripExpenseBooking ohne
# Fremdschlüssel in die Domains; Aufräumen in signals.py. Gibt nie Zugriff.


class HomeLinkKind(models.TextChoices):
    SHOPPING_FINANCE = 'SHOPPING_FINANCE', 'Einkauf → Finanzen'
    ASSET_FINANCE = 'ASSET_FINANCE', 'Anschaffung → Finanzen'
    MAINTENANCE_PLANNER = 'MAINTENANCE_PLANNER', 'Wartung → Planner'
    TRIP_HOME = 'TRIP_HOME', 'Reise → Haushaltsvorbereitung'
    TRIP_SHOPPING = 'TRIP_SHOPPING', 'Packliste → Einkaufsliste'


class HomeLinkAction(models.TextChoices):
    CREATE = 'CREATE', 'Neu angelegt'
    LINK = 'LINK', 'Mit Vorhandenem verknüpft'
    UPDATE = 'UPDATE', 'Nachgezogen'
    DIVERGED = 'DIVERGED', 'Von Hand geändert – nicht nachgezogen'
    DONE = 'DONE', 'Erledigt'
    SOURCE_ARCHIVED = 'SOURCE_ARCHIVED', 'Quelle archiviert'
    SOURCE_RESTORED = 'SOURCE_RESTORED', 'Quelle wiederhergestellt'
    SOURCE_GONE = 'SOURCE_GONE', 'Quelle gelöscht'
    TARGET_GONE = 'TARGET_GONE', 'Ziel gelöscht'
    UNLINK = 'UNLINK', 'Getrennt'
    FAILED = 'FAILED', 'Fehlgeschlagen'


class HomeLinkEvent(models.Model):
    """Änderungshistorie der Home-Verbindungen. Wie AutoLinkEvent bewusst OHNE Inhalte (keine Titel, Beträge oder
    Daten): Art, Quelle, Ziel, Aktion, Person, Zeit. Bleibt nach dem Trennen erhalten."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, null=True, blank=True, related_name='+')
    kind = models.CharField(max_length=20, choices=HomeLinkKind.choices)
    source_id = models.PositiveBigIntegerField()
    target_id = models.PositiveBigIntegerField(null=True, blank=True)
    action = models.CharField(max_length=16, choices=HomeLinkAction.choices)
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-at', '-id']
        indexes = [models.Index(fields=['kind', 'source_id', 'at'])]
        constraints = [
            models.CheckConstraint(condition=Q(kind__in=HomeLinkKind.values), name='home_link_event_kind_valid'),
            models.CheckConstraint(condition=Q(action__in=HomeLinkAction.values), name='home_link_event_action_valid'),
        ]


class AssetPurchaseBooking(models.Model):
    """„Die Anschaffung dieses Gegenstands steht in meinen Finanzen als diese Buchung.“ Je Person und Gegenstand
    höchstens eine. Eine Buchung darf mehrere Gegenstände abdecken (ein Einkauf mit Fernseher und Kabel) – gebucht
    wird sie trotzdem nur einmal. `created_transaction`: hier entstanden (beim Trennen weich gelöscht) statt nur
    verknüpft."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    entry_id = models.PositiveBigIntegerField()
    transaction_id = models.PositiveBigIntegerField()
    created_transaction = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['id']
        indexes = [models.Index(fields=['owner', 'transaction_id'])]
        constraints = [models.UniqueConstraint(fields=['owner', 'entry_id'], name='unique_asset_purchase_booking')]


class MaintenanceEventStatus(models.TextChoices):
    ACTIVE = 'ACTIVE', 'Wird nachgezogen'
    DIVERGED = 'DIVERGED', 'Im Kalender von Hand geändert'
    DONE = 'DONE', 'Wartung erledigt, kein weiterer Termin'
    SOURCE_ARCHIVED = 'SOURCE_ARCHIVED', 'Wartung oder Gegenstand archiviert'
    EVENT_DELETED = 'EVENT_DELETED', 'Termin im Kalender gelöscht'
    FAILED = 'FAILED', 'Nachziehen fehlgeschlagen'


class MaintenanceEventLink(models.Model):
    """„Diese Wartung steht in meinem Kalender als dieser Termin.“ Ein echter Termin im Planner der Person
    (Nutzerentscheidung 13.12.2026). `synced_due` ist das Datum, das Lumiknot zuletzt eingetragen hat: steht der Termin
    noch dort, wird er beim Verschieben/Erledigen der Wartung nachgezogen; hat die Person ihn verschoben, bleibt er
    (DIVERGED) und die Oberfläche bietet „Angleichen“ an. Je Person und Wartungsplan höchstens einer."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    plan_id = models.PositiveBigIntegerField()
    entry_id = models.PositiveBigIntegerField()
    event_id = models.PositiveBigIntegerField(null=True, blank=True)
    synced_due = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=16, choices=MaintenanceEventStatus.choices, default=MaintenanceEventStatus.ACTIVE)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['id']
        indexes = [models.Index(fields=['plan_id']), models.Index(fields=['event_id'])]
        constraints = [
            models.UniqueConstraint(fields=['owner', 'plan_id'], name='unique_maintenance_event_link'),
            models.CheckConstraint(condition=Q(status__in=MaintenanceEventStatus.values), name='maintenance_event_status_valid'),
        ]


class TripHomeTask(models.Model):
    """„Für diese Reise steht im Haushalt diese Vorbereitungsaufgabe.“ Je Reise, Haushalt und Vorlage höchstens eine –
    so entstehen bei Änderungen derselben Reise nie doppelte Aufgaben. `planned_due` ist das zuletzt eingetragene
    Fälligkeitsdatum: verschiebt sich die Reise und steht die offene Aufgabe noch dort, wird sie nachgezogen."""

    trip_id = models.PositiveBigIntegerField()
    household_id = models.PositiveBigIntegerField()
    template = models.CharField(max_length=20)
    task_id = models.PositiveBigIntegerField()
    planned_due = models.DateField(null=True, blank=True)
    # Reisebeginn, zu dem `planned_due` gehört – verschiebt sich die Reise, wandert die Aufgabe um dieselbe Spanne.
    trip_start = models.DateField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['id']
        indexes = [models.Index(fields=['task_id'])]
        constraints = [
            models.UniqueConstraint(fields=['trip_id', 'household_id', 'template'], name='unique_trip_home_task'),
        ]


class TripCheckinTask(models.Model):
    """„Für diesen Flug steht der Online-Check-in als Reiseaufgabe.“ (Travel TC3, 18.12.2026) Je Buchung höchstens eine
    – so schlägt die Engine dieselbe Aufgabe nie zweimal vor, auch wenn die Aufgabe später umbenannt, erledigt oder
    gelöscht wird (gelöscht heißt: die Person will sie nicht). Nur Kennungen, keine Inhalte."""

    trip_id = models.PositiveBigIntegerField()
    booking_id = models.PositiveBigIntegerField()
    task_id = models.PositiveBigIntegerField()
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['id']
        indexes = [models.Index(fields=['trip_id'])]
        constraints = [models.UniqueConstraint(fields=['booking_id'], name='unique_trip_checkin_task')]



class TripShoppingItem(models.Model):
    """„Dieser Packlisten-Punkt steht im Haushalt auf der Einkaufsliste.“ (Travel TC5, 20.12.2026) Je Punkt höchstens
    einer – so entsteht derselbe Eintrag nie zweimal, auch nicht bei zwei Klicks. `bought_at` folgt dem Häkchen im
    Haushalt (abgehakt = in Reisen „gekauft“) und bleibt, wenn der Einkauf abgeschlossen und der Eintrag dabei entfernt
    wird. Nur Kennungen, keine Inhalte."""

    trip_id = models.PositiveBigIntegerField()
    packing_item_id = models.PositiveBigIntegerField()
    household_id = models.PositiveBigIntegerField()
    shopping_item_id = models.PositiveBigIntegerField(null=True, blank=True)
    bought_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['id']
        indexes = [models.Index(fields=['trip_id']), models.Index(fields=['shopping_item_id'])]
        constraints = [models.UniqueConstraint(fields=['packing_item_id'], name='unique_trip_shopping_item')]
