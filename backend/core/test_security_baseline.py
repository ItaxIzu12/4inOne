"""Sicherheits-Grundlinie (docs/audits/SECURITY_FOUNDATION_AUDIT.md): Schutzgeländer gegen versehentliche
Verschlechterung – öffentliche Endpunkte, sichere Standards und Djangos Produktionsprüfung."""

import os
import subprocess
import sys
from pathlib import Path

from django.conf import settings
from django.urls import get_resolver
from rest_framework.permissions import AllowAny

BACKEND = Path(__file__).resolve().parents[1]

# Jeder Endpunkt ohne Anmeldung ist bewusst öffentlich und selbst abgesichert (Rate-Limit, signierte Token,
# kein Personenbezug). Neue öffentliche Endpunkte nur nach Prüfung hier eintragen.
PUBLIC_ENDPOINTS = {
    'api/v1/auth/csrf/',
    'api/v1/auth/login/',
    'api/v1/auth/register/',
    'api/v1/auth/refresh/',
    'api/v1/auth/logout/',
    'api/v1/auth/password-reset/request/',
    'api/v1/auth/password-reset/confirm/',
    'api/v1/auth/email/verify/',
    'api/v1/auth/oauth/providers/',
    'api/v1/auth/oauth/pending/',
    'api/v1/auth/oauth/link/',
    'api/v1/auth/oauth/mfa/',
    'api/v1/auth/oauth/<slug:provider>/start/',
    'api/v1/auth/oauth/<slug:provider>/callback/',
    'api/v1/monitoring/config/',
    'api/v1/site/pageview/',
}


def _routes(patterns, prefix=''):
    for pattern in patterns:
        if hasattr(pattern, 'url_patterns'):
            yield from _routes(pattern.url_patterns, prefix + str(pattern.pattern))
        else:
            view = getattr(pattern.callback, 'cls', None) or getattr(pattern.callback, 'view_class', None)
            yield prefix + str(pattern.pattern), view


def test_only_reviewed_endpoints_are_public():
    public = set()
    for route, view in _routes(get_resolver().url_patterns):
        permissions = getattr(view, 'permission_classes', None) or ()
        if any(isinstance(p, type) and issubclass(p, AllowAny) for p in permissions):
            public.add(route)
    assert public == PUBLIC_ENDPOINTS, (
        f'Neu öffentlich: {sorted(public - PUBLIC_ENDPOINTS)}; nicht mehr öffentlich: {sorted(PUBLIC_ENDPOINTS - public)}'
    )


def test_secure_defaults():
    rf = settings.REST_FRAMEWORK
    assert rf['DEFAULT_PERMISSION_CLASSES'] == ('rest_framework.permissions.IsAuthenticated',)
    assert settings.PASSWORD_HASHERS[0].endswith('Argon2PasswordHasher')
    min_length = next(v['OPTIONS']['min_length'] for v in settings.AUTH_PASSWORD_VALIDATORS if 'MinimumLength' in v['NAME'])
    assert min_length >= 12
    jwt = settings.SIMPLE_JWT
    assert jwt['ACCESS_TOKEN_LIFETIME'].total_seconds() <= 15 * 60
    assert jwt['ROTATE_REFRESH_TOKENS'] and jwt['BLACKLIST_AFTER_ROTATION']
    assert not getattr(settings, 'CORS_ALLOW_ALL_ORIGINS', False)
    assert '*' not in settings.CORS_ALLOWED_ORIGINS
    csp = settings.CONTENT_SECURITY_POLICY['DIRECTIVES']
    assert csp['script-src'] == ["'self'"] and csp['frame-ancestors'] == ["'none'"]
    assert settings.ADMIN_URL_PATH.strip('/') != 'admin'


def test_production_deploy_check_has_no_security_warnings():
    """`manage.py check --deploy` mit Produktionswerten (nur Umgebungsvariablen, keine echten Secrets, keine
    Datenbankverbindung nötig): keine Warnung aus Djangos Sicherheitsprüfung (security.W…/E…)."""
    env = {
        **os.environ,
        'DEBUG': 'False',
        'SECRET_KEY': 'test-only-' + 'x' * 60,
        'ALLOWED_HOSTS': 'lumiknot.test',
        'DATABASE_URL': 'postgres://u:p@localhost:5432/unused',
        'BEHIND_PROXY': 'True',
        'EMAIL_HOST': 'smtp.lumiknot.test',
        'RATE_LIMIT_CACHE': 'database',
        'PRIVATE_MEDIA_ROOT': '/srv/test-media',
    }
    result = subprocess.run(
        [sys.executable, 'manage.py', 'check', '--deploy', '--fail-level', 'CRITICAL'],
        cwd=BACKEND, env=env, capture_output=True, text=True, timeout=120,
    )
    output = result.stdout + result.stderr
    assert result.returncode == 0, output
    assert 'security.' not in output, output
    # Ohne eigene Schlüssel für Bordkarten und Ausweise warnt die eigene Prüfung (TRAVEL_SECURITY_FINDINGS.md)
    assert '4inone.W004' in output, output


def _admin_reachable(enabled: bool) -> bool:
    """Lädt die URL-Konfiguration mit ADMIN_ENABLED neu und prüft, ob der Django-Admin-Pfad aufgelöst wird."""
    import importlib

    from django.test import override_settings
    from django.urls import Resolver404, clear_url_caches, resolve

    import config.urls

    try:
        with override_settings(ADMIN_ENABLED=enabled):
            importlib.reload(config.urls)
            clear_url_caches()
            try:
                resolve(f'/{settings.ADMIN_URL_PATH}')
                return True
            except Resolver404:
                return False
    finally:
        importlib.reload(config.urls)
        clear_url_caches()


def test_django_admin_only_when_enabled():
    """Django-Admin ohne zweiten Faktor: in Produktion standardmäßig aus (SECURITY_FOUNDATION_AUDIT M1)."""
    assert _admin_reachable(True) is True
    assert _admin_reachable(False) is False


def test_django_admin_is_off_by_default_in_production():
    env = {**os.environ, 'DEBUG': 'False', 'SECRET_KEY': 'test-only-' + 'x' * 60, 'ALLOWED_HOSTS': 'lumiknot.test',
           'DATABASE_URL': 'postgres://u:p@localhost:5432/unused'}
    env.pop('ADMIN_ENABLED', None)
    code = 'from django.conf import settings; print(settings.ADMIN_ENABLED)'
    result = subprocess.run([sys.executable, 'manage.py', 'shell', '-c', code], cwd=BACKEND, env=env,
                            capture_output=True, text=True, timeout=120)
    assert result.stdout.strip().splitlines()[-1] == 'False', result.stdout + result.stderr
