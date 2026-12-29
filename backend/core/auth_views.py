import hashlib
import logging
import secrets

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.mail import send_mail
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from django.middleware.csrf import get_token
from rest_framework import serializers, status
from rest_framework.exceptions import Throttled
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken, TokenBackendError, TokenError
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenRefreshSerializer
from rest_framework.permissions import IsAuthenticated
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.settings import api_settings as jwt_settings
from rest_framework_simplejwt.utils import get_md5_hash_password

from core import auth_events
from core.mfa_views import MfaVerifyRateThrottle, user_has_mfa_enabled, verify_mfa_code
from core.models import Household, HouseholdMembership, PasswordResetToken, UserSession
from core.throttling import LocalCacheThrottle
from .currencies import CURRENCY_CHOICES
from .holidays import FEDERAL_STATES
from .models import UserPreference, external_places_for, favorites_for, federal_state_for, home_currency_for, reminder_email_for, start_view_for, week_start_for

REFRESH_COOKIE_NAME = 'refresh_token'
PASSWORD_RESET_TOKEN_LIFETIME = timezone.timedelta(minutes=30)
logger = logging.getLogger(__name__)

# ARCHITEKTUR.md §3.1: JWTs NICHT in localStorage/sessionStorage. Das
# Refresh-Token wird ausschließlich als httpOnly/Secure/SameSite=Strict-
# Cookie gesetzt — clientseitiges JavaScript kann es dadurch selbst bei
# einer XSS-Lücke nicht auslesen. Das Access-Token darf im Body zurück,
# das Frontend hält es nur im Speicher (kein persistenter Storage).
REFRESH_COOKIE_KWARGS = {
    'httponly': True,
    'secure': not settings.DEBUG,
    'samesite': 'Strict',
    'path': '/api/v1/auth/',
}


def _set_refresh_cookie(response: Response, refresh: RefreshToken, *, remember: bool = True) -> None:
    # remember=False (Checkbox "Angemeldet bleiben" abgewählt): Cookie ohne
    # max_age setzen -> Session-Cookie, das der Browser beim Schließen
    # verwirft. Als Claim im Token selbst gespeichert, damit die Wahl auch
    # nach einer Rotation durch RefreshView erhalten bleibt (SimpleJWT
    # mutiert bei ROTATE_REFRESH_TOKENS nur jti/iat/exp, andere Claims
    # bleiben unverändert bestehen).
    refresh['remember'] = remember
    cookie_kwargs = dict(REFRESH_COOKIE_KWARGS)
    if remember:
        cookie_kwargs['max_age'] = int(refresh.lifetime.total_seconds())
    response.set_cookie(REFRESH_COOKIE_NAME, str(refresh), **cookie_kwargs)


def _start_session(request, user, refresh: RefreshToken, mfa_verified: bool = False) -> None:
    """Merkt sich das angemeldete Gerät. Die Sitzungs-ID steckt als Claim im Refresh-Token und bleibt bei jeder
    Rotation gleich; nur `current_jti` wandert mit (siehe RefreshView)."""
    sid = secrets.token_hex(16)
    refresh['sid'] = sid
    UserSession.objects.create(
        user=user,
        sid=sid,
        current_jti=str(refresh['jti']),
        user_agent=(request.META.get('HTTP_USER_AGENT') or '')[:300],
        last_seen=timezone.now(),
        mfa_verified=mfa_verified,
    )


def _session_id_from_cookie(request) -> str | None:
    """Die `sid` des Geräts, von dem die Anfrage kommt — aus dem Refresh-Cookie (auch wenn es schon abgelaufen ist)."""
    raw = request.COOKIES.get(REFRESH_COOKIE_NAME)
    if not raw:
        return None
    try:
        return RefreshToken(raw).payload.get('sid')
    except TokenError:
        return None


def _user_payload(user) -> dict:
    """Für die Begrüßung/Initialen im Frontend (Header, Dashboard) — bewusst
    nur Name/E-Mail, Heimatwährung (Umrechnungen in Reisen) und die Erinnerungs-Einstellung (Datenminimierung)."""
    from core.email_verification import is_verified

    return {
        'name': user.first_name,
        'email': user.email,
        'home_currency': home_currency_for(user),
        # O1: Erinnerung per E-Mail ('off' | 'daily' | 'weekly').
        'reminder_email': reminder_email_for(user),
        # D41: weltweite Ortssuche – None (noch nicht gefragt), False, True.
        'external_places': external_places_for(user),
        # Planner Phase 05: erster Wochentag im Kalender (1 = Montag, 6 = Samstag, 7 = Sonntag).
        'week_start': week_start_for(user),
        # Travel E3: Bundesland für Feiertage ('' = nicht angegeben).
        'federal_state': federal_state_for(user),
        # D42: Favoriten der Navigation (None = Standard der App).
        'favorites': favorites_for(user),
        'start_view': start_view_for(user),
        # Ob Kontakt-Einladungen schon in der App erscheinen dürfen (core/email_verification.py).
        'email_verified': is_verified(user),
        # Admin-Panel (monitoring/): nur der Schalter fürs Menü — die Rechte prüft jeder Admin-Endpunkt selbst.
        'is_admin': bool(user.is_staff and user.is_active),
        # Konto löschen: mit Passwort bestätigen — oder, bei Konten nur über Google/Apple, mit der E-Mail-Adresse.
        'has_password': user.has_usable_password(),
    }


class RegisterRateThrottle(LocalCacheThrottle):
    """Max. 3 Registrierungen pro Stunde pro IP gegen automatisiertes
    Fake-Konto-Spam. Rate kommt aus DEFAULT_THROTTLE_RATES['register']
    (settings.py)."""

    scope = 'register'


class LoginRateThrottle(LocalCacheThrottle):
    """Max. 5 Versuche pro Minute pro IP+E-Mail-Kombination — bewusst
    ZUSÄTZLICH zu django-axes: Axes sperrt erst nach AXES_FAILURE_LIMIT
    fehlgeschlagenen Versuchen für AXES_COOLOFF_TIME (aktuell 1 Stunde,
    siehe settings.py); dieses Rate-Limit bremst dagegen JEDEN Versuch
    (auch erfolgreiche) schon vorher über ein kurzes 1-Minuten-Fenster —
    schützt zusätzlich vor sehr schnellem Credential-Stuffing gegen EIN
    bekanntes Konto, bevor Axes überhaupt zu greifen beginnt. Schlüssel ist
    IP+E-Mail statt nur IP, damit mehrere echte Nutzer:innen hinter
    derselben IP/demselben NAT (z. B. Firmen-WLAN) sich nicht gegenseitig
    aussperren — ein Angreifer, der viele verschiedene E-Mail-Adressen von
    einer IP aus durchprobiert, wird stattdessen von Axes' IP-basiertem
    Anteil an AXES_LOCKOUT_PARAMETERS erfasst, nicht von diesem Limit."""

    scope = 'login'

    def get_cache_key(self, request, view):
        raw_email = request.data.get('email')
        email = raw_email.strip().lower() if isinstance(raw_email, str) else ''
        ident = f'{self.get_ident(request)}:{email}'
        return self.cache_format % {'scope': self.scope, 'ident': ident}


class DeleteAccountRateThrottle(LocalCacheThrottle):
    """Konto löschen bestätigt das Passwort — wie die Anmeldung begrenzt (Scope „login“), je Konto, damit dieser Weg
    nicht zum Durchprobieren von Passwörtern taugt."""

    scope = 'login'

    def get_cache_key(self, request, view):
        return self.cache_format % {'scope': 'delete_account', 'ident': request.user.pk}


class PasswordResetRateThrottle(LocalCacheThrottle):
    """Max. 5 Anfragen pro Stunde pro IP — verhindert, dass der
    Reset-Endpunkt selbst (der absichtlich für jede E-Mail identisch
    antwortet, siehe PasswordResetRequestView) als Spam-/Enumeration-
    Werkzeug in großer Zahl missbraucht wird."""

    scope = 'password_reset'


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)  # wie User.email; SQLite prüft die Länge sonst nicht
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=1024)
    name = serializers.CharField(max_length=150, min_length=2)
    confirm_password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=1024)
    accept_privacy = serializers.BooleanField()

    def validate(self, attrs):
        if attrs['password'] != attrs['confirm_password']:
            raise serializers.ValidationError({'confirm_password': 'Die Passwörter stimmen nicht überein.'})
        # Name und E-Mail dürfen nicht im Passwort stecken (core/validators.py) — dafür ein ungespeicherter Nutzer.
        candidate = get_user_model()(email=attrs['email'], username=attrs['email'], first_name=attrs['name'])
        try:
            validate_password(attrs['password'], user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({'password': exc.messages}) from exc
        if not attrs['accept_privacy']:
            raise serializers.ValidationError({'accept_privacy': 'Bitte bestätige die Nutzungsbedingungen und den Datenschutz.'})
        return attrs

    # Optional: leer -> Fallback-Name in RegisterView.post() (nicht hier im
    # Serializer, weil der Fallback von einem ANDEREN Feld (name/email)
    # abhängt, nicht validierbar auf Feldebene).
    household_name = serializers.CharField(max_length=120, required=False, allow_blank=True)

    def validate_email(self, value: str) -> str:
        User = get_user_model()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError('E-Mail-Adresse wird bereits verwendet.')
        return value


def create_account(email: str, password: str | None, name: str = '', household_name: str = ''):
    """Neues Konto samt eigenem Haushalt (ADMIN) — atomar: entweder alles oder nichts, sonst bliebe ein Nutzer ohne
    Haushalt zurück. Registrierung mit Passwort und Anmeldung über Google/Apple (core/social_views.py, dann ohne
    Passwort = unbrauchbares Passwort, setzbar über „Passwort vergessen“) nutzen denselben Weg.

    household_name optional (Feld „Wie soll dein Haushalt heißen?“): leer → „Haushalt von <Name>“, nie ein leerer oder
    rein technischer Name."""
    User = get_user_model()
    with transaction.atomic():
        user = User.objects.create_user(username=email, email=email, password=password, first_name=name[:150])
        if password is None:
            user.set_unusable_password()
            user.save(update_fields=['password'])
        fallback_source = name or email.split('@')[0]
        household = Household.objects.create(name=(household_name or '').strip() or f'Haushalt von {fallback_source}')
        HouseholdMembership.objects.create(user=user, household=household, role=HouseholdMembership.Role.ADMIN)
    return user


@method_decorator(csrf_protect, name='dispatch')
class RegisterView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [RegisterRateThrottle]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        user = create_account(data['email'], data['password'], data.get('name', ''), data.get('household_name', ''))

        from core.email_verification import send_verification_mail

        send_verification_mail(user)
        auth_events.emit(auth_events.REGISTERED, request, user)
        refresh = RefreshToken.for_user(user)
        _start_session(request, user, refresh)
        response = Response(
            {'access': str(refresh.access_token), 'user': _user_payload(user)}, status=status.HTTP_201_CREATED
        )
        _set_refresh_cookie(response, refresh)
        return response


class LoginInputSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(trim_whitespace=False, max_length=1024)
    remember = serializers.BooleanField(default=True)


@method_decorator(csrf_protect, name='dispatch')
class LoginView(APIView):
    """Login per E-Mail + Passwort.

    Übersetzt 'email' auf das intern von Django genutzte USERNAME_FIELD
    ('username' — siehe RegisterView, dort wird username=email gesetzt) und
    reicht den request explizit im Serializer-Kontext durch. Letzteres ist
    kein Stildetail: TokenObtainPairSerializer.validate() liest
    self.context['request'] aus und gibt es an authenticate() weiter — nur
    dann kann AxesStandaloneBackend (AUTHENTICATION_BACKENDS) den
    Login-Versuch der anfragenden IP zuordnen und mitzählen. Ohne request
    im Kontext greift die Axes-Sperre nach AXES_FAILURE_LIMIT NICHT.
    """

    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]

    def post(self, request):
        credentials_input = LoginInputSerializer(data=request.data)
        credentials_input.is_valid(raise_exception=True)
        login_data = credentials_input.validated_data
        email = login_data['email']
        existing_user = get_user_model().objects.filter(email__iexact=email).first()
        credentials = {
            'username': existing_user.username if existing_user else email,
            'password': login_data['password'],
        }
        serializer = TokenObtainPairSerializer(data=credentials, context={'request': request})
        serializer.is_valid(raise_exception=True)
        user = serializer.user

        # SCHRITT 5 (MFA): wenn für diesen Nutzer aktiviert (core/mfa_views.py),
        # verlangt der Login-Endpunkt einen zusätzlichen Schritt, BEVOR
        # Access-/Refresh-Token ausgestellt werden. Das vom Serializer oben
        # bereits erzeugte Token-Paar bleibt in diesem Fall unbenutzt/nie
        # übertragen und verfällt regulär mit seiner Lifetime — es gibt in
        # SimpleJWT keinen Weg, Zugangsdaten zu prüfen, ohne dabei Tokens zu
        # erzeugen.
        mfa_verified = False
        if user_has_mfa_enabled(user):
            mfa_code = request.data.get('mfa_code')
            if not mfa_code:
                return Response({'mfa_required': True})

            # Eigenes, STRENGERES Rate-Limit als das allgemeine Login-Limit
            # oben (siehe MfaVerifyRateThrottle-Docstring) — manuell geprüft,
            # weil DRFs throttle_classes nicht davon abhängig gemacht werden
            # kann, ob request.data ein mfa_code-Feld enthält.
            mfa_throttle = MfaVerifyRateThrottle()
            if not mfa_throttle.allow_request(request, self):
                raise Throttled(wait=mfa_throttle.wait())

            if not verify_mfa_code(user, mfa_code):
                auth_events.emit(auth_events.MFA_FAILED, request, user)
                return Response({'detail': 'Der Code ist ungültig oder abgelaufen.'}, status=401)
            mfa_verified = True

        remember = login_data['remember']
        refresh = RefreshToken(serializer.validated_data['refresh'])
        _start_session(request, user, refresh, mfa_verified=mfa_verified)
        auth_events.emit(auth_events.LOGIN_SUCCEEDED, request, user)
        # Access-Token erst NACH _start_session ableiten, damit es die Sitzungs-ID trägt (core/authentication.py):
        # Abmelden entwertet es dann sofort, nicht erst nach Ablauf.
        response = Response({'access': str(refresh.access_token), 'user': _user_payload(user)})
        _set_refresh_cookie(response, refresh, remember=remember)
        return response


def _end_session_of_rotated_token(raw_token: str) -> None:
    """Abmelden mit einem schon rotierten (gesperrten) Token – der Browser hat die Antwort der Rotation verloren
    (Planner Phase 11, R1). Bei gültiger Signatur endet die Sitzung trotzdem: ihr aktuelles Token wird gesperrt und
    die Sitzung gelöscht, damit auch die Gnadenfrist sie nicht wiederbelebt."""
    try:
        presented = RefreshToken(raw_token, verify=False)
        presented.get_token_backend().decode(raw_token, verify=True)
        presented.verify_token_type()
    except (TokenError, TokenBackendError):
        return
    session = UserSession.objects.filter(sid=presented.get('sid'), user_id=presented.get('user_id')).first()
    if session is not None:
        _revoke(session)


def _refresh_response(refresh: RefreshToken, user) -> Response:
    """Antwort mit Access-Token, Profil und Refresh-Cookie – gemeinsam für Rotation und Gnadenfrist."""
    response = Response({'access': str(refresh.access_token), 'user': _user_payload(user)})
    cookie_kwargs = dict(REFRESH_COOKIE_KWARGS)
    if bool(refresh.get('remember', True)):
        cookie_kwargs['max_age'] = int(refresh.lifetime.total_seconds())
    response.set_cookie(REFRESH_COOKIE_NAME, str(refresh), **cookie_kwargs)
    return response


def _graced_refresh(raw_token: str) -> Response | None:
    """Gnadenfrist für das gerade rotierte Refresh-Token (Planner Phase 11, R1).

    Lädt der Browser die Seite neu, während die Antwort einer Rotation unterwegs ist, verwirft er das neue Cookie und
    schickt beim nächsten Mal das alte – bisher war die Person dann abgemeldet. Kommt genau das unmittelbar vorige
    Token der Sitzung binnen REFRESH_REUSE_GRACE_SECONDS nach der Rotation, erhält der Browser das **aktuelle** Token
    der Sitzung noch einmal (kein neues: so entsteht kein zusätzliches gültiges Token, und zwei Tabs im Wettlauf
    sperren sich nicht gegenseitig). Sonst None → wie bisher 401.

    Bedingungen: Signatur und Ablauf gültig, Typ refresh, Sitzung besteht noch (Abmelden/Gerät abmelden löschen sie),
    Passwort unverändert, Konto aktiv, aktuelles Token der Sitzung weder gesperrt noch abgelaufen. Die Frist läuft ab
    der Rotation und wird nicht verlängert."""
    grace = getattr(settings, 'REFRESH_REUSE_GRACE_SECONDS', 0)
    if grace <= 0:
        return None
    try:
        presented = RefreshToken(raw_token, verify=False)
        presented.get_token_backend().decode(raw_token, verify=True)  # Signatur und Ablauf prüfen
        presented.verify_token_type()
    except (TokenError, TokenBackendError):
        return None
    sid, jti = presented.get('sid'), presented.get(jwt_settings.JTI_CLAIM)
    if not sid or not jti:
        return None
    session = UserSession.objects.select_related('user').filter(sid=sid, user_id=presented.get('user_id')).first()
    if (
        session is None or session.previous_jti != str(jti) or session.rotated_at is None
        or timezone.now() - session.rotated_at > timezone.timedelta(seconds=grace)
    ):
        return None
    user = session.user
    if not user.is_active or presented.get(jwt_settings.REVOKE_TOKEN_CLAIM) != get_md5_hash_password(user.password):
        return None
    current = OutstandingToken.objects.filter(jti=session.current_jti, user=user).first()
    if current is None:
        return None
    try:
        refresh = RefreshToken(current.token)  # prüft Sperre und Ablauf des aktuellen Tokens
    except TokenError:
        return None
    UserSession.objects.filter(pk=session.pk).update(last_seen=timezone.now())
    logger.info('Refresh in der Gnadenfrist: Sitzung %s erhält ihr aktuelles Token erneut', session.pk)
    return _refresh_response(refresh, user)


@method_decorator(csrf_protect, name='dispatch')
class RefreshView(APIView):
    """Liest das Refresh-Token aus dem httpOnly-Cookie statt aus dem
    Request-Body — das Frontend schickt es nie explizit mit, der Browser
    hängt das Cookie automatisch an (siehe REFRESH_COOKIE_KWARGS)."""

    permission_classes = [AllowAny]

    def post(self, request):
        raw_token = request.COOKIES.get(REFRESH_COOKIE_NAME)
        if not raw_token:
            return Response(
                {'detail': 'Kein Refresh-Token vorhanden.'}, status=status.HTTP_401_UNAUTHORIZED
            )

        # TokenRefreshSerializer übernimmt Rotation + Blacklisting des alten
        # Tokens gemäß ROTATE_REFRESH_TOKENS/BLACKLIST_AFTER_ROTATION
        # (settings.py) — dadurch wird ein altes Refresh-Token serverseitig
        # ungültig, sobald ein neues ausgestellt wurde.
        serializer = TokenRefreshSerializer(data={'refresh': raw_token})
        try:
            old_refresh = RefreshToken(raw_token)
            token_user = get_user_model().objects.filter(pk=old_refresh.get('user_id')).first()
            if token_user is None or old_refresh.get(jwt_settings.REVOKE_TOKEN_CLAIM) != get_md5_hash_password(token_user.password):
                raise InvalidToken('Die Sitzung ist abgelaufen. Bitte erneut anmelden.')
            serializer.is_valid(raise_exception=True)
        except TokenError as exc:
            graced = _graced_refresh(raw_token)
            if graced is None:
                raise InvalidToken('Die Sitzung ist abgelaufen. Bitte erneut anmelden.') from exc
            return graced

        payload = {'access': serializer.validated_data['access']}
        new_refresh_str = serializer.validated_data.get('refresh')

        remember = True
        if new_refresh_str:
            # Claims (user_id, 'remember') aus dem NEUEN, rotierten Token
            # lesen — NICHT aus raw_token: das ist durch is_valid() oben
            # bereits geblacklistet (ROTATE_REFRESH_TOKENS +
            # BLACKLIST_AFTER_ROTATION, settings.py), und RefreshToken(...)
            # prüft beim Dekodieren den Blacklist-Status mit (BlacklistMixin)
            # — ein erneutes RefreshToken(raw_token) hier würde mit
            # TokenError('Token is blacklisted') abbrechen.
            #
            # Frontend braucht Name/E-Mail auch nach einem reinen Refresh
            # (z. B. nach Tab-Schließen+Neuladen ohne erneuten Login) — sonst
            # bleibt AuthService.currentUser() leer und der Header zeigt zwar
            # das Profil-Icon, aber ohne Initialen.
            new_refresh = RefreshToken(new_refresh_str)
            user = get_user_model().objects.get(pk=new_refresh.payload.get('user_id'))
            if new_refresh.payload.get('sid'):
                now = timezone.now()
                UserSession.objects.filter(sid=new_refresh.payload['sid'], user=user).update(
                    current_jti=str(new_refresh['jti']), last_seen=now,
                    previous_jti=str(old_refresh['jti']), rotated_at=now,  # Gnadenfrist, siehe _graced_refresh
                )
            payload['user'] = _user_payload(user)
            remember = bool(new_refresh.get('remember', True))

        response = Response(payload)

        if new_refresh_str:
            cookie_kwargs = dict(REFRESH_COOKIE_KWARGS)
            if remember:
                cookie_kwargs['max_age'] = int(new_refresh.lifetime.total_seconds())
            response.set_cookie(REFRESH_COOKIE_NAME, new_refresh_str, **cookie_kwargs)
        return response


@method_decorator(csrf_protect, name='dispatch')
class LogoutView(APIView):
    """Beendet die Sitzung dieses Geräts. Identifiziert über das httpOnly-Refresh-Cookie (CSRF-geschützt), damit
    Abmelden auch mit abgelaufenem Access-Token zuverlässig funktioniert."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        raw_token = request.COOKIES.get(REFRESH_COOKIE_NAME)
        if raw_token:
            try:
                token = RefreshToken(raw_token)
                UserSession.objects.filter(sid=token.payload.get('sid'), user_id=token.payload.get('user_id')).delete()
                token.blacklist()
            except TokenError:
                _end_session_of_rotated_token(raw_token)

        response = Response(status=status.HTTP_204_NO_CONTENT)
        response.delete_cookie(REFRESH_COOKIE_NAME, path=REFRESH_COOKIE_KWARGS['path'])
        return response


def hash_reset_token(raw: str) -> str:
    """Reset-Links werden nur als SHA-256 gespeichert: ein Datenbank-Auszug enthält keine nutzbaren Links."""
    return hashlib.sha256(str(raw).encode()).hexdigest()


def _send_password_reset_mail(user, token: str) -> None:
    """Schickt den Reset-Link. Fehler beim Versand ändern die Antwort nicht (sonst Account-Enumeration)."""
    # Token im Fragment: wird nie an einen Server geschickt (keine Zugriffsprotokolle, kein Referer).
    link = f'{settings.FRONTEND_URL}/passwort-zuruecksetzen#token={token}'
    minutes = int(PASSWORD_RESET_TOKEN_LIFETIME.total_seconds() // 60)
    body = (
        'Hallo,\n\n'
        'für dein Lumiknot-Konto wurde ein neues Passwort angefordert.\n\n'
        f'Neues Passwort festlegen: {link}\n\n'
        f'Der Link gilt {minutes} Minuten und funktioniert nur einmal. '
        'Danach wirst du auf allen Geräten abgemeldet.\n\n'
        'Warst du das nicht, ignoriere diese E-Mail einfach. Dein Passwort bleibt unverändert.\n'
    )
    try:
        send_mail('Dein Link zum Zurücksetzen des Passworts', body, settings.DEFAULT_FROM_EMAIL, [user.email])
    except Exception:  # E-Mail-Server nicht erreichbar o. Ä. — nicht nach außen sichtbar
        logger.exception('Passwort-Reset-E-Mail konnte nicht gesendet werden')


class PasswordResetRequestView(APIView):
    """Passwort-Reset anstoßen (ARCHITEKTUR.md §3.6 "Account-Recovery").

    Die Antwort ist UNABHÄNGIG davon, ob zur eingegebenen E-Mail-Adresse ein
    Konto existiert, textlich identisch — sonst ließe sich über
    Antwortunterschiede (z. B. "E-Mail nicht gefunden" vs. "E-Mail
    gesendet") erraten, welche E-Mail-Adressen registriert sind (Account-
    Enumeration). Der Code-Pfad ist für beide Fälle bewusst so ähnlich wie
    möglich gehalten (dieselbe DB-Abfrage, derselbe Rückgabewert) — eine
    zusätzliche künstliche Verzögerung wird hier NICHT eingebaut, weil sie
    fragil ist (falsche Konstante verschiebt das Leck nur) und die
    eigentliche Absicherung die identische Antwort selbst ist.
    """

    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetRateThrottle]

    def post(self, request):
        email = request.data.get('email', '')
        serializers.EmailField().run_validation(email)

        user = get_user_model().objects.filter(email__iexact=email).first()
        if user is not None:
            raw_token = secrets.token_urlsafe(32)
            PasswordResetToken.objects.create(
                user=user,
                token=hash_reset_token(raw_token),  # nur der Hash liegt in der Datenbank
                expires_at=timezone.now() + PASSWORD_RESET_TOKEN_LIFETIME,
            )
            _send_password_reset_mail(user, raw_token)
            auth_events.emit(auth_events.PASSWORD_RESET_REQUESTED, request, user)

        return Response(
            {'detail': 'Falls ein Konto mit dieser E-Mail-Adresse existiert, wurde eine Nachricht versendet.'}
        )


class PasswordResetConfirmView(APIView):
    """Schließt den Passwort-Reset-Flow ab: prüft das Token aus
    PasswordResetRequestView und setzt bei Erfolg das neue Passwort.

    Anders als beim Request-Endpunkt ist hier KEINE Enumeration-sichere
    Antwort nötig — wer ein gültiges Token besitzt, hat die E-Mail bereits
    erhalten (das Token selbst ist der Nachweis, nicht die E-Mail-Adresse).
    Ein ungültiges/abgelaufenes/bereits genutztes Token bekommt deshalb
    einfach eine normale 400-Fehlermeldung.
    """

    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetRateThrottle]

    def post(self, request):
        token = request.data.get('token', '')
        password = request.data.get('password', '')

        reset_token = (
            PasswordResetToken.objects.filter(token=hash_reset_token(token), used_at__isnull=True)
            .select_related('user')
            .first()
        )
        if reset_token is None or reset_token.expires_at < timezone.now():
            return Response({'detail': 'Der Reset-Link ist ungültig oder abgelaufen.'}, status=400)

        try:
            validate_password(password, user=reset_token.user)
        except DjangoValidationError as exc:
            return Response({'password': exc.messages}, status=400)

        with transaction.atomic():
            # Bedingtes UPDATE schützt auch unter SQLite vor Wiederverwendung.
            reset_token.user = get_user_model().objects.select_for_update().get(pk=reset_token.user_id)
            now = timezone.now()
            if not PasswordResetToken.objects.filter(
                pk=reset_token.pk, used_at__isnull=True, expires_at__gt=now,
            ).update(used_at=now):
                return Response({'detail': 'Der Reset-Link ist ungültig oder abgelaufen.'}, status=400)
            reset_token.user.set_password(password)
            reset_token.user.save(update_fields=['password'])
            PasswordResetToken.objects.filter(user=reset_token.user, used_at__isnull=True).update(used_at=now)
            for outstanding in OutstandingToken.objects.filter(user=reset_token.user):
                BlacklistedToken.objects.get_or_create(token=outstanding)
            UserSession.objects.filter(user=reset_token.user).delete()

        auth_events.emit(auth_events.PASSWORD_RESET_COMPLETED, request, reset_token.user)
        return Response({'detail': 'Passwort erfolgreich geändert.'})


class CsrfTokenView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        response = Response({'csrfToken': get_token(request)})
        response['Cache-Control'] = 'no-store'
        return response


def _revoke(session: UserSession) -> None:
    """Sperrt das aktuelle Refresh-Token des Geräts (es kann sich nicht mehr erneuern) und vergisst die Sitzung.
    Ein schon ausgestelltes Access-Token gilt noch bis zu seinem Ablauf (15 Minuten)."""
    outstanding = OutstandingToken.objects.filter(jti=session.current_jti, user=session.user).first()
    if outstanding:
        BlacklistedToken.objects.get_or_create(token=outstanding)
    session.delete()


def _alive_sessions(user):
    """Die Sitzungen des Nutzers, deren Refresh-Token noch gilt; abgelaufene oder gesperrte werden aufgeräumt."""
    alive = []
    for session in UserSession.objects.filter(user=user):
        outstanding = OutstandingToken.objects.filter(jti=session.current_jti, user=user).first()
        gone = (
            outstanding is None
            or outstanding.expires_at <= timezone.now()
            or BlacklistedToken.objects.filter(token=outstanding).exists()
        )
        if gone:
            session.delete()
        else:
            alive.append(session)
    return alive


class SessionListView(APIView):
    """Aktive Sitzungen (Geräte) des angemeldeten Nutzers. `DELETE` meldet alle ANDEREN Geräte ab."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        current = _session_id_from_cookie(request)
        sessions = _alive_sessions(request.user)
        return Response(
            [
                {
                    'id': s.sid,
                    'device': s.user_agent,
                    'created_at': s.created_at,
                    'last_seen': s.last_seen,
                    'current': s.sid == current,
                }
                for s in sorted(sessions, key=lambda s: s.last_seen, reverse=True)
            ]
        )

    def delete(self, request):
        current = _session_id_from_cookie(request)
        for session in _alive_sessions(request.user):
            if session.sid != current:
                _revoke(session)
        return Response(status=status.HTTP_204_NO_CONTENT)


class SessionDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, sid):
        if sid == _session_id_from_cookie(request):
            return Response({'detail': 'Dieses Gerät meldest du mit „Abmelden“ ab.'}, status=status.HTTP_400_BAD_REQUEST)
        session = UserSession.objects.filter(user=request.user, sid=sid).first()
        if session is None:
            return Response(status=status.HTTP_404_NOT_FOUND)
        _revoke(session)
        return Response(status=status.HTTP_204_NO_CONTENT)


# Mehr passt nicht übersichtlich in die Seitenleiste (Frontend: shared/features/navigation/favorites.service.ts).
FAVORITES_MAX = 8


class ProfileSerializer(serializers.Serializer):
    name = serializers.CharField(min_length=2, max_length=150, required=False)
    home_currency = serializers.ChoiceField(choices=CURRENCY_CHOICES, required=False)
    reminder_email = serializers.ChoiceField(choices=UserPreference.ReminderEmail.choices, required=False)
    external_places = serializers.BooleanField(required=False)
    week_start = serializers.ChoiceField(choices=UserPreference.WeekStart.choices, required=False)
    federal_state = serializers.ChoiceField(choices=FEDERAL_STATES, required=False, allow_blank=True)
    # Nur die Form wird geprüft: welche Funktionen es gibt, weiß die App; unbekannte Schlüssel zeigt sie nicht an.
    favorites = serializers.ListField(
        child=serializers.RegexField(r'^[a-z0-9-]{1,40}\Z', trim_whitespace=False), required=False, allow_null=True, max_length=FAVORITES_MAX
    )

    start_view = serializers.ChoiceField(choices=UserPreference.StartView.choices, required=False)

    def validate_favorites(self, value):
        return list(dict.fromkeys(value)) if value is not None else None

    def validate(self, attrs):
        if not attrs:
            raise serializers.ValidationError('Nichts zu speichern.')
        return attrs


class ProfileView(APIView):
    """Eigener Name und E-Mail. Der Name ist änderbar; die E-Mail-Adresse ist zugleich der Benutzername und braucht
    eine Bestätigung, deshalb nur lesbar."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(_user_payload(request.user))

    def patch(self, request):
        serializer = ProfileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if 'name' in data:
            request.user.first_name = data['name'].strip()
            request.user.save(update_fields=['first_name'])
        if 'home_currency' in data:
            UserPreference.objects.update_or_create(user=request.user, defaults={'home_currency': data['home_currency']})
        if 'reminder_email' in data:
            UserPreference.objects.update_or_create(user=request.user, defaults={'reminder_email': data['reminder_email']})
        if 'external_places' in data:
            UserPreference.objects.update_or_create(user=request.user, defaults={'external_places': data['external_places']})
        if 'week_start' in data:
            UserPreference.objects.update_or_create(user=request.user, defaults={'week_start': data['week_start']})
        if 'federal_state' in data:
            UserPreference.objects.update_or_create(user=request.user, defaults={'federal_state': data['federal_state']})
        if 'favorites' in data:
            UserPreference.objects.update_or_create(user=request.user, defaults={'favorites': data['favorites']})
        if 'start_view' in data:
            UserPreference.objects.update_or_create(user=request.user, defaults={'start_view': data['start_view']})
        return Response(_user_payload(request.user))

    def get_throttles(self):
        return [DeleteAccountRateThrottle()] if self.request.method == 'DELETE' else super().get_throttles()

    def delete(self, request):
        """Löscht das eigene Konto endgültig — nur mit erneuter Bestätigung (seit 21.11.2026): das Passwort, bei
        Konten nur über Google/Apple (kein Passwort) die eigene E-Mail-Adresse. Ein kurz unbeaufsichtigtes, angemeldetes
        Gerät reicht so nicht, um alle Daten unwiderruflich zu löschen. Begrenzt wie die Anmeldung
        (DeleteAccountRateThrottle).

        Alles, was über eine FK mit on_delete=CASCADE am User hängt, verschwindet durch Djangos ORM automatisch
        mit (Reisen, Kontakte, Haushaltsmitgliedschaften, Sitzungen, Tokens, …) — kein Modell im Projekt verwendet
        PROTECT auf einer User-FK. Ein Haushalt/eine Reise mit weiteren Mitgliedern bleibt für diese bestehen;
        nur die eigene Mitgliedschaft/die eigenen Reisen verschwinden (siehe reisen/models.py Trip.owner).
        """
        user = request.user
        if user.has_usable_password():
            password = request.data.get('password')
            if not isinstance(password, str) or not password or not user.check_password(password):
                return Response({'password': ['Das Passwort stimmt nicht.']}, status=status.HTTP_400_BAD_REQUEST)
        else:
            confirm = request.data.get('confirm_email')
            if not isinstance(confirm, str) or confirm.strip().lower() != (user.email or '').strip().lower():
                return Response(
                    {'confirm_email': ['Bitte gib zur Bestätigung deine E-Mail-Adresse ein.']},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        with transaction.atomic():
            user.delete()
        response = Response(status=status.HTTP_204_NO_CONTENT)
        response.delete_cookie(REFRESH_COOKIE_NAME, path=REFRESH_COOKIE_KWARGS['path'])
        return response
