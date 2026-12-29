import { inject } from '@angular/core';
import { withUnsavedGuard } from './shared/ui/form/unsaved-changes';
import { Routes } from '@angular/router';
import { NavigationV3 } from './shared/features/navigation/navigation-v3';
import { startViewGuard } from './shared/features/navigation/start-view.guard';
import { TRAVEL_ROUTE_OPTIONS } from './features/travel/shared/travel-route-options';
import { brandTitle } from './core/brand/brand.config';
import { onboardingGuard } from './core/onboarding/onboarding.guard';
import { HAUSHALT_DATA_PROVIDER } from './features/household/data/household-data-provider';
import { RealHaushaltDataProvider } from './features/household/data/real-household-data-provider';

/**
 * Die angemeldete App (Startseite, Finanzen, Haushalt, Organisation, Reisen, Familie, Onboarding) — eigene Datei, damit
 * die Bereichs-Dienste erst nach der Anmeldung geladen werden. Anmeldung prüft app.routes.ts (authGuard).
 */
export const APP_AREA_ROUTES: Routes = withUnsavedGuard([
  {
    path: '',
    providers: [
      { provide: HAUSHALT_DATA_PROVIDER, useClass: RealHaushaltDataProvider },
    ],
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard),
        canActivate: [onboardingGuard, startViewGuard],
        data: { shell: 'bare', dashboardNav: true, sidebarNav: true },
      },
      {
        // Woche und alle Aufgaben aus allen Bereichen (D42, Stufe 3); nur mit der neuen Navigation
        path: 'plan',
        title: brandTitle('Plan'),
        canMatch: [() => inject(NavigationV3).enabled()],
        loadComponent: () => import('./features/plan/plan-page').then((m) => m.PlanPage),
        data: { shell: 'bare', dashboardNav: true, sidebarNav: true },
      },
      {
        // Verzeichnis aller Funktionen (D42); ohne die neue Navigation gibt es die Seite nicht
        path: 'alles',
        title: brandTitle('Alles'),
        canMatch: [() => inject(NavigationV3).enabled()],
        loadComponent: () => import('./features/directory/directory-page').then((m) => m.DirectoryPage),
        data: { shell: 'bare', dashboardNav: true, sidebarNav: true },
      },
      {
        path: 'finanzen',
        title: brandTitle('Finanzen'),
        loadComponent: () =>
          import('./features/finance/private-finance').then((m) => m.PrivateFinance),
        data: { shell: 'bare', dashboardNav: true, sidebarNav: true },
      },
      {
        path: 'haushaltsfinanzen',
        title: brandTitle('Haushaltsfinanzen'),
        redirectTo: 'finanzen',
        pathMatch: 'full',
      },
      {
        // Haushalt V2: Stammdaten (Räume, Lagerorte, Kategorien, Einheiten, Einstellungen)
        path: 'haushalt/einrichten',
        title: brandTitle('Räume & Einstellungen'),
        loadComponent: () => import('./features/household/masterdata/masterdata-page').then((m) => m.MasterDataPage),
        data: { dashboardNav: true, sidebarNav: true },
      },
      {
        path: 'haushalt',
        title: brandTitle('Haushalt'),
        loadComponent: () => import('./features/household/household').then((m) => m.Haushalt),
        data: { dashboardNav: true, sidebarNav: true },
      },
      {
        path: 'onboarding',
        title: brandTitle('Willkommen'),
        loadComponent: () =>
          import('./features/onboarding/onboarding-page').then((m) => m.OnboardingPage),
        data: { shell: 'bare', hideHeader: true },
      },
      {
        // Reisen V2 Stufe 5: Entdecken
        path: 'reisen/entdecken',
        ...TRAVEL_ROUTE_OPTIONS,
        title: brandTitle('Entdecken'),
        loadComponent: () => import('./features/travel/discover/discover-page').then((m) => m.DiscoverPage),
        data: { shell: 'bare', dashboardNav: true, sidebarNav: true },
      },
      {
        // Reisen V2 Stufe 4: Dokumente & Checklisten
        path: 'reisen/dokumente',
        ...TRAVEL_ROUTE_OPTIONS,
        title: brandTitle('Dokumente & Checklisten'),
        loadComponent: () => import('./features/travel/library/documents-page').then((m) => m.DocumentsPage),
        data: { shell: 'bare', dashboardNav: true, sidebarNav: true },
      },
      {
        // Reisen V2 Stufe 3: erste Unterseite des Bereichs (Spezifikation § 3.1); vor 'reisen', damit sie nicht davon verdeckt wird
        path: 'reisen/fluege',
        ...TRAVEL_ROUTE_OPTIONS,
        title: brandTitle('Flüge & Bordkarten'),
        loadComponent: () => import('./features/travel/flights/flights-page').then((m) => m.FlightsPage),
        data: { shell: 'bare', dashboardNav: true, sidebarNav: true },
      },
      {
        // Reisen V2 Stufe 6: Liste aller Reisen; /reisen ist jetzt die Übersicht (dieselbe Komponente, ?trip= gilt auf beiden)
        path: 'reisen/meine-reisen',
        ...TRAVEL_ROUTE_OPTIONS,
        title: brandTitle('Meine Reisen'),
        loadComponent: () => import('./features/travel/travel').then((m) => m.Reisen),
        data: { shell: 'bare', dashboardNav: true, sidebarNav: true, view: 'list' },
      },
      {
        path: 'reisen',
        ...TRAVEL_ROUTE_OPTIONS,
        title: brandTitle('Reisen'),
        loadComponent: () => import('./features/travel/travel').then((m) => m.Reisen),
        data: { shell: 'bare', dashboardNav: true, sidebarNav: true },
      },
      {
        path: 'familie',
        title: brandTitle('Personen & Gruppen'),
        loadComponent: () => import('./features/people/people').then((m) => m.Familie),
        data: { shell: 'bare', sidebarNav: true },
      },
      {
        path: 'organisation',
        title: brandTitle('Organisation'),
        loadComponent: () =>
          import('./features/organization/organization').then((m) => m.Organisation),
        data: { shell: 'bare', dashboardNav: true, sidebarNav: true },
      },
    ],
  },
]);
