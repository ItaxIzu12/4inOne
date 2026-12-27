from datetime import date

from django.conf import settings
from django.db import models
from django.utils import timezone

from core.models import Household


def heute() -> date:
    """Standardwert für Transaction.datum: das heutige Datum in der
    Django-Zeitzone (settings.TIME_ZONE). Modul-Funktion statt lambda, damit
    Migrationen sie referenzieren können."""
    return timezone.localdate()


class Account(models.Model):
    """Ein Finanzkonto innerhalb eines Haushalts (z. B. die geteilte
    Haushaltskasse), siehe ARCHITEKTUR.md §2.3 und GESAMTKONZEPT.md §5."""

    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='accounts')
    name = models.CharField(max_length=120)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return f'{self.name} ({self.household})'


class Category(models.Model):
    """Ausgaben-/Budgetkategorie, pro Haushalt frei definierbar.

    color/icon_key sind bewusst DATEN, nicht im Frontend-Template hartkodiert
    (siehe frontend finanzen.css vor diesem Umbau) — sonst hat eine vierte,
    selbst angelegte Kategorie keine Farbe/kein Icon. icon_key referenziert
    einen Eintrag in der Icon-Zuordnungs-Map im Frontend (siehe
    shared/icons/category-icon.map.ts), ist aber hier bewusst ein simples
    CharField statt einer harten FK/Choices-Bindung ans Frontend — neue
    Icons lassen sich so ergänzen, ohne das Backend anzufassen.
    """

    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='categories', null=True, blank=True)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, null=True, blank=True, related_name='finance_categories')
    name = models.CharField(max_length=100)
    color = models.CharField(max_length=7, default='#164c49', help_text='Hex-Farbwert, z. B. #164c49.')
    icon_key = models.CharField(max_length=30, default='sonstiges')
    # Optionales monatliches Ausgabenziel — OverviewView (finanzen/views.py)
    # stellt es dem live berechneten "ausgegeben diesen Monat" gegenüber.
    monthly_goal = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    # Gesetzt von finanzen/signals.py bei der automatischen Anlage der drei
    # Standard-Kategorien pro neuem Haushalt — verhindert serverseitig, dass
    # deren Name geändert wird (siehe CategorySerializer.validate()),
    # monthly_goal/color/icon_key bleiben trotzdem änderbar.
    is_default = models.BooleanField(default=False)

    class Meta:
        verbose_name_plural = 'Categories'
        constraints = [
            models.UniqueConstraint(fields=['household', 'name'], name='unique_category_per_household'),
            models.UniqueConstraint(fields=['owner', 'name'], name='unique_category_per_owner'),
            models.CheckConstraint(condition=(models.Q(owner__isnull=False, household__isnull=True) | models.Q(owner__isnull=True, household__isnull=False)), name='category_exactly_one_scope')
        ]

    def __str__(self) -> str:
        return self.name


class RecurringDeduction(models.Model):
    """Ein regelmäßiger fester Abzug vom Haushaltseinkommen (z. B. Miete,
    Versicherung) — Grundlage der "Verfügbares Einkommen"-Berechnung im
    Analysen-Tab (finanzen/views.py AnalysenView).

    Bewusst ein EIGENES Model, keine Transaction: ein fester Abzug ist eine
    PLANGRÖSSE (wiederkehrend, ohne konkretes Datum, kein occurred_at), keine
    tatsächlich stattgefundene Zahlung — Transaction bliebe für die
    Kategorien-Übersicht/den Budget-Donut sonst durch nicht wirklich
    stattgefundene Buchungen verfälscht.
    """

    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='recurring_deductions')
    # Für Nachvollziehbarkeit, analog zu Transaction.created_by — SET_NULL
    # statt PROTECT: ein gelöschter Nutzer soll einen bestehenden Abzug nicht
    # dauerhaft unlöschbar machen, nur weil er ihn einmal angelegt hat.
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    name = models.CharField(max_length=120)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    category = models.ForeignKey(
        Category, on_delete=models.SET_NULL, null=True, blank=True, related_name='recurring_deductions'
    )
    # Ein pausierter (nicht gelöschter) Abzug fließt nicht in die
    # "Verfügbares Einkommen"-Berechnung ein — z. B. eine Versicherung, die
    # gerade ruht, ohne den Eintrag samt Historie zu verlieren.
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return f'{self.name} ({self.amount})'


class Budget(models.Model):
    """Ein einfaches Budgetziel pro Kategorie und Zeitraum (GESAMTKONZEPT.md §5:
    "einfache Budgetziele", bewusst kein komplexes Envelope-Budgeting im MVP)."""

    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name='budgets')
    category = models.ForeignKey(Category, on_delete=models.CASCADE, related_name='budgets')
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    month = models.DateField(help_text='Erster Tag des Budgetmonats, z. B. 2026-08-01.')

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['category', 'month'], name='unique_budget_per_category_month'
            )
        ]

    def __str__(self) -> str:
        return f'{self.category} · {self.month:%Y-%m}'


class SoftDeleteManager(models.Manager):
    """Gibt standardmäßig nur nicht-gelöschte Objekte zurück.

    Siehe ARCHITEKTUR.md §2.3: Finanzdatensätze werden weich gelöscht statt
    hart entfernt, da das DSGVO-Recht auf Löschung mit handelsrechtlichen
    Aufbewahrungspflichten (§ 257 HGB, § 147 AO) in Konflikt stehen kann.
    """

    def get_queryset(self):
        return super().get_queryset().filter(deleted_at__isnull=True)


class Transaction(models.Model):
    """Eine Ausgabe oder Einnahme. Löschung erfolgt ausschließlich über
    soft_delete() — siehe Docstring dort."""

    account = models.ForeignKey(Account, on_delete=models.CASCADE, related_name='transactions', null=True, blank=True)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, null=True, blank=True, related_name='private_transactions')
    currency = models.CharField(max_length=3, default='EUR')
    class Type(models.TextChoices):
        INCOME = 'INCOME', 'Einnahme'
        EXPENSE = 'EXPENSE', 'Ausgabe'
        # Erstattung/Gutschrift (docs/FINANZEN_V1.md § 3.1, D23): mindert die Ausgaben ihrer Kategorie im Buchungsmonat.
        REFUND = 'REFUND', 'Erstattung'

    class Source(models.TextChoices):
        MANUAL = 'MANUAL', 'Von Hand'
        IMPORT = 'IMPORT', 'Import'
        RULE = 'RULE', 'Aus einer wiederkehrenden Zahlung'
        SHOPPING = 'SHOPPING', 'Aus dem Einkauf'
        TRIP = 'TRIP', 'Aus einer Reise'
        # Home Phase 08: Anschaffung eines Inventargegenstands (docs/home/HOME_CONNECTION_ENGINE.md)
        ASSET = 'ASSET', 'Aus dem Inventar'

    type = models.CharField(max_length=7, choices=Type.choices, default=Type.EXPENSE)
    category = models.ForeignKey(
        Category, on_delete=models.SET_NULL, null=True, blank=True, related_name='transactions'
    )
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    description = models.CharField(max_length=255, blank=True)
    # null=True als pragmatische Ausnahme: das Feld ist NEU auf einer
    # bereits befüllten Tabelle (lokale Testdaten aus dieser Sitzung), für
    # die es keinen sinnvoll rekonstruierbaren Ersteller gibt. Jede NEU
    # angelegte Transaction bekommt created_by aber immer gesetzt (siehe
    # TransactionViewSet.perform_create(), finanzen/views.py) — in einer
    # frischen Produktions-DB wäre das Feld von Anfang an durchgehend befüllt.
    #
    # SET_NULL statt PROTECT: PROTECT verhinderte, dass ein Konto überhaupt
    # gelöscht werden kann, sobald es eine Buchung erfasst hat (Recht auf
    # Löschung, DSGVO Art. 17). Private Buchungen verschwinden ohnehin über
    # owner (CASCADE); Haushaltsbuchungen bleiben für die übrigen Mitglieder
    # erhalten, nur ohne Autor — wie bei updated_by unten.
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='transactions_created'
    )
    # Nachvollziehbarkeit bei Bearbeitungen (Sicherheitsprüfung PRÜFUNG 5):
    # created_by allein reicht seit Einführung von PATCH nicht mehr — sonst
    # geht unsichtbar verloren, wer eine fremd erfasste Ausgabe zuletzt
    # geändert hat. Wird ausschließlich serverseitig gesetzt
    # (TransactionViewSet.perform_update, finanzen/views.py), niemals aus
    # dem Request-Body — sonst könnte sich ein Nutzer per Body-Feld
    # fälschlich als jemand anderen ausgeben. SET_NULL statt PROTECT (anders
    # als created_by): ein gelöschter Nutzer soll eine bestehende
    # Transaction nicht dauerhaft unlöschbar machen, nur weil er sie einmal
    # bearbeitet hat.
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+'
    )
    updated_at = models.DateTimeField(auto_now=True)
    # Wann hat die Ausgabe stattgefunden? Ein DATUM (kein Zeitstempel):
    # standardmäßig heute, im Request überschreibbar (Validierung in
    # TransactionSerializer.validate_datum: nicht in der Zukunft, höchstens
    # 12 Monate zurück). Alle Monats-/Jahresrechnungen (finanzen/services.py)
    # filtern nach DIESEM Feld. Ersetzt das frühere occurred_at (DateTime).
    datum = models.DateField(default=heute)
    # Kommt jeden Monat wieder (Miete, Gehalt, Abo) — nur eine Markierung für
    # „Wiederkehrend“, „Fixkosten“ und die nächste erwartete Zahlung in der
    # Finanzübersicht. Es entstehen KEINE automatischen Buchungen.
    recurring = models.BooleanField(default=False)
    # Technischer Erstellungs-Zeitstempel — unabhängig von datum, nur für
    # Audit/Nachvollziehbarkeit, fließt in keine Berechnung ein.
    created_at = models.DateTimeField(auto_now_add=True)
    deleted_at = models.DateTimeField(null=True, blank=True)
    # Erstattung: auf welche Ausgabe sie sich bezieht (optional; dann gilt deren Kategorie). SET_NULL: das Original
    # wird ohnehin nur weich gelöscht, hart nur mit dem ganzen Konto.
    refund_of = models.ForeignKey('self', on_delete=models.SET_NULL, null=True, blank=True, related_name='refunds')
    # Gebuchtes Vorkommen einer wiederkehrenden Zahlung (D21): Regel + Fälligkeitstag, je Paar höchstens eine
    # nicht gelöschte Buchung (Constraint unten) — so kann ein Vorkommen nie doppelt zählen.
    rule = models.ForeignKey('PaymentRule', on_delete=models.SET_NULL, null=True, blank=True, related_name='bookings')
    occurrence_date = models.DateField(null=True, blank=True)
    source = models.CharField(max_length=10, choices=Source.choices, default=Source.MANUAL)

    objects = SoftDeleteManager()
    # Für Admin/Audit/Tests, die AUCH weich gelöschte Datensätze sehen
    # müssen — SoftDeleteManager (objects) blendet sie standardmäßig aus.
    all_objects = models.Manager()

    def __str__(self) -> str:
        return f'{self.amount} · {self.description or self.account}'

    class Meta:
        indexes = [models.Index(fields=['owner', 'datum']), models.Index(fields=['owner', 'type', 'datum'])]
        constraints = [
            models.CheckConstraint(condition=(models.Q(owner__isnull=False, account__isnull=True) | models.Q(owner__isnull=True, account__isnull=False)), name='transaction_exactly_one_scope'),
            models.CheckConstraint(condition=models.Q(refund_of__isnull=True) | models.Q(type='REFUND'), name='transaction_refund_of_only_refund'),
            models.CheckConstraint(condition=models.Q(rule__isnull=True, occurrence_date__isnull=True) | models.Q(rule__isnull=False, occurrence_date__isnull=False), name='transaction_rule_with_occurrence'),
            models.UniqueConstraint(fields=['rule', 'occurrence_date'], condition=models.Q(deleted_at__isnull=True, rule__isnull=False), name='transaction_occurrence_booked_once'),
        ]

    def soft_delete(self) -> None:
        """Markiert die Transaction als gelöscht, statt sie zu entfernen.

        WICHTIG (ARCHITEKTUR.md §2.3): Die Standard-delete()-Methode darf für
        Transaction NICHT verwendet werden — Finanzdatensätze unterliegen
        potenziell handelsrechtlichen Aufbewahrungspflichten (§ 257 HGB,
        § 147 AO, 6–10 Jahre) und müssen referenzierbar bleiben, auch wenn
        sie aus Nutzersicht "gelöscht" sind. Hartes delete() lässt sich bei
        Bedarf nachrüsten, das Gegenteil (Daten fehlen, obwohl sie hätten
        aufbewahrt werden müssen) nicht.
        """
        from django.utils import timezone

        self.deleted_at = timezone.now()
        self.save(update_fields=['deleted_at'])


class MonthlyBudget(models.Model):
    """Ein Budget für einen Monat oder einen Zeitraum aus mehreren Monaten.

    `month` ist der erste Monat. Wie lange es gilt:
    - `end_month` leer und `open_ended` aus → nur dieser eine Monat (so waren alle
      bisherigen Budgets, ohne Datenänderung),
    - `end_month` gesetzt → bis einschließlich dieses Monats,
    - `open_ended` an → bis auf Weiteres.

    Für einen Monat gilt das Budget mit dem spätesten Start, das ihn abdeckt: ein
    später beginnendes Budget überschreibt das ältere ab seinem Start, und fällt es
    weg (z. B. ein Einzelmonat), gilt danach wieder das ältere."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='monthly_budgets')
    month = models.DateField()
    end_month = models.DateField(null=True, blank=True)
    open_ended = models.BooleanField(default=False)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default='EUR')

    class Meta:
        ordering = ['-month']
        constraints = [
            models.UniqueConstraint(fields=['owner', 'month', 'currency'], name='unique_owner_month_budget'),
            models.CheckConstraint(condition=models.Q(amount__gte=0), name='monthly_budget_nonnegative'),
            models.CheckConstraint(
                condition=models.Q(end_month__isnull=True) | models.Q(end_month__gte=models.F('month')),
                name='monthly_budget_end_after_start',
            ),
            models.CheckConstraint(
                condition=models.Q(open_ended=False) | models.Q(end_month__isnull=True),
                name='monthly_budget_open_or_end',
            ),
        ]

    def covers(self, month_start) -> bool:
        if month_start < self.month:
            return False
        if self.open_ended:
            return True
        return month_start <= (self.end_month or self.month)

    @classmethod
    def for_month(cls, owner, month_start, currency='EUR'):
        """Das Budget, das für diesen Monat (erster Tag) gilt — oder None."""
        candidates = cls.objects.filter(owner=owner, currency=currency, month__lte=month_start).filter(
            models.Q(open_ended=True) | models.Q(end_month__gte=month_start) | models.Q(end_month__isnull=True, month=month_start)
        )
        return candidates.order_by('-month').first()


class SavingsGoal(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='savings_goals')
    title = models.CharField(max_length=120)
    target_amount = models.DecimalField(max_digits=10, decimal_places=2)
    current_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    target_date = models.DateField(null=True, blank=True)
    currency = models.CharField(max_length=3, default='EUR')
    # ARCHIVED (28.11.2026): abgelegt — bleibt mit Verlauf erhalten, bindet wie PAUSED nichts in der Sparplanung.
    status = models.CharField(max_length=9, choices=[('ACTIVE', 'Aktiv'), ('COMPLETED', 'Erreicht'), ('PAUSED', 'Pausiert'), ('ARCHIVED', 'Archiviert')], default='ACTIVE')
    created_at = models.DateTimeField(auto_now_add=True)

    # ZEITRAUM des Ziels (wie beim Budget): in welchen Monaten es gilt, also angezeigt wird und
    # seine Sparrate reserviert. `plan_month` ist der erste Monat; ohne `plan_end_month` und ohne
    # `plan_open_ended` gilt es nur für diesen einen Monat, mit `plan_end_month` bis einschließlich
    # dieses Monats, mit `plan_open_ended` bis auf Weiteres. Leer (nur Altdaten) = in jedem Monat.
    # Sparrate: optional, pro Monat im Zeitraum; Wirkung aufs Budget in finanzen/savings.py.
    monthly_amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    plan_month = models.DateField(null=True, blank=True)
    plan_end_month = models.DateField(null=True, blank=True)
    plan_open_ended = models.BooleanField(default=False)

    def covers(self, month_start) -> bool:
        """Gilt das Ziel in diesem Monat (erster Tag)? Ohne Zeitraum (Altdaten): immer."""
        if self.plan_month is None:
            return True
        if month_start < self.plan_month:
            return False
        if self.plan_open_ended:
            return True
        return month_start <= (self.plan_end_month or self.plan_month)

    @classmethod
    def covering(cls, queryset, month_start):
        """Die Ziele aus `queryset`, die in diesem Monat gelten (wie `covers`, aber als Abfrage)."""
        return queryset.filter(
            models.Q(plan_month__isnull=True)
            | (
                models.Q(plan_month__lte=month_start)
                & (
                    models.Q(plan_open_ended=True)
                    | models.Q(plan_end_month__gte=month_start)
                    | models.Q(plan_end_month__isnull=True, plan_month=month_start)
                )
            )
        )

    class Meta:
        ordering = ['-created_at', '-id']
        constraints = [
            models.CheckConstraint(condition=models.Q(target_amount__gt=0, current_amount__gte=0), name='savings_goal_valid_amounts'),
            models.CheckConstraint(
                condition=models.Q(monthly_amount__isnull=True) | models.Q(monthly_amount__gt=0),
                name='savings_goal_rate_positive',
            ),
            models.CheckConstraint(
                condition=models.Q(monthly_amount__isnull=True) | models.Q(plan_month__isnull=False),
                name='savings_goal_rate_has_start',
            ),
            models.CheckConstraint(
                condition=models.Q(plan_end_month__isnull=True) | models.Q(plan_end_month__gte=models.F('plan_month')),
                name='savings_goal_plan_end_after_start',
            ),
            models.CheckConstraint(
                condition=models.Q(plan_open_ended=False) | models.Q(plan_end_month__isnull=True),
                name='savings_goal_plan_open_or_end',
            ),
        ]


class SavingsContribution(models.Model):
    """Eine Einzahlung in ein Sparziel (oder, negativ, eine Entnahme).

    Der gesparte Betrag eines Ziels ist eine Summe über die Zeit, das Budget
    gilt pro Monat. Damit Gespartes das Budget des richtigen Monats mindert,
    hält dieser Eintrag fest, WANN sich der gesparte Betrag geändert hat:
    Ändert jemand „Bereits gespart“ von 300 auf 350 €, entsteht eine
    Einzahlung von +50 € am heutigen Tag. Wird das Ziel gelöscht, verschwinden
    seine Einträge — das Geld ist wieder frei."""

    class Kind(models.TextChoices):
        # D25: Der Sparstand ist die Summe aller Buchungen; jede Änderung ist eine Buchung mit Art.
        CONTRIBUTION = 'CONTRIBUTION', 'Sparbeitrag'
        WITHDRAWAL = 'WITHDRAWAL', 'Entnahme'
        CORRECTION = 'CORRECTION', 'Korrektur'
        OPENING = 'OPENING', 'Anfangsstand'

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='savings_contributions')
    goal = models.ForeignKey(SavingsGoal, on_delete=models.CASCADE, related_name='contributions')
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    date = models.DateField()
    kind = models.CharField(max_length=12, choices=Kind.choices, default=Kind.CONTRIBUTION)
    note = models.CharField(max_length=160, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-date', '-id']
        indexes = [models.Index(fields=['owner', 'date'])]
        constraints = [
            models.CheckConstraint(condition=~models.Q(amount=0), name='savings_contribution_not_zero'),
            models.CheckConstraint(condition=~models.Q(kind='CONTRIBUTION', amount__lt=0) & ~models.Q(kind='WITHDRAWAL', amount__gt=0),
                                   name='savings_contribution_sign_matches_kind'),
        ]


class PaymentRule(models.Model):
    """Wiederkehrende Zahlung (docs/FINANZEN_V1.md § 3.7, D21): Miete, Gehalt, Abo, Versicherung.

    Die Regel speichert nur Rhythmus und Betrag; ihre Vorkommen werden berechnet (finanzen/recurrence.py) und erst beim
    Bestätigen zu einer Transaktion. Eine Regel kann auf einen Vertrag im Haushaltsordner zeigen (`source_type`,
    `source_id`, D24/D27) — ohne Fremdschlüssel in den Haushalt."""

    class Frequency(models.TextChoices):
        WEEKLY = 'WEEKLY', 'Wöchentlich'
        MONTHLY = 'MONTHLY', 'Monatlich'
        QUARTERLY = 'QUARTERLY', 'Vierteljährlich'
        HALF_YEARLY = 'HALF_YEARLY', 'Halbjährlich'
        YEARLY = 'YEARLY', 'Jährlich'
        ONCE = 'ONCE', 'Einmalig'

    class Kind(models.TextChoices):
        EXPENSE = 'EXPENSE', 'Ausgabe'
        INCOME = 'INCOME', 'Einnahme'

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='payment_rules')
    title = models.CharField(max_length=120)
    type = models.CharField(max_length=7, choices=Kind.choices, default=Kind.EXPENSE)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default='EUR')
    category = models.ForeignKey(Category, on_delete=models.SET_NULL, null=True, blank=True, related_name='payment_rules')
    frequency = models.CharField(max_length=11, choices=Frequency.choices, default=Frequency.MONTHLY)
    anchor_date = models.DateField(help_text='Erste Fälligkeit; bestimmt den Tag im Monat.')
    end_date = models.DateField(null=True, blank=True)
    active = models.BooleanField(default=True)
    note = models.CharField(max_length=255, blank=True, default='')
    source_type = models.CharField(max_length=20, blank=True, default='')
    source_id = models.PositiveIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['title', 'id']
        indexes = [models.Index(fields=['owner', 'active'])]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name='payment_rule_amount_positive'),
            models.CheckConstraint(condition=models.Q(end_date__isnull=True) | models.Q(end_date__gte=models.F('anchor_date')), name='payment_rule_end_after_anchor'),
            models.UniqueConstraint(fields=['owner', 'source_type', 'source_id'], condition=models.Q(source_id__isnull=False), name='payment_rule_one_per_source'),
        ]

    def __str__(self) -> str:
        return f'{self.title} ({self.get_frequency_display()})'


class RuleException(models.Model):
    """Ausnahme für genau ein Vorkommen: aussetzen (SKIP) oder anderer Betrag (AMOUNT). Spätere Vorkommen bleiben."""

    class Action(models.TextChoices):
        SKIP = 'SKIP', 'Übersprungen'
        AMOUNT = 'AMOUNT', 'Anderer Betrag'

    rule = models.ForeignKey(PaymentRule, on_delete=models.CASCADE, related_name='exceptions')
    occurrence_date = models.DateField()
    action = models.CharField(max_length=6, choices=Action.choices)
    amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['rule', 'occurrence_date'], name='rule_exception_once_per_occurrence'),
            models.CheckConstraint(condition=(models.Q(action='SKIP', amount__isnull=True) | models.Q(action='AMOUNT', amount__gt=0)), name='rule_exception_amount_matches_action'),
        ]


def finance_file_path(instance, filename):
    # Zufälliger Speichername je Person; der Originalname wird nie als Pfad verwendet (wie haushalt/organisation).
    import uuid

    return f'finanzen/{instance.owner_id}/{uuid.uuid4().hex}'


def _private_storage():
    from core.files import private_storage

    return private_storage()


class FinanceAttachment(models.Model):
    """Beleg zu einer Transaktion (Kassenbon, Rechnung; D26): Foto oder PDF, privat, nur für die Eigentümerin.
    Prüfung und Neukodierung ohne Fotodaten: core/files.py. Datei wird beim Löschen mit entfernt (signals.py)."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='finance_attachments')
    transaction = models.ForeignKey(Transaction, on_delete=models.CASCADE, related_name='attachments')
    file = models.FileField(storage=_private_storage, upload_to=finance_file_path, max_length=200)
    name = models.CharField(max_length=160)
    content_type = models.CharField(max_length=100)
    size = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['id']


class PeriodBudget(models.Model):
    """Budget mit eigenem Zeitraum (D28), z. B. „Urlaub Juli“ oder „Umzug“ — läuft **parallel** zum Monatsbudget und
    wird nie dazu addiert. Verbrauch = bis heute gebuchte Ausgaben − Erstattungen im Zeitraum, nur die gewählten
    Kategorien (leer = alle Ausgaben); jede Transaktion zählt je Budget höchstens einmal (finanzen/calculation.py
    period_budget_figures). Optional einer Reise (`source_type='TRIP'`) oder dem Haushalt (`'HOUSEHOLD'`) zugeordnet —
    als Bezug ohne Fremdschlüssel in einen anderen Bereich (core.registry.TRIP_SOURCES)."""

    class Source(models.TextChoices):
        NONE = '', 'Ohne Zuordnung'
        TRIP = 'TRIP', 'Reise'
        HOUSEHOLD = 'HOUSEHOLD', 'Haushalt'

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='period_budgets')
    title = models.CharField(max_length=120)
    start_date = models.DateField()
    end_date = models.DateField()
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default='EUR')
    categories = models.ManyToManyField(Category, blank=True, related_name='period_budgets')
    source_type = models.CharField(max_length=10, choices=Source.choices, blank=True, default='')
    source_id = models.PositiveIntegerField(null=True, blank=True)
    # Ab diesem Anteil warnt die Ansicht („Bald erreicht“); 100 % = Überschritten.
    warn_percent = models.PositiveSmallIntegerField(default=80)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-start_date', 'id']
        indexes = [models.Index(fields=['owner', 'start_date'])]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name='period_budget_amount_positive'),
            models.CheckConstraint(condition=models.Q(end_date__gte=models.F('start_date')), name='period_budget_end_after_start'),
            models.CheckConstraint(condition=models.Q(warn_percent__gte=1, warn_percent__lte=100), name='period_budget_warn_range'),
            models.CheckConstraint(condition=(models.Q(source_type='', source_id__isnull=True) | models.Q(source_type='HOUSEHOLD', source_id__isnull=True)
                                              | models.Q(source_type='TRIP', source_id__isnull=False)), name='period_budget_source_consistent'),
        ]

    def __str__(self) -> str:
        return f'{self.title} ({self.start_date}–{self.end_date})'
