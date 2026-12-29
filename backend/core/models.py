from decimal import Decimal

from django.conf import settings
from django.db import models

from .currencies import CURRENCY_CHOICES, DEFAULT_HOME_CURRENCY
from .holidays import FEDERAL_STATES


class Household(models.Model):
    """Ein Haushalt/eine Familie — der gemeinsame Container, dem alle
    fachlichen Daten (Finanzen/Haushalt/Organisation) zugeordnet sind.

    Bewusst KEINE Erweiterung des eingebauten User-Models (siehe
    ARCHITEKTUR.md §2.3): Ein Nutzer kann Mitglied mehrerer Haushalte sein,
    daher die separate Verknüpfungstabelle HouseholdMembership.
    """

    name = models.CharField(max_length=120)
    members = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        through='HouseholdMembership',
        related_name='households',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    # Gemeinsame monatliche Rücklage, für die "Verfügbares Einkommen"-
    # Berechnung im Finanzen-Analysen-Tab (finanzen/views.py AnalysenView) —
    # bewusst auf Household (haushaltsweit), nicht pro Mitglied wie
    # monthly_income unten: ein Puffer ist eine gemeinsame Rücklage, kein
    # privater Einzelwert.
    monthly_buffer = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0'))

    def __str__(self) -> str:
        return self.name


class HouseholdMembership(models.Model):
    """Verknüpft User und Household mit einer Rolle.

    Das Rollenmodell ist Grundlage für HouseholdScopedPermission
    (core/permissions.py) und muss laut ARCHITEKTUR.md §3.2 serverseitig
    durchgesetzt werden, nicht nur im Frontend versteckt werden — z. B.
    darf ein CHILD_ACCOUNT keine Finanz-Endpunkte erreichen.
    """

    class Role(models.TextChoices):
        ADMIN = 'ADMIN', 'Admin'
        MEMBER = 'MEMBER', 'Mitglied'
        CHILD_ACCOUNT = 'CHILD_ACCOUNT', 'Kind-Konto'

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    household = models.ForeignKey(Household, on_delete=models.CASCADE)
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.MEMBER)
    joined_at = models.DateTimeField(auto_now_add=True)
    # PRIVATES Einzeleinkommen dieses Mitglieds — darf laut Sicherheits-
    # anforderung NIE an ein anderes Haushaltsmitglied ausgeliefert werden,
    # nur an die Person selbst (request.user == membership.user) und als Teil
    # der Haushalts-SUMME (finanzen/serializers.py
    # HouseholdMembershipIncomeSerializer, finanzen/views.py AnalysenView).
    # null=True: nicht jedes Mitglied muss ein Einkommen hinterlegen, damit
    # "Verfügbares Einkommen" funktioniert (nur wer möchte, trägt seins ein).
    monthly_income = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'household'], name='unique_household_membership'
            )
        ]

    def __str__(self) -> str:
        return f'{self.user} @ {self.household} ({self.role})'


class Invitation(models.Model):
    """In-App-Einladung einer bestehenden Person (aus den eigenen Kontakten) in einen teilbaren Bereich.

    Eine Einladung ist eine ANFRAGE, keine Berechtigung: solange sie offen ist, entsteht weder Mitgliedschaft
    noch Sichtbarkeit. Erst `core.invitations.accept()` legt in derselben Transaktion die Mitgliedschaft des
    jeweiligen Bereichs an (HouseholdMembership bzw. reisen.TripParticipant) — und nur für genau diesen Bereich.

    Bereiche sind eine feste Allowlist (Scope), keine freie Kombination aus Model und ID. `scope_id` ist bewusst
    kein ForeignKey, damit ein gelöschter Bereich die Einladung nicht mitreißt; die Annahme prüft dann, dass er
    noch existiert. Zustandswechsel nur über core/invitations.py (bedingte UPDATEs, sicher bei Doppelklick und
    gleichzeitigem Annehmen/Ablehnen)."""

    class Scope(models.TextChoices):
        HOUSEHOLD = 'HOUSEHOLD', 'Haushalt'
        TRIP = 'TRIP', 'Reise'
        CALENDAR = 'CALENDAR', 'Kalender'
        # Freigabe des eigenen Kalenders (scope_id = Konto der freigebenden Person)
        MY_CALENDAR = 'MY_CALENDAR', 'Kalenderfreigabe'

    class Status(models.TextChoices):
        PENDING = 'PENDING', 'Offen'
        ACCEPTED = 'ACCEPTED', 'Angenommen'
        DECLINED = 'DECLINED', 'Abgelehnt'
        REVOKED = 'REVOKED', 'Zurückgezogen'

    # Wird das Konto der einladenden Person gelöscht, bleibt der Datensatz für die Nachvollziehbarkeit; eine
    # noch offene Einladung lässt sich dann aber nicht mehr annehmen (siehe invitations.accept()).
    inviter = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='sent_invitations'
    )
    invitee = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='invitations')
    scope_type = models.CharField(max_length=12, choices=Scope.choices)
    scope_id = models.PositiveBigIntegerField()
    role = models.CharField(max_length=12)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)
    responded_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField()

    class Meta:
        ordering = ['-created_at', '-id']
        constraints = [
            # Höchstens eine offene Einladung je Person und Bereich — fünfmal Einladen erzeugt keine fünf Anfragen.
            models.UniqueConstraint(
                fields=['invitee', 'scope_type', 'scope_id'],
                condition=models.Q(status='PENDING'),
                name='one_pending_invitation_per_scope',
            ),
            models.CheckConstraint(condition=~models.Q(inviter=models.F('invitee')), name='invitation_not_self'),
        ]
        indexes = [
            models.Index(fields=['invitee', 'status'], name='core_invita_invitee_status_idx'),
            models.Index(fields=['inviter', 'status'], name='core_invita_inviter_status_idx'),
        ]

    def __str__(self) -> str:
        return f'Einladung {self.scope_type}:{self.scope_id} → {self.invitee_id} ({self.status})'


class PasswordResetToken(models.Model):
    """Einmaliges, kurzlebiges Token für den Passwort-Reset-Flow (core/
    auth_views.py PasswordResetRequestView/PasswordResetConfirmView).

    Bewusst ein eigenes Model statt Djangos eingebautem
    PasswordResetTokenGenerator (der leitet das Token deterministisch aus
    Nutzerdaten ab und speichert es nicht — hier soll es aber einmalig
    nutzbar UND explizit als "verbraucht" markierbar sein, siehe used_at).
    """

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='password_reset_tokens')
    token = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)

    def __str__(self) -> str:
        return f'Reset-Token für {self.user}'


class MfaBackupCode(models.Model):
    """Ein Einmal-Code für den Fall, dass ein Nutzer sein TOTP-Gerät verliert
    (core/mfa_views.py) — verhindert Selbstaussperrung bei aktivierter MFA.

    Gespeichert wird bewusst ein HASH (django.contrib.auth.hashers, dieselbe
    Infrastruktur wie für Passwörter) statt reversibler Verschlüsselung:
    Backup-Codes müssen nach der einmaligen Anzeige nie wieder im Klartext
    abrufbar sein — Hashing ist dafür der richtige, irreversible Baustein
    (kein Schlüssel, der zusätzlich geschützt/rotiert werden müsste).
    """

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='mfa_backup_codes')
    code_hash = models.CharField(max_length=128)
    used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return f'Backup-Code für {self.user} ({"benutzt" if self.used_at else "offen"})'


class Notification(models.Model):
    """In-App-Benachrichtigung — der Zustellkanal, nicht die Sache selbst.

    Enthält keine eigenen Inhalte, nur einen Verweis (z. B. auf eine Einladung); angezeigt wird immer der aktuelle
    Stand der Quelle, und nur, wenn sie für genau diese Person bestimmt ist. „Gelesen“ ändert nichts an der
    Quelle (gelesen ≠ angenommen). Weitere Kanäle (E-Mail) hängen sich später an core/notifications.py an."""

    class Kind(models.TextChoices):
        INVITATION_CREATED = 'INVITATION_CREATED', 'Neue Einladung'
        CONTACT_INVITE = 'CONTACT_INVITE', 'Kontaktanfrage'
        # an die einladende Person, wenn angenommen wurde (Ablehnungen werden bewusst nicht gemeldet)
        CONTACT_ACCEPTED = 'CONTACT_ACCEPTED', 'Kontaktanfrage angenommen'
        INVITATION_ACCEPTED = 'INVITATION_ACCEPTED', 'Einladung angenommen'
        # Travel R1 (18.12.2026, docs/travel/TRAVEL_REMINDER_SYSTEM.md): fällige Erinnerung aus einem Bereich. Kein Text,
        # nur Verweis und Fälligkeit; den Text baut der Bereich beim Anzeigen aus der Quelle (Anmeldepunkt
        # `reminder_notices` in core/registry.py) und blendet die Zeile aus, wenn die Quelle nicht mehr passt.
        REMINDER = 'REMINDER', 'Erinnerung'

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='notifications')
    kind = models.CharField(max_length=32, choices=Kind.choices)
    invitation = models.ForeignKey(Invitation, on_delete=models.CASCADE, null=True, related_name='notifications')
    # Kontakt-Einladung (per E-Mail-Adresse) — erscheint nur bei bestätigter Adresse, siehe core/notifications.py.
    contact_invite = models.ForeignKey(
        'ContactInvite', on_delete=models.CASCADE, null=True, blank=True, related_name='notifications'
    )
    # Nur für REMINDER: Schlüssel „<art>:<quelle>:<unix-zeit>“ (je Person höchstens einmal), Bereich, Art, Fälligkeit
    # und IDs von Reise bzw. Quelle – keine Inhalte.
    key = models.CharField(max_length=120, blank=True, default='')
    area = models.CharField(max_length=20, blank=True, default='')
    topic = models.CharField(max_length=20, blank=True, default='')
    due_at = models.DateTimeField(null=True, blank=True)
    ref_id = models.PositiveBigIntegerField(null=True, blank=True)
    source_id = models.PositiveBigIntegerField(null=True, blank=True)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['user', 'read_at'], name='core_notif_user_read_idx')]
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'key'], condition=~models.Q(key=''), name='one_notification_per_reminder_key',
            ),
            models.UniqueConstraint(
                fields=['user', 'contact_invite'], condition=models.Q(contact_invite__isnull=False),
                name='one_notification_per_contact_invite',
            )
        ]

    def __str__(self) -> str:
        return f'{self.kind} → {self.user_id}'


class OnboardingProfile(models.Model):
    """Personal preferences only; never grants membership or sharing rights."""
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='onboarding_profile')
    usage = models.CharField(max_length=10, choices=[('personal', 'Nur für mich'), ('shared', 'Gemeinsam')])
    domains = models.JSONField(default=list)
    completed_at = models.DateTimeField(null=True, blank=True)
    # Startleitfäden, die die Person ausgeblendet hat ('start', 'finanzen', 'haushalt', 'organisation', 'reisen');
    # im Konto gespeichert, damit sie auf allen Geräten weg bleiben (core/onboarding_views.py, seit 21.11.2026).
    dismissed_guides = models.JSONField(default=list, blank=True)


class UserSession(models.Model):
    """Ein angemeldetes Gerät (eine Kette rotierender Refresh-Tokens, gekennzeichnet durch den Claim `sid`).

    Damit sieht man unter Einstellungen → Aktive Sitzungen, wo man angemeldet ist, und kann einzelne Geräte abmelden:
    das aktuelle Refresh-Token (`current_jti`) wird dann gesperrt. Gespeichert wird nur, was dafür nötig ist: das
    Gerät (User-Agent, gekürzt) und wann es zuletzt aktiv war — keine IP-Adresse."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='login_sessions')
    sid = models.CharField(max_length=32, unique=True)
    current_jti = models.CharField(max_length=64)
    # Gnadenfrist (Planner Phase 11, R1): das zuletzt ersetzte Refresh-Token und wann es ersetzt wurde. Lädt der Browser
    # die Seite neu, während die Antwort mit dem neuen Cookie unterwegs ist, kommt das alte Token noch einmal – binnen
    # REFRESH_REUSE_GRACE_SECONDS gilt es dann als dasselbe Gerät statt als Abmeldung (core/auth_views.RefreshView).
    previous_jti = models.CharField(max_length=64, blank=True, default='')
    rotated_at = models.DateTimeField(null=True, blank=True)
    user_agent = models.CharField(max_length=300, blank=True)
    # Mit zweitem Faktor angemeldet? Das Admin-Panel (monitoring/permissions.py) verlangt das für DIESE Sitzung —
    # Sitzungen von vor dem Einschalten der Zwei-Faktor-Anmeldung zählen nicht.
    mfa_verified = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    last_seen = models.DateTimeField()

    class Meta:
        ordering = ['-last_seen']


class Contact(models.Model):
    """Eine bestätigte Verbindung zu einer anderen Person (Familie oder Freund:in).

    Jede Verbindung besteht aus zwei Zeilen, je eine pro Sicht: `owner` sieht `other` mit der Bezeichnung, die er
    selbst gewählt hat. Eine Verbindung teilt NICHTS: sie ist nur die Grundlage, jemanden später ausdrücklich zu einer
    Reise oder einem gemeinsamen Haushalt einzuladen (PRODUCT_REQUIREMENTS §10, ADR-001)."""

    class Relation(models.TextChoices):
        FAMILY = 'FAMILY', 'Familie'
        FRIEND = 'FRIEND', 'Freund:in'

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='contacts')
    other = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    relation = models.CharField(max_length=10, choices=Relation.choices, default=Relation.FRIEND)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']
        constraints = [
            models.UniqueConstraint(fields=['owner', 'other'], name='unique_contact'),
            models.CheckConstraint(condition=~models.Q(owner=models.F('other')), name='contact_not_self'),
        ]


class ContactInvite(models.Model):
    """Einladung per E-Mail, Kontakt zu werden. Sie wird erst durch die Annahme der eingeladenen Person zur Verbindung;
    angenommen werden kann sie nur vom Konto mit genau dieser E-Mail-Adresse."""

    inviter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='contact_invites')
    email = models.EmailField()
    relation = models.CharField(max_length=10, choices=Contact.Relation.choices, default=Contact.Relation.FRIEND)
    token = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    accepted_at = models.DateTimeField(null=True, blank=True)
    declined_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    @property
    def is_open(self) -> bool:
        from django.utils import timezone

        return self.accepted_at is None and self.declined_at is None and self.expires_at > timezone.now()


class ExchangeRate(models.Model):
    """EZB-Referenzkurs je Kursdatum: 1 EUR = `rate` Einheiten `currency` (siehe core/fx.py). Bleibt gespeichert, damit
    Umrechnungen nachvollziehbar sind und ein Ausfall der Quelle die App nicht blockiert."""

    currency = models.CharField(max_length=3)
    rate = models.DecimalField(max_digits=20, decimal_places=8)
    rate_date = models.DateField()
    fetched_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['currency', 'rate_date'], name='unique_exchange_rate_per_day')]
        indexes = [models.Index(fields=['rate_date'])]


class UserPreference(models.Model):
    """Persönliche Anzeige-Einstellungen eines Nutzers — die einzige Stelle für die Heimatwährung (Umrechnungen in
    Reisen). Fehlt der Datensatz, gilt DEFAULT_HOME_CURRENCY."""

    class WeekStart(models.IntegerChoices):
        MONDAY = 1, 'Montag'
        SATURDAY = 6, 'Samstag'
        SUNDAY = 7, 'Sonntag'

    class ReminderEmail(models.TextChoices):
        OFF = 'off', 'Aus'
        DAILY = 'daily', 'Täglich'
        WEEKLY = 'weekly', 'Wöchentlich (montags)'

    class StartView(models.TextChoices):
        TODAY = 'today', 'Heute'
        PLAN = 'plan', 'Plan'
        ALL = 'all', 'Alles'

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='preference')
    home_currency = models.CharField(max_length=3, choices=CURRENCY_CHOICES, default=DEFAULT_HOME_CURRENCY)
    # O1 (22.11.2026): Erinnerung per E-Mail – freiwillig, Standard aus (connections/reminders.py, Befehl send_reminder_emails).
    reminder_email = models.CharField(max_length=6, choices=ReminderEmail.choices, default=ReminderEmail.OFF)
    # Tag des letzten Versands – verhindert doppelte E-Mails, wenn der Befehl öfter läuft.
    reminder_last_sent = models.DateField(null=True, blank=True)
    # E8 (03.12.2026, D36): welche Push-Mitteilungen – wirken nur auf Geräten, auf denen Push eingeschaltet ist.
    push_checkin = models.BooleanField(default=True)
    push_departure = models.BooleanField(default=True)
    push_trip_start = models.BooleanField(default=True)
    # Planner Phase 05 (09.12.2026): Termin-Erinnerungen aus dem Kalender (organisation/reminder_push.py).
    push_calendar = models.BooleanField(default=True)
    # Planner Phase 06: Erinnerungen an Aufgaben (organisation/reminder_push.py)
    push_tasks = models.BooleanField(default=True)
    # Home Phase 04: Erinnerungen an Haushaltsaufgaben (haushalt/reminders.py), getrennt vom Planner-Thema
    push_household = models.BooleanField(default=True)
    # Travel R4 (18.12.2026): Reise-Erinnerungen je Art Glocke/Push, nur Abweichungen vom Standard
    # ({art: {"inapp": bool, "push": bool}}, geprüft in reisen/reminder_prefs.py; Entscheidung R-E2)
    travel_reminders = models.JSONField(default=dict, blank=True)
    # Planner Phase 05: erster Tag der Kalenderwoche (ISO-Wochentag: 1 = Montag, 6 = Samstag, 7 = Sonntag).
    week_start = models.PositiveSmallIntegerField(choices=WeekStart.choices, default=WeekStart.MONDAY)
    # D41 (04.12.2026): weltweite Ortssuche (Photon/OpenStreetMap) nur mit ausdrücklicher Zustimmung.
    # None = noch nicht gefragt (das Ort-Feld fragt einmal), False = abgelehnt, True = zugestimmt.
    external_places = models.BooleanField(null=True, blank=True, default=None)
    # Travel E3 (27.12.2026): Bundesland für gesetzliche Feiertage (core/holidays.py); leer = Feiertage zählen nicht mit.
    federal_state = models.CharField(max_length=2, choices=FEDERAL_STATES, blank=True, default='')
    # V3 Stufe 1 (28.12.2026, D42): Favoriten der Navigation, Schlüssel aus dem Verzeichnis „Alles“ in Reihenfolge.
    # None = nie geändert (die App zeigt ihren Standard), [] = bewusst keine.
    favorites = models.JSONField(null=True, blank=True, default=None)
    # V3 (29.12.2026): was sich beim Öffnen der App zuerst zeigt; reine Darstellung, nur mit der neuen Navigation.
    start_view = models.CharField(max_length=5, choices=StartView.choices, default=StartView.TODAY)


def reminder_email_for(user) -> str:
    preference = UserPreference.objects.filter(user=user).only('reminder_email').first()
    return preference.reminder_email if preference else UserPreference.ReminderEmail.OFF


def week_start_for(user) -> int:
    preference = UserPreference.objects.filter(user=user).only('week_start').first()
    return preference.week_start if preference else UserPreference.WeekStart.MONDAY


def external_places_for(user) -> bool | None:
    """Zustimmung zur weltweiten Ortssuche (None = noch nicht gefragt). Ohne True geht kein Suchtext nach außen."""
    preference = UserPreference.objects.filter(user=user).only('external_places').first()
    return preference.external_places if preference else None


def federal_state_for(user) -> str:
    preference = UserPreference.objects.filter(user=user).only('federal_state').first()
    return preference.federal_state if preference else ''


def favorites_for(user) -> list[str] | None:
    """Favoriten der Navigation; None = nie geändert, die App zeigt ihren Standard."""
    preference = UserPreference.objects.filter(user=user).only('favorites').first()
    return preference.favorites if preference else None


def start_view_for(user) -> str:
    preference = UserPreference.objects.filter(user=user).only('start_view').first()
    return preference.start_view if preference else UserPreference.StartView.TODAY


def home_currency_for(user) -> str:
    preference = UserPreference.objects.filter(user=user).only('home_currency').first()
    return preference.home_currency if preference else DEFAULT_HOME_CURRENCY


class IdempotencyRecord(models.Model):
    """Ergebnis einer Anlage-Anfrage mit `Idempotency-Key` (core/idempotency.py).

    Kommt dieselbe Anfrage erneut — Netzwerk-Wiederholung, erneutes Absenden nach einem Verbindungsfehler —, liefert
    der Server die gespeicherte Antwort, statt ein zweites Objekt anzulegen. Schlüssel gelten je Person und Endpunkt
    24 Stunden; ältere Einträge werden beim nächsten Schreiben der Person entfernt."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    scope = models.CharField(max_length=80)
    key = models.CharField(max_length=100)
    # Fingerabdruck des Request-Bodys: derselbe Schlüssel mit anderem Inhalt ist ein Fehler, keine Wiederholung.
    fingerprint = models.CharField(max_length=64)
    status_code = models.PositiveSmallIntegerField(default=0)  # 0 = wird gerade verarbeitet
    body = models.JSONField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'scope', 'key'], name='unique_idempotency_key')]
        indexes = [models.Index(fields=['user', 'created_at'], name='core_idem_user_created_idx')]



class BetaFeedback(models.Model):
    """Rückmeldung einer Testperson im Beta-Test (Entwicklungsplan Phase 5, docs/beta/).

    Datensparsam: keine Kopie von Fachdaten, nur die Antworten und die Seite (Pfad ohne Query). Sichtbar nur für
    Betreiber über `python manage.py beta_feedback_report` (pseudonymisiert); gelöscht mit dem Konto und nach
    BETA_FEEDBACK_RETENTION_DAYS durch `cleanup_expired`."""

    class Area(models.TextChoices):
        FINANZEN = 'FINANZEN', 'Finanzen'
        HAUSHALT = 'HAUSHALT', 'Haushalt'
        ORGANISATION = 'ORGANISATION', 'Organisation'
        REISEN = 'REISEN', 'Reisen'
        CONNECTIONS = 'CONNECTIONS', 'Verbindungen zwischen Bereichen'
        GENERAL = 'GENERAL', 'Allgemein'

    class Task(models.TextChoices):
        # Die fünf Aufgaben aus dem Entwicklungsplan, Abschnitt 6
        CONTRACT_LINK = 'T1', 'Vertrag anlegen und mit Finanzen und Organisation verbinden'
        CHANGE = 'T2', 'Eine Änderung vornehmen und die Folgen prüfen'
        TRIP = 'T3', 'Reise mit Budget und Kalender verbinden'
        PAUSE = 'T4', 'Eine Verbindung pausieren oder aufheben'
        BENEFIT = 'T5', 'Den Vorteil von Lumiknot erklären'

    class Answer(models.TextChoices):
        YES = 'YES', 'Ja'
        NO = 'NO', 'Nein'
        UNSURE = 'UNSURE', 'Weiß nicht'

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    area = models.CharField(max_length=12, choices=Area.choices, default=Area.GENERAL)
    task = models.CharField(max_length=2, choices=Task.choices, blank=True, default='')
    # 1 = gar nicht … 5 = sehr; leer = keine Angabe
    understood = models.PositiveSmallIntegerField(null=True, blank=True)
    in_control = models.PositiveSmallIntegerField(null=True, blank=True)
    saves_time = models.CharField(max_length=6, choices=Answer.choices, blank=True, default='')
    would_continue = models.CharField(max_length=6, choices=Answer.choices, blank=True, default='')
    message = models.TextField(max_length=2000, blank=True, default='')
    page = models.CharField(max_length=200, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']
        constraints = [
            models.CheckConstraint(condition=models.Q(understood__gte=1, understood__lte=5) | models.Q(understood__isnull=True),
                                   name='beta_feedback_understood_1_5'),
            models.CheckConstraint(condition=models.Q(in_control__gte=1, in_control__lte=5) | models.Q(in_control__isnull=True),
                                   name='beta_feedback_in_control_1_5'),
        ]


class SocialAccount(models.Model):
    """Ein mit Google oder Apple verknüpfter Zugang (core/social_views.py, seit 19.11.2026).

    `subject` ist die feste, pseudonyme Kennung des Anbieters (`sub` im ID-Token) — nie die E-Mail-Adresse, die sich
    ändern kann. Verknüpft wird nur über diese Kennung; ein bestehendes Konto mit gleicher E-Mail wird erst nach
    Eingabe seines Passworts verknüpft (kein Kontoübernahme allein über die E-Mail)."""

    class Provider(models.TextChoices):
        GOOGLE = 'google', 'Google'
        APPLE = 'apple', 'Apple'

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='social_accounts')
    provider = models.CharField(max_length=16, choices=Provider.choices)
    subject = models.CharField(max_length=255)
    email = models.EmailField(max_length=254, blank=True)  # E-Mail beim Anbieter zum Zeitpunkt der Verknüpfung
    created_at = models.DateTimeField(auto_now_add=True)
    last_used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['provider', 'subject'], name='social_account_provider_subject_unique'),
            models.UniqueConstraint(fields=['user', 'provider'], name='social_account_one_per_provider'),
        ]

    def __str__(self) -> str:
        return f'{self.get_provider_display()} · {self.user_id}'


# --------------------------------------------------------------------------- Web Push (Reisen V2 E8, D36)


class PushSubscription(models.Model):
    """Ein Gerät/Browser, auf dem die Person Push-Mitteilungen eingeschaltet hat. Die Adresse gehört immer einem
    bekannten Push-Dienst (core/webpush.ALLOWED_PUSH_HOSTS). Meldet der Dienst „gibt es nicht mehr“ (404/410), wird das
    Abo gelöscht; nach wiederholten Fehlern ebenfalls (send_push_notifications)."""

    MAX_PER_USER = 10

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='push_subscriptions')
    endpoint = models.URLField(max_length=1000, unique=True)
    p256dh = models.CharField(max_length=100)
    auth = models.CharField(max_length=40)
    label = models.CharField(max_length=80, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    last_success_at = models.DateTimeField(null=True, blank=True)
    failures = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['user'])]

    def __str__(self) -> str:
        return f'{self.user_id}: {self.label or "Gerät"}'


class PushDelivery(models.Model):
    """„Diese Mitteilung ist raus.“ Je Person und Schlüssel (z. B. checkin:<Buchung>:<Zeitpunkt>) genau einmal – auch
    wenn der Befehl doppelt oder gleichzeitig läuft. Ohne Inhalte; wird nach 60 Tagen aufgeräumt."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    key = models.CharField(max_length=120)
    sent_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'key'], name='unique_push_delivery')]
        indexes = [models.Index(fields=['sent_at'])]
