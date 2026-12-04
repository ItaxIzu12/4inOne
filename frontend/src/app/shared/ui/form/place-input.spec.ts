import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { Observable, of } from 'rxjs';
import { PlaceSuggestions, PlacesService } from '../../../core/places/places.service';
import { PlaceInput } from './place-input';

/** D41: weltweite Ortssuche nur mit Zustimmung – das Feld fragt einmal, per Tastatur wählbar. */
class FakePlaces {
  consent: boolean | null = null;
  available = true;
  calls: string[] = [];
  answers: boolean[] = [];
  suggest(query: string): Observable<PlaceSuggestions> {
    this.calls.push(query);
    const places = this.consent && query.length >= 3 ? [{ name: 'Lissabon', detail: 'Portugal' }] : [];
    return of({ own: [], places, external_ok: true, external_places: this.consent, external_available: this.available });
  }
  setConsent(allowed: boolean): Observable<unknown> {
    this.answers.push(allowed);
    this.consent = allowed;
    return of(null);
  }
}

@Component({
  standalone: true,
  imports: [PlaceInput, FormsModule],
  template: `<label for="p">Ziel</label><app-place-input inputId="p" [ngModel]="v()" (ngModelChange)="v.set($event)" [full]="false" />`,
})
class Host {
  readonly v = signal('');
}

describe('PlaceInput – Zustimmung zur weltweiten Ortssuche', () => {
  let places: FakePlaces;

  beforeEach(() => {
    vi.useFakeTimers();
    places = new FakePlaces();
    TestBed.configureTestingModule({ imports: [Host], providers: [{ provide: PlacesService, useValue: places }] });
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.querySelectorAll('[ng-version], div[id^="root"]').forEach((n) => n.remove());
  });

  async function type(text: string) {
    const fixture = TestBed.createComponent(Host);
    document.body.appendChild(fixture.nativeElement); // Fokus braucht ein Element im Dokument
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0); // ngModel schreibt den Startwert verzögert
    fixture.detectChanges();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    input.focus();
    input.dispatchEvent(new Event('focus'));
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(350);
    fixture.detectChanges();
    const options = () => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).map((o) => o.querySelector('b')?.textContent?.trim());
    return { fixture, input, options };
  }

  it('fragt einmal, solange nicht gefragt wurde – ohne weltweite Treffer', async () => {
    const { options } = await type('Lissa');
    expect(options()).toEqual(['Orte weltweit vorschlagen', 'Nur meine Orte']);
  });

  it('Zustimmung per Tastatur speichert und sucht sofort weltweit', async () => {
    const { fixture, input, options } = await type('Lissa');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await vi.advanceTimersByTimeAsync(350);
    fixture.detectChanges();
    expect(places.answers).toEqual([true]);
    expect(options()).toEqual(['Lissabon']);
  });

  it('„Nur meine Orte“ speichert die Ablehnung und fragt nicht wieder', async () => {
    const { fixture, input, options } = await type('Lissa');
    (document.querySelectorAll<HTMLElement>('[role="option"]')[1]).click();
    fixture.detectChanges();
    expect(places.answers).toEqual([false]);
    input.value = 'Lissab';
    input.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(350);
    fixture.detectChanges();
    expect(options()).toEqual([]);
  });

  it('fragt nicht, wenn der Betreiber die weltweite Suche abgeschaltet hat oder schon entschieden wurde', async () => {
    places.available = false;
    expect((await type('Lissa')).options()).toEqual([]);
    TestBed.resetTestingModule();
    places = new FakePlaces();
    places.consent = false;
    TestBed.configureTestingModule({ imports: [Host], providers: [{ provide: PlacesService, useValue: places }] });
    expect((await type('Lissa')).options()).toEqual([]);
  });
});
