import { EventReminder, PersonalEvent, SeriesScope } from '../data/organization-api.service';
import { isoToZoned, zonedToIso } from './calendar-logic';

/**
 * Termin-Formular (Planner Phase 05): Datum und Uhrzeit gelten in der Zeitzone des Termins (nicht zwingend der des
 * Browsers), ganztägige Termine sind reine Daten. Reine Funktionen, getestet in event-form-logic.spec.ts.
 */

export interface EventTimesInput {
  date: string;
  all_day: boolean;
  start_time: string;
  end_date: string;
  end_time: string;
  timezone: string;
}

export interface EventTimes {
  all_day: boolean;
  starts_at: string;
  ends_at: string | null;
  start_date: string | null;
  end_date: string | null;
}

export type TimesError = { field: 'end_time' | 'end_date'; message: string };

const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + n));
  return date.toISOString().slice(0, 10);
};
export const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00Z`) - Date.parse(`${b}T00:00Z`)) / 86_400_000);

/** Formular → Zeitpunkte. Ohne Uhrzeit gilt der Termin als ganztägig (wie bisher). Ende vor Beginn → Feldfehler. */
export function eventTimes(v: EventTimesInput): EventTimes | TimesError {
  const allDay = v.all_day || !v.start_time;
  if (allDay) {
    const end = v.end_date && v.end_date !== v.date ? v.end_date : null;
    if (end && end < v.date) return { field: 'end_date', message: 'Das Enddatum liegt vor dem Startdatum.' };
    return {
      all_day: true,
      // starts_at nur als Platzhalter (der Server leitet ihn aus start_date ab); Mitternacht in der Zone des Termins
      starts_at: zonedToIso(v.date, '00:00', v.timezone),
      ends_at: end ? zonedToIso(end, '00:00', v.timezone) : null,
      start_date: v.date,
      end_date: end,
    };
  }
  const starts = zonedToIso(v.date, v.start_time, v.timezone);
  let ends: string | null = null;
  if (v.end_time || v.end_date) {
    ends = zonedToIso(v.end_date || v.date, v.end_time || v.start_time, v.timezone);
    if (ends < starts) {
      return (v.end_date || v.date) === v.date
        ? { field: 'end_time', message: 'Das Ende liegt vor dem Beginn.' }
        : { field: 'end_date', message: 'Das Enddatum liegt vor dem Startdatum.' };
    }
  }
  return { all_day: false, starts_at: starts, ends_at: ends, start_date: null, end_date: null };
}

export const isTimesError = (t: EventTimes | TimesError): t is TimesError => 'field' in t;

/** Termin (bzw. Vorkommen) → Formularfelder in der Zone des Termins. */
export function formTimes(e: Pick<PersonalEvent, 'starts_at' | 'ends_at' | 'all_day' | 'start_date' | 'end_date'>, zone: string) {
  if (e.all_day) {
    const start = e.start_date ?? isoToZoned(e.starts_at, zone).day;
    const end = e.end_date ?? (e.ends_at ? isoToZoned(e.ends_at, zone).day : '');
    return { date: start, start_time: '', end_date: end && end !== start ? end : '', end_time: '' };
  }
  const start = isoToZoned(e.starts_at, zone);
  const end = e.ends_at ? isoToZoned(e.ends_at, zone) : null;
  return { date: start.day, start_time: start.time, end_date: end && end.day !== start.day ? end.day : '', end_time: end ? end.time : '' };
}

/**
 * „Alle Termine der Serie“ aus einem Vorkommen heraus ändern: das Formular zeigt das angeklickte Vorkommen. Wird dort
 * der Tag verschoben, rückt die ganze Serie um dieselbe Zahl Tage; die Uhrzeit gilt für alle Vorkommen (lokal in der
 * Zone, also auch über die Sommerzeit hinweg gleich). Die Dauer kommt aus dem Formular.
 */
export function seriesTimes(seriesStartDay: string, occurrenceDay: string, times: EventTimes, zone: string): EventTimes {
  const newDay = times.all_day ? times.start_date! : isoToZoned(times.starts_at, zone).day;
  const day = addDays(seriesStartDay, dayDiff(newDay, occurrenceDay));
  if (times.all_day) {
    const span = times.end_date ? dayDiff(times.end_date, times.start_date!) : 0;
    const end = span ? addDays(day, span) : null;
    return { all_day: true, starts_at: zonedToIso(day, '00:00', zone), ends_at: end ? zonedToIso(end, '00:00', zone) : null, start_date: day, end_date: end };
  }
  const starts = zonedToIso(day, isoToZoned(times.starts_at, zone).time, zone);
  const length = times.ends_at ? Date.parse(times.ends_at) - Date.parse(times.starts_at) : null;
  return { all_day: false, starts_at: starts, ends_at: length !== null ? new Date(Date.parse(starts) + length).toISOString() : null, start_date: null, end_date: null };
}

/** Welche Erinnerungen anzulegen und welche zu löschen sind. */
export function reminderDiff(current: readonly EventReminder[], wanted: readonly number[]): { add: number[]; remove: number[] } {
  const have = new Set(current.map((r) => r.minutes_before));
  return {
    add: wanted.filter((m) => !have.has(m)),
    remove: current.filter((r) => !wanted.includes(r.minutes_before)).map((r) => r.id),
  };
}

/** „Nur Montag, 21. Dezember“ · „Ab dem 21. Dezember“ · „Alle Termine der Serie“ – mit dem, was jeweils gleich bleibt. */
export function seriesScopeTexts(e: Pick<PersonalEvent, 'starts_at' | 'original_start'> | null): Record<SeriesScope, { label: string; note: string }> {
  const at = e ? new Date(e.original_start ?? e.starts_at) : null;
  const day = at?.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
  const weekday = at?.toLocaleDateString('de-DE', { weekday: 'long' });
  return {
    one: { label: day ? `Nur ${weekday}, ${day}` : 'Nur dieser Termin', note: 'Alle anderen bleiben, wie sie sind' },
    following: { label: day ? `Ab dem ${day}` : 'Dieser und alle folgenden', note: 'Frühere bleiben, wie sie waren' },
    all: { label: 'Alle Termine der Serie', note: 'Auch die vergangenen' },
  };
}
