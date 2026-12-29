import { IconName } from '../../shared/ui/icons/app-icon';
import { isoDay } from '../../shared/utils/dates/calendar-week';
import { PlannedItem, euros } from '../finance/data/private-finance-api.service';
import { TaskDto } from '../household/data/household-api.service';
import { PersonalEvent, PersonalTask, SubscribedEventDto } from '../organization/data/organization-api.service';
import { TodayDeadline, TodayDocument, TomorrowItem } from './today-api.service';

/**
 * „Heute“ der neuen Navigation (D42, docs/LUMIKNOT_V3_PLAN.md Stufe 2): neben dem Tag steht, was bald
 * ansteht (Zahlung, Frist, Haushaltsaufgabe, Reisedokument) und der offene Einkauf, darunter der morgige Tag. Reine Funktionen ohne eigene Daten.
 */
export interface DayLink {
  key: string;
  tone: 'finance' | 'household' | 'organisation' | 'travel';
  icon: IconName;
  title: string;
  meta: string;
  /** Uhrzeit „09:30“ (nur Morgen), sonst leer. */
  time: string;
  path: string;
  query: Record<string, string | number>;
}

/** So früh taucht eine Reise oder Frist als Hinweis auf. */
export const HINT_DAYS = 14;

const dayMonth = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const inDays = (days: number) => `in ${days} ${days === 1 ? 'Tag' : 'Tagen'}`;

/** Vertragsfristen stehen im Haushaltsordner, Wartung und Garantie im Inventar. */
export function deadlineQuery(art: string | undefined): Record<string, string> {
  return art === 'kuendigung' || art === 'laufzeit' ? { bereich: 'vertraege' } : { tab: 'inventar' };
}

/** Was die Bereiche zu „Im Blick“ beitragen. Alles darf fehlen. */
export interface HintSources {
  today: string;
  shoppingOpen?: number;
  deadlines?: Pick<TodayDeadline, 'art' | 'title' | 'days'>[];
  /** Nächste Haushaltsaufgabe nach morgen */
  task?: { id: number | string; title: string; due_date: string | null; mine: boolean } | null;
  /** Anstehende Zahlungen aus Finanzen (`FinanceOverview.upcoming`) */
  payments?: Pick<PlannedItem, 'kind' | 'title' | 'amount' | 'date'>[];
  documents?: Pick<TodayDocument, 'title' | 'valid_until'>[];
}

/** Aus jedem Bereich höchstens das Nächste, das Dringendste zuerst; der Einkauf hat kein Datum und steht am Ende. */
export function dayHints(from: HintSources, base = ''): DayLink[] {
  const dated: { days: number; link: DayLink }[] = [];
  const add = (days: number, link: Omit<DayLink, 'time'>) => dated.push({ days, link: { time: '', ...link } });
  const until = (day: string) => Math.round((Date.parse(day) - Date.parse(from.today)) / 86_400_000);

  // Ein Reisebudget ist ein Planwert, keine Zahlung, die jemand erwartet
  const payment = (from.payments ?? []).filter((p) => p.kind !== 'TRIP' && until(p.date) <= HINT_DAYS).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (payment) {
    const days = until(payment.date);
    const when = days < 0 ? `fällig seit ${dayMonth(payment.date)}` : days === 0 ? 'heute fällig' : days === 1 ? 'morgen' : inDays(days);
    add(days, {
      key: 'payment', tone: 'finance', icon: 'finance', path: `${base}/finanzen`, query: { tab: 'overview' },
      title: payment.title || 'Geplante Ausgabe', meta: `Finanzen · ${when} · ${euros(payment.amount)}`,
    });
  }
  const document = (from.documents ?? [])[0];
  if (document) {
    const days = until(document.valid_until);
    const when = days < 0 ? `abgelaufen am ${dayMonth(document.valid_until)}` : days === 0 ? 'läuft heute ab' : days === 1 ? 'läuft morgen ab' : `läuft ${inDays(days)} ab`;
    add(days, { key: 'document', tone: 'travel', icon: 'travel', path: `${base}/reisen/dokumente`, query: {}, title: document.title, meta: `Reisen · ${when}` });
  }
  // Heute und morgen endende Fristen stehen schon im Tag bzw. unter „Morgen“
  const deadline = (from.deadlines ?? []).filter((d) => d.days > 1 && d.days <= HINT_DAYS).sort((a, b) => a.days - b.days)[0];
  if (deadline) {
    add(deadline.days, {
      key: 'deadline', tone: 'household', icon: 'household', path: `${base}/haushalt`, query: deadlineQuery(deadline.art),
      title: deadline.title, meta: `Haushalt · ${inDays(deadline.days)}`,
    });
  }
  const task = from.task;
  if (task?.due_date) {
    const days = until(task.due_date);
    add(days, {
      key: 'task', tone: 'household', icon: 'household', path: `${base}/haushalt`, query: { tab: 'aufgaben', task: task.id },
      title: task.title, meta: `Haushalt · ${inDays(days)}${task.mine ? '' : ' · noch niemand zugeteilt'}`,
    });
  }
  const hints = dated.sort((a, b) => a.days - b.days).map((d) => d.link);
  if (from.shoppingOpen) {
    hints.push({
      key: 'shopping', tone: 'household', icon: 'cart', time: '', path: `${base}/haushalt`, query: { tab: 'einkaufen' },
      title: 'Einkaufsliste', meta: `Haushalt · ${from.shoppingOpen} offen`,
    });
  }
  return hints;
}

/** Demo ohne Server: dieselbe Auswahl wie `next_task` in backend/connections/today.py. */
export function demoNextTask(household: TaskDto[], today: Date, me: string): HintSources['task'] {
  const iso = (days: number) => isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days));
  const next = household
    .filter((t) => t.due_date && t.due_date > iso(1) && t.due_date <= iso(HINT_DAYS) && (!t.assigned_to || t.assigned_to_name === me))
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!))[0];
  return next ? { id: next.id, title: next.title, due_date: next.due_date, mine: !!next.assigned_to } : null;
}

const AREA = {
  organisation: { tone: 'organisation', icon: 'calendar', label: 'Organisation' },
  haushalt: { tone: 'household', icon: 'household', label: 'Haushalt' },
  reisen: { tone: 'travel', icon: 'travel', label: 'Reisen' },
} as const;

export function tomorrowLinks(items: TomorrowItem[], base = ''): DayLink[] {
  return items.map((item) => {
    const area = AREA[item.domain];
    let query: Record<string, string | number>;
    if (item.domain === 'organisation') query = item.kind === 'subscribed' ? { tab: 'calendar' } : { kind: item.kind, id: item.id };
    else if (item.domain === 'haushalt') query = item.kind === 'deadline' ? deadlineQuery(item.art) : { tab: 'aufgaben', task: item.id };
    else query = { trip: item.trip_id!, ...(item.kind === 'event' ? {} : { tab: 'planung' }) };
    return {
      key: `${item.domain}-${item.kind}-${item.id}-${item.time ?? ''}`, tone: area.tone, icon: area.icon, time: item.time ?? '',
      title: item.title, meta: [area.label, item.local ? 'Ortszeit' : '', item.context].filter(Boolean).join(' · '), path: `${base}/${item.domain}`, query,
    };
  });
}

/** Demo ohne Server: dieselbe Auswahl und Reihenfolge wie backend/connections/today.py (Haushalt: meine und nicht zugeteilte). */
export function demoTomorrow(events: PersonalEvent[], tasks: PersonalTask[], household: TaskDto[], day: string, me: string, subscribed: SubscribedEventDto[] = []): TomorrowItem[] {
  const rows: TomorrowItem[] = [
    ...events.map((e) => ({ domain: 'organisation' as const, kind: 'event' as const, id: e.id, title: e.title, context: e.location, time: e.all_day || isoDay(new Date(e.starts_at)) < day ? null : clock(e.starts_at) })),
    ...subscribed.filter((e) => isoDay(new Date(e.starts_at)) === day).map((e) => ({ domain: 'organisation' as const, kind: 'subscribed' as const, id: e.id, title: e.title, context: e.subscription_name, time: e.all_day ? null : clock(e.starts_at) })),
    ...tasks.filter((t) => t.due_date === day && t.status !== 'DONE' && !t.parent_id).map((t) => ({ domain: 'organisation' as const, kind: 'task' as const, id: t.id, title: t.title, context: '', time: t.due_time?.slice(0, 5) ?? null })),
    ...household.filter((t) => t.due_date === day && (!t.assigned_to || t.assigned_to_name === me)).map((t) => ({ domain: 'haushalt' as const, kind: 'task' as const, id: t.id, title: t.title, context: '', time: t.due_time?.slice(0, 5) ?? null })),
  ];
  return rows.sort((a, b) => Number(a.time === null) - Number(b.time === null) || (a.time ?? '').localeCompare(b.time ?? ''));
}

export function tomorrowOf(now: Date): string {
  return isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
}
function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}
