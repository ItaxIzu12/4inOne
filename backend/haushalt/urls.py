from django.urls import path

import core.converters  # noqa: F401 – registriert <id:…>
from rest_framework.routers import DefaultRouter

from haushalt.home_links_api import (
    PantryShoppingAutoView, PantryShoppingSuggestionsView, ShoppingTripPantryUndoView, ShoppingTripPantryView,
)
from haushalt.inventory_api import CoverageViewSet, InventoryOverviewView, MaintenancePlanViewSet, MaintenanceRecordViewSet
from haushalt.pantry_api import PantryBatchViewSet, PantryOverviewView, PantryProductViewSet, StockOperationViewSet
from haushalt.stammdaten_api import HomeCategoryViewSet, HomeRoomViewSet, HomeStorageLocationViewSet, HomeUnitViewSet, SettingsView

from haushalt.views import (
    FolderEntryViewSet,
    HaushaltDashboardView,
    HaushaltOverviewView,
    RoutineStatsView,
    ShoppingItemViewSet,
    ShoppingTemplateViewSet,
    ShoppingTripViewSet,
    ShoppingListViewSet,
    ShoppingOverviewView,
    TaskLoadView,
    TaskViewSet,
    TaskWeekView,
)

router = DefaultRouter()
router.register('einkauf/listen', ShoppingListViewSet, basename='shopping-list')
router.register('einkauf/eintraege', ShoppingItemViewSet, basename='shopping-item')
router.register('einkauf/vorlagen', ShoppingTemplateViewSet, basename='shopping-template')
router.register('einkauf/einkaeufe', ShoppingTripViewSet, basename='shopping-trip')
router.register('aufgaben', TaskViewSet, basename='task')
router.register('ordner', FolderEntryViewSet, basename='folder-entry')
# Haushalt V2 – Stammdaten (docs/home/HOME_API_CONTRACT.md)
router.register('stammdaten/raeume', HomeRoomViewSet, basename='home-room')
router.register('stammdaten/lagerorte', HomeStorageLocationViewSet, basename='home-storage')
router.register('stammdaten/kategorien', HomeCategoryViewSet, basename='home-category')
router.register('stammdaten/einheiten', HomeUnitViewSet, basename='home-unit')
# Home Phase 06 – Vorräte (docs/home/HOME_PANTRY_MANAGEMENT.md)
router.register('vorraete/produkte', PantryProductViewSet, basename='pantry-product')
router.register('vorraete/chargen', PantryBatchViewSet, basename='pantry-batch')
router.register('vorraete/vorgaenge', StockOperationViewSet, basename='stock-operation')
# Home Phase 07: Inventar (Gegenstände und Dokumente weiter unter ordner/)
router.register('inventar/fristen', CoverageViewSet, basename='inventory-coverage')
router.register('inventar/wartungen', MaintenancePlanViewSet, basename='inventory-maintenance')
router.register('inventar/wartungsnachweise', MaintenanceRecordViewSet, basename='inventory-maintenance-record')

urlpatterns = [
    path('uebersicht/', HaushaltOverviewView.as_view(), name='haushalt-uebersicht'),
    path('dashboard/', HaushaltDashboardView.as_view(), name='haushalt-dashboard'),
    path('einkauf/', ShoppingOverviewView.as_view(), name='haushalt-einkauf'),
    path('vorraete/', PantryOverviewView.as_view(), name='haushalt-vorraete'),
    path('inventar/', InventoryOverviewView.as_view(), name='haushalt-inventar'),
    # Vor den Router-URLs, sonst hält der Router "verteilung" für eine ID.
    path('aufgaben/verteilung/', TaskLoadView.as_view(), name='haushalt-aufgaben-verteilung'),
    path('aufgaben/woche/', TaskWeekView.as_view(), name='haushalt-aufgaben-woche'),
    path('aufgaben/routinen/', RoutineStatsView.as_view(), name='haushalt-aufgaben-routinen'),
    path('stammdaten/einstellungen/', SettingsView.as_view(), name='haushalt-stammdaten-einstellungen'),
    # Home Phase 08 – interne Verbindungen (docs/home/HOME_CONNECTION_ENGINE.md §§ 2–3), vor den Router-URLs
    path('einkauf/einkaeufe/<id:trip_id>/vorraete/', ShoppingTripPantryView.as_view(), name='haushalt-einkauf-vorraete'),
    path('einkauf/einkaeufe/<id:trip_id>/vorraete/<id:item_id>/', ShoppingTripPantryUndoView.as_view(), name='haushalt-einkauf-vorraete-undo'),
    path('vorraete/einkaufsvorschlaege/', PantryShoppingSuggestionsView.as_view(), name='haushalt-vorraete-einkaufsvorschlaege'),
    path('vorraete/einkaufsautomatik/', PantryShoppingAutoView.as_view(), name='haushalt-vorraete-einkaufsautomatik'),
    *router.urls,
]
