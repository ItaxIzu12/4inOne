"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.1/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.conf import settings
from django.contrib import admin
from django.urls import include, path

from connections.views import PlanView, SearchView, TodayOverviewView
from datenexport.views import DataExportView
from finanzen.views import OnboardingStatusView
from core.onboarding_views import OnboardingGuideView, OnboardingProfileView
from core.feedback_views import BetaFeedbackView
from core.fx_views import ExchangeRatesView
from core.place_views import PlacesView
from core.invitation_urls import invitation_urlpatterns, notification_urlpatterns

urlpatterns = [
    path('api/v1/onboarding/profile/', OnboardingProfileView.as_view(), name='onboarding-profile'),
    path('api/v1/onboarding/guide/', OnboardingGuideView.as_view(), name='onboarding-guide'),
    # API-Versionierung (ARCHITEKTUR.md, bisher offener Punkt): ALLE
    # bestehenden Endpunkte ziehen gemeinsam auf /api/v1/ um, nicht nur
    # Finanzen — sonst wäre core/auth dauerhaft unversioniert geblieben,
    # während neuere Module schon versioniert sind.
    # DSGVO-Datenexport (eigene App, liest aus allen Bereichen) — vor dem auth-Include, gleiche Adressfamilie
    path('api/v1/auth/export/', DataExportView.as_view(), name='auth-data-export'),
    path('api/v1/auth/', include('core.auth_urls')),
    path('api/v1/finanzen/private/', include('finanzen.private_urls')),
    path('api/v1/finanzen/', include('finanzen.urls')),
    path('api/v1/household/', include('core.household_urls')),
    path('api/v1/contacts/', include('core.contact_urls')),
    path('api/v1/invitations/', include(invitation_urlpatterns)),
    path('api/v1/notifications/', include(notification_urlpatterns)),
    path('api/v1/push/', include('core.push_urls')),
    path('api/v1/organisation/', include('organisation.urls')),
    path('api/v1/reisen/', include('reisen.urls')),
    path('api/v1/connections/', include('connections.urls')),
    path('api/v1/today/', TodayOverviewView.as_view(), name='today-overview'),
    path('api/v1/plan/', PlanView.as_view(), name='plan-overview'),
    path('api/v1/search/', SearchView.as_view(), name='global-search'),
    path('api/v1/fx/rates/', ExchangeRatesView.as_view(), name='fx-rates'),
    path('api/v1/places/', PlacesView.as_view(), name='places'),
    path('api/v1/feedback/', BetaFeedbackView.as_view(), name='beta-feedback'),
    path('api/v1/haushalt/', include('haushalt.urls')),
    # Admin-Panel und Fehlerberichte (monitoring/, docs/MONITORING.md)
    path('api/v1/', include('monitoring.urls')),
    # Öffentliche Website ohne Anmeldung: cookielose Besucherzählung
    path('api/v1/site/', include('website.urls')),
    # OnboardingStatusView liegt in finanzen/views.py (braucht Transaction/
    # Category von dort), ist aber kein finanzen-spezifischer Endpunkt —
    # daher direkt hier verdrahtet statt in finanzen/urls.py, und unter
    # einem neutralen Pfad statt /api/v1/finanzen/... gemountet.
    path('api/v1/onboarding/status/', OnboardingStatusView.as_view(), name='onboarding-status'),
]

# Django-Admin nur, wenn ADMIN_ENABLED (Standard: nur in der Entwicklung, settings.py). Pfad aus ADMIN_URL_PATH (.env),
# NICHT hart als 'admin/' — siehe ARCHITEKTUR.md §3.4 (Standardziel automatisierter Scanner).
if settings.ADMIN_ENABLED:
    urlpatterns.insert(0, path(settings.ADMIN_URL_PATH, admin.site.urls))
