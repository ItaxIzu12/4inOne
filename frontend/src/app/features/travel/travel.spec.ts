import { provideHttpClient } from '@angular/common/http';
import { AutoLinksApi } from '../../shared/features/connections/auto-links-api.service';
import { DemoAutoLinksApi } from '../../shared/features/connections/demo-auto-links-api';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { NEVER, of, throwError } from 'rxjs';
import { DemoReisenApi } from './data/demo-travel-api';
import { Reisen } from './travel';
import { TripExpenseEditor } from './budget/trip-expense-editor';
import { TripTaskEditor } from './planning/trip-task-editor';
import { TripEventEditor } from './itinerary/trip-event-editor';
import { TripBudgetPlanEditor } from './budget/trip-budget-plan-editor';
import { By } from '@angular/platform-browser';
import { AmountInput } from '../../shared/ui/directives/amount-input';
import { ReisenApi } from './data/travel-api.service';
import { TripEditor } from './shared/trip-editor/trip-editor';
import { TripDuplicateEditor } from './list/trip-duplicate-editor';

type Fixture = ComponentFixture<Reisen>;

function text(element: Element | null | undefined): string {
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
}
function isoDateOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

describe('Reisen V1 (Demo)', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Reisen],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ReisenApi, useClass: DemoReisenApi },
        // Neue Reisen legen Zeitraum und Tagesablauf im Kalender gleich mit an – im Test mit der Demo-Logik
        { provide: AutoLinksApi, useClass: DemoAutoLinksApi },
      ],
    }).compileComponents();
  });

  async function settle(fixture: Fixture): Promise<HTMLElement> {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }
  /** Seite unter einer Adresse öffnen, z. B. '/?trip=1&tab=planung'. */
  async function open(url = '/', view: 'list' | 'overview' = 'list'): Promise<{ fixture: Fixture; root: HTMLElement }> {
    await TestBed.inject(Router).navigateByUrl(url);
    // Stufe 6: /reisen/meine-reisen trägt data.view = 'list', /reisen zeigt die Übersicht
    TestBed.inject(ActivatedRoute).snapshot.data = view === 'list' ? { view } : {};
    const fixture = TestBed.createComponent(Reisen);
    return { fixture, root: await settle(fixture) };
  }
  function button(root: HTMLElement, label: string, scope = 'button'): HTMLButtonElement {
    const match = Array.from(root.querySelectorAll<HTMLButtonElement>(scope)).find((b) => text(b) === label || b.getAttribute('aria-label') === label);
    if (!match) throw new Error(`Knopf „${label}“ nicht gefunden`);
    return match;
  }
  function type(root: HTMLElement, selector: string, value: string) {
    const input = root.querySelector(selector) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }
  /** Der gerade offene Dialog (geschlossene, z. B. der Entwurfs-Dialog unter „Meine Reisen“, haben kein Formular) */
  function openModal(fixture: Fixture): HTMLElement {
    const all = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('app-modal-form')) as HTMLElement[];
    return all.find((m) => m.querySelector('form')) ?? all[0];
  }
  async function submitModal(fixture: Fixture) {
    ((fixture.nativeElement as HTMLElement).querySelector('app-modal-form form') as HTMLFormElement).requestSubmit();
    await settle(fixture);
  }
  /** Reise-Dialog (seit O3 Teil 2 eigene Komponente shared/trip-editor/) */
  function tripEditor(fixture: Fixture): TripEditor {
    fixture.detectChanges();
    return fixture.debugElement.query(By.directive(TripEditor)).componentInstance as TripEditor;
  }
  function fillTrip(fixture: Fixture, values: Partial<Record<'title' | 'destination' | 'start_date' | 'end_date', string>>) {
    tripEditor(fixture).form.patchValue(values);
    fixture.detectChanges();
  }

  // ---------- Meine Reisen ----------

  it('Meine Reisen: the next trip is a boarding pass (route, countdown, open tasks, packing, budget left), later trips are cards', async () => {
    const { root } = await open();
    const groups = Array.from(root.querySelectorAll('app-trip-list .group__title')).map(text);
    expect(groups).toEqual(['Bevorstehend 3', 'Vergangen 1']);
    const berlin = root.querySelector('app-trip-list .pass')!;
    expect(text(berlin.querySelector('.pass__route'))).toContain('Düsseldorf');
    expect(text(berlin.querySelector('.pass__route'))).toContain('Berlin');
    expect(text(berlin.querySelector('.pass__stub'))).toBe('12 Tage bis zur Abreise');
    expect(text(berlin)).toContain('4 Aufgaben offen');
    expect(text(berlin)).toContain('12/24 gepackt');
    expect(text(berlin)).toContain('280 € übrig');
    // Aufgaben und Packliste getrennt — kein zusammengerechneter „Vorbereitet“-Wert
    expect(text(berlin)).not.toContain('Vorbereitet');
    // Vorgelesen wird der sichtbare Inhalt (WCAG 2.5.3) — kein abweichendes aria-label
    expect(berlin.getAttribute('aria-label')).toBeNull();
    expect(text(berlin)).toContain('Berlin Wochenende');
    // Weitere Reisen nach Datum; die Demo legt sie in die passende Jahreszeit (Skifahren im Februar, Sommer im Juli)
    const later = Array.from(root.querySelectorAll('app-trip-list .later-card:not(.later-card--new)')).map(text);
    expect(later[0]).toContain('Skifahren Schweiz');
    expect(later[0]).toContain('Feb.');
    expect(later[1]).toContain('Italien Sommerurlaub');
    expect(later[1]).toContain('Juli');
    expect(later[1]).toContain('Packliste 2 von 8');
    // Keine globalen Reiter wie Packlisten/Budget/Erinnerungen auf Meine Reisen.
    expect(root.querySelector('.area-tabs__list')).toBeNull();
  });

  it('Übersicht (Stufe 6): nächste Reise als Bordkarte, Vorbereitung, Budget getrennt vom Sparen, Schnellzugriff', async () => {
    const { root } = await open('/', 'overview');
    expect(text(root.querySelector('h1'))).toBe('Reisen');
    const home = root.querySelector('app-travel-home')!;
    expect(home).not.toBeNull();
    expect(root.querySelector('app-trip-list')).toBeNull();
    expect(text(home.querySelector('.th-hero'))).toContain('Berlin Wochenende');
    expect(text(home)).toContain('Vorbereitung');
    expect(text(home)).toContain('12 von 24 gepackt');
    expect(text(home)).toContain('Reisebudget');
    expect(text(home)).toContain('Kein Sparziel verknüpft');
    expect(Array.from(home.querySelectorAll('.th-quick__item')).map(text)).toEqual(['Reise erstellen', 'Flug erfassen', 'Dokument ablegen', 'Idee merken']);
  });

  it('a real account without trips shows the empty state with one way to start, never a demo trip', async () => {
    vi.spyOn(DemoReisenApi.prototype, 'trips').mockReturnValue(of([]));
    const { root } = await open();
    expect(text(root.querySelector('app-trip-list h2'))).toBe('Noch keine Reisen');
    expect(text(root.querySelector('app-trip-list'))).toContain('Plane deine erste Reise');
    expect(root.querySelectorAll('app-trip-list :is(.pass, .later-card, .row)').length).toBe(0);
    // Nur ein „Reise erstellen“ — kein zweiter Knopf im Kopf.
    expect(Array.from(root.querySelectorAll('button')).filter((b) => text(b) === 'Reise erstellen').length).toBe(1);
  });

  it('shows a stable loading state and a clear error with retry', async () => {
    const spy = vi.spyOn(DemoReisenApi.prototype, 'trips').mockReturnValue(NEVER);
    let { fixture, root } = await open();
    expect(text(root.querySelector('[role=status]'))).toBe('Deine Reisen werden geladen …');
    fixture.destroy();
    spy.mockReturnValue(throwError(() => ({ status: 500 })));
    ({ fixture, root } = await open());
    expect(text(root)).toContain('Deine Reisen konnten nicht geladen werden.');
    expect(text(root)).not.toContain('500');
    spy.mockRestore();
    button(root, 'Erneut versuchen').click();
    root = await settle(fixture);
    expect(root.querySelectorAll('app-trip-list :is(.pass, .later-card:not(.later-card--new), .row)').length).toBe(4);
  });

  it('restricts new trip dates and validates changed ranges without locking historical edits', async () => {
    const { fixture } = await open();
    fixture.componentInstance.openTripEditor();
    const editor = tripEditor(fixture);
    expect(editor.startMin()).toBe(isoDateOffset(0));
    expect(editor.endMin()).toBe(isoDateOffset(0));
    editor.form.patchValue({ start_date: isoDateOffset(-1), end_date: isoDateOffset(0) });
    editor.touched.set(true);
    expect(editor.startError()).toContain('nicht vor heute');
    editor.form.patchValue({ start_date: isoDateOffset(3), end_date: isoDateOffset(2) });
    expect(editor.endMin()).toBe(isoDateOffset(3));
    expect(editor.endError()).toContain('nicht vor dem Beginn');
    editor.form.controls.end_date.setValue(isoDateOffset(3));
    expect(editor.endError()).toBe('');
    editor.editTripId.set(1);
    editor.form.patchValue({ start_date: isoDateOffset(-3), end_date: isoDateOffset(-2) });
    expect(editor.startMin()).toBe('');
    expect(editor.startError()).toBe('');
  });

  // ---------- Reise öffnen ----------

  it('opening a trip shows six tabs (Buchungen, Dokumente; Planung und Packliste unter Vorbereitung) and the overview with concrete numbers', async () => {
    const { fixture, root } = await open();
    root.querySelector<HTMLButtonElement>('app-trip-list .pass')!.click();
    const page = await settle(fixture);
    expect(text(page.querySelector('h1'))).toBe('Berlin Wochenende');
    expect(Array.from(page.querySelectorAll('.area-tabs__list button')).map(text)).toEqual(['Übersicht', 'Ablauf', 'Buchungen', 'Vorbereitung', 'Budget', 'Dokumente']);
    const pass = page.querySelector('app-trip-overview .pass')!;
    expect(text(pass.querySelector('.pass__stub'))).toBe('12 Tage bis zur Abreise');
    expect(Array.from(pass.querySelectorAll('button.pass__chip')).map(text)).toEqual(['4 Aufgaben offen', '12/24 gepackt', '280 € übrig']);
    // Bis zur Abreise: datierte Aufgaben vor der Abreise-Marke, ohne Datum danach
    const track = Array.from(page.querySelectorAll('app-trip-overview .track li')).map(text);
    expect(track[0]).toContain('Restaurant reservieren');
    expect(track[3]).toContain('Abreise');
    expect(track[4]).toContain('Museumstickets kaufen');
    const tiles = Array.from(page.querySelectorAll('app-trip-overview .tile-card')).map(text);
    expect(tiles[0]).toContain('12 von 24 gepackt');
    expect(tiles[1]).toContain('280 € übrig');
    expect(tiles[1]).toContain('420 € von 700 € ausgegeben');
    expect(tiles[2]).toContain('2 Personen');
    expect(text(page.querySelector('app-trip-overview .facts'))).toContain('Düsseldorf');
    // Kein erfundener Bereitschafts-Score.
    expect(text(page)).not.toMatch(/\d+ % vorbereitet/);
  });

  it('old links (?tab=packlisten, ?tab=erinnerungen) land in the new tabs', async () => {
    let { root } = await open('/?trip=1&tab=packlisten');
    expect(root.querySelector('.area-tabs__list button[aria-selected="true"]')?.id).toBe('reisen-tab-vorbereitung');
    expect(root.querySelector('.prep-switch [aria-checked="true"]')?.textContent?.trim()).toBe('Packliste');
    ({ root } = await open('/?trip=1&tab=erinnerungen'));
    expect(root.querySelector('.area-tabs__list button[aria-selected="true"]')?.id).toBe('reisen-tab-vorbereitung');
    expect(root.querySelector('.prep-switch [aria-checked="true"]')?.textContent?.trim()).toBe('Aufgaben');
  });

  it('tabs can be switched with the arrow keys, and the path leads back to Reisen › Meine Reisen', async () => {
    const { fixture, root } = await open('/?trip=1');
    root.querySelector('.area-tabs__list')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    let page = await settle(fixture);
    expect(page.querySelector('.area-tabs__list button[aria-selected="true"]')?.id).toBe('reisen-tab-ablauf');
    page.querySelector('.area-tabs__list')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    page = await settle(fixture);
    expect(page.querySelector('.area-tabs__list button[aria-selected="true"]')?.id).toBe('reisen-tab-uebersicht');
    // Pfad statt Zurück-Knopf: echte Links (Navigation selbst prüft e2e/reisen-navigation.spec.ts)
    const crumbs = page.querySelector('nav.crumbs[aria-label="Pfad"]')!;
    expect(Array.from(crumbs.querySelectorAll('a')).map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([
      ['Reisen', '/reisen'],
      ['Meine Reisen', '/reisen/meine-reisen'],
    ]);
    expect(crumbs.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe(page.querySelector('h1')?.textContent?.trim());
  });

  it('an unknown or foreign trip id shows one neutral message without details', async () => {
    const { root } = await open('/?trip=999');
    expect(text(root)).toContain('Reise nicht gefunden');
    expect(text(root)).toContain('oder du hast keinen Zugriff');
  });

  it('a failed detail load shows a clear error with a working retry', async () => {
    const spy = vi.spyOn(DemoReisenApi.prototype, 'packingItems').mockReturnValueOnce(throwError(() => ({ status: 500 })));
    const { fixture, root } = await open('/?trip=1');
    expect(text(root.querySelector('.field-error'))).toBe('Diese Reise konnte nicht geladen werden.');
    spy.mockRestore();
    button(root, 'Erneut versuchen').click();
    const page = await settle(fixture);
    expect(page.querySelector('.field-error')).toBeNull();
    expect(text(page.querySelector('app-trip-overview'))).toContain('12 von 24 gepackt');
  });

  // ---------- Reise anlegen, prüfen, bearbeiten ----------

  it('the trip form requires name, destination and both dates, with messages at the fields', async () => {
    const { fixture, root } = await open();
    button(root, 'Reise erstellen', '.domain-heading button').click();
    await settle(fixture);
    await submitModal(fixture);
    const errors = Array.from(fixture.nativeElement.querySelectorAll('app-modal-form app-field')).map((f) => text(f as Element));
    expect(errors.join(' ')).toContain('Bitte gib der Reise einen Namen.');
    expect(errors.join(' ')).toContain('Bitte gib ein Reiseziel an.');
    expect(errors.join(' ')).toContain('Bitte wähle den ersten Reisetag.');
    expect(fixture.componentInstance.tripRequest()).not.toBeNull();
  });

  it('rejects an end before the start, and saves nothing', async () => {
    const { fixture, root } = await open();
    const before = fixture.componentInstance.trips().length;
    button(root, 'Reise erstellen', '.domain-heading button').click();
    fillTrip(fixture, { title: 'x', destination: 'y', start_date: '2027-11-15', end_date: '2027-11-12' });
    await submitModal(fixture);
    expect(text(openModal(fixture))).toContain('Das Ende darf nicht vor dem Beginn liegen.');
    expect(fixture.componentInstance.trips().length).toBe(before);
  });

  it('a future trip can be created and opens with the optional suggestions', async () => {
    const { fixture, root } = await open();
    button(root, 'Reise erstellen', '.domain-heading button').click();
    fillTrip(fixture, { title: 'Wien', destination: 'Wien', start_date: isoDateOffset(365), end_date: isoDateOffset(367) });
    await submitModal(fixture);
    const page = await settle(fixture);
    expect(text(page.querySelector('h1'))).toBe('Wien');
    expect(text(page.querySelector('#smart-setup-heading'))).toBe('Reise erstellt');
    button(page, 'Ohne Vorschläge starten').click();
    await settle(fixture);
    expect(fixture.componentInstance.packing()).toEqual([]);
    expect(fixture.componentInstance.trips().some((t) => t.title === 'Wien' && t.status === 'PLANNED')).toBe(true);
    // Automatisch im Kalender: Zeitraum und Tagesablauf sind bei einer neuen Reise gleich verbunden
    const wien = fixture.componentInstance.trips().find((t) => t.title === 'Wien')!;
    let kinds: string[] = [];
    TestBed.inject(AutoLinksApi).states('TRIP', wien.id).subscribe((states) => (kinds = states.filter((st) => st.link_id && st.status === 'ACTIVE').map((st) => st.kind)));
    expect(kinds).toEqual(['TRIP_CALENDAR', 'TRIP_ITINERARY']);
  });

  it('an overlap is explained, "Daten prüfen" returns to the form, "Trotzdem speichern" saves', async () => {
    const { fixture, root } = await open();
    button(root, 'Reise erstellen', '.domain-heading button').click();
    fillTrip(fixture, { title: 'Potsdam', destination: 'Potsdam', start_date: isoDateOffset(13), end_date: isoDateOffset(15) });
    await submitModal(fixture);
    let modal = openModal(fixture);
    expect(text(modal.querySelector('.overlap-warning'))).toContain('Diese Reise überschneidet sich mit „Berlin Wochenende“');
    button(modal, 'Daten prüfen').click();
    await settle(fixture);
    modal = openModal(fixture);
    expect(modal.querySelector('#trip-title')).not.toBeNull();
    await submitModal(fixture);
    await submitModal(fixture); // Trotzdem speichern
    expect(fixture.componentInstance.trips().some((t) => t.title === 'Potsdam')).toBe(true);
  });

  it('editing can cancel a trip; it then moves to the collapsed "Abgesagt" group', async () => {
    const { fixture, root } = await open('/?trip=2');
    button(root, 'Reise bearbeiten').click();
    await settle(fixture);
    tripEditor(fixture).form.patchValue({ status: 'CANCELLED' });
    await submitModal(fixture);
    expect(fixture.componentInstance.trips().find((t) => t.id === 2)?.status).toBe('CANCELLED');
    fixture.componentInstance.backToList();
    const page = await settle(fixture);
    expect(Array.from(page.querySelectorAll('app-trip-list .group__title')).map(text)).toContain('Abgesagt 1');
    expect(text(page.querySelector('app-trip-list'))).not.toContain('Italien Sommerurlaub');
  });

  it('deleting a trip asks first and then returns to Meine Reisen', async () => {
    const { fixture, root } = await open('/?trip=3');
    button(root, 'Reise bearbeiten').click();
    let page = await settle(fixture);
    button(page, 'Reise löschen').click();
    page = await settle(fixture);
    expect(text(page.querySelector('.modal-form__confirm'))).toContain('Wirklich löschen?');
    button(page, 'Ja, löschen').click();
    page = await settle(fixture);
    expect(fixture.componentInstance.trips().some((t) => t.id === 3)).toBe(false);
    expect(page.querySelector('app-trip-list')).not.toBeNull();
  });

  // ---------- Planung ----------

  it('Planung: quick-add a task, tick it off, and the open count follows', async () => {
    const { fixture, root } = await open('/?trip=1&tab=planung');
    type(root, '#trip-task-quick', 'Hotel buchen');
    (root.querySelector('app-trip-planning form.quick') as HTMLFormElement).requestSubmit();
    let page = await settle(fixture);
    expect(text(page.querySelector('app-trip-planning .chips'))).toContain('Offen 5');
    const row = Array.from(page.querySelectorAll('app-trip-planning .row')).find((r) => text(r).includes('Hotel buchen'))!;
    (row.querySelector('input[type=checkbox]') as HTMLInputElement).click();
    page = await settle(fixture);
    expect(text(page.querySelector('app-trip-planning .chips'))).toContain('Offen 4');
    expect(text(page.querySelector('app-trip-planning .chips'))).toContain('Erledigt 2');
  });

  it('Planung: "Meine" shows only my tasks, and the task form offers the people on this trip', async () => {
    const { fixture, root } = await open('/?trip=1&tab=planung');
    button(root, 'Meine 2').click();
    let page = await settle(fixture);
    expect(Array.from(page.querySelectorAll('app-trip-planning .row__text b')).map(text)).toEqual(['Online Check-in', 'Reisepass prüfen']);
    button(page, 'Offen 4').click();
    page = await settle(fixture);
    button(page, 'Restaurant reservieren bearbeiten').click();
    page = await settle(fixture);
    const taskEditor = fixture.debugElement.query(By.directive(TripTaskEditor)).componentInstance as TripTaskEditor;
    expect(taskEditor.form.getRawValue().assignee).toBe('301');
    expect(taskEditor.assigneeOptions().map((o) => o.label)).toEqual(['Niemand bestimmtes', 'Sophie (Du)', 'Max']);
  });

  it('Planung: an empty trip shows "Noch nichts geplant", and a time without a date is rejected', async () => {
    const { fixture, root } = await open('/?trip=3&tab=planung');
    expect(text(root.querySelector('app-trip-planning .empty h3'))).toBe('Noch nichts geplant');
    button(root, 'Aufgabe hinzufügen', 'app-trip-planning button').click();
    await settle(fixture);
    const taskEditor = fixture.debugElement.query(By.directive(TripTaskEditor)).componentInstance as TripTaskEditor;
    taskEditor.form.patchValue({ title: 'Check-in', due_time: '18:00' });
    await submitModal(fixture);
    expect(taskEditor.error()).toBe('Bitte wähle zur Uhrzeit auch ein Datum.');
  });

  it('Planung: participants are listed with roles and a privacy note; the owner invites people in a dialog', async () => {
    const { fixture, root } = await open('/?trip=1&tab=planung');
    expect(Array.from(root.querySelectorAll('app-trip-planning .people__name')).map(text)).toEqual(['Sophie (Du)', 'Max']);
    expect(text(root.querySelector('app-trip-planning .privacy'))).toContain('nicht deine Finanzen');
    button(root, 'Verwalten').click();
    const page = await settle(fixture);
    expect(text(page.querySelector('#participants-heading'))).toBe('Teilnehmer – Berlin Wochenende');
    fixture.componentInstance.people.contactId.set(302);
    fixture.componentInstance.people.add();
    await settle(fixture);
    // Einladen statt Hinzufügen: Lena ist erst dabei, wenn sie annimmt.
    expect(fixture.componentInstance.selectedTrip()!.participants.map((p) => p.display_name)).not.toContain('Lena');
    expect(fixture.componentInstance.people.notice()).toBe('Einladung gesendet. Lena ist dabei, sobald Lena annimmt.');
    expect(fixture.componentInstance.inviteRoleOptions.map((o) => o.value)).toEqual(['VIEWER', 'EDITOR']);
  });

  // ---------- Packliste ----------

  it('Packliste: quick add without a category, tick items, progress "x von y gepackt"', async () => {
    vi.spyOn(DemoReisenApi.prototype, 'packingItems').mockReturnValue(of([]));
    const { fixture, root } = await open('/?trip=3&tab=packliste');
    expect(text(root.querySelector('app-trip-packing h2'))).toBe('Noch keine Packliste');
    vi.restoreAllMocks();
    for (const title of ['Reisepass', 'Ladekabel', 'Jacke']) fixture.componentInstance.quickAddPacking({ title, category: 'SONSTIGES' });
    let page = await settle(fixture);
    expect(text(page.querySelector('#pk-progress'))).toBe('0 von 3 gepackt');
    for (const name of ['Reisepass', 'Ladekabel']) {
      const item = Array.from(page.querySelectorAll('app-trip-packing .item')).find((i) => text(i).includes(name))!;
      (item.querySelector('input') as HTMLInputElement).click();
      page = await settle(fixture);
    }
    expect(text(page.querySelector('#pk-progress'))).toBe('2 von 3 gepackt');
    expect(page.querySelector('app-trip-packing [role=progressbar]')?.getAttribute('aria-valuenow')).toBe('67');
  });

  it('Packliste: unchecking reopens an item, and resetting asks first', async () => {
    const { fixture, root } = await open('/?trip=1&tab=packliste');
    const pass = Array.from(root.querySelectorAll('app-trip-packing .item')).find((i) => text(i).includes('Reisepass'))!;
    (pass.querySelector('input') as HTMLInputElement).click();
    let page = await settle(fixture);
    expect(text(page.querySelector('#pk-progress'))).toBe('11 von 24 gepackt');
    button(page, 'Alle Häkchen entfernen').click();
    page = await settle(fixture);
    expect(text(page.querySelector('app-trip-packing .confirm'))).toContain('Alle 11 Häkchen entfernen?');
    button(page, 'Zurücksetzen').click();
    page = await settle(fixture);
    expect(text(page.querySelector('#pk-progress'))).toBe('0 von 24 gepackt');
  });

  // ---------- Budget ----------

  it('Budget: without budget or expenses a real empty state instead of 0 € / 0 %', async () => {
    const { root } = await open('/?trip=3&tab=budget');
    expect(text(root.querySelector('app-trip-budget h2'))).toBe('Noch kein Reisebudget');
    expect(text(root.querySelector('app-trip-budget'))).not.toContain('0 %');
  });

  it('Budget: 700 € budget, 420 € spent, 280 € left; planned vs. spent per category', async () => {
    const { root } = await open('/?trip=1&tab=budget');
    expect(Array.from(root.querySelectorAll('app-trip-budget .kpis dd')).map(text)).toEqual(['700 €', '420 €', '280 €']);
    const stay = Array.from(root.querySelectorAll('app-trip-budget .cat')).find((c) => text(c).includes('Unterkunft'))!;
    expect(text(stay)).toContain('240 € von 300 €');
    expect(text(stay)).toContain('60 € übrig');
    expect(text(root.querySelector('app-trip-budget .note'))).toContain('In deine Finanzen kommt nur, was du dort selbst übernimmst');
  });

  it('Budget: an expense must be above 0, may be dated before the trip, and updates the totals', async () => {
    const { fixture, root } = await open('/?trip=1&tab=budget');
    button(root, 'Ausgabe hinzufügen', 'app-trip-budget button').click();
    await settle(fixture);
    // Dialog liegt seit 07.12.2026 in budget/trip-expense-editor.ts (aus travel.ts gelöst, Verhalten unverändert)
    const editor = fixture.debugElement.query(By.directive(TripExpenseEditor)).componentInstance as TripExpenseEditor;
    editor.form.patchValue({ title: 'Ticket', amount: '0', date: isoDateOffset(-30) });
    await submitModal(fixture);
    expect(editor.amountError()).toBe('Bitte gib einen Betrag größer als 0 ein, z. B. 45,50.');
    editor.form.patchValue({ amount: '80,00' });
    await submitModal(fixture);
    const page = await settle(fixture);
    expect(fixture.componentInstance.expenseRequest()).toBeNull();
    expect(Array.from(page.querySelectorAll('app-trip-budget .kpis dd')).map(text)).toEqual(['700 €', '500 €', '200 €']);
    expect(text(page.querySelector('app-trip-budget .exp-day'))).toContain('vor der Reise');
  });

  it('Betragsfelder der ausgelagerten Dialoge formatieren weiterhin (AmountInput hängt am Selektor, nicht am Namen)', async () => {
    const { fixture } = await open('/?trip=1&tab=budget');
    const reisen = fixture.componentInstance;
    reisen.openExpenseEditor();
    reisen.openPlanEditor();
    reisen.openCategoryEditor('UNTERKUNFT');
    reisen.openEventEditor();
    await settle(fixture);
    const fields = fixture.debugElement.queryAll(By.css('input[inputmode="decimal"]'));
    const ids = fields.map((f) => f.nativeElement.id);
    expect(ids).toEqual(expect.arrayContaining(['expense-amount', 'plan-total', 'plan-UNTERKUNFT', 'cat-plan-amount', 'event-cost']));
    expect(fields.filter((f) => !f.injector.get(AmountInput, null)).map((f) => f.nativeElement.id)).toEqual([]);
  });

  it('Budget: setting a budget and a currency for a trip without one', async () => {
    const { fixture, root } = await open('/?trip=3&tab=budget');
    button(root, 'Gesamtbudget festlegen', 'app-trip-budget button').click();
    await settle(fixture);
    // Dialog liegt seit 07.12.2026 in budget/trip-budget-plan-editor.ts (aus travel.ts gelöst, Verhalten unverändert)
    const plan = fixture.debugElement.query(By.directive(TripBudgetPlanEditor)).componentInstance as TripBudgetPlanEditor;
    plan.total.set('1200');
    plan.currency.set('CHF');
    plan.save();
    const page = await settle(fixture);
    expect(Array.from(page.querySelectorAll('app-trip-budget .kpis dd')).map(text)[0]).toBe('1.200 CHF');
  });

  // ---------- Rechte ----------

  it('a viewer sees the trip but gets no editing controls', async () => {
    const { fixture } = await open('/?trip=1&tab=planung');
    fixture.componentInstance.trips.update((list) => list.map((t) => (t.id === 1 ? { ...t, my_role: 'VIEWER' as const } : t)));
    let page = await settle(fixture);
    expect(page.querySelector('app-trip-planning form.quick')).toBeNull();
    expect(page.querySelector('[aria-label="Reise bearbeiten"]')).toBeNull();
    expect((page.querySelector('app-trip-planning input[type=checkbox]') as HTMLInputElement).disabled).toBe(true);
    fixture.componentInstance.selectTab('packliste');
    page = await settle(fixture);
    expect(page.querySelector('#packing-quick')).toBeNull();
  });

  it('Ablauf: jeder Reisetag mit seinen Programmpunkten nach Uhrzeit, ein neuer Punkt landet am richtigen Tag', async () => {
    const { fixture } = await open('/?trip=1&tab=ablauf');
    let page = await settle(fixture);
    const days = Array.from(page.querySelectorAll('.day:not(.is-edge)'));
    expect(days.length).toBe(3); // Berlin: drei Reisetage
    expect(text(days[0])).toContain('Tag 1 · Anreise');
    expect(Array.from(days[0].querySelectorAll('.event b')).map(text)).toEqual(['ICE nach Berlin', 'Check-in Hotel Central', 'Abendessen im Lindenhof']);
    expect(text(days[0])).toContain('08:12 – 12:31');
    expect(text(days[0])).toContain('Wagen 7, Platz 54');
    expect(text(days[2])).toContain('Tag 3 · Rückreise');

    button(page, 'Programm').click();
    page = await settle(fixture);
    const dialog = page.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog).not.toBeNull();
    const title = dialog.querySelector('#event-title') as HTMLInputElement;
    title.value = 'Currywurst am Kudamm';
    title.dispatchEvent(new Event('input'));
    // Dialog liegt seit 07.12.2026 in itinerary/trip-event-editor.ts (aus travel.ts gelöst, Verhalten unverändert)
    const eventEditor = fixture.debugElement.query(By.directive(TripEventEditor)).componentInstance as TripEventEditor;
    eventEditor.form.patchValue({ start: '13:00', kind: 'FOOD' });
    eventEditor.save();
    page = await settle(fixture);
    expect(Array.from(page.querySelectorAll('.day:not(.is-edge)')[0].querySelectorAll('.event b')).map(text)).toEqual([
      'ICE nach Berlin',
      'Currywurst am Kudamm',
      'Check-in Hotel Central',
      'Abendessen im Lindenhof',
    ]);
  });

  it('Stornofrist: kein Tag vor heute wählbar – eine gespeicherte, abgelaufene Frist darf beim Bearbeiten stehen bleiben', async () => {
    const { fixture } = await open('/?trip=1');
    const c = fixture.componentInstance;
    c.openTripEditor();
    const editor = tripEditor(fixture);
    editor.form.patchValue({ title: 'Wien', destination: 'Wien', start_date: isoDateOffset(30), end_date: isoDateOffset(32), free_cancellation_until: isoDateOffset(-1) });
    expect(editor.cancellationMin()).toBe(isoDateOffset(0));
    expect(editor.cancellationError()).toBe('Die Frist darf nicht vor heute liegen.');
    editor.form.patchValue({ free_cancellation_until: isoDateOffset(0) });
    expect(editor.cancellationError()).toBe('');

    // bestehende Reise mit inzwischen abgelaufener Frist: unverändert ok, ein anderer vergangener Tag nicht
    const expired = { ...c.trips().find((t) => t.id === 1)!, free_cancellation_until: isoDateOffset(-2) };
    c.openTripEditor(expired);
    fixture.detectChanges();
    expect(editor.cancellationError()).toBe('');
    editor.form.patchValue({ free_cancellation_until: isoDateOffset(-3) });
    expect(editor.cancellationError()).toBe('Die Frist darf nicht vor heute liegen.');
  });

  // ---------- O3 Teil 2: ausgelagerte Dialoge Reise, Duplizieren, Löschen ----------
  it('Reise-Dialog aus einer Idee: vorbelegt, und nach dem Anlegen merkt sich die Idee die neue Reise', async () => {
    const api = TestBed.inject(ReisenApi);
    const saveIdea = vi.spyOn(api, 'saveIdea');
    let ideaId = 0;
    api.ideas().subscribe((list) => (ideaId = list[0].id));
    const { fixture } = await open(`/?idee=${ideaId}`);
    const editor = tripEditor(fixture);
    expect(fixture.componentInstance.tripRequest()?.ideaId).toBe(ideaId);
    expect(editor.form.controls.destination.value).not.toBe('');
    fillTrip(fixture, { start_date: isoDateOffset(200), end_date: isoDateOffset(203) });
    await submitModal(fixture);
    if (editor.overlaps().length) await submitModal(fixture); // Überschneidung gemeldet: Trotzdem speichern
    const created = fixture.componentInstance.trips().find((t) => t.start_date === isoDateOffset(200))!;
    expect(created).toBeTruthy();
    expect(saveIdea).toHaveBeenCalledWith({ trip: created.id }, null, ideaId);
  });

  it('Duplizieren aus Meine Reisen: Kopie mit neuem Start, öffnet die neue Reise; Löschen fragt und meldet', async () => {
    const { fixture } = await open();
    const c = fixture.componentInstance;
    const source = c.trips().find((t) => t.id === 1)!;
    c.tripAction({ trip: source, action: 'duplicate' });
    fixture.detectChanges();
    const dup = fixture.debugElement.query(By.directive(TripDuplicateEditor)).componentInstance as TripDuplicateEditor;
    expect(dup.form.controls.title.value).toBe(`${source.title} (Kopie)`);
    dup.save();
    expect(dup.dateError()).toBe('Bitte wähle den ersten Tag der neuen Reise.');
    dup.form.patchValue({ start_date: isoDateOffset(100) });
    dup.save();
    await settle(fixture);
    const copy = c.trips().find((t) => t.title === `${source.title} (Kopie)`)!;
    expect(copy.start_date).toBe(isoDateOffset(100));
    expect(c.duplicateSource()).toBeNull();
    expect(c.selectedTripId()).toBe(copy.id);

    c.backToList();
    let page = await settle(fixture);
    c.tripAction({ trip: copy, action: 'delete' });
    page = await settle(fixture);
    expect(text(openModal(fixture))).toContain(`„${copy.title}“ wird mit Packliste`);
    await submitModal(fixture);
    page = await settle(fixture);
    expect(c.trips().some((t) => t.id === copy.id)).toBe(false);
    expect(c.deleteCandidate()).toBeNull();
    expect(text(page)).toContain(`„${copy.title}“ wurde gelöscht.`);
  });
});
