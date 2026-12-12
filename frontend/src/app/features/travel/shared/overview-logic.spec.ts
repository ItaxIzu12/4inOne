import { TravelDocument, Trip, TripBooking, TripDraft, TripIdea } from '../data/travel-api.service';
import { actualCosts, attentionItems, completedTrips, draftRows, focusChoices, focusTrip, homeMode, homeSections, openChecklists, preparation, savedIdeas, savingsProgress, tripOpenPoints, upcomingBookings } from './overview-logic';

const TODAY = '2027-03-10';

function trip(extra: Partial<Trip>): Trip {
  return {
    id: 1, title: 'Reise', destination: '', departure: '', start_date: '2027-03-20', end_date: '2027-03-24', notes: '', status: 'PLANNED',
    travel_type: '', transport_type: '', baggage: [], climate: '', budget_amount: null, currency: 'EUR', accommodation: '',
    accommodation_area: '', transport_note: '', created_at: '', updated_at: '2027-01-01', packing_total: 0, packing_packed: 0,
    tasks_open: 0, tasks_total: 0, events_count: 0, budget_spent: '0.00', participants: [], my_role: 'OWNER', ...extra,
  };
}
function doc(extra: Partial<TravelDocument>): TravelDocument {
  return {
    id: 1, trip: null, category: 'ID', custom_category: '', title: 'Reisepass', valid_until: null, issuing_country: '', note: '',
    visibility: 'PRIVATE', has_file: false, file_name: '', content_type: '', size: 0, encrypted: false, mine: true, ...extra,
  };
}
function booking(extra: Partial<TripBooking>): TripBooking {
  return {
    id: 1, trip: 1, kind: 'STAY', title: 'Hotel Central', status: 'BOOKED', provider: '', start_date: '2027-03-20', start_time: null, start_tz: '',
    end_date: null, end_time: null, end_tz: '', starts_at: '2027-03-20T14:00:00.000Z', ends_at: null, from_place: '', to_place: '', address: '',
    reference_hint: '', has_reference: false, free_cancellation_until: null, cost_amount: null, cost_currency: '', note: '',
    visibility: 'TRIP', mine: true, ...extra,
  };
}

describe('Reisen-Übersicht (overview-logic)', () => {
  it('stellt die laufende Reise vor die nächste und lässt Abgesagte und Abgeschlossene weg', () => {
    const next = trip({ id: 2, start_date: '2027-04-01', end_date: '2027-04-05' });
    const soon = trip({ id: 3, start_date: '2027-03-15', end_date: '2027-03-16' });
    const cancelled = trip({ id: 4, start_date: '2027-03-11', end_date: '2027-03-12', status: 'CANCELLED' });
    expect(focusTrip([next, soon, cancelled], TODAY)?.id).toBe(3);
    const ongoing = trip({ id: 5, start_date: '2027-03-08', end_date: '2027-03-12', status: 'CONFIRMED' });
    expect(focusTrip([next, soon, ongoing], TODAY)?.id).toBe(5);
    expect(focusTrip([trip({ id: 6, start_date: '2027-01-01', end_date: '2027-01-03', status: 'DONE' })], TODAY)).toBeNull();
  });

  it('Hinweise: Dokumente, Stornofristen und Check-in nach Stichtag sortiert, nichts Ungültiges', () => {
    const t = trip({ id: 1, title: 'Lissabon', free_cancellation_until: '2027-03-15', accommodation: 'Casa Azul' });
    const items = attentionItems(
      {
        trips: [t],
        documents: [
          doc({ id: 1, valid_until: '2027-03-22' }), // läuft vor Reiseende ab
          doc({ id: 2, title: 'Visum', category: 'VISA', valid_until: '2030-01-01' }), // gültig → kein Hinweis
          doc({ id: 3, title: 'Alt', category: 'OTHER', valid_until: '2027-03-01', trip: 99 }), // abgelaufen
        ],
        bookings: [
          booking({ id: 7, free_cancellation_until: '2027-03-11' }),
          booking({ id: 8, free_cancellation_until: '2027-05-01' }), // zu weit weg
          booking({ id: 9, free_cancellation_until: '2027-03-11', status: 'CANCELLED' }),
        ],
        flights: [
          booking({ id: 11, kind: 'FLIGHT', flight_number: 'TP 571', checkin_opens_at: '2027-03-11T08:00:00.000Z', starts_at: '2027-03-12T08:00:00.000Z' }),
        ],
      },
      TODAY,
      new Date('2027-03-10T09:00:00.000Z'),
    );
    expect(items.map((i) => i.key)).toEqual(['doc:3', 'booking-cancel:7', 'checkin:11', 'trip-cancel:1', 'doc:1']);
    expect(items[0].tone).toBe('red');
    expect(items[3].title).toBe('Casa Azul kostenlos stornieren');
    expect(items[2].detail).toBe('Online-Check-in öffnet morgen');
  });

  it('Check-in ist offen, solange er nicht geschlossen ist', () => {
    const flight = booking({ id: 3, kind: 'FLIGHT', flight_number: 'LH 1', checkin_opens_at: '2027-03-09T08:00:00.000Z', checkin_closes_at: '2027-03-10T20:00:00.000Z' });
    const open = attentionItems({ trips: [], documents: [], bookings: [], flights: [flight] }, TODAY, new Date('2027-03-10T09:00:00.000Z'));
    expect(open[0]).toMatchObject(({ detail: 'Online-Check-in ist offen', tone: 'red', days: 0 }));
    expect(attentionItems({ trips: [], documents: [], bookings: [], flights: [flight] }, TODAY, new Date('2027-03-10T21:00:00.000Z'))).toEqual([]);
  });

  it('Vorbereitung zeigt nur Eingetragenes, ohne Prozent bei leeren Listen', () => {
    const steps = preparation(trip({ packing_total: 10, packing_packed: 4, tasks_total: 3, tasks_open: 0, events_count: 1 }), 2);
    expect(steps.map((s) => [s.key, s.value, s.pct])).toEqual([
      ['packing', '4 von 10 gepackt', 40],
      ['tasks', 'Alles erledigt', 100],
      ['bookings', '2 Buchungen', null],
      ['itinerary', '1 Programmpunkt', null],
    ]);
    expect(preparation(trip({}), 0)[0].pct).toBeNull();
  });

  it('offene Listen nur für weitere kommende Reisen, Ideen nur ohne Reise', () => {
    const focus = trip({ id: 1, tasks_open: 2 });
    const other = trip({ id: 2, start_date: '2027-05-01', end_date: '2027-05-03', packing_total: 3, packing_packed: 1 });
    const done = trip({ id: 3, start_date: '2027-06-01', end_date: '2027-06-03' });
    expect(openChecklists([focus, other, done], focus, TODAY).map((r) => [r.trip.id, r.tasks, r.unpacked])).toEqual([[2, 0, 2]]);
    const idea = (id: number, trip: number | null, created_at: string): TripIdea => ({
      id, kind: 'DESTINATION', title: `Idee ${id}`, place: '', country: '', category: 'OTHER', custom_category: '', url: '', note: '', season: '',
      has_image: false, trip, created_at,
    });
    expect(savedIdeas([idea(1, null, '2027-01-01'), idea(2, 5, '2027-03-01'), idea(3, null, '2027-02-01')]).map((i) => i.id)).toEqual([3, 1]);
    // E9: von anderen im Haushalt geteilt → nicht in der eigenen Übersicht
    expect(savedIdeas([{ ...idea(4, null, '2027-04-01'), mine: false }, idea(1, null, '2027-01-01')]).map((i) => i.id)).toEqual([1]);
  });

  it('Sparfortschritt getrennt vom Budget, auf 100 % begrenzt', () => {
    expect(savingsProgress([])).toBeNull();
    expect(savingsProgress([{ id: 1, title: 'Japan', current_amount: '1800.00', target_amount: '3000.00' }])).toEqual({ current: 1800, target: 3000, pct: 60 });
    expect(savingsProgress([{ id: 1, title: 'A', current_amount: '500', target_amount: '400' }])?.pct).toBe(100);
  });

  it('Noch zu klären: nur geplante Reise bis 14 Tage vorher, eigene Buchungen und Dokumente, Ziel-Reiter', () => {
    const now = new Date('2027-03-10T09:00:00.000Z');
    const t = trip({ id: 1, title: 'Lissabon', start_date: '2027-03-20', end_date: '2027-03-24', free_cancellation_until: '2027-03-15', accommodation: 'Casa Azul' });
    const bookings = [
      booking({ id: 7, title: 'Mietwagen', kind: 'CAR_RENTAL', status: 'PLANNED' }),
      booking({ id: 8, trip: 2, status: 'PLANNED' }), // andere Reise
      booking({ id: 9, free_cancellation_until: '2027-03-12' }),
    ];
    const documents = [
      doc({ id: 1, valid_until: '2027-03-22' }), // ohne Reise, läuft vor Reiseende ab
      doc({ id: 3, title: 'Alt', valid_until: '2027-03-01', trip: 99 }), // gehört zu einer anderen Reise
    ];
    const points = tripOpenPoints(t, bookings, documents, TODAY, now);
    expect(points.map((p) => p.key)).toEqual(['booking-cancel:9', 'trip-cancel:1', 'doc:1', 'planned:7']);
    expect(points.find((p) => p.key === 'doc:1')?.tab).toBe('dokumente');
    expect(points.find((p) => p.key === 'planned:7')).toMatchObject({ title: 'Mietwagen noch nicht gebucht', tab: 'buchungen', tone: 'amber' });
    expect(points.every((p) => !p.detail.startsWith('Lissabon · '))).toBe(true);

    // Mehr als 14 Tage vorher, unterwegs oder abgesagt: nichts
    expect(tripOpenPoints(trip({ ...t, start_date: '2027-03-25', end_date: '2027-03-28' }), bookings, documents, TODAY, now)).toEqual([]);
    expect(tripOpenPoints(trip({ ...t, start_date: '2027-03-08', end_date: '2027-03-12' }), bookings, documents, TODAY, now)).toEqual([]);
    expect(tripOpenPoints(trip({ ...t, status: 'CANCELLED' }), bookings, documents, TODAY, now)).toEqual([]);
    // Genau 14 Tage vorher zählt noch
    expect(tripOpenPoints(trip({ ...t, start_date: '2027-03-24', end_date: '2027-03-26' }), bookings, [], TODAY, now).length).toBeGreaterThan(0);
  });
});

describe('Reisen-Übersicht: Aufgaben, Buchungen, Reihenfolge (TRAVEL_OVERVIEW.md)', () => {
  const now = new Date('2027-03-10T12:00:00Z');

  it('meldet überfällige und bald fällige Aufgaben je kommender Reise, sonst nichts', () => {
    const trips = [
      trip({ id: 1, title: 'Lissabon', tasks_next_due: '2027-03-08' }),
      trip({ id: 2, title: 'Rom', start_date: '2027-04-01', end_date: '2027-04-05', tasks_next_due: '2027-03-12' }),
      trip({ id: 3, title: 'Wien', start_date: '2027-05-01', end_date: '2027-05-05', tasks_next_due: '2027-03-20' }), // zu weit weg
      trip({ id: 4, title: 'Abgesagt', status: 'CANCELLED', tasks_next_due: '2027-03-01' }),
      trip({ id: 5, title: 'Ohne Termin', tasks_next_due: null }),
    ];
    const items = attentionItems({ trips, documents: [], bookings: [], flights: [] }, TODAY, now);
    expect(items.map((i) => [i.key, i.title, i.tone])).toEqual([
      ['tasks:1', 'Aufgabe überfällig', 'red'],
      ['tasks:2', 'Aufgabe bald fällig', 'amber'],
    ]);
    expect(items[0].detail).toBe('Lissabon · seit 8. März');
    expect(items[1].detail).toBe('Rom · in 2 Tagen');
    expect(items[0].target).toEqual({ kind: 'trip', trip: 1, tab: 'planung' });
  });

  it('anstehende Buchungen: ohne Flüge und Stornierte, Vergangenes weg, laufende Unterkunft als „jetzt“', () => {
    const rows = upcomingBookings([
      booking({ id: 1, kind: 'FLIGHT', starts_at: '2027-03-11T08:00:00Z' }),
      booking({ id: 2, status: 'CANCELLED', starts_at: '2027-03-11T08:00:00Z' }),
      booking({ id: 3, kind: 'TRAIN', title: '', from_place: 'Lissabon', to_place: 'Porto', start_date: '2027-03-01', starts_at: '2027-03-01T08:00:00Z' }),
      booking({ id: 4, title: 'Hotel Baixa', start_date: '2027-03-09', starts_at: '2027-03-09T14:00:00Z', ends_at: '2027-03-12T10:00:00Z' }),
      booking({ id: 5, kind: 'ACTIVITY', title: 'Fado-Abend', status: 'PLANNED', start_date: '2027-03-11', starts_at: '2027-03-11T19:00:00Z' }),
      booking({ id: 6, kind: 'CAR_RENTAL', title: 'Mietwagen', start_date: '2027-03-12', starts_at: '2027-03-12T09:00:00Z' }),
      booking({ id: 7, kind: 'OTHER', title: 'Zu viel', start_date: '2027-03-13', starts_at: '2027-03-13T09:00:00Z' }),
    ], now);
    expect(rows.map((r) => r.booking.id)).toEqual([4, 5, 6]);
    expect(rows[0].now).toBe(true);
    expect(rows[1]).toEqual(expect.objectContaining({ title: 'Fado-Abend', planned: true, now: false }));
    expect(rows[0].detail).toMatch(/^Unterkunft · /);
  });

  it('Reihenfolge folgt dem Reisestatus', () => {
    expect(homeMode(null, TODAY)).toBe('none');
    expect(homeMode(trip({ start_date: '2027-03-08', end_date: '2027-03-12' }), TODAY)).toBe('ongoing');
    expect(homeMode(trip({ start_date: '2027-03-24', end_date: '2027-03-26' }), TODAY)).toBe('soon');
    expect(homeMode(trip({ start_date: '2027-03-25', end_date: '2027-03-26' }), TODAY)).toBe('later');
    expect(homeSections('ongoing').slice(0, 4)).toEqual(['attention', 'today', 'bookings', 'flights']);
    expect(homeSections('soon').slice(0, 2)).toEqual(['attention', 'plan']);
    expect(homeSections('later').indexOf('ideas')).toBeLessThan(homeSections('later').indexOf('lists'));
    expect(homeSections('none')).toEqual(['attention', 'ideas', 'lists']);
  });

  // Travel Hub (08.12.2026, docs/travel/TRAVEL_DASHBOARD_PRIORITY_RULES.md)
  describe('Travel Hub', () => {
    const ongoingA = trip({ id: 10, title: 'Lissabon', start_date: '2027-03-08', end_date: '2027-03-14' });
    const ongoingB = trip({ id: 11, title: 'Porto', start_date: '2027-03-09', end_date: '2027-03-12' });
    const next = trip({ id: 12, title: 'Rom', start_date: '2027-03-11', end_date: '2027-03-13' });
    const later = trip({ id: 13, title: 'Wien', start_date: '2027-05-01', end_date: '2027-05-04' });
    const done = trip({ id: 14, title: 'Berlin', start_date: '2027-02-01', end_date: '2027-02-03', budget_amount: '500.00', budget_spent: '540.00' });
    const doneOld = trip({ id: 15, title: 'Hamburg', start_date: '2026-11-01', end_date: '2026-11-03', status: 'DONE' });
    const cancelled = trip({ id: 16, start_date: '2027-02-10', end_date: '2027-02-12', status: 'CANCELLED' });
    const draft = (extra: Partial<TripDraft>): TripDraft => ({
      id: 1, title: 'Island', destination: '', departure: '', notes: '', travel_type: '', transport_type: '', budget_amount: null, currency: 'EUR',
      idea_count: 0, ...extra,
    });
    const eur = (n: number, c: string) => `${n.toFixed(2)} ${c}`;

    it('mehrere laufende Reisen: früheste Rückkehr zuerst, dann kommende; Auswahl gilt nur für laufende oder kommende', () => {
      const all = [later, next, ongoingA, ongoingB, done];
      expect(focusTrip(all, TODAY)?.id).toBe(11);
      expect(focusTrip(all, TODAY, 13)?.id).toBe(13);
      expect(focusTrip(all, TODAY, 14)?.id).toBe(11); // abgeschlossene Reise ist keine Wahl
      expect(focusTrip(all, TODAY, 999)?.id).toBe(11);
      const choices = focusChoices(all, TODAY);
      expect(choices.map((c) => [c.trip.id, c.when, c.auto])).toEqual([
        [11, 'unterwegs', true],
        [10, 'unterwegs', false],
        [12, 'morgen', false],
        [13, 'in 52 Tagen', false],
      ]);
      expect(focusChoices([later], TODAY)).toEqual([]);
      expect(focusChoices([later, next, ongoingA, ongoingB, trip({ id: 20, start_date: '2027-06-01', end_date: '2027-06-02' })], TODAY)).toHaveLength(4);
    });

    it('ohne Fokus-Reise: Entwurf vor Rückblick vor leer, jeweils eigene Reihenfolge', () => {
      expect(homeMode(null, TODAY, { drafts: 1, completed: 2 })).toBe('draft');
      expect(homeMode(null, TODAY, { drafts: 0, completed: 2 })).toBe('completed');
      expect(homeMode(null, TODAY, { drafts: 0, completed: 0 })).toBe('none');
      expect(homeMode(later, TODAY, { drafts: 3 })).toBe('later');
      expect(homeSections('draft').slice(0, 2)).toEqual(['attention', 'drafts']);
      expect(homeSections('completed').slice(0, 2)).toEqual(['attention', 'review']);
      expect(homeSections('none')).not.toContain('review');
    });

    it('Entwürfe: offene Entscheidungen in fester Reihenfolge, Budget und Ideen nur mit Wert', () => {
      const rows = draftRows(
        [
          draft({ id: 1, updated_at: '2027-01-01' }),
          draft({ id: 2, title: 'Kreta', destination: 'Kreta', budget_amount: '1500.00', idea_count: 3, updated_at: '2027-03-01' }),
          draft({ id: 3, idea_count: 1, updated_at: '2026-12-01' }),
          draft({ id: 4, updated_at: '2026-11-01' }),
        ],
        eur,
      );
      expect(rows.map((r) => r.draft.id)).toEqual([2, 1, 3]);
      expect(rows[0]).toEqual(expect.objectContaining({ open: ['Zeitraum'], budget: 'Budget 1500.00 EUR', ideas: '3 Ideen gesammelt' }));
      expect(rows[1]).toEqual(expect.objectContaining({ open: ['Zeitraum', 'Ziel', 'Budget'], budget: '', ideas: '' }));
      expect(rows[2].ideas).toBe('1 Idee gesammelt');
      expect(draftRows([], eur)).toEqual([]);
    });

    it('Rückblick: abgeschlossene Reisen nach Ende, Abgesagte nie; tatsächliche Kosten mit und ohne Budget', () => {
      expect(completedTrips([doneOld, cancelled, ongoingA, done], TODAY).map((t) => t.id)).toEqual([14, 15]);
      expect(completedTrips([cancelled, later], TODAY)).toEqual([]);
      expect(actualCosts(done)).toEqual({ spent: 540, planned: 500, over: true, currency: 'EUR' });
      expect(actualCosts(trip({ budget_spent: '80.00' }))).toEqual({ spent: 80, planned: null, over: false, currency: 'EUR' });
    });
  });
});
