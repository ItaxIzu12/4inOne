import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ReisenApi, Trip, TripReminder } from '../data/travel-api.service';
import { TripReminders } from './trip-reminders';

// Travel R5: „Meine Erinnerungen“ in Reise › Vorbereitung – Liste (kommend, vorbei), Anlegen in der Zone der Reise,
// Fehler des Servers im Dialog, Löschen mit Ansage.

const trip = { id: 4, title: 'Lissabon', start_date: '2099-05-11', end_date: '2099-05-16', timezone: 'Europe/Lisbon', participants: [] } as unknown as Trip;
const reminder = (extra: Partial<TripReminder>): TripReminder => ({
  id: 1, trip: 4, title: 'Tram-Ticket kaufen', date: '2099-05-10', time: '19:30', timezone: 'Europe/Lisbon',
  remind_at: '2099-05-10T18:30:00Z', note: '', ...extra,
});
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('Meine Erinnerungen (trip-reminders)', () => {
  let fixture: ComponentFixture<TripReminders>;
  let api: { tripReminders: ReturnType<typeof vi.fn>; saveTripReminder: ReturnType<typeof vi.fn>; deleteTripReminder: ReturnType<typeof vi.fn> };

  async function render(rows: TripReminder[]) {
    api = {
      tripReminders: vi.fn(() => of(rows)),
      saveTripReminder: vi.fn((data: Partial<TripReminder>) => of(reminder({ id: 9, ...data, remind_at: '2099-05-11T07:00:00Z' }))),
      deleteTripReminder: vi.fn(() => of(undefined)),
    };
    await TestBed.configureTestingModule({ imports: [TripReminders], providers: [{ provide: ReisenApi, useValue: api }] }).compileComponents();
    fixture = TestBed.createComponent(TripReminders);
    fixture.componentRef.setInput('trip', trip);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  const el = () => fixture.nativeElement as HTMLElement;

  it('zeigt kommende vor vergangenen und sagt, dass sie nur für mich sind', async () => {
    await render([reminder({}), reminder({ id: 2, title: 'Alt', date: '2020-01-01', remind_at: '2020-01-01T10:00:00Z' })]);
    expect(api.tripReminders).toHaveBeenCalledWith(4);
    const items = [...el().querySelectorAll('.reminders__item')].map((li) => text(li.querySelector('.reminders__text')));
    expect(items[0]).toMatch(/^Tram-Ticket kaufen.*19:30 Uhr$/);
    expect(items[1]).toMatch(/^Alt.*vorbei$/);
    expect(text(el().querySelector('.reminders__scope'))).toContain('Nur für dich');
    expect(el().querySelector('[aria-label="Tram-Ticket kaufen bearbeiten"]')).not.toBeNull();
  });

  it('legt eine Erinnerung an: leere Zone = Zone der Reise, Ansage danach', async () => {
    await render([]);
    const c = fixture.componentInstance;
    c.open();
    expect(c.form.getRawValue().date).toBe('2099-05-11'); // Start der Reise als Vorschlag
    expect(c.zoneHint()).toBe('Uhrzeit in Ortszeit Lisbon.');
    c.form.patchValue({ title: '  Sonnencreme  ', time: '08:00' });
    c.save();
    fixture.detectChanges();
    expect(api.saveTripReminder).toHaveBeenCalledWith({ trip: 4, title: 'Sonnencreme', date: '2099-05-11', time: '08:00', note: '', timezone: '' }, undefined);
    expect(c.editing()).toBeNull();
    expect(text(el().querySelector('.reminders__item'))).toContain('Sonnencreme');
    expect(text(el().querySelector('[role=status]'))).toBe('Erinnerung angelegt.');
  });

  it('zeigt die Meldung des Servers im Dialog und lässt ihn offen', async () => {
    await render([]);
    api.saveTripReminder.mockReturnValue(throwError(() => ({ status: 400, error: { time: ['Der Zeitpunkt liegt in der Vergangenheit.'] } })));
    const c = fixture.componentInstance;
    c.open();
    c.form.patchValue({ title: 'Zu spät' });
    c.save();
    expect(c.error()).toBe('Der Zeitpunkt liegt in der Vergangenheit.');
    expect(c.editing()).toBe(0);
  });

  it('ohne Titel nichts senden; Löschen entfernt die Zeile', async () => {
    await render([reminder({})]);
    const c = fixture.componentInstance;
    c.open();
    c.form.patchValue({ title: ' ' });
    c.save();
    expect(api.saveTripReminder).not.toHaveBeenCalled();
    expect(c.error()).toBe('Bitte gib Titel, Datum und Uhrzeit an.');
    c.open(reminder({}));
    c.remove();
    fixture.detectChanges();
    expect(api.deleteTripReminder).toHaveBeenCalledWith(1);
    expect(el().querySelector('.reminders__item')).toBeNull();
    expect(text(el().querySelector('[role=status]'))).toBe('Erinnerung gelöscht.');
  });
});
