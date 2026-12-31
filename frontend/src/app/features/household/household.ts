import { HouseholdPeopleButton } from './shared/household-people';
import { AreaTab, AreaTabs } from '../../shared/ui/data/area-tabs';
import { HouseholdPeople } from './shared/household-people.service';
import { Component, computed, inject, signal } from '@angular/core';
import { MobileAction } from '../../shared/ui/mobile-action/mobile-action';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { skip } from 'rxjs';
import { HOUSEHOLD_SUBPAGES } from './shared/household-subpages';
import { HomeMasterDataStore } from './data/masterdata.store';
import { NavigationV3 } from '../../shared/features/navigation/navigation-v3';
import { AppShell } from '../../layout/app-shell';
import { MembershipChanges } from '../../core/access/membership-changes';
import { AppIcon } from '../../shared/ui/icons/app-icon';
import { Feedback, SaveFeedback, feedbackAction, feedbackText } from '../../shared/ui/save-feedback/save-feedback';
import { AufgabenTab, AufgabenView, AUFGABEN_VIEWS, DEFAULT_AUFGABEN_VIEW } from './tasks/tasks-tab';
import { EinkaufTab } from './shopping/shopping-tab';
import { VorraeteTab } from './supplies/supplies-tab';
import { InventarTab } from './inventory/inventory-tab';
import { OrdnerTab } from './home/home-tab';
import type { ZuhauseSection } from './shared/home-logic';
import { HaushaltCreate, HaushaltTabKey, UebersichtTab } from './today/today-tab';
import type { Id } from './data/household-api.service';

type HaushaltTab = HaushaltTabKey;
// Home Phase 03 (docs/home/HOME_NAVIGATION_STRUCTURE.md): genau diese fünf Unterseiten.
const TABS = HOUSEHOLD_SUBPAGES;
const TAB_KEYS = TABS.map((tab) => tab.key);
/** Damit öffnet ein Link aus Suche, Push oder „Verknüpft“ einen Eintrag. */
const ENTRY_PARAMS = ['task', 'aufgabe', 'entry', 'gegenstand'];

/** Ältere Links landen auf der passenden Unterseite: V1-Reiter (heute, zuhause) und noch ältere Namen. */
const LEGACY_TABS: Record<string, { tab: HaushaltTab; contracts?: boolean; view?: AufgabenView }> = {
  heute: { tab: 'uebersicht' },
  einkauf: { tab: 'einkaufen' },
  ordner: { tab: 'uebersicht', contracts: true },
  routinen: { tab: 'aufgaben', view: 'wiederkehrend' },
};

/**
 * Haushalt-Modul: Übersicht · Aufgaben & Routinen · Einkaufslisten · Vorräte · Inventar.
 * Diese Komponente ist nur die Seitenhülle; die Bereiche sind eigene Komponenten, die ihre Daten über
 * HAUSHALT_DATA_PROVIDER beziehen (Demo oder echte API, je nach Route). Geräte stehen unter Inventar, Verträge sind
 * eine Ansicht der Übersicht (?bereich=vertraege). Routinen sind eine Ansicht im Reiter Aufgaben.
 */
@Component({
  selector: 'app-haushalt',
  standalone: true,
  imports: [AreaTabs, MobileAction, AppShell, AppIcon, SaveFeedback, EinkaufTab, AufgabenTab, OrdnerTab, UebersichtTab, VorraeteTab, InventarTab, HouseholdPeopleButton, RouterLink],
  // Wer ist im Haushalt: ein Stand für Kopf-Avatare und die Dialoge der Reiter
  // HomeMasterDataStore: Räume und Kategorien für die Auswahlfelder der Reiter (Haushalt V2)
  providers: [HouseholdPeople, HomeMasterDataStore],
  templateUrl: './household.html',
  styleUrl: './household.scss',
})
export class Haushalt {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly tabs = TABS;
  private readonly navigation = inject(NavigationV3);
  protected readonly focused = this.navigation.focused;
  private readonly people = inject(HouseholdPeople);
  /** Neue Navigation: wer hier zusammen plant; sonst (oder allein) der bisherige Satz. */
  protected readonly subtitle = computed(() => {
    const names = this.people.members().map((m) => m.name);
    if (!this.navigation.enabled() || names.length < 2) return 'Alles rund um dein Zuhause.';
    const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} weitere`] : names;
    return `Einkauf und Aufgaben für ${shown.slice(0, -1).join(', ')} und ${shown.at(-1)}`;
  });
  protected readonly membershipVersion = inject(MembershipChanges).version;
  protected readonly activeTab = signal<HaushaltTab>('uebersicht');
  /** Übersicht › Verträge (statt eines eigenen Reiters). */
  protected readonly contractsOpen = signal(false);
  protected readonly aufgabenView = signal<AufgabenView>(DEFAULT_AUFGABEN_VIEW);
  /** Aus der Übersicht › Räume: Aufgaben nur dieses Raums (leer = alle Räume). */
  protected readonly aufgabenRoom = signal<string>('');
  /** Hauptaktion im Seitenkopf passend zur Unterseite; die Übersicht hat keine. */
  protected readonly headAction = computed(() => {
    switch (this.activeTab()) {
      case 'aufgaben':
        return 'Aufgabe hinzufügen';
      case 'einkaufen':
        return 'Liste erstellen';
      case 'inventar':
        return 'Gegenstand hinzufügen';
      case 'vorraete':
        return 'Vorrat hinzufügen';
      case 'uebersicht':
        return this.contractsOpen() ? 'Vertrag hinzufügen' : '';
      default:
        return '';
    }
  });
  protected readonly saveMessage = signal('');
  protected readonly saveStamp = signal(0);
  protected readonly newTaskRequest = signal(0);
  private requestSeq = 0;

  constructor() {
    // Reiterwechsel über die Adresse, während Haushalt offen ist (Untermenü der Seitenleiste, Zurück-Taste)
    this.route.queryParamMap.pipe(skip(1), takeUntilDestroyed()).subscribe((q) => {
      const next = q.get('tab') as HaushaltTab | null;
      // Ein Link auf einen Eintrag räumt seine Adresse selbst auf; eine zweite Navigation würde sie ihm überschreiben
      const opensEntry = ENTRY_PARAMS.some((name) => q.has(name));
      if (next && next !== this.activeTab() && TAB_KEYS.includes(next)) this.selectTab(next, !opensEntry);
      if (!next && q.get('bereich') === 'vertraege' && (q.has('entry') || !this.contractsOpen())) {
        this.selectTab('uebersicht', false);
        this.contractsOpen.set(true);
      }
    });
    const params = this.route.snapshot.queryParamMap;
    const raw = params.get('tab');
    const bereich = params.get('bereich');
    const legacy = raw ? LEGACY_TABS[raw] : undefined;
    if (raw === 'zuhause') {
      // V1-Reiter Zuhause: Verträge → Übersicht › Verträge, sonst (Geräte, Standard) → Inventar
      if (bereich === 'vertraege') this.contractsOpen.set(true);
      else this.activeTab.set('inventar');
      this.syncUrl();
    } else if (legacy) {
      this.activeTab.set(legacy.tab);
      if (legacy.contracts) this.contractsOpen.set(true);
      if (legacy.view) this.aufgabenView.set(legacy.view);
      this.syncUrl();
    } else if (raw && TAB_KEYS.includes(raw as HaushaltTab)) {
      this.activeTab.set(raw as HaushaltTab);
    }
    if (this.activeTab() === 'uebersicht' && bereich === 'vertraege') this.contractsOpen.set(true);
    // Home Phase 04: „Alle“ heißt jetzt „Anstehend“ (alte Links mit ?ansicht=alle bleiben gültig)
    const requested = params.get('ansicht');
    const view = (requested === 'alle' ? DEFAULT_AUFGABEN_VIEW : requested) as AufgabenView | null;
    if (view && AUFGABEN_VIEWS.includes(view)) this.aufgabenView.set(view);
  }

  protected headActionClick(): void {
    this.newTaskRequest.set(++this.requestSeq);
  }

  protected selectTab(tab: HaushaltTab, sync = true): void {
    this.newTaskRequest.set(0);
    this.shopStart.set(null); // „Einkaufsmodus starten“ gilt nur für den einen Weg aus der Übersicht
    if (tab !== 'aufgaben') this.aufgabenRoom.set(''); // Raumfilter gilt nur für den Weg aus der Übersicht
    this.contractsOpen.set(false); // auch erneutes Wählen von „Übersicht“ führt aus den Verträgen zurück
    this.activeTab.set(tab);
    if (sync) this.syncUrl(true);
  }

  /** Aus der Übersicht: Geräte (Inventar) oder Verträge öffnen. */
  protected openZuhause(section: ZuhauseSection): void {
    if (section === 'geraete') return this.selectTab('inventar');
    this.selectTab('uebersicht');
    this.contractsOpen.set(true);
    this.syncUrl();
  }

  /** Raum-Karte in der Übersicht: Aufgaben öffnen, gefiltert auf diesen Raum (alle offenen, nicht nur heute). */
  protected openRoom(room: string): void {
    this.aufgabenRoom.set(room);
    this.aufgabenView.set(DEFAULT_AUFGABEN_VIEW);
    this.selectTab('aufgaben');
  }

  /** Home Phase 09: Liste aus der Übersicht öffnen, auf Wunsch gleich im Einkaufsmodus. */
  protected readonly shopStart = signal<{ listId: Id; shopping: boolean } | null>(null);
  protected openShopping(start: { listId: Id; shopping: boolean }): void {
    this.selectTab('einkaufen');
    this.shopStart.set(start);
  }

  /** Home Phase 09: Gegenstand aus der Übersicht – Inventar mit geöffnetem Detail (?gegenstand=, wie aus Push). */
  protected openItem(entryId: Id): void {
    this.newTaskRequest.set(0);
    this.shopStart.set(null);
    this.aufgabenRoom.set('');
    this.contractsOpen.set(false);
    this.activeTab.set('inventar');
    // Eine Navigation statt syncUrl() + zweiter: zwei gleichzeitige würden sich gegenseitig den Reiter überschreiben
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: 'inventar', bereich: null, vertrag: null, ansicht: null, entry: null, gegenstand: entryId },
      queryParamsHandling: 'merge',
    });
  }

  /** Leerer Zustand und Schnellaktionen in der Übersicht: direkt das passende Formular öffnen. */
  protected createFromToday(what: HaushaltCreate): void {
    if (what === 'einkauf') return this.selectTab('einkaufen');
    if (what === 'vorrat') {
      this.selectTab('vorraete');
      this.newTaskRequest.set(++this.requestSeq);
      return;
    }
    if (what === 'aufgabe') {
      this.aufgabenView.set(DEFAULT_AUFGABEN_VIEW);
      this.selectTab('aufgaben');
    } else {
      this.openZuhause(what === 'vertrag' ? 'vertraege' : 'geraete');
    }
    this.newTaskRequest.set(++this.requestSeq);
  }

  /** Ein verlinkter Eintrag der anderen Art (Gerät in den Verträgen oder umgekehrt) wechselt die Unterseite. */
  protected setSection(section: ZuhauseSection): void {
    const request = this.newTaskRequest();
    this.openZuhause(section);
    this.newTaskRequest.set(request);
  }

  protected closeContracts(): void {
    this.contractsOpen.set(false);
    this.newTaskRequest.set(0);
    this.syncUrl();
  }

  protected setView(view: AufgabenView): void {
    this.aufgabenView.set(view);
    this.syncUrl();
  }

  /** Unterseite, Verträge und Ansicht in der URL, damit Zurück-Navigation und geteilte Links passen. */
  /** `leaveItem`: ein Reiterwechsel schließt ein aus der Übersicht geöffnetes Gegenstand-Detail (?gegenstand=). */
  private syncUrl(leaveItem = false): void {
    const tab = this.activeTab();
    const contracts = tab === 'uebersicht' && this.contractsOpen();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        tab: tab === 'uebersicht' ? null : tab,
        bereich: contracts ? 'vertraege' : null,
        ...(contracts ? {} : { vertrag: null }),
        ansicht: tab === 'aufgaben' && this.aufgabenView() !== DEFAULT_AUFGABEN_VIEW ? this.aufgabenView() : null,
        ...(leaveItem ? { gegenstand: null, entry: null } : {}),
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }


  /** Dauer und Ausblenden übernimmt app-save-feedback selbst (pausiert bei Zeiger/Fokus). */
  /** Ü1: Aktion der aktuellen Meldung (z. B. „Rückgängig“ nach dem Abhaken). */
  protected readonly saveAction = signal<ReturnType<typeof feedbackAction>>(null);
  protected showSaved(feedback: Feedback): void {
    this.saveAction.set(feedbackAction(feedback));
    this.saveMessage.set(feedbackText(feedback));
    this.saveStamp.update((n) => n + 1); // gleiche Meldung zweimal → startet neu
  }

  protected runSaveAction(): void {
    const action = this.saveAction();
    this.dismissSaved();
    action?.action();
  }

  protected dismissSaved(): void {
    this.saveAction.set(null);
    this.saveMessage.set('');
  }
}
