import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { SuggestionDto, SuggestionsApi } from '../../../shared/features/connections/suggestions-api.service';
import { Trip } from '../data/travel-api.service';
import { TripSuggestionsCard } from './trip-suggestions-card';

// Travel TC2 (18.12.2026): Vorschläge der Connection Engine zur Reise – erklärt, entschieden wird hier.

const trip = { id: 1, title: 'Lissabon', currency: 'EUR' } as Trip;
const cost: SuggestionDto = {
  key: 'trip:1:bookingcost:7', kind: 'TRIP_BOOKING_COST', title: '„Hotel Alfama“ als Ausgabe erfassen',
  reason: 'Die Unterkunft ist gebucht und kostet 1.200,50 EUR, steht aber noch nicht in den Reiseausgaben.', trip: { id: 1, title: 'Lissabon' },
  actions: [{ action: 'create_expense', label: 'Ich habe bezahlt – erfassen' }, { action: 'open_budget', label: 'Im Budget ansehen', navigate: true }],
  detail: {},
};
const chore: SuggestionDto = {
  key: 'trip:1:htask:3', kind: 'TRIP_HOUSEHOLD_TASK', title: '„Müll“ fällt in deine Reise', reason: 'Sie ist am Fr fällig.',
  trip: { id: 1, title: 'Lissabon' },
  actions: [{ action: 'hand_over', label: 'Jemand anderes übernimmt', needs_member: true }, { action: 'link', label: 'Nur merken' }],
  detail: { members: [{ id: 301, name: 'Max' }, { id: 302, name: 'Lena' }] },
};

describe('TripSuggestionsCard (TC2)', () => {
  let api: { forTrip: ReturnType<typeof vi.fn>; accept: ReturnType<typeof vi.fn>; dismiss: ReturnType<typeof vi.fn> };

  function create() {
    const fixture = TestBed.createComponent(TripSuggestionsCard);
    fixture.componentRef.setInput('trip', trip);
    fixture.detectChanges();
    return fixture;
  }
  const el = (f: ReturnType<typeof create>) => f.nativeElement as HTMLElement;
  const button = (f: ReturnType<typeof create>, text: string) =>
    [...el(f).querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;

  beforeEach(() => {
    api = {
      forTrip: vi.fn(() => of([cost, chore])),
      accept: vi.fn(() => of({ detail: '„Hotel Alfama“ ist als Reiseausgabe erfasst.', expense_id: 9 })),
      dismiss: vi.fn(() => of(undefined)),
    };
    TestBed.configureTestingModule({
      imports: [TripSuggestionsCard],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: SuggestionsApi, useValue: api }],
    });
  });

  it('zeigt jeden Vorschlag mit Grund und ohne Vorschläge keine Karte', () => {
    const f = create();
    expect(el(f).querySelector('h2')?.textContent).toContain('Vorschläge zur Reise');
    expect(el(f).textContent).toContain('kostet 1.200,50 EUR');
    expect(el(f).querySelectorAll('.tsg__item')).toHaveLength(2);

    api.forTrip.mockReturnValue(of([]));
    const empty = create();
    expect(el(empty).querySelector('section')).toBeNull();
  });

  it('Annehmen speichert genau einmal, meldet es und lässt die Seite neu laden', () => {
    const f = create();
    const changed = vi.fn();
    f.componentInstance.changed.subscribe(changed);
    api.forTrip.mockReturnValue(of([chore]));
    button(f, 'Ich habe bezahlt – erfassen').click();
    f.detectChanges();
    expect(api.accept).toHaveBeenCalledWith('trip:1:bookingcost:7', 'create_expense', undefined);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(el(f).querySelector('[role="status"]')?.textContent).toContain('als Reiseausgabe erfasst');
    expect(el(f).textContent).not.toContain('Hotel Alfama“ als Ausgabe');
  });

  it('Ansicht-Aktionen speichern nichts, sondern öffnen den Reiter', () => {
    const f = create();
    const tab = vi.fn();
    f.componentInstance.openTab.subscribe(tab);
    button(f, 'Im Budget ansehen').click();
    expect(tab).toHaveBeenCalledWith('budget');
    expect(api.accept).not.toHaveBeenCalled();
  });

  it('Check-in (TC3): „Flug ansehen“ öffnet die Buchungen, „Als Aufgabe anlegen“ speichert', () => {
    const checkin: SuggestionDto = {
      key: 'trip:1:checkin:5', kind: 'TRIP_CHECKIN_TASK', title: 'Check-in für „LIS → DUS“ vormerken',
      reason: 'Der Online-Check-in öffnet am 22.01.2027 um 23:30 Uhr (Ortszeit Abflug).', trip: { id: 1, title: 'Lissabon' },
      actions: [{ action: 'create_task', label: 'Als Aufgabe anlegen' }, { action: 'open_bookings', label: 'Flug ansehen', navigate: true }],
      detail: {},
    };
    api.forTrip.mockReturnValue(of([checkin]));
    const f = create();
    const tab = vi.fn();
    f.componentInstance.openTab.subscribe(tab);
    button(f, 'Flug ansehen').click();
    expect(tab).toHaveBeenCalledWith('buchungen');
    button(f, 'Als Aufgabe anlegen').click();
    expect(api.accept).toHaveBeenCalledWith('trip:1:checkin:5', 'create_task', undefined);
  });

  it('Zuhause vorbereiten (TC6): „Selbst auswählen“ speichert nichts, sondern öffnet die Auswahl', () => {
    const prep: SuggestionDto = {
      key: 'trip:1:homeprep', kind: 'TRIP_HOME_PREP', title: 'Zuhause vor der Abreise vorbereiten', reason: '„Lissabon“ beginnt in 5 Tagen …',
      trip: { id: 1, title: 'Lissabon' },
      actions: [{ action: 'create_home_prep', label: '4 empfohlene anlegen' }, { action: 'open_home_prep', label: 'Selbst auswählen', navigate: true }],
      detail: { templates: ['muell'] },
    };
    api.forTrip.mockReturnValue(of([prep]));
    const f = create();
    const open = vi.fn();
    f.componentInstance.openHomePrep.subscribe(open);
    button(f, 'Selbst auswählen').click();
    expect(open).toHaveBeenCalledTimes(1);
    expect(api.accept).not.toHaveBeenCalled();
  });

  it('Übergeben fragt erst nach der Person', () => {
    const f = create();
    button(f, 'Jemand anderes übernimmt').click();
    f.detectChanges();
    const select = el(f).querySelector('select') as HTMLSelectElement;
    select.value = '302';
    select.dispatchEvent(new Event('change'));
    button(f, 'Übergeben').click();
    expect(api.accept).toHaveBeenCalledWith('trip:1:htask:3', 'hand_over', 302);
  });

  it('Ausblenden merkt sich die Ablehnung; Fehler werden klar gemeldet', () => {
    const f = create();
    el(f).querySelector<HTMLButtonElement>('[aria-label="„Hotel Alfama“ als Ausgabe erfassen ausblenden"]')!.click();
    f.detectChanges();
    expect(api.dismiss).toHaveBeenCalledWith('trip:1:bookingcost:7');
    expect(el(f).querySelectorAll('.tsg__item')).toHaveLength(1);

    api.accept.mockReturnValue(throwError(() => ({ status: 400, error: { detail: 'Diese Buchung ist schon als Ausgabe erfasst.' } })));
    button(f, 'Nur merken').click();
    f.detectChanges();
    expect(el(f).querySelector('[role="alert"]')?.textContent).toContain('schon als Ausgabe erfasst');
  });
});
