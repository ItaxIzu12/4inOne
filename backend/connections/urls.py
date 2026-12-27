from django.urls import path

import core.converters  # noqa: F401 – registriert <id:…>

from connections.home_views import (
    AssetFinanceView,
    AssetMaintenancePlannerView,
    MaintenancePlannerView,
    ShoppingTripFinanceView,
    TripCancelView,
    TripHomeView,
    TripShoppingView,
    HomePreparationsView,
)
from connections.views import (
    AutoCalendarView,
    AutoHiddenView,
    AutoHouseholdAbsencesView,
    AutoHouseholdTasksView,
    AutoLinkDetailView,
    AutoLinkListCreateView,
    ConnectionCandidatesView,
    ConnectionDetailView,
    ConnectionListCreateView,
    ConnectionOptionsView,
    ConnectionSummaryView,
    LinkSuggestionAcceptView,
    LinkSuggestionDismissView,
    LinkSuggestionListView,
    SuggestionAcceptView,
    SuggestionDismissView,
    SuggestionListView,
    TripExpenseFinanceView,
    TripFinanceStatesView,
    TripRemindersView,
    TripSavingsView,
)

urlpatterns = [
    path('', ConnectionListCreateView.as_view(), name='connections'),
    # Vor <pk>, sonst hielte der Pfad „options“ für eine ID.
    path('options/', ConnectionOptionsView.as_view(), name='connections-options'),
    path('summary/', ConnectionSummaryView.as_view(), name='connections-summary'),
    path('candidates/', ConnectionCandidatesView.as_view(), name='connections-candidates'),
    # Verknüpfungs-Vorschläge (Suggestions V1): schlagen nur Verbindungen vor, ändern nichts.
    path('link-suggestions/', LinkSuggestionListView.as_view(), name='link-suggestions'),
    path('link-suggestions/accept/', LinkSuggestionAcceptView.as_view(), name='link-suggestions-accept'),
    path('link-suggestions/dismiss/', LinkSuggestionDismissView.as_view(), name='link-suggestions-dismiss'),
    path('suggestions/', SuggestionListView.as_view(), name='connection-suggestions'),
    path('suggestions/accept/', SuggestionAcceptView.as_view(), name='connection-suggestions-accept'),
    path('suggestions/dismiss/', SuggestionDismissView.as_view(), name='connection-suggestions-dismiss'),
    path('reisen/<id:trip_id>/erinnerungen/', TripRemindersView.as_view(), name='trip-reminders'),
    path('reisen/<id:trip_id>/sparziel/', TripSavingsView.as_view(), name='trip-savings'),
    # Travel TC7: Folgen einer abgesagten Reise
    path('reisen/<id:trip_id>/folgen/', TripCancelView.as_view(), name='trip-cancel'),
    path('reisen/<id:trip_id>/finanzen/', TripFinanceStatesView.as_view(), name='trip-finance-states'),
    path('reisen/ausgaben/<id:expense_id>/finanzen/', TripExpenseFinanceView.as_view(), name='trip-expense-finance'),
    # Home Phase 08: Lumiknot Home in der Connection Engine (docs/home/HOME_CONNECTION_ENGINE.md)
    path('home/einkaeufe/<id:shopping_trip_id>/finanzen/', ShoppingTripFinanceView.as_view(), name='home-shopping-finance'),
    path('home/inventar/<id:entry_id>/finanzen/', AssetFinanceView.as_view(), name='home-asset-finance'),
    path('home/inventar/<id:entry_id>/planner/', AssetMaintenancePlannerView.as_view(), name='home-asset-planner'),
    path('home/wartungen/<id:plan_id>/planner/', MaintenancePlannerView.as_view(), name='home-maintenance-planner'),
    path('home/reisen/<id:trip_id>/vorbereitung/', TripHomeView.as_view(), name='home-trip-preparation'),
    path('home/vorbereitung/', HomePreparationsView.as_view(), name='home-preparations'),
    # Travel TC5: Packliste → Einkaufsliste
    path('home/reisen/<id:trip_id>/einkauf/', TripShoppingView.as_view(), name='home-trip-shopping'),
    # Connection Engine V2: abgeleitete Verbindungen (connections/auto_links.py)
    path('auto/', AutoLinkListCreateView.as_view(), name='auto-links'),
    path('auto/calendar/', AutoCalendarView.as_view(), name='auto-links-calendar'),
    path('auto/hidden/', AutoHiddenView.as_view(), name='auto-links-hidden'),
    path('auto/household-absences/', AutoHouseholdAbsencesView.as_view(), name='auto-links-household-absences'),
    path('auto/household-tasks/', AutoHouseholdTasksView.as_view(), name='auto-links-household-tasks'),
    path('auto/<int:pk>/', AutoLinkDetailView.as_view(), name='auto-link-detail'),
    path('<int:pk>/', ConnectionDetailView.as_view(), name='connection-detail'),
]
