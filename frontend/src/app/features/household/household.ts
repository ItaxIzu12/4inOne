import { HouseholdPeopleButton } from './shared/household-people';
import { HouseholdPeople } from './shared/household-people.service';
import { Component, computed, inject, signal } from '@angular/core';
import { MobileAction } from '../../shared/ui/mobile-action/mobile-action';
import { ActivatedRoute, Router } from '@angular/router';
import { AppShell } from '../../layout/app-shell';
import { MembershipChanges } from '../../core/access/membership-changes';
import { AppIcon, IconName } from '../../shared/ui/icons/app-icon';
import { Feedback, SaveFeedback, feedbackAction, feedbackText } from '../../shared/ui/save-feedback/save-feedback';
import { AufgabenTab, AufgabenView, AUFGABEN_VIEWS } from './tasks/tasks-tab';
import { EinkaufTab } from './shopping/shopping-tab';
import { OrdnerTab } from './home/home-tab';
import type { ZuhauseSection } from './shared/home-logic';
import { HaushaltCreate, HaushaltTabKey, UebersichtTab } from './today/today-tab';
import { TaskRoom } from './data/household-api.service';

type HaushaltTab = HaushaltTabKey;
// Haushalt V1 (docs/HAUSHALT_V1.md): genau diese vier Reiter.
const TABS: { key: HaushaltTab; label: string; icon: IconName }[] = [
  { key: 'heute', label: 'Heute', icon: 'calendar' },
  { key: 'aufgaben', label: 'Aufgaben', icon: 'clipboard' },
  { key: 'einkaufen', label: 'Einkaufen', icon: 'cart' },
  { key: 'zuhause', label: 'Zuhause', icon: 'home' },
];
const TAB_KEYS = TABS.map((tab) => tab.key);
const SECTIONS: ZuhauseSection[] = ['geraete', 'vertraege'];

/** Alte Links (?tab=uebersicht|einkauf|ordner|routinen) landen auf dem passenden neuen Reiter. */
const LEGACY_TABS: Record<string, { tab: HaushaltTab; section?: ZuhauseSection; view?: AufgabenView }> = {
  uebersicht: { tab: 'heute' },
  einkauf: { tab: 'einkaufen' },
  ordner: { tab: 'zuhause', section: 'vertraege' },
  routinen: { tab: 'aufgaben', view: 'wiederkehrend' },
};

/**
 * Haushalt-Modul: Heute · Aufgaben · Einkaufen · Zuhause (Geräte | Verträge).
 * Diese Komponente ist nur die Seitenhülle; die Bereiche sind eigene
 * Komponenten, die ihre Daten über HAUSHALT_DATA_PROVIDER beziehen (Demo oder
 * echte API, je nach Route). Routinen (wiederkehrende Aufgaben) sind
 * eine Ansicht im Reiter Aufgaben — kein eigenes System.
 */
@Component({
  selector: 'app-haushalt',
  standalone: true,
  imports: [MobileAction, AppShell, AppIcon, SaveFeedback, EinkaufTab, AufgabenTab, OrdnerTab, UebersichtTab, HouseholdPeopleButton],
  // Wer ist im Haushalt: ein Stand für Kopf-Avatare und die Dialoge der Reiter
  providers: [HouseholdPeople],
  templateUrl: './household.html',
  styleUrl: './household.scss',
})
export class Haushalt {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly tabs = TABS;
  protected readonly membershipVersion = inject(MembershipChanges).version;
  protected readonly activeTab = signal<HaushaltTab>('heute');
  protected readonly zuhauseSection = signal<ZuhauseSection>('geraete');
  protected readonly aufgabenView = signal<AufgabenView>('alle');
  /** Aus „Heute“ › Räume: Aufgaben nur dieses Raums (leer = alle Räume). */
  protected readonly aufgabenRoom = signal<TaskRoom | ''>('');
  /** Hauptaktion im Seitenkopf passend zum Reiter; „Heute“ hat keine. */
  protected readonly headAction = computed(() => {
    switch (this.activeTab()) {
      case 'aufgaben':
        return 'Aufgabe hinzufügen';
      case 'einkaufen':
        return 'Liste erstellen';
      case 'zuhause':
        return this.zuhauseSection() === 'vertraege' ? 'Vertrag hinzufügen' : 'Gerät hinzufügen';
      default:
        return '';
    }
  });
  protected readonly saveMessage = signal('');
  protected readonly saveStamp = signal(0);
  protected readonly newTaskRequest = signal(0);
  private requestSeq = 0;

  constructor() {
    const params = this.route.snapshot.queryParamMap;
    const raw = params.get('tab');
    const legacy = raw ? LEGACY_TABS[raw] : undefined;
    if (legacy) {
      this.activeTab.set(legacy.tab);
      if (legacy.section) this.zuhauseSection.set(legacy.section);
      if (legacy.view) this.aufgabenView.set(legacy.view);
      this.syncUrl();
    } else if (raw && TAB_KEYS.includes(raw as HaushaltTab)) {
      this.activeTab.set(raw as HaushaltTab);
    }
    const section = params.get('bereich') as ZuhauseSection | null;
    if (section && SECTIONS.includes(section)) this.zuhauseSection.set(section);
    const view = params.get('ansicht') as AufgabenView | null;
    if (view && AUFGABEN_VIEWS.includes(view)) this.aufgabenView.set(view);
  }

  protected headActionClick(): void {
    this.newTaskRequest.set(++this.requestSeq);
  }

  protected selectTab(tab: HaushaltTab): void {
    this.newTaskRequest.set(0);
    if (tab !== 'aufgaben') this.aufgabenRoom.set(''); // Raumfilter gilt nur für den Weg aus „Heute“
    this.activeTab.set(tab);
    this.syncUrl();
  }

  /** Aus „Heute“: Geräte oder Verträge öffnen. */
  protected openZuhause(section: ZuhauseSection): void {
    this.zuhauseSection.set(section);
    this.selectTab('zuhause');
  }

  /** Raum-Karte in „Heute“: Aufgaben öffnen, gefiltert auf diesen Raum (alle offenen, nicht nur heute). */
  protected openRoom(room: TaskRoom): void {
    this.aufgabenRoom.set(room);
    this.aufgabenView.set('alle');
    this.selectTab('aufgaben');
  }

  /** Leerer Zustand in „Heute“: direkt das passende Formular öffnen. */
  protected createFromToday(what: HaushaltCreate): void {
    if (what === 'einkauf') return this.selectTab('einkaufen');
    if (what === 'aufgabe') {
      this.aufgabenView.set('alle');
      this.selectTab('aufgaben');
    } else {
      this.openZuhause(what === 'vertrag' ? 'vertraege' : 'geraete');
    }
    this.newTaskRequest.set(++this.requestSeq);
  }

  protected setSection(section: ZuhauseSection): void {
    this.zuhauseSection.set(section);
    this.syncUrl();
  }

  protected setView(view: AufgabenView): void {
    this.aufgabenView.set(view);
    this.syncUrl();
  }

  /** Reiter, Bereich und Ansicht in der URL, damit Zurück-Navigation und geteilte Links passen. */
  private syncUrl(): void {
    const tab = this.activeTab();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        tab: tab === 'heute' ? null : tab,
        bereich: tab === 'zuhause' ? this.zuhauseSection() : null,
        ...(tab === 'zuhause' && this.zuhauseSection() === 'vertraege' ? {} : { vertrag: null }),
        ansicht: tab === 'aufgaben' && this.aufgabenView() !== 'alle' ? this.aufgabenView() : null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected onTabKeydown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const index = TAB_KEYS.indexOf(this.activeTab());
    const next = TAB_KEYS[(index + (event.key === 'ArrowRight' ? 1 : TAB_KEYS.length - 1)) % TAB_KEYS.length];
    this.selectTab(next);
    queueMicrotask(() => document.getElementById(`hh-tab-${next}`)?.focus());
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
