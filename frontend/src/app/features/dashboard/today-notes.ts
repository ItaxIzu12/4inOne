import { IconName } from '../../shared/ui/icons/app-icon';
import { isoDay } from '../../shared/utils/dates/calendar-week';
import { TaskDto } from '../household/data/household-api.service';
import { PersonalEvent, PersonalTask, SubscribedEventDto } from '../organization/data/organization-api.service';
import { TodayDeadline, TomorrowItem } from './today-api.service';

/**
 * „Heute“ der neuen Navigation (D42, docs/LUMIKNOT_V3_PLAN.md Stufe 2): unter dem Tag stehen höchstens zwei Hinweise und
 * der morgige Tag. Reine Funktionen ohne eigene Daten.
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

const MAX_HINTS = 2;
/** So früh taucht eine Reise oder Frist als Hinweis auf. */
export const HINT_DAYS = 14;

export interface HintBudget {
  set: boolean;
  hasData: boolean;
  over: boolean;
  amount: string;
  monthName: string;
  left: number;
  perDay: string | null;
}
export interface HintTrip {
  id: number;
  title: string;
  /** Tage bis zum Beginn; negativ = läuft schon. */
  days: number;
  when: string;
  tasks: string;
}

const inDays = (days: number) => `in ${days} ${days === 1 ? 'Tag' : 'Tagen'}`;

/** Vertragsfristen stehen im Haushaltsordner, Wartung und Garantie im Inventar. */
export function deadlineQuery(art: string | undefined): Record<string, string> {
  return art === 'kuendigung' || art === 'laufzeit' ? { bereich: 'vertraege' } : { tab: 'inventar' };
}

/** Restliches Budget, dann die nächste Reise, dann die nächste Frist – höchstens zwei. Was fehlt, macht Platz. */
export function dayHints(budget: HintBudget | null, trip: HintTrip | null, deadlines: Pick<TodayDeadline, 'art' | 'title' | 'days'>[], base = ''): DayLink[] {
  const hints: DayLink[] = [];
  if (budget?.set) {
    const pace = budget.perDay && budget.left > 1 ? ` · etwa ${budget.perDay} pro Tag` : '';
    hints.push({
      key: 'budget', tone: 'finance', icon: 'finance', time: '', path: `${base}/finanzen`, query: { tab: 'budgets' },
      title: `${budget.amount} ${budget.over ? 'über dem Budget' : 'übrig'}`, meta: `Budget im ${budget.monthName}${pace}`,
    });
  } else if (budget?.hasData) {
    hints.push({
      key: 'budget', tone: 'finance', icon: 'finance', time: '', path: `${base}/finanzen`, query: {},
      title: `${budget.amount} ausgegeben`, meta: `im ${budget.monthName}, ohne Monatsbudget`,
    });
  }
  if (trip && trip.days <= HINT_DAYS) {
    hints.push({
      key: 'trip', tone: 'travel', icon: 'travel', time: '', path: `${base}/reisen`, query: { trip: trip.id },
      title: trip.title, meta: [trip.when, trip.tasks].filter(Boolean).join(' · '),
    });
  }
  // Heute und morgen endende Fristen stehen schon im Tag bzw. unter „Morgen“
  const deadline = deadlines.filter((d) => d.days > 1 && d.days <= HINT_DAYS).sort((a, b) => a.days - b.days)[0];
  if (deadline) {
    hints.push({
      key: 'deadline', tone: 'household', icon: 'household', time: '', path: `${base}/haushalt`, query: deadlineQuery(deadline.art),
      title: deadline.title, meta: `Haushalt · ${inDays(deadline.days)}`,
    });
  }
  return hints.slice(0, MAX_HINTS);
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
