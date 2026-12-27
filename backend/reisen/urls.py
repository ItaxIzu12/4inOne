from django.urls import include, path

import core.converters  # noqa: F401 – registriert <id:…>
from rest_framework.routers import SimpleRouter

from .document_views import ChecklistTemplateViewSet, TravelDocumentViewSet
from .draft_views import TripDraftViewSet
from .idea_views import TripIdeaViewSet
from .own_reminder_views import TripReminderViewSet
from .reminder_views import ReminderSettingsView

from .views import (
    PackingItemViewSet,
    TripBookingViewSet,
    TripBudgetCategoryViewSet,
    TripEventViewSet,
    TripExpenseViewSet,
    TripParticipantViewSet,
    TripSettlementViewSet,
    TripTaskViewSet,
    TripViewSet,
)

router = SimpleRouter()
router.register('trips', TripViewSet, basename='reisen-trip')
router.register('packing-items', PackingItemViewSet, basename='reisen-packing-item')
router.register('tasks', TripTaskViewSet, basename='reisen-task')
router.register('events', TripEventViewSet, basename='reisen-event')
router.register('bookings', TripBookingViewSet, basename='reisen-booking')
router.register('documents', TravelDocumentViewSet, basename='reisen-document')
router.register('checklist-templates', ChecklistTemplateViewSet, basename='reisen-checklist-template')
router.register('ideas', TripIdeaViewSet, basename='reisen-idea')
router.register('drafts', TripDraftViewSet, basename='reisen-draft')
router.register('expenses', TripExpenseViewSet, basename='reisen-expense')
router.register('budget-categories', TripBudgetCategoryViewSet, basename='reisen-budget-category')
router.register('participants', TripParticipantViewSet, basename='reisen-participant')
router.register('settlements', TripSettlementViewSet, basename='reisen-settlement')
router.register('trip-reminders', TripReminderViewSet, basename='reisen-trip-reminder')  # Travel R5
from .boarding_views import (
    BoardingPassDetailView, BoardingPassImportView, BoardingPassListView, BoardingPassOriginalView, BoardingPassPreviewView,
)
from .views import AirportView, FlightListView

urlpatterns = [
    # Bordkarten (Schritt 1, docs/BORDKARTE_KONZEPT.md) – nur die eigenen
    path('boarding-passes/', BoardingPassListView.as_view(), name='reisen-boarding-passes'),
    path('boarding-passes/preview/', BoardingPassPreviewView.as_view(), name='reisen-boarding-pass-preview'),
    path('boarding-passes/import/', BoardingPassImportView.as_view(), name='reisen-boarding-pass-import'),
    path('boarding-passes/<id:pk>/', BoardingPassDetailView.as_view(), name='reisen-boarding-pass'),
    path('boarding-passes/<id:pk>/original/', BoardingPassOriginalView.as_view(), name='reisen-boarding-pass-original'),
    # Reisen V2 Stufe 3: Flughäfen (lokal) und meine Flüge über alle Reisen
    path('airports/', AirportView.as_view(), name='reisen-airports'),
    path('flights/', FlightListView.as_view(), name='reisen-flights'),
    path('reminder-settings/', ReminderSettingsView.as_view(), name='reisen-reminder-settings'),
    path('', include(router.urls)),
]
