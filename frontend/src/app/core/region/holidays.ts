/**
 * Gesetzliche Feiertage in Deutschland nach Bundesland (Travel E3, 27.12.2026) – fest berechnet, ohne Außendienst.
 * Gegenstück im Backend: `core/holidays.py` (dort steht, was bewusst fehlt); beide prüfen dieselben Zahlen.
 */
export const FEDERAL_STATES = {
  BW: 'Baden-Württemberg', BY: 'Bayern', BE: 'Berlin', BB: 'Brandenburg', HB: 'Bremen', HH: 'Hamburg', HE: 'Hessen',
  MV: 'Mecklenburg-Vorpommern', NI: 'Niedersachsen', NW: 'Nordrhein-Westfalen', RP: 'Rheinland-Pfalz', SL: 'Saarland',
  SN: 'Sachsen', ST: 'Sachsen-Anhalt', SH: 'Schleswig-Holstein', TH: 'Thüringen',
} as const;
export type FederalState = keyof typeof FEDERAL_STATES;

export interface Holiday {
  date: string;
  name: string;
}

const EPIPHANY = ['BW', 'BY', 'ST'];
const CORPUS_CHRISTI = ['BW', 'BY', 'HE', 'NW', 'RP', 'SL'];
const ALL_SAINTS = ['BW', 'BY', 'NW', 'RP', 'SL'];
/** Bundesland → erstes Jahr */
const WOMENS_DAY: Partial<Record<FederalState, number>> = { BE: 2019, MV: 2023 };
const REFORMATION: Partial<Record<FederalState, number>> = { BB: 1991, MV: 1991, SN: 1991, ST: 1991, TH: 1991, HB: 2018, HH: 2018, NI: 2018, SH: 2018 };

// Mittag in UTC: reine Kalendertage, unabhängig von Zeitzone und Zeitumstellung
const utc = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day, 12));
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Ostersonntag (gregorianisch, Meeus/Jones/Butcher). */
export function easter(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const m = (32 + 2 * e + 2 * i - h - k) % 7;
  const n = Math.floor((a + 11 * h + 22 * m) / 451);
  const sum = h + m - 7 * n + 114;
  return isoDay(utc(year, Math.floor(sum / 31), (sum % 31) + 1));
}

export function holidays(year: number, state: FederalState): Holiday[] {
  const [, em, ed] = easter(year).split('-').map(Number);
  const fromEaster = (offset: number) => isoDay(utc(year, em, ed + offset));
  const fixed = (month: number, day: number) => isoDay(utc(year, month, day));
  const nov22 = utc(year, 11, 22).getUTCDay();
  const rows: [boolean, string, string][] = [
    [true, fixed(1, 1), 'Neujahr'],
    [EPIPHANY.includes(state), fixed(1, 6), 'Heilige Drei Könige'],
    [year >= (WOMENS_DAY[state] ?? 9999), fixed(3, 8), 'Internationaler Frauentag'],
    [true, fromEaster(-2), 'Karfreitag'],
    [true, fromEaster(1), 'Ostermontag'],
    [true, fixed(5, 1), 'Tag der Arbeit'],
    [state === 'BE' && (year === 2020 || year === 2025), fixed(5, 8), 'Tag der Befreiung'],
    [true, fromEaster(39), 'Christi Himmelfahrt'],
    [true, fromEaster(50), 'Pfingstmontag'],
    [CORPUS_CHRISTI.includes(state), fromEaster(60), 'Fronleichnam'],
    [state === 'SL', fixed(8, 15), 'Mariä Himmelfahrt'],
    [state === 'TH' && year >= 2019, fixed(9, 20), 'Weltkindertag'],
    [true, fixed(10, 3), 'Tag der Deutschen Einheit'],
    [year === 2017 || year >= (REFORMATION[state] ?? 9999), fixed(10, 31), 'Reformationstag'], // 2017 einmalig bundesweit
    [ALL_SAINTS.includes(state), fixed(11, 1), 'Allerheiligen'],
    [state === 'SN', fixed(11, 22 - ((nov22 + 4) % 7)), 'Buß- und Bettag'], // Mittwoch vor dem 23. November
    [true, fixed(12, 25), '1. Weihnachtstag'],
    [true, fixed(12, 26), '2. Weihnachtstag'],
  ];
  // Ein Tag zählt einmal, auch wenn zwei Feiertage zusammenfallen
  return [...new Map(rows.filter(([on]) => on).map(([, date, name]) => [date, { date, name }])).values()].sort((x, y) => x.date.localeCompare(y.date));
}

/** Feiertage in [start, end], die auf Montag bis Freitag fallen; leer ohne Bundesland. */
export function workdayHolidays(start: string, end: string, state: FederalState | ''): Holiday[] {
  if (!state || !start || !end) return [];
  const out: Holiday[] = [];
  for (let year = Number(start.slice(0, 4)); year <= Number(end.slice(0, 4)); year++) {
    out.push(...holidays(year, state).filter((h) => h.date >= start && h.date <= end && ![0, 6].includes(new Date(`${h.date}T12:00Z`).getUTCDay())));
  }
  return out;
}
