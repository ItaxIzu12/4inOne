import { AutoLinksApi } from './shared/features/connections/auto-links-api.service';
import { TRAVEL_ROUTE_OPTIONS } from './features/travel/shared/travel-route-options';
import { DemoAutoLinksApi } from './shared/features/connections/demo-auto-links-api';
import { DemoHomeRegion, HomeRegion } from './core/region/home-region';
import { DemoHomeLinksApi } from './shared/features/connections/demo-home-links-api';
import { HomeLinksApi } from './shared/features/connections/home-links-api.service';
import { DemoHomeDashboardApi, HomeDashboardApi } from './features/household/data/dashboard-api.service';
import { PlacesService } from './core/places/places.service';
import { DemoPlacesService } from './core/places/demo-places.service';
import { Provider, inject } from '@angular/core';
import { NavigationV3 } from './shared/features/navigation/navigation-v3';
import { withUnsavedGuard } from './shared/ui/form/unsaved-changes';
import { Routes } from '@angular/router';
import { brandTitle } from './core/brand/brand.config';
import { DEMO_MODE } from './core/demo-context';
import { ContactsApiService } from './core/contacts/contacts-api.service';
import { HouseholdApiService } from './core/household/household-api.service';
import { DemoHouseholdApiService } from './core/household/demo-household-api.service';
import { DemoContactsApiService } from './core/contacts/demo-contacts-api.service';
import { ConnectionsApi } from './shared/features/connections/connections-api.service';
import { DemoConnectionsApi } from './shared/features/connections/demo-connections-api';
import { DemoSuggestionsApi } from './shared/features/connections/demo-suggestions-api';
import { SuggestionsApi } from './shared/features/connections/suggestions-api.service';
import { DemoFxService, FxService } from './core/fx/fx.service';
import { DemoHomeCurrency, HomeCurrency } from './core/fx/home-currency';
import { DemoPrivateFinanceApi } from './features/finance/data/demo-private-finance-api';
import { PrivateFinanceApi } from './features/finance/data/private-finance-api.service';
import { DemoHaushaltDataProvider } from './features/household/data/demo-household-data-provider';
import { HAUSHALT_DATA_PROVIDER } from './features/household/data/household-data-provider';
import { HomeMasterDataApi } from './features/household/data/masterdata-api.service';
import { DemoHomeMasterDataApi } from './features/household/data/demo-masterdata';
import { DemoInventoryApi } from './features/household/data/demo-inventory';
import { DemoPantryApi } from './features/household/data/demo-pantry';
import { InventoryApi } from './features/household/data/inventory-api.service';
import { PantryApi } from './features/household/data/pantry-api.service';
import { DemoOrganisationApi } from './features/organization/data/demo-organization-api';
import { OrganisationApi } from './features/organization/data/organization-api.service';
import { DemoReisenApi } from './features/travel/data/demo-travel-api';
import { ReisenApi } from './features/travel/data/travel-api.service';
import { DemoPlanApi } from './features/plan/demo-plan-api';
import { PlanApi } from './features/plan/plan-api.service';
import { TripOfflineSync } from './features/travel/shared/trip-offline-sync';

/** Alle Demo-Dienste (nur unter /demo) – auch für Tests, die die Demo als Ganzes prüfen. */
export const DEMO_PROVIDERS: Provider[] = [
  { provide: DEMO_MODE, useValue: true },
  { provide: HAUSHALT_DATA_PROVIDER, useClass: DemoHaushaltDataProvider },
  { provide: HomeMasterDataApi, useClass: DemoHomeMasterDataApi },
  // Home Phase 06: Vorräte der Demo im Speicher (Chargen, Bewegungen, Rücknahme wie das Backend)
  { provide: PantryApi, useClass: DemoPantryApi },
  { provide: InventoryApi, useClass: DemoInventoryApi },
  { provide: PrivateFinanceApi, useClass: DemoPrivateFinanceApi },
  { provide: OrganisationApi, useClass: DemoOrganisationApi },
  { provide: ReisenApi, useClass: DemoReisenApi },
  { provide: PlanApi, useClass: DemoPlanApi },
  // eigene Instanz unter /demo, damit sie die Demo-API sieht (cachesOffline = false → nichts aufs Gerät)
  TripOfflineSync,
  { provide: FxService, useClass: DemoFxService },
  { provide: HomeRegion, useClass: DemoHomeRegion },
  { provide: HomeCurrency, useClass: DemoHomeCurrency },
  { provide: ContactsApiService, useClass: DemoContactsApiService },
  { provide: HouseholdApiService, useClass: DemoHouseholdApiService },
  // Ortsvorschläge in der Demo ohne externen Dienst (Beispielorte)
  { provide: PlacesService, useClass: DemoPlacesService },
  // Verknüpfungen in der Demo: Bestand live aus den Demo-Bereichen, nur im Browser (14.11.2026)
  { provide: ConnectionsApi, useClass: DemoConnectionsApi },
  // Travel TC2: Vorschläge zur Reise aus den Demo-Reisedaten (Packliste, gebuchte Kosten), nur im Browser
  { provide: SuggestionsApi, useClass: DemoSuggestionsApi },
  // Connection Engine V2 in der Demo: abgeleitete Verbindungen aus den Demo-Daten (nur im Browser)
  { provide: AutoLinksApi, useClass: DemoAutoLinksApi },
  { provide: HomeLinksApi, useClass: DemoHomeLinksApi },
  { provide: HomeDashboardApi, useClass: DemoHomeDashboardApi },
];

/**
 * Die Demo unter /demo — eigene Datei, damit Demo-Daten und Bereichs-Dienste erst beim Öffnen der Demo geladen
 * werden und nicht im Startpaket jedes Besuchers der Landingpage landen. Die Demo-Provider gelten nur hier, unabhängig
 * von der Anmeldung.
 */
export const DEMO_ROUTES: Routes = withUnsavedGuard([
  {
    path: '',
    providers: DEMO_PROVIDERS,
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard),
        data: { shell: 'bare', dashboardNav: true, sidebarNav: true },
      },
      {
        // Woche und alle Aufgaben aus allen Bereichen (D42, Stufe 3); nur mit der neuen Navigation
        path: 'plan',
        title: brandTitle('Plan – Demo'),
        canMatch: [() => inject(NavigationV3).enabled()],
        loadComponent: () => import('./features/plan/plan-page').then((m) => m.PlanPage),
        data: { shell: 'bare', dashboardNav: true, sidebarNav: true },
      },
      {
        // Verzeichnis aller Funktionen (D42); ohne die neue Navigation gibt es die Seite nicht
        path: 'alles',
        title: brandTitle('Alles – Demo'),
        canMatch: [() => inject(NavigationV3).enabled()],
        loadComponent: () => import('./features/directory/directory-page').then((m) => m.DirectoryPage),
        data: { shell: 'bare', dashboardNav: true, sidebarNav: true },
      },
      {
        path: 'finanzen',
        title: brandTitle('Finanzen – Demo'),
        loadComponent: () =>
          import('./features/finance/private-finance').then((m) => m.PrivateFinance),
        data: { dashboardNav: true, sidebarNav: true },
      },
      {
        path: 'haushalt/einrichten',
        title: brandTitle('Räume & Einstellungen – Demo'),
        loadComponent: () => import('./features/household/masterdata/masterdata-page').then((m) => m.MasterDataPage),
        data: { dashboardNav: true, sidebarNav: true },
      },
      {
        path: 'haushalt',
        title: brandTitle('Haushalt – Demo'),
        loadComponent: () => import('./features/household/household').then((m) => m.Haushalt),
        data: { dashboardNav: true, sidebarNav: true },
      },
      {
        path: 'organisation',
        title: brandTitle('Organisation – Demo'),
        loadComponent: () =>
          import('./features/organization/organization').then((m) => m.Organisation),
        data: { dashboardNav: true, sidebarNav: true },
      },
      {
        // Reisen V2 Stufe 5: Entdecken
        path: 'reisen/entdecken',
        ...TRAVEL_ROUTE_OPTIONS,
        title: brandTitle('Entdecken – Demo'),
        loadComponent: () => import('./features/travel/discover/discover-page').then((m) => m.DiscoverPage),
        data: { dashboardNav: true, sidebarNav: true },
      },
      {
        // Reisen V2 Stufe 4: Dokumente & Checklisten
        path: 'reisen/dokumente',
        ...TRAVEL_ROUTE_OPTIONS,
        title: brandTitle('Dokumente & Checklisten – Demo'),
        loadComponent: () => import('./features/travel/library/documents-page').then((m) => m.DocumentsPage),
        data: { dashboardNav: true, sidebarNav: true },
      },
      {
        // Reisen V2 Stufe 3: erste Unterseite des Bereichs (Spezifikation § 3.1); vor 'reisen', damit sie nicht davon verdeckt wird
        path: 'reisen/fluege',
        ...TRAVEL_ROUTE_OPTIONS,
        title: brandTitle('Flüge & Bordkarten – Demo'),
        loadComponent: () => import('./features/travel/flights/flights-page').then((m) => m.FlightsPage),
        data: { dashboardNav: true, sidebarNav: true },
      },
      {
        // Reisen V2 Stufe 6: Liste aller Reisen; /demo/reisen ist die Übersicht
        path: 'reisen/meine-reisen',
        ...TRAVEL_ROUTE_OPTIONS,
        title: brandTitle('Meine Reisen – Demo'),
        loadComponent: () => import('./features/travel/travel').then((m) => m.Reisen),
        data: { dashboardNav: true, sidebarNav: true, view: 'list' },
      },
      {
        path: 'reisen',
        ...TRAVEL_ROUTE_OPTIONS,
        title: brandTitle('Reisen – Demo'),
        loadComponent: () => import('./features/travel/travel').then((m) => m.Reisen),
        data: { dashboardNav: true, sidebarNav: true },
      },
      {
        // Dieselbe Komponente wie die echte Seite, nur mit DemoContactsApiService (siehe oben) statt echtem
        // Backend-Aufruf — zuvor fehlte diese Route komplett, wodurch "Familie & Freunde" aus der Demo heraus
        // zur Anmeldung zwang, obwohl der Rest der Demo ohne Login auskommt.
        path: 'familie',
        title: brandTitle('Personen & Gruppen – Demo'),
        loadComponent: () => import('./features/people/people').then((m) => m.Familie),
        data: { shell: 'bare', sidebarNav: true },
      },
    ],
  },
]);
