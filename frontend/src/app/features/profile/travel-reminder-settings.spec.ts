import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TravelReminderSettings } from './travel-reminder-settings';
import { ReminderSettings } from './travel-reminder-api.service';

const DATA: ReminderSettings = {
  kinds: [
    { key: 'checkin', label: 'Online-Check-in ist offen', hint: 'Sobald der Check-in öffnet.' },
    { key: 'stayin', label: 'Check-in in der Unterkunft', hint: '3 Stunden vorher.' },
  ],
  settings: { checkin: { inapp: true, push: true }, stayin: { inapp: true, push: false } },
};

describe('TravelReminderSettings (Travel R4)', () => {
  function render() {
    TestBed.configureTestingModule({ imports: [TravelReminderSettings], providers: [provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(TravelReminderSettings);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    return { fixture, http, el: fixture.nativeElement as HTMLElement };
  }
  const box = (el: HTMLElement, label: string) => el.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;

  it('zeigt je Art Glocke und Push mit den Werten vom Server', () => {
    const { fixture, http, el } = render();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/reisen/reminder-settings/')).flush(DATA);
    fixture.detectChanges();
    expect(el.querySelectorAll('tbody tr').length).toBe(2);
    expect(el.querySelector('tbody th')?.textContent).toContain('Online-Check-in ist offen');
    expect(box(el, 'Check-in in der Unterkunft in der Glocke').checked).toBe(true);
    expect(box(el, 'Check-in in der Unterkunft als Push').checked).toBe(false);
    http.verify();
  });

  it('speichert einen Haken sofort und nimmt die Antwort des Servers', () => {
    const { fixture, http, el } = render();
    http.expectOne((r) => r.method === 'GET').flush(DATA);
    fixture.detectChanges();
    const push = box(el, 'Check-in in der Unterkunft als Push');
    push.checked = true;
    push.dispatchEvent(new Event('change'));
    const req = http.expectOne((r) => r.method === 'PATCH');
    expect(req.request.body).toEqual({ stayin: { push: true } });
    req.flush({ ...DATA, settings: { ...DATA.settings, stayin: { inapp: true, push: true } } });
    fixture.detectChanges();
    expect(box(el, 'Check-in in der Unterkunft als Push').checked).toBe(true);
    http.verify();
  });

  it('bei Fehler zurück auf den alten Wert mit Hinweis', () => {
    const { fixture, http, el } = render();
    http.expectOne((r) => r.method === 'GET').flush(DATA);
    fixture.detectChanges();
    const bell = box(el, 'Online-Check-in ist offen in der Glocke');
    bell.checked = false;
    bell.dispatchEvent(new Event('change'));
    fixture.detectChanges(); // wie im Browser: das Ereignis löst eine Prüfung aus, der Haken steht kurz auf „aus“
    http.expectOne((r) => r.method === 'PATCH').flush({ detail: 'x' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();
    expect(fixture.componentInstance.value('checkin', 'inapp')).toBe(true);
    expect(box(el, 'Online-Check-in ist offen in der Glocke').checked).toBe(true);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('nicht gespeichert');
  });

  it('Laden fehlgeschlagen: Hinweis statt Tabelle', () => {
    const { fixture, http, el } = render();
    http.expectOne((r) => r.method === 'GET').flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(el.querySelector('table')).toBeNull();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('nicht geladen');
  });
});
