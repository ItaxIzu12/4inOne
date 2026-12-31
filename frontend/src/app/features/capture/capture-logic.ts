import { addDays } from '../organization/shared/org-overview-logic';
import { splitQuickEntry } from '../household/shared/shopping-rules';
import { BUY_VERBS, EVENT_ENDINGS, INCOME_WORDS, LINK_WORDS, NOT_VERBS, PAY_VERBS, PRODUCT_ENDINGS, PRODUCT_WORDS, TASK_VERBS } from './capture-words';

/**
 * Schnellerfassung (D42, V3 Stufe 4): ein Satz → Ausgabe, Einnahme, Termin, Aufgabe, Einkauf oder Notiz. Reine
 * Funktionen mit festen Regeln, kein Modell (D20). Im Zweifel eine Aufgabe; was nicht sicher erkannt ist, bleibt im Titel.
 */
export type CaptureKind = 'expense' | 'income' | 'event' | 'task' | 'shopping' | 'note';
export interface CaptureItem {
  name: string;
  quantity: string;
}
export interface CaptureDraft {
  kind: CaptureKind;
  title: string;
  /** JJJJ-MM-TT */
  date: string | null;
  /** HH:MM */
  time: string | null;
  endTime: string | null;
  /** „4.50“ wie die Finanz-Schnittstelle */
  amount: string | null;
  items: CaptureItem[];
  /** Nur Notiz: Text neben dem Titel */
  body?: string;
}

const PREFIX: Record<string, CaptureKind> = {
  ausgabe: 'expense', einnahme: 'income', termin: 'event', aufgabe: 'task', einkauf: 'shopping', notiz: 'note',
};
const DAY_WORDS: Record<string, number> = { vorgestern: -2, gestern: -1, heute: 0, morgen: 1, übermorgen: 2 };
const WEEKDAYS = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'];
const MONTHS = ['jan', 'feb', 'mär', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'];
/** Tageszeit → so steht sie im Titel, wenn keine Uhrzeit dabei ist */
const DAYPARTS: Record<string, string> = {
  früh: 'morgens', morgen: 'morgens', vormittag: 'vormittags', mittag: 'mittags', nachmittag: 'nachmittags', abend: 'abends', nacht: 'nachts',
};
const PART = `(?:\\s*(${Object.keys(DAYPARTS).join('|')}))?`;
/** Ende eines Wortes; \b kennt keine Umlaute */
const END = '(?=[\\s,;!?]|$)';
const re = (source: string) => new RegExp(source, 'iu');

const lower = (text: string) => text.toLocaleLowerCase('de');
const pad = (n: number) => String(n).padStart(2, '0');
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const tidy = (text: string) =>
  text.replace(/\s+/g, ' ').replace(/\s+([,;.!?])/g, '$1').replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '').trim();
const words = (text: string) => lower(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const validDay = (y: number, m: number, d: number): string | null => {
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};

interface When {
  /** Tag nach vorn gelesen (Termin, Aufgabe) und nach hinten (Ausgabe: „Bäcker 4,50 Montag“) */
  next: string;
  last: string;
  part: string;
  until: boolean;
}

/** Findet genau eine Tagesangabe. Mehrere oder „jeden Montag“ sind nicht eindeutig: dann bleibt alles im Titel. */
function takeDate(text: string, today: string): { rest: string; when: When | null } {
  const none = { rest: text, when: null };
  if (/(?:^|\s)(?:jede[nrs]?|alle)\s/iu.test(text)) return none;
  const year = Number(today.slice(0, 4));
  const inYear = (month: number, day: number, given?: string) => {
    if (given) {
      const exact = validDay(given.length === 2 ? 2000 + Number(given) : Number(given), month, day);
      return exact ? { next: exact, last: exact } : null;
    }
    // Ohne Jahr: der nächste bzw. letzte solche Tag; der 29. Februar braucht dafür bis zu acht Jahre
    const near = (step: 1 | -1) => {
      for (let y = year, i = 0; i < 9; i++, y += step) {
        const found = validDay(y, month, day);
        if (found && (step === 1 ? found >= today : found <= today)) return found;
      }
      return null;
    };
    const [next, last] = [near(1), near(-1)];
    return next && last ? { next, last } : null;
  };
  const rules: [RegExp, (m: RegExpExecArray) => { next: string; last: string; part?: string } | null][] = [
    [
      re(`(?:^|\\s)(bis\\s+)?(?:zum\\s+|am\\s+|vom\\s+)?(\\d{1,2})\\.\\s?(\\d{1,2})\\.(\\d{4}|\\d{2})?${END}`),
      (m) => inYear(Number(m[3]), Number(m[2]), m[4]),
    ],
    [
      re(`(?:^|\\s)(bis\\s+)?(?:zum\\s+|am\\s+|vom\\s+)?(\\d{1,2})\\.\\s?(${MONTHS.join('|')})\\p{L}*\\.?(?:\\s+(\\d{4}))?${END}`),
      (m) => inYear(MONTHS.indexOf(lower(m[3])) + 1, Number(m[2]), m[4]),
    ],
    [
      re(`(?:^|\\s)(bis\\s+)?in\\s+(\\d{1,3}|einem|einer)\\s+(tag|tagen|woche|wochen)${END}`),
      (m) => {
        const day = addDays(today, (Number(m[2]) || 1) * (lower(m[3]).startsWith('w') ? 7 : 1));
        return { next: day, last: day };
      },
    ],
    [
      re(`(?:^|\\s)(bis\\s+)?(${Object.keys(DAY_WORDS).join('|')})${PART}${END}`),
      (m) => {
        const day = addDays(today, DAY_WORDS[lower(m[2])]);
        return { next: day, last: day, part: m[3] };
      },
    ],
    [
      re(`(?:^|\\s)(bis\\s+)?(?:am\\s+)?(?:(nächsten|kommenden|diesen|letzten)\\s+)?(${WEEKDAYS.join('|')})${PART}${END}`),
      (m) => {
        const ahead = (WEEKDAYS.indexOf(lower(m[3])) - weekday(today) + 7) % 7;
        const last = addDays(today, ahead - 7);
        return { next: lower(m[2] ?? '') === 'letzten' ? last : addDays(today, ahead || 7), last, part: m[4] };
      },
    ],
  ];
  for (const [index, [pattern, read]] of rules.entries()) {
    const m = pattern.exec(text);
    const found = m && read(m);
    if (!m || !found) continue;
    const rest = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
    // „Freitag, 12.3.“ nennt denselben Tag zweimal; zwei verschiedene Tage sind nicht eindeutig
    let left = rest;
    for (const [other, readOther] of rules.slice(index)) {
      const again = other.exec(left);
      const second = again && readOther(again);
      if (!again || !second) continue;
      if (weekday(second.next) !== weekday(found.next) || !WEEKDAYS.some((d) => lower(again[0]).includes(d))) return none;
      left = `${left.slice(0, again.index)} ${left.slice(again.index + again[0].length)}`;
    }
    return { rest: left, when: { next: found.next, last: found.last, part: lower(found.part ?? ''), until: !!m[1] } };
  }
  return none;
}

function takeTime(text: string, part: string): { rest: string; time: string | null; endTime: string | null } {
  const clock = (h: string, m?: string) => {
    let hour = Number(h);
    if ((part === 'abend' && hour >= 5 && hour < 12) || (part === 'nachmittag' && hour >= 1 && hour < 7)) hour += 12;
    return hour < 24 && Number(m ?? 0) < 60 ? `${pad(hour)}:${m ?? '00'}` : null;
  };
  const cut = (m: RegExpExecArray) => `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
  const T = '(\\d{1,2})(?:[:.](\\d{2}))?';
  const range = re(`(?:^|\\s)(?:von\\s+|um\\s+)?${T}(?:\\s*uhr)?\\s*(?:-|–|bis)\\s*${T}\\s*uhr${END}`).exec(text);
  if (range) {
    const [time, endTime] = [clock(range[1], range[2]), clock(range[3], range[4])];
    if (time && endTime) return { rest: cut(range), time, endTime };
  }
  for (const pattern of [`(?:um\\s+|ab\\s+)?${T}\\s*uhr`, '(?:um\\s+|ab\\s+)?(\\d{1,2}):(\\d{2})', 'um\\s+(\\d{1,2})(?!\\s*(?:€|euro|eur))']) {
    const m = re(`(?:^|\\s)${pattern}${END}`).exec(text);
    const time = m && clock(m[1], m[2]);
    if (m && time) return { rest: cut(m), time, endTime: null };
  }
  return { rest: text, time: null, endTime: null };
}

/** Genau ein Betrag: mit Währung („12 €“) oder zwei Nachkommastellen („4,50“). „1,50 l“ ist eine Menge. */
function takeAmount(text: string): { rest: string; amount: string | null; plus: boolean } {
  const none = { rest: text, amount: null, plus: false };
  const NUMBER = '(\\d{1,3}(?:\\.\\d{3})+|\\d{1,8})';
  const pattern = new RegExp(
    `(^|\\s)([+-]?)(?:€\\s*)?${NUMBER}(?:(?:,(\\d{1,2})|\\.(\\d{2}))?\\s*(?:€|euro|eur)|,(\\d{2})(?!\\s*(?:l|ml|kg|g|m|cm|km|h|std|uhr|%)(?:\\s|$)))${END}`,
    'giu',
  );
  const found = [...text.matchAll(pattern)];
  if (found.length !== 1) return none;
  const m = found[0];
  const amount = `${Number(m[3].replaceAll('.', ''))}.${(m[4] ?? m[5] ?? m[6] ?? '').padEnd(2, '0')}`;
  if (Number(amount) <= 0) return none;
  return { rest: `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`, amount, plus: m[2] === '+' };
}

const endsWithAny = (word: string, endings: readonly string[]) => endings.some((ending) => word.endsWith(ending));

function isProduct(text: string): boolean {
  const { name, quantity } = splitQuickEntry(text);
  const all = words(name);
  if (!all.length || all.length > 3 || all.some((w) => LINK_WORDS.has(w))) return false;
  if (/\p{L}/u.test(quantity)) return true; // bekannte Einheit: „2 kg Birnen“
  const last = all[all.length - 1];
  return PRODUCT_WORDS.has(last) || endsWithAny(last, PRODUCT_ENDINGS);
}

/** „2 l Milch, Eier und Brot“ → drei Artikel. Das Komma in „1,5 l“ trennt nicht. */
function shoppingItems(text: string): CaptureItem[] {
  return text
    .split(/[;\n]|,(?!\d)|(?<!\d),/u)
    .flatMap((piece) => {
      const both = piece.split(/\s+und\s+/iu);
      return both.length > 1 && both.every(isProduct) ? both : [piece];
    })
    .map(tidy)
    .filter(Boolean)
    .map((piece) => splitQuickEntry(piece));
}
const looksLikeShopping = (text: string) => {
  const names = shoppingItems(text).map((i) => (i.quantity ? `${i.quantity} ${i.name}` : i.name));
  return names.length > 0 && names.every(isProduct);
};

/** Tätigkeit am Satzende: bekannt oder klein geschrieben auf -en, -ern, -eln („Keller entrümpeln“). */
function verbAtEnd(text: string): string | null {
  const last = /(\p{L}+)[.!?]?$/u.exec(tidy(text))?.[1] ?? '';
  const word = lower(last);
  if (TASK_VERBS.has(word)) return word;
  const several = words(text).length > 1;
  return several && last === word && /(?:en|ern|eln)$/.test(word) && !NOT_VERBS.has(word) && !isProduct(word) && !endsWithAny(word, EVENT_ENDINGS) ? word : null;
}

/** @param chosen von der Person gewählte Art; ohne sie entscheiden die Regeln. */
export function interpret(input: string, now: { day: string; time: string }, chosen?: CaptureKind): CaptureDraft {
  const prefix = /^\s*(\p{L}+)\s*:\s*/u.exec(input);
  const named = prefix ? PREFIX[lower(prefix[1])] : undefined;
  const text = tidy(named ? input.slice(prefix![0].length) : input);

  const dated = takeDate(text, now.day);
  const timed = takeTime(dated.rest, dated.when?.part ?? '');
  const money = takeAmount(timed.rest);
  const when = dated.when;
  const verb = verbAtEnd(timed.rest);
  const part = when?.part && !timed.time ? `, ${DAYPARTS[when.part]}` : '';
  const spoken = tidy(timed.rest) && tidy(timed.rest) + part;

  const decide = (): CaptureKind => {
    const future = !!when && when.last > now.day;
    if (money.amount && !timed.time && !future && !when?.until && !(verb && PAY_VERBS.has(verb))) {
      return money.plus || words(money.rest).some((w) => INCOME_WORDS.has(w)) ? 'income' : 'expense';
    }
    if (when?.until) return 'task';
    if (verb) return !when && !timed.time && BUY_VERBS.has(verb) && looksLikeShopping(withoutLast(timed.rest)) ? 'shopping' : 'task';
    if (timed.time) return 'event';
    if (when && words(timed.rest).some((w) => endsWithAny(w, EVENT_ENDINGS))) return 'event';
    return !when && looksLikeShopping(text) ? 'shopping' : 'task';
  };
  const kind = chosen ?? named ?? decide();
  const draft: CaptureDraft = { kind, title: spoken, date: when?.next ?? null, time: timed.time, endTime: null, amount: null, items: [] };

  switch (kind) {
    case 'expense':
    case 'income': {
      // Selbst als Ausgabe gewählt: dann zählt auch eine ganze Zahl am Ende („Bäcker 4“)
      const plain = money.amount ? null : /(?:^|\s)(\d{1,6})$/.exec(tidy(timed.rest));
      const rest = plain ? tidy(timed.rest).slice(0, plain.index) : money.rest;
      const amount = money.amount ?? (plain && Number(plain[1]) ? `${Number(plain[1])}.00` : null);
      return { ...draft, title: tidy(rest), amount, date: when?.last ?? now.day, time: null };
    }
    case 'event':
      // Uhrzeit ohne Tag: heute, wenn sie noch kommt, sonst morgen
      return { ...draft, endTime: timed.endTime, date: draft.date ?? (timed.time ? addDays(now.day, timed.time > now.time ? 0 : 1) : null) };
    case 'task':
      return { ...draft, date: draft.date ?? (timed.time ? addDays(now.day, timed.time > now.time ? 0 : 1) : null) };
    case 'shopping': {
      const wanted = verb && BUY_VERBS.has(verb) ? withoutLast(text) : text;
      return { ...draft, title: wanted, date: null, time: null, items: shoppingItems(wanted) };
    }
    case 'note':
      return { ...draft, title: text, date: null, time: null };
  }
}
const withoutLast = (text: string) => tidy(tidy(text).replace(/\s*\p{L}+[.!?]?$/u, ''));
