import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { DemoPrivateFinanceApi } from '../finance/data/demo-private-finance-api';
import { PrivateFinanceApi } from '../finance/data/private-finance-api.service';
import { DemoHaushaltDataProvider } from './data/demo-household-data-provider';
import { plusDays } from './shared/recurrence-logic';
import { AufgabenTab } from './tasks/tasks-tab';
import { EinkaufTab } from './shopping/shopping-tab';
import { ShoppingCheckout } from './shopping/shopping-checkout';
import { Haushalt } from './household';
import { HAUSHALT_DATA_PROVIDER } from './data/household-data-provider';
import { HomeMasterDataApi } from './data/masterdata-api.service';
import { DemoHomeMasterDataApi } from './data/demo-masterdata';
import { DemoInventoryApi } from './data/demo-inventory';
import { DemoPantryApi } from './data/demo-pantry';
import { InventoryApi } from './data/inventory-api.service';
import { PantryApi } from './data/pantry-api.service';
import { DemoHomeDashboardApi, HomeDashboardApi } from './data/dashboard-api.service';
import { daysUntil, todayIso } from './shared/household-logic';

describe('Haushalt (Demo)', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Haushalt],
      // Dieselbe Kombination wie die öffentliche Demo-Route (app.routes.ts):
      // beide Provider rein im Speicher, keine HTTP-Aufrufe.
      providers: [
        provideRouter([]),
        { provide: PrivateFinanceApi, useClass: DemoPrivateFinanceApi },
        { provide: HAUSHALT_DATA_PROVIDER, useClass: DemoHaushaltDataProvider },
        { provide: HomeMasterDataApi, useClass: DemoHomeMasterDataApi },
        { provide: PantryApi, useClass: DemoPantryApi },
        { provide: InventoryApi, useClass: DemoInventoryApi },
        { provide: HomeDashboardApi, useClass: DemoHomeDashboardApi },
      ],
    }).compileComponents();
  });

  function text(element: Element | null): string {
    return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  function openTab(fixture: ReturnType<typeof TestBed.createComponent<Haushalt>>, key: string) {
    const compiled = fixture.nativeElement as HTMLElement;
    (compiled.querySelector(`#hh-tab-${key}`) as HTMLButtonElement).click();
    fixture.detectChanges();
  }

  it('has exactly the five Home subpages and starts on “Übersicht”', () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    // volle Beschriftung (am Handy steht die Kurzform daneben)
    const tabs = Array.from(compiled.querySelectorAll('[role="tab"][id^="hh-tab-"]')).map((t) => text(t.querySelector('.area-tabs__full') ?? t));
    expect(tabs).toEqual(['Übersicht', 'Aufgaben & Routinen', 'Einkaufslisten', 'Vorräte', 'Inventar']);
    expect(compiled.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe('hh-tab-uebersicht');
    // die Übersicht hat bewusst keinen Hauptknopf
    expect(compiled.querySelector('.page-head__action')).toBeNull();
    // Heute fällig: erst überfällig, dann heute fällig
    const chips = Array.from(compiled.querySelectorAll('app-uebersicht-tab .task .tag:not(.tag--prio)')).map(text);
    expect(chips).toEqual(['seit gestern überfällig', 'Heute', 'Heute']);
    expect(text(compiled.querySelector('#due-heading'))).toBe('Heute 3');
    // Home Phase 09: Inventar & Wartung – anstehende Wartungen zuerst, dann endende Garantien
    const inventory = Array.from(compiled.querySelectorAll('[aria-labelledby="inv-heading"] .dash-row__text b')).map(text);
    expect(inventory).toEqual(['Sieb und Filter reinigen', 'Heizungswartung', 'Kaffeemaschine']);
    // Einkaufslisten: zuletzt verwendete Liste mit Vorschau und „Einkaufsmodus starten“
    expect(text(compiled.querySelector('app-uebersicht-tab .dash-preview'))).toContain('Brötchen');
    expect(text(compiled.querySelector('app-uebersicht-tab .dash__action'))).toContain('Einkaufsmodus starten');
    // Schnellaktionen
    expect(Array.from(compiled.querySelectorAll('app-uebersicht-tab nav.quick button')).map(text)).toEqual(['Aufgabe', 'Einkaufsartikel', 'Vorrat erfassen', 'Gegenstand']);
  });

  it('old links land on the new tabs', async () => {
    const router = TestBed.inject(Router);
    await router.navigate([], { queryParams: { tab: 'routinen' } });
    let fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe('hh-tab-aufgaben');
    expect(fixture.nativeElement.querySelector('app-routinen-tab')).not.toBeNull();
    fixture.destroy();

    await router.navigate([], { queryParams: { tab: 'ordner' } });
    fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe('hh-tab-uebersicht');
    expect(text(fixture.nativeElement.querySelector('.page-head__action'))).toBe('Vertrag hinzufügen');
    fixture.destroy();

    // V1-Reiter Zuhause (Home Phase 03): Geräte → Inventar, Verträge → Übersicht › Verträge
    await router.navigate([], { queryParams: { tab: 'zuhause', bereich: 'geraete' } });
    fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe('hh-tab-inventar');
    fixture.destroy();
    await router.navigate([], { queryParams: { tab: 'zuhause', bereich: 'vertraege' } });
    fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe('hh-tab-uebersicht');
    expect(fixture.nativeElement.querySelector('app-ordner-tab')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.section-switch')).toBeNull();
  });

  it('Vorräte (Home Phase 06) lists the stock with hints and offers „Vorrat hinzufügen“', () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    openTab(fixture, 'vorraete');
    const compiled = fixture.nativeElement as HTMLElement;
    expect(text(compiled.querySelector('app-vorraete-tab'))).toContain('Im Blick behalten');
    expect(text(compiled.querySelector('app-vorraete-tab'))).toContain('Hackfleisch');
    expect(text(compiled.querySelector('.page-head__action'))).toContain('Vorrat hinzufügen');
  });

  it('completing a recurring task on “Heute” moves it on but keeps it open', () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    (compiled.querySelector('button[aria-label="Bad putzen als erledigt markieren"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    const rows = Array.from(compiled.querySelectorAll('app-uebersicht-tab .task'));
    expect(rows.map((row) => text(row.querySelector('.task__title')))).not.toContain('Bad putzen');
    expect(text(compiled.querySelector('app-save-feedback'))).toContain('wieder fällig');
  });

  it('“Aufgabe hinzufügen” in the page header of the tasks tab opens the task form', () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    openTab(fixture, 'aufgaben');
    const compiled = fixture.nativeElement as HTMLElement;

    expect(text(compiled.querySelector('.page-head__action'))).toBe('Aufgabe hinzufügen');
    (compiled.querySelector('.page-head__action') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(compiled.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe('hh-tab-aufgaben');
    expect(text(compiled.querySelector('app-modal-form h2'))).toBe('Neue Aufgabe');
  });

  it('the task views filter by today, overdue and done', () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    openTab(fixture, 'aufgaben');
    const compiled = fixture.nativeElement as HTMLElement;
    const chip = (label: string) =>
      Array.from(compiled.querySelectorAll<HTMLButtonElement>('app-aufgaben-tab .view-chip')).find((c) => text(c).startsWith(label))!;

    expect(Array.from(compiled.querySelectorAll('app-aufgaben-tab .view-chip')).map(text)).toEqual([
      'Heute 2', 'Anstehend', 'Überfällig 1', 'Routinen 8', 'Erledigt',
    ]);
    chip('Heute').click();
    fixture.detectChanges();
    expect(Array.from(compiled.querySelectorAll('app-aufgaben-tab .task__title')).map(text).sort()).toEqual([
      'Bad putzen', 'Winterreifen-Termin vereinbaren',
    ]);
    chip('Überfällig').click();
    fixture.detectChanges();
    expect(Array.from(compiled.querySelectorAll('app-aufgaben-tab .task__title')).map(text)).toEqual(['Pflanzen gießen']);
    expect(chip('Überfällig').getAttribute('aria-pressed')).toBe('true');
  });

  it('“Routinen” shows the recurring tasks with stats, streak and pausing via the row menu', () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    openTab(fixture, 'aufgaben');
    const compiled = fixture.nativeElement as HTMLElement;
    (Array.from(compiled.querySelectorAll<HTMLButtonElement>('app-aufgaben-tab .view-chip')).find((c) => text(c).startsWith('Routinen'))!).click();
    fixture.detectChanges();

    const titles = Array.from(compiled.querySelectorAll('app-routinen-tab .title-text')).map(text);
    expect(titles).toContain('Bad putzen');
    expect(titles).not.toContain('Winterreifen-Termin vereinbaren'); // einmalig
    const values = Array.from(compiled.querySelectorAll('app-routinen-tab .stat__value')).map(text);
    expect(values.slice(0, 3)).toEqual(['8', '2', '92 %']);
    const kitchen = Array.from(compiled.querySelectorAll('app-routinen-tab .row')).find((r) => text(r).includes('Küche sauber halten'))!;
    expect(text(kitchen.querySelector('.row__streak'))).toBe('12 Tage');
    // Pausieren über das Menü der Zeile (kein Schalter mehr — rechts steht nur noch „···“)
    expect(kitchen.querySelector('[role="switch"]')).toBeNull();
    (kitchen.querySelector('app-row-menu button') as HTMLButtonElement).click();
    fixture.detectChanges();
    const pause = Array.from(kitchen.querySelectorAll('[role="menuitem"]')).find((m) => text(m).includes('Pausieren')) as HTMLButtonElement;
    pause.click();
    fixture.detectChanges();
    const kitchenAfter = Array.from(compiled.querySelectorAll('app-routinen-tab .row')).find((r) => text(r).includes('Küche sauber halten'))!;
    expect(text(kitchenAfter.querySelector('.row__due'))).toContain('Pausiert');
    expect(text(compiled.querySelector('app-routinen-tab .stat__value'))).toBe('7');

    // Hauptaktion öffnet hier das Formular für wiederkehrende Aufgaben — mit jährlich und „alle X …“
    (compiled.querySelector('.page-head__action') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(text(compiled.querySelector('app-modal-form h2'))).toBe('Neue Routine');
    const trigger = Array.from(compiled.querySelectorAll('app-modal-form .select__trigger')).find((t) =>
      text(compiled.querySelector('#' + t.getAttribute('aria-labelledby'))).startsWith('Wie oft?'),
    ) as HTMLButtonElement;
    expect(text(trigger)).toContain('Wöchentlich');
    trigger.click();
    fixture.detectChanges();
    expect(Array.from(compiled.querySelectorAll('app-modal-form [role="option"]')).map(text)).toEqual([
      'Einmalig', 'Täglich', 'Wöchentlich', 'An bestimmten Wochentagen', 'Monatlich', 'Jährlich',
      'Alle X Tage', 'Alle X Wochen', 'Alle X Monate', 'Nach dem Erledigen …',
    ]);
  });

  it('a one-off task can be completed and reopened from “Erledigt”', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    openTab(fixture, 'aufgaben');
    const compiled = fixture.nativeElement as HTMLElement;

    (compiled.querySelector('button[aria-label="Winterreifen-Termin vereinbaren als erledigt markieren"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    // Erledigt-Moment: kurz abgehakt und durchgestrichen zu sehen, dann verschwindet die Zeile
    expect(compiled.querySelector('app-aufgaben-tab .task.is-ticked')).not.toBeNull();
    vi.advanceTimersByTime(600);
    vi.useRealTimers();
    fixture.detectChanges();
    expect(compiled.querySelector('button[aria-label="Winterreifen-Termin vereinbaren als erledigt markieren"]')).toBeNull();

    const tab = fixture.debugElement.query((el) => el.componentInstance instanceof AufgabenTab).componentInstance as AufgabenTab;
    tab['selectView']('erledigt');
    fixture.detectChanges();
    (compiled.querySelector('button[aria-label="Winterreifen-Termin vereinbaren wieder öffnen"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(compiled.querySelector('button[aria-label="Winterreifen-Termin vereinbaren wieder öffnen"]')).toBeNull();
    tab['selectView']('anstehend');
    fixture.detectChanges();
    expect(compiled.querySelector('button[aria-label="Winterreifen-Termin vereinbaren als erledigt markieren"]')).not.toBeNull();
  });

  it('a routine due tomorrow can already be marked done (H1) and can still be edited', () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    let compiled = fixture.nativeElement as HTMLElement;
    // „Heute“ zeigt nur Fälliges: „Müll rausbringen“ (morgen) hat dort kein Kästchen – aber unter
    // „Anstehende Routinen“ lässt es sich schon jetzt erledigen (Home Phase 09).
    expect(compiled.querySelector('[aria-labelledby="due-heading"] button[aria-label*="Müll rausbringen"]')).toBeNull();
    expect(compiled.querySelector('[aria-labelledby="routines-heading"] button[aria-label="Müll rausbringen schon jetzt erledigen"]')).not.toBeNull();

    openTab(fixture, 'aufgaben');
    compiled = fixture.nativeElement as HTMLElement;
    const taskCheck = compiled.querySelector('button[aria-label*="Müll rausbringen"]') as HTMLButtonElement;
    expect(taskCheck.disabled).toBe(false);
    expect(taskCheck.getAttribute('aria-label')).toBe('Müll rausbringen als erledigt markieren');
    (taskCheck.closest('li')!.querySelector('.task__main') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(text(compiled.querySelector('app-modal-form h2'))).toBe('Aufgabe bearbeiten');
  });

  it('shows the shopping list grouped by shop section with accessible check buttons', () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    openTab(fixture, 'einkaufen');
    const compiled = fixture.nativeElement as HTMLElement;

    expect(text(compiled.querySelector('.page-head__action'))).toBe('Liste erstellen');
    const headings = Array.from(compiled.querySelectorAll('app-einkauf-tab h3')).map(text);
    expect(headings.slice(0, 3)).toEqual(['Obst & Gemüse', 'Brot & Backwaren', 'Kühlregal']);
    expect(compiled.querySelector('button[aria-label="Bananen, 1 kg abhaken"]')).not.toBeNull();
    expect(text(compiled.querySelector('app-einkauf-tab .group__count'))).toBe('2 von 4 erledigt');
    const lists = Array.from(compiled.querySelectorAll('app-einkauf-tab .list-card b')).map(text);
    expect(lists).toEqual(['Wocheneinkauf', 'Drogerie', 'Baumarkt', 'Getränke', 'Party / Gäste']);
    expect(compiled.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe('hh-tab-einkaufen');
  });

  it('a list can be archived and restored', () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    openTab(fixture, 'einkaufen');
    const compiled = fixture.nativeElement as HTMLElement;
    const tab = fixture.debugElement.query((el) => el.componentInstance instanceof EinkaufTab).componentInstance as EinkaufTab;
    const drogerie = tab['lists']().find((l) => l.name === 'Drogerie')!;

    tab['archive'](drogerie, true);
    fixture.detectChanges();
    expect(Array.from(compiled.querySelectorAll('app-einkauf-tab .list-card b')).map(text)).not.toContain('Drogerie');
    const toggle = compiled.querySelector('app-einkauf-tab .archive-toggle') as HTMLButtonElement;
    expect(text(toggle)).toBe('Archiv (1)');
    toggle.click();
    fixture.detectChanges();
    (compiled.querySelector('button[aria-label="Liste Drogerie wiederherstellen"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(Array.from(compiled.querySelectorAll('app-einkauf-tab .list-card b')).map(text)).toContain('Drogerie');
  });

  it('checking items shows the checkout bar, completing books a private expense in the demo finances', async () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    openTab(fixture, 'einkaufen');
    const compiled = fixture.nativeElement as HTMLElement;
    const finanzen = TestBed.inject(PrivateFinanceApi);
    const before = Number((await firstValueFrom(finanzen.summary())).expenses);

    (compiled.querySelector('button[aria-label="Bananen, 1 kg abhaken"]') as HTMLButtonElement).click();
    (compiled.querySelector('button[aria-label="Milch, 2 l abhaken"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(text(compiled.querySelector('.checkout-bar__count > span'))).toBe('4 im Wagen');
    // Abhaken bucht nichts – erst der ausdrückliche Abschluss
    expect(text(compiled.querySelector('.checkout-bar__hint'))).toBe('noch nichts gebucht');
    expect(Number((await firstValueFrom(finanzen.summary())).expenses)).toBe(before);

    const tab = fixture.debugElement.query((el) => el.componentInstance instanceof EinkaufTab)
      .componentInstance as EinkaufTab;
    tab['openComplete']();
    fixture.detectChanges();
    const checkout = fixture.debugElement.query((el) => el.componentInstance instanceof ShoppingCheckout)
      .componentInstance as ShoppingCheckout;
    expect(checkout['amount']()).toBe(14);
    // Bananen gab es nicht: bleibt auf der Liste, der Vorschlag passt sich an (3 Artikel)
    const bananen = checkout['lines']().findIndex((l) => l.item.name === 'Bananen');
    checkout['toggleLine'](bananen);
    expect(checkout['amount']()).toBe(10.5);
    // Milch: andere Menge gekauft
    checkout['setQuantity'](checkout['lines']().findIndex((l) => l.item.name === 'Milch'), '3 l');
    checkout['nudge'](0.5);
    checkout['submit'](true);
    await fixture.whenStable();
    fixture.detectChanges();

    const after = await firstValueFrom(finanzen.summary());
    expect(Number(after.expenses) - before).toBeCloseTo(11);
    expect(compiled.querySelector('button[aria-label="Milch, 2 l abhaken"]')).toBeNull();
    expect(compiled.querySelector('button[aria-label="Bananen, 1 kg abhaken"]')).not.toBeNull();
    expect(text(compiled.querySelector('app-save-feedback'))).toContain('11,00');

    // Historie: Momentaufnahme mit bestätigter und geplanter Menge
    const provider = TestBed.inject(HAUSHALT_DATA_PROVIDER);
    const [latest] = await firstValueFrom(provider.getPurchases(null));
    expect(latest.item_count).toBe(3);
    const milch = latest.items.find((i) => i.name === 'Milch')!;
    expect(milch.quantity).toBe('3 l');
    expect(milch.planned_quantity).toBe('2 l');
    expect(latest.items.some((i) => i.name === 'Bananen')).toBe(false);
  });

  it('the tasks tab is a calm list with search, like Organisation', () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    openTab(fixture, 'aufgaben');
    const compiled = fixture.nativeElement as HTMLElement;

    // Keine Tabelle, keine Seitenleiste: Haken, Titel, darunter die Angaben
    expect(compiled.querySelector('app-aufgaben-tab .toolbar')).toBeNull();
    expect(compiled.querySelector('#ov-heading')).toBeNull();
    const first = compiled.querySelector('app-aufgaben-tab .task')!;
    expect(text(first.querySelector('.task__title'))).toBe('Pflanzen gießen');
    // Nach Tag gruppiert: „Überfällig“ steht als Gruppe darüber, nicht noch einmal in der Zeile
    expect(text(compiled.querySelector('app-aufgaben-tab .group-head'))).toContain('Überfällig');
    expect(text(first.querySelector('.task__meta'))).toContain('Wohnzimmer');
    // Suche über Titel, Raum und Person
    const search = compiled.querySelector('app-aufgaben-tab input[type="search"]') as HTMLInputElement;
    search.value = 'küche'; // Raum Küche und Waschküche
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(Array.from(compiled.querySelectorAll('app-aufgaben-tab .task__title')).map(text).sort()).toEqual([
      'Küche sauber halten', 'Kühlschrank reinigen', 'Wäsche waschen',
    ]);
    search.value = 'ben'; // zuständige Person
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    // Zuständig als Kürzel rechts (und als Text für Screenreader)
    expect(Array.from(compiled.querySelectorAll('app-aufgaben-tab .task')).every((t) => text(t.querySelector('.who')) === 'BE')).toBe(true);
  });

  it('completing a recurring task moves it forward instead of removing it', () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    openTab(fixture, 'aufgaben');
    const compiled = fixture.nativeElement as HTMLElement;

    (compiled.querySelector('button[aria-label="Pflanzen gießen als erledigt markieren"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    // nicht mehr überfällig, aber weiter in der Liste
    const row = Array.from(compiled.querySelectorAll('app-aufgaben-tab .task')).find((r) => text(r).includes('Pflanzen gießen'))!;
    expect(text(row.querySelector('.task__meta'))).not.toContain('Überfällig');
  });

  it('Inventar shows the items (Home Phase 07); contracts open from the overview', () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    openTab(fixture, 'inventar');
    const compiled = fixture.nativeElement as HTMLElement;

    expect(text(compiled.querySelector('.page-head__action'))).toBe('Gegenstand hinzufügen');
    // Was Aufmerksamkeit braucht zuerst (Wartung bald fällig, Garantie endet), dann nach Name; archiviert fehlt
    const items = Array.from(compiled.querySelectorAll('app-inventar-tab .item .product__name')).map(text);
    expect(items.slice(0, 2)).toEqual(['Geschirrspüler', 'Kaffeemaschine']);
    expect(items).toContain('Waschmaschine');
    expect(items).not.toContain('Alter Trockner');
    expect(items).not.toContain('Strom');
    expect(compiled.querySelector('app-ordner-tab')).toBeNull();

    openTab(fixture, 'uebersicht');
    (compiled.querySelector<HTMLButtonElement>('[aria-labelledby="contracts-heading"] .shop__open')!).click();
    fixture.detectChanges();
    expect(compiled.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe('hh-tab-uebersicht');
    expect(text(compiled.querySelector('.page-head__action'))).toBe('Vertrag hinzufügen');
    expect(Array.from(compiled.querySelectorAll('app-ordner-tab .stat__value')).map(text)).toEqual(['6', '227,47 €', '1', '1']);
    // Nächste Kündigungsfrist zuerst und gewählt — mit Vertragsnummer nur im Detail
    const names = Array.from(compiled.querySelectorAll('app-ordner-tab .row__name b')).map(text);
    expect(names[0]).toBe('Strom');
    expect(text(compiled.querySelector('#zuhause-detail-heading'))).toBe('Strom');
    expect(text(compiled.querySelector('app-ordner-tab .detail'))).toContain('4711-0815');
    expect(text(compiled.querySelector('app-ordner-tab .rows'))).not.toContain('4711-0815');

    // Kennzahl „ohne Frist“ filtert
    (compiled.querySelectorAll('app-ordner-tab .stat')[3] as HTMLElement).click();
    fixture.detectChanges();
    expect(Array.from(compiled.querySelectorAll('app-ordner-tab .row__name b')).map(text)).toEqual(['Streaming']);
  });

  it('an item can be archived and comes back from the archive', () => {
    const fixture = TestBed.createComponent(Haushalt);
    fixture.detectChanges();
    openTab(fixture, 'inventar');
    const compiled = fixture.nativeElement as HTMLElement;
    const heizung = Array.from(compiled.querySelectorAll<HTMLButtonElement>('app-inventar-tab .item__main')).find((r) => text(r).includes('Heizung'))!;
    heizung.click();
    fixture.detectChanges();
    (Array.from(compiled.querySelectorAll<HTMLButtonElement>('app-inventory-detail .detail__manage button')).find((b) => text(b) === 'Archivieren')!).click();
    fixture.detectChanges();
    expect(text(compiled.querySelector('app-save-feedback'))).toContain('„Heizung“ archiviert');
    expect(Array.from(compiled.querySelectorAll('app-inventar-tab .item .product__name')).map(text)).not.toContain('Heizung');
    (compiled.querySelector<HTMLButtonElement>('#inv-view-archiv')!).click();
    fixture.detectChanges();
    expect(Array.from(compiled.querySelectorAll('app-inventar-tab .item .product__name')).map(text)).toEqual(['Alter Trockner', 'Heizung']);
  });
});

describe('DemoHaushaltDataProvider', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [{ provide: PrivateFinanceApi, useClass: DemoPrivateFinanceApi }, DemoHaushaltDataProvider],
    });
    return { haushalt: TestBed.inject(DemoHaushaltDataProvider), finanzen: TestBed.inject(PrivateFinanceApi) };
  }

  async function bookTrip(haushalt: DemoHaushaltDataProvider, amount: number) {
    const shopping = await firstValueFrom(haushalt.getShopping());
    const open = shopping.items.filter((i) => !i.is_checked).slice(0, 2);
    for (const item of open) await firstValueFrom(haushalt.updateItem(item.id, { is_checked: true }));
    return firstValueFrom(haushalt.completeShopping(amount));
  }

  // Home Phase 04: der Demo-Haushalt verhält sich wie das Backend (haushalt/services.py)
  it('completing a routine keeps the calendar rhythm and undo restores it exactly', async () => {
    const { haushalt } = setup();
    const before = (await firstValueFrom(haushalt.getTasks())).find((t) => t.title === 'Bad putzen')!;
    const done = await firstValueFrom(haushalt.completeTask(before.id, before.due_date));
    expect(done.due_date).toBe(plusDays(before.due_date!, 7));
    expect(done.last_entry?.kind).toBe('erledigt');
    // Doppelklick: derselbe Termin zählt nicht noch einmal
    expect((await firstValueFrom(haushalt.completeTask(before.id, before.due_date))).due_date).toBe(done.due_date);
    const undone = await firstValueFrom(haushalt.undoTask(before.id, done.last_entry!.id));
    expect([undone.due_date, undone.last_done_at, undone.last_entry]).toEqual([before.due_date, before.last_done_at, null]);
    await expect(firstValueFrom(haushalt.undoTask(before.id, done.last_entry!.id))).rejects.toMatchObject({ status: 409 });
  });

  it('skip, postpone, archive and the history work like the API', async () => {
    const { haushalt } = setup();
    const trash = (await firstValueFrom(haushalt.getTasks())).find((t) => t.title === 'Müll rausbringen')!;
    const skipped = await firstValueFrom(haushalt.skipTask(trash.id, trash.due_date));
    expect(skipped.due_date).toBe(plusDays(trash.due_date!, 7));
    const later = plusDays(skipped.due_date!, 2);
    const moved = await firstValueFrom(haushalt.postponeTask(trash.id, later));
    expect([moved.due_date, moved.series_date, moved.is_postponed]).toEqual([later, skipped.due_date, true]);
    const completed = await firstValueFrom(haushalt.completeTask(trash.id, later));
    expect(completed.due_date).toBe(plusDays(skipped.due_date!, 7)); // Rhythmus bleibt trotz Verschieben
    expect((await firstValueFrom(haushalt.getTaskHistory(trash.id))).map((e) => e.kind)).toEqual(['erledigt', 'uebersprungen']);
    await firstValueFrom(haushalt.setTaskArchived(trash.id, true));
    expect((await firstValueFrom(haushalt.getTasks())).some((t) => t.id === trash.id)).toBe(false);
    expect((await firstValueFrom(haushalt.getTasks('archived'))).map((t) => t.id)).toEqual([trash.id]);
  });

  it('a completion-based routine counts from the day it was done', async () => {
    const { haushalt } = setup();
    const created = await firstValueFrom(
      haushalt.createTask({
        title: 'Filter wechseln', description: '', assigned_to: null, due_date: plusDays(todayIso(), -3), due_time: null, effort: 1,
        room: '', duration_minutes: null, priority: 'mittel', rotate: false, rotation_member_ids: [],
        recurrence_mode: 'erledigung', recurrence_days: 10, rrule: '', category_id: 'demo-cat-orga',
      }),
    );
    expect([created.recurrence_mode, created.category_name]).toEqual(['erledigung', 'Haushaltsorganisation']);
    const done = await firstValueFrom(haushalt.completeTask(created.id, created.due_date));
    expect(done.due_date).toBe(plusDays(todayIso(), 10));
  });

  it('a weekday rule starts on the first matching day', async () => {
    const { haushalt } = setup();
    const created = await firstValueFrom(
      haushalt.createTask({
        title: 'Altglas', description: '', assigned_to: null, due_date: '2030-01-01', due_time: null, effort: 1, room: '',
        duration_minutes: null, priority: 'mittel', rotate: false, rotation_member_ids: [],
        recurrence_mode: 'kalender', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA',
      }),
    );
    expect(created.due_date).toBe('2030-01-05'); // erster Samstag ab dem Datum
    expect(created.next_dates?.slice(0, 2)).toEqual(['2030-01-05', '2030-01-19']);
  });

  it('the price estimate uses the shopping amounts, never the private booking', async () => {
    const { haushalt, finanzen } = setup();
    const trip = await bookTrip(haushalt, 20);
    // Zwei neu abgehakte plus die zwei, die in der Demo schon im Wagen liegen
    expect(trip.item_count).toBe(4);
    expect((await firstValueFrom(haushalt.getShopping())).price_per_item).toBe('5.00');

    // Eine private Korrektur bleibt privat (ADR-001) und ändert die Schätzung des Haushalts nicht.
    await firstValueFrom(finanzen.save('transactions', { amount: '8.00' }, Number(trip.transaction_id)));
    await firstValueFrom(finanzen.delete('transactions', Number(trip.transaction_id)));
    const after = await firstValueFrom(haushalt.getShopping());
    expect(after.price_per_item).toBe('5.00');
    expect(after.price_from_history).toBe(true);
  });

  it('contract costs belong to the household entry, not to the frozen household finances', async () => {
    const { haushalt } = setup();
    const insurance = () =>
      firstValueFrom(haushalt.getFolder()).then((entries) => entries.find((e) => e.name === 'Hausratversicherung')!);
    const entry = await insurance();
    expect(entry.cost).toBe('65.00');

    const detail = await firstValueFrom(haushalt.getFolderEntry(entry.id));
    await firstValueFrom(haushalt.updateFolderEntry(entry.id, { ...entry, contract_number: detail.contract_number ?? '', cost: '70.00' }));
    expect((await insurance()).cost).toBe('70.00');
    expect('recurring_deduction_id' in (await insurance())).toBe(false);
  });

  it('shows the contract number only in the detail view', async () => {
    const { haushalt } = setup();
    const entries = await firstValueFrom(haushalt.getFolder());
    const strom = entries.find((e) => e.name === 'Strom')!;
    expect('contract_number' in strom).toBe(false);
    expect((await firstValueFrom(haushalt.getFolderEntry(strom.id))).contract_number).toBe('4711-0815');
    expect(JSON.stringify(await firstValueFrom(haushalt.getOverview()))).not.toContain('4711-0815');
  });

  it('a retired device has no deadlines and leaves the summary', async () => {
    const { haushalt } = setup();
    const before = await firstValueFrom(haushalt.getOverview());
    const heizung = (await firstValueFrom(haushalt.getFolder())).find((e) => e.name === 'Heizung')!;
    expect(before.deadlines.some((d) => d.name === 'Heizung')).toBe(true);
    const retired = await firstValueFrom(haushalt.updateFolderStatus(heizung.id, 'RETIRED'));
    expect(retired.deadlines).toEqual([]);
    const after = await firstValueFrom(haushalt.getOverview());
    expect(after.deadlines.some((d) => d.name === 'Heizung')).toBe(false);
    expect(after.summary.devices).toBe(before.summary.devices - 1);
  });

  it('“Demnächst” only lists deadlines within the next 30 days', async () => {
    const { haushalt } = setup();
    const overview = await firstValueFrom(haushalt.getOverview());
    expect(overview.deadlines.length).toBeGreaterThan(0);
    expect(overview.deadlines.every((d) => d.days >= 0 && d.days <= 30)).toBe(true);
  });

  it('archived lists are hidden and never the default list', async () => {
    const { haushalt } = setup();
    const lists = await firstValueFrom(haushalt.getShoppingLists());
    await firstValueFrom(haushalt.updateShoppingList(lists[0].id, { archived: true }));
    const visible = await firstValueFrom(haushalt.getShoppingLists());
    expect(visible.map((l) => l.id)).not.toContain(lists[0].id);
    expect((await firstValueFrom(haushalt.getShoppingLists(true))).map((l) => l.id)).toEqual([lists[0].id]);
    expect((await firstValueFrom(haushalt.getShopping())).list.id).toBe(visible[0].id);
  });

  it('a recurring task moves on from its due date and keeps the weekday', async () => {
    const { haushalt } = setup();
    const bad = (await firstValueFrom(haushalt.getTasks())).find((t) => t.title === 'Bad putzen')!;
    const done = await firstValueFrom(haushalt.completeTask(bad.id));
    expect(daysUntil(done.due_date!)).toBe(daysUntil(bad.due_date!) + 7);
    const yearly = await firstValueFrom(
      haushalt.createTask({
        title: 'Heizöl bestellen', description: '', assigned_to: null, due_date: todayIso(), due_time: null, recurrence: 'yearly',
        effort: 1, room: '', duration_minutes: null, priority: 'mittel', rotate: false, rotation_member_ids: [],
      }),
    );
    expect([yearly.recurrence, yearly.recurrence_months]).toEqual(['yearly', 12]);
    const fortnight = await firstValueFrom(
      haushalt.createTask({
        title: 'Fenster', description: '', assigned_to: null, due_date: todayIso(), due_time: null, recurrence_days: 14,
        effort: 1, room: '', duration_minutes: null, priority: 'mittel', rotate: false, rotation_member_ids: [],
      }),
    );
    expect([fortnight.recurrence_days, fortnight.recurrence_months]).toEqual([14, null]);
  });

  it('refuses to run next to the real finance provider (never writes real data)', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PrivateFinanceApi, useValue: Object.create(PrivateFinanceApi.prototype) },
        DemoHaushaltDataProvider,
      ],
    });
    expect(() => TestBed.inject(DemoHaushaltDataProvider)).toThrowError(/DemoPrivateFinanceApi/);
  });
});
