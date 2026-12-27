import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterLink, provideRouter } from '@angular/router';
import type { FederalState } from '../../../core/region/holidays';
import { HomeRegion } from '../../../core/region/home-region';
import { Trip } from '../data/travel-api.service';
import { TripOverview } from './trip-overview';

// Travel TC4/E3: „Urlaubstage“ in den Reisedetails – mit Bundesland ohne dessen Feiertage, sonst mit Hinweis und Weg dorthin.
describe('Reise › Übersicht › Urlaubstage', () => {
  const state = signal<FederalState | ''>('');
  function row(start_date: string, end_date: string, federal: FederalState | '') {
    state.set(federal);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ imports: [TripOverview], providers: [provideRouter([]), { provide: HomeRegion, useValue: { state } }] });
    TestBed.overrideComponent(TripOverview, { set: { imports: [RouterLink], schemas: [NO_ERRORS_SCHEMA] } });
    const fixture = TestBed.createComponent(TripOverview);
    fixture.componentRef.setInput('trip', { id: 1, title: 'Lissabon', start_date, end_date, status: 'PLANNED', participants: [], places: [], my_role: 'OWNER' } as unknown as Trip);
    fixture.detectChanges();
    const dt = [...(fixture.nativeElement as HTMLElement).querySelectorAll('dt')].find((d) => d.textContent!.includes('Urlaubstage'))!;
    const dd = dt.nextElementSibling!;
    return { text: dd.textContent!.replace(/\s+/g, ' ').trim(), link: dd.querySelector('a')?.getAttribute('href') ?? null };
  }

  it('ohne Bundesland wie bisher, mit Hinweis und Link ins Profil', () => {
    expect(row('2027-05-03', '2027-05-09', '')).toEqual({ text: '5 Werktage (Mo–Fr, Feiertage nicht abgezogen) Bundesland wählen', link: '/einstellungen/profil' });
  });
  it('nennt die abgezogenen Feiertage beim Namen', () => {
    expect(row('2027-05-03', '2027-05-09', 'NW')).toEqual({ text: '4 Werktage (ohne Christi Himmelfahrt · Nordrhein-Westfalen)', link: null });
    expect(row('2026-12-24', '2027-01-06', 'BY').text).toBe('7 Werktage (ohne 1. Weihnachtstag, Neujahr, Heilige Drei Könige · Bayern)');
  });
  it('ohne Feiertag im Zeitraum und wenn kein Werktag bleibt', () => {
    expect(row('2027-06-07', '2027-06-11', 'SL').text).toBe('5 Werktage (Mo–Fr, kein Feiertag im Saarland)');
    expect(row('2027-01-01', '2027-01-03', 'BE').text).toBe('Keine – nur freie Tage (ohne Neujahr · Berlin)');
    expect(row('2027-06-12', '2027-06-13', 'BE').text).toBe('Keine – nur Wochenende (Mo–Fr, kein Feiertag in Berlin)');
  });
});
