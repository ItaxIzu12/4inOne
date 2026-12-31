import type { FinanceTransaction, PlannedItem } from '../data/private-finance-api.service';

/** Ein Tag im Diagramm „Im Budget übrig“: was am Ende dieses Tages vom Monatsbudget noch frei ist bzw. voraussichtlich frei sein wird. */
export interface RemainingDay {
  day: number;
  /** In Euro, auf Cent genau; negativ = über dem Budget. */
  left: number;
  /** Nach heute: Geplantes ist abgezogen, bezahlt ist es noch nicht. */
  expected: boolean;
  /** Was an diesem Tag gezählt hat („Bäckerei und 1 weitere“); leer, wenn nichts war. */
  note: string;
}

const cents = (value: string | number) => Math.round(Math.abs(Number(value) || 0) * 100);

/**
 * Verteilt die Monatszahlen des Servers auf Tage (FCS § 6.2): Budget − Sparbeiträge − Ausgaben bis zum Tag, nach heute
 * zusätzlich − Geplantes bis zum Tag. Rechnet nichts hoch; der letzte Tag ist immer `available` des Servers.
 * - Sparbeiträge sind den ganzen Monat abgezogen: sie stehen ab dem 1. nicht mehr zum Ausgeben bereit.
 * - Transaktionen nach heute kommen nur über `planned` hinein (dort stehen sie als TRANSACTION) – sonst zählten sie doppelt.
 * - Fälliges, das noch niemand bestätigt hat (Datum bis heute), wird heute abgezogen; in vergangenen Monaten gibt es das nicht.
 */
export function remainingDays(input: {
  month: string;
  total: string;
  saved: string;
  transactions: readonly Pick<FinanceTransaction, 'type' | 'amount' | 'date' | 'note'>[];
  planned: readonly Pick<PlannedItem, 'amount' | 'date' | 'title'>[];
  today: string;
}): RemainingDay[] {
  const { month, today } = input;
  const [year, m] = month.split('-').map(Number);
  const count = new Date(year, m, 0).getDate();
  // 0: der Monat liegt noch vor uns, `count`: er ist vorbei
  const current = month === today.slice(0, 7) ? Number(today.slice(8, 10)) : month < today.slice(0, 7) ? count : 0;
  const base = cents(input.total) - Math.round(Number(input.saved) * 100);
  const spent = new Array<number>(count + 1).fill(0);
  const names: string[][] = Array.from({ length: count + 1 }, () => []);
  for (const t of input.transactions) {
    if (t.type === 'INCOME' || !t.date.startsWith(month) || t.date > today) continue;
    const day = Number(t.date.slice(8, 10));
    spent[day] += t.type === 'REFUND' ? -cents(t.amount) : cents(t.amount);
    names[day].push(t.note || (t.type === 'REFUND' ? 'Erstattung' : 'Ausgabe'));
  }
  const planned = new Array<number>(count + 1).fill(0);
  for (const p of input.planned) {
    const day = Math.min(count, Math.max(Number(p.date.slice(8, 10)), current, 1));
    planned[day] += cents(p.amount);
    names[day].push(p.title || 'Ausgabe');
  }
  const days: RemainingDay[] = [];
  let paid = 0;
  let open = 0;
  for (let day = 1; day <= count; day++) {
    paid += spent[day];
    open += planned[day];
    const [first, ...rest] = names[day];
    days.push({
      day,
      left: (base - Math.max(0, paid) - open) / 100, // Erstattungen heben die Ausgaben nie unter 0 (FCS § 6.2, A⁺)
      expected: day > current,
      note: first ? (rest.length ? `${first} und ${rest.length} weitere` : first) : '',
    });
  }
  return days;
}
