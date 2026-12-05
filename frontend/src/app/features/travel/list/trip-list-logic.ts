import { Trip } from '../data/travel-api.service';
import { tripLifecycle } from '../shared/trip-lifecycle';

/**
 * Meine Reisen › Suche, Statusfilter, Sortierung (docs/travel/TRAVEL_MY_TRIPS.md § 3). Reine Funktionen: die Liste
 * hält nur den Zustand. Der Status folgt dem Lebenszyklus (shared/trip-lifecycle.ts, wie reisen/lifecycle.py), nicht
 * dem gespeicherten Feld – eine bestätigte Reise, die heute beginnt, ist „Unterwegs“.
 */
export type TripFilter = 'all' | 'planned' | 'ongoing' | 'draft' | 'completed' | 'cancelled' | 'archived';
export type TripSort = 'date' | 'date-desc' | 'title' | 'updated';
export type TripView = 'cards' | 'rows';

export const TRIP_FILTERS: readonly { value: TripFilter; label: string }[] = [
  { value: 'all', label: 'Alle' },
  { value: 'planned', label: 'Geplant' },
  { value: 'ongoing', label: 'Unterwegs' },
  { value: 'draft', label: 'Entwürfe' },
  { value: 'completed', label: 'Abgeschlossen' },
  { value: 'cancelled', label: 'Abgesagt' },
  { value: 'archived', label: 'Archiv' },
];
export const TRIP_SORTS: readonly { value: TripSort; label: string }[] = [
  { value: 'date', label: 'Nach Reisedatum' },
  { value: 'date-desc', label: 'Neueste zuerst' },
  { value: 'title', label: 'Nach Name (A–Z)' },
  { value: 'updated', label: 'Zuletzt geändert' },
];

/** Groß/klein und Akzente egal („malaga“ findet „Málaga“), Leerraum zusammengefasst. */
export function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('de').replace(/\s+/g, ' ').trim();
}

/** Titel, Ziel, weitere Orte, Abreiseort und eigene Beschreibung; alle Wörter müssen vorkommen. */
export function matchesQuery(trip: Pick<Trip, 'title' | 'destination' | 'departure' | 'notes' | 'places'>, query: string): boolean {
  const words = normalize(query).split(' ').filter(Boolean);
  if (!words.length) return true;
  const haystack = normalize([trip.title, trip.destination, trip.departure, ...(trip.places ?? []), trip.notes].join(' '));
  return words.every((w) => haystack.includes(w));
}

/** Archivierte Reisen erscheinen nur im Filter „Archiv“; Entwürfe haben eine eigene Liste (trip-drafts). */
export function matchesFilter(trip: Trip, filter: TripFilter, today: string): boolean {
  if (filter === 'archived') return !!trip.archived;
  if (trip.archived) return false;
  if (filter === 'all') return true;
  if (filter === 'draft') return false;
  return tripLifecycle(trip, today) === filter;
}

/** „Nach Reisedatum“: was noch kommt zuerst (nächste oben), danach Vergangenes (jüngstes oben). */
export function sortTrips(trips: Trip[], sort: TripSort, today: string): Trip[] {
  const list = [...trips];
  const byTitle = (a: Trip, b: Trip) => a.title.localeCompare(b.title, 'de', { sensitivity: 'base' }) || a.id - b.id;
  switch (sort) {
    case 'title':
      return list.sort(byTitle);
    case 'updated':
      return list.sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '') || b.id - a.id);
    case 'date-desc':
      return list.sort((a, b) => b.start_date.localeCompare(a.start_date) || b.id - a.id);
    default: {
      const ahead = (t: Trip) => t.end_date >= today && t.status !== 'CANCELLED' && t.status !== 'DONE';
      return list.sort((a, b) => {
        const [aa, ba] = [ahead(a), ahead(b)];
        if (aa !== ba) return aa ? -1 : 1;
        return aa ? a.start_date.localeCompare(b.start_date) || a.id - b.id : b.end_date.localeCompare(a.end_date) || b.id - a.id;
      });
    }
  }
}

export function filterTrips(trips: Trip[], filter: TripFilter, query: string, sort: TripSort, today: string): Trip[] {
  return sortTrips(trips.filter((t) => matchesFilter(t, filter, today) && matchesQuery(t, query)), sort, today);
}

/** Anzahl je Filter (für die Beschriftung „Archiv 3“), ohne Suche. */
export function filterCounts(trips: Trip[], today: string): Record<TripFilter, number> {
  const counts = Object.fromEntries(TRIP_FILTERS.map((f) => [f.value, 0])) as Record<TripFilter, number>;
  for (const trip of trips) {
    for (const f of TRIP_FILTERS) if (matchesFilter(trip, f.value, today)) counts[f.value]++;
  }
  return counts;
}

/** Ins Archiv dürfen nur abgeschlossene oder abgesagte Reisen (wie reisen/views.py › archive). */
export function canArchive(trip: Trip, today: string): boolean {
  const phase = tripLifecycle(trip, today);
  return !trip.archived && (phase === 'completed' || phase === 'cancelled');
}
