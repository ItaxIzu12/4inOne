import { Trip } from '../data/travel-api.service';
import { canArchive, filterCounts, filterTrips, matchesQuery, normalize, sortTrips } from './trip-list-logic';

const TODAY = '2026-12-05';

function trip(id: number, extra: Partial<Trip> = {}): Trip {
  return {
    id, title: `Reise ${id}`, destination: '', departure: '', start_date: '2027-01-10', end_date: '2027-01-12', notes: '',
    status: 'PLANNED', travel_type: '', transport_type: '', baggage: [], climate: '', budget_amount: null, currency: 'EUR',
    accommodation: '', accommodation_area: '', transport_note: '', created_at: '', updated_at: '2026-12-01T10:00:00Z',
    packing_total: 0, packing_packed: 0, tasks_open: 0, tasks_total: 0, events_count: 0, budget_spent: '0.00',
    participants: [], my_role: 'OWNER', ...extra,
  } as Trip;
}

describe('Meine Reisen › Suche, Filter, Sortierung', () => {
  const lisbon = trip(1, { title: 'Portugal', destination: 'Lissabon', places: ['Porto', 'Sintra'], notes: 'Fado hören' });
  const malaga = trip(2, { title: 'Sonne', destination: 'Málaga, Spanien', start_date: '2026-12-04', end_date: '2026-12-08' });
  const past = trip(3, { title: 'Harz', destination: 'Wernigerode', start_date: '2026-10-01', end_date: '2026-10-03' });
  const cancelled = trip(4, { title: 'Rom', destination: 'Rom', status: 'CANCELLED' });
  const archived = trip(5, { title: 'Wien', destination: 'Wien', start_date: '2026-05-01', end_date: '2026-05-03', archived: true });
  const all = [lisbon, malaga, past, cancelled, archived];

  it('sucht in Titel, Ziel, weiteren Orten und Beschreibung, ohne Akzente und Groß/Klein', () => {
    expect(normalize('  Málaga   SPANIEN ')).toBe('malaga spanien');
    expect(matchesQuery(lisbon, 'sintra')).toBe(true);
    expect(matchesQuery(lisbon, 'fado portugal')).toBe(true);
    expect(matchesQuery(lisbon, 'fado berlin')).toBe(false);
    expect(matchesQuery(malaga, 'malaga')).toBe(true);
    expect(matchesQuery({ ...lisbon, places: undefined }, '')).toBe(true);
  });

  it('filtert nach Lebenszyklus; Archiv nur im Filter „Archiv“, Entwürfe nie in der Reiseliste', () => {
    const ids = (filter: Parameters<typeof filterTrips>[1]) => filterTrips(all, filter, '', 'date', TODAY).map((t) => t.id);
    expect(ids('all')).toEqual([2, 1, 4, 3]); // Abgesagtes zählt nicht als „kommt noch“
    expect(ids('planned')).toEqual([1]);
    expect(ids('ongoing')).toEqual([2]);
    expect(ids('completed')).toEqual([3]);
    expect(ids('cancelled')).toEqual([4]);
    expect(ids('archived')).toEqual([5]);
    expect(ids('draft')).toEqual([]);
    expect(filterCounts(all, TODAY)).toEqual({ all: 4, planned: 1, ongoing: 1, draft: 0, completed: 1, cancelled: 1, archived: 1 });
  });

  it('sortiert nach Datum (Kommendes zuerst), neueste zuerst, Name und zuletzt geändert', () => {
    const list = [past, lisbon, malaga];
    expect(sortTrips(list, 'date', TODAY).map((t) => t.id)).toEqual([2, 1, 3]);
    expect(sortTrips(list, 'date-desc', TODAY).map((t) => t.id)).toEqual([1, 2, 3]);
    expect(sortTrips(list, 'title', TODAY).map((t) => t.title)).toEqual(['Harz', 'Portugal', 'Sonne']);
    const touched = { ...past, updated_at: '2026-12-04T09:00:00Z' };
    expect(sortTrips([lisbon, touched], 'updated', TODAY)[0].id).toBe(3);
  });

  it('archivieren nur, was abgeschlossen oder abgesagt ist', () => {
    expect(canArchive(past, TODAY)).toBe(true);
    expect(canArchive(cancelled, TODAY)).toBe(true);
    expect(canArchive(lisbon, TODAY)).toBe(false);
    expect(canArchive(malaga, TODAY)).toBe(false);
    expect(canArchive(archived, TODAY)).toBe(false);
  });
});
