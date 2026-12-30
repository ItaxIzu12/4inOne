import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, map, of, switchMap } from 'rxjs';
import { AutoLinksApi } from '../../shared/features/connections/auto-links-api.service';
import { isoDay } from '../../shared/utils/dates/calendar-week';
import { HAUSHALT_DATA_PROVIDER } from '../household/data/household-data-provider';
import { OrganisationApi, PersonalEvent } from '../organization/data/organization-api.service';
import { ReisenApi, Trip } from '../travel/data/travel-api.service';
import { bookingMoments } from '../travel/shared/booking-logic';
import type { PlanApi, PlanDone, PlanItem, PlanOverview, PlanSharing, PlanTask } from './plan-api.service';

const ME = 'Sophie';
const HOME: PlanSharing = { shared: true, shared_label: 'Zuhause' };
const tripSharing = (trip: Trip): PlanSharing => (trip.participants.length > 1 ? { shared: true, shared_label: 'Mitreisende' } : { shared: false });
function eventSharing(e: PersonalEvent): PlanSharing {
  const label = e.calendar_name || (e.created_by ? `Von ${e.created_by}` : e.shared_with?.length ? 'Von dir geteilt' : '');
  return { shared: !!label, shared_label: label };
}
const time = (at: Date) => at.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Tage und Uhrzeit wie `_span` im Backend: Endet etwas um Mitternacht, gehört der neue Tag nicht mehr dazu. */
function span(starts: string, ends: string | null | undefined, allDay: boolean): Pick<PlanItem, 'date' | 'end_date' | 'time'> {
  const first = new Date(starts);
  const last = ends ? new Date(ends) : first;
  const midnight = !allDay && last > first && last.getHours() + last.getMinutes() === 0;
  const end = isoDay(midnight ? new Date(last.getTime() - 1) : last);
  return { date: isoDay(first), end_date: end > isoDay(first) ? end : null, time: allDay ? null : time(first) };
}

/** Plan in der Demo: dieselbe Auswahl wie backend/connections/plan.py, zusammengestellt aus den Demo-Bereichen. */
@Injectable()
export class DemoPlanApi implements Pick<PlanApi, 'overview'> {
  private readonly organisation = inject(OrganisationApi);
  private readonly household = inject(HAUSHALT_DATA_PROVIDER);
  private readonly travel = inject(ReisenApi);
  private readonly links = inject(AutoLinksApi);

  overview(start: string, end: string, done = false): Observable<PlanOverview> {
    const today = isoDay(new Date());
    const trips$ = this.travel.trips().pipe(
      map((trips) => trips.filter((t) => t.status !== 'CANCELLED' && !!t.start_date && !!t.end_date)),
      switchMap((trips) =>
        trips.length
          ? forkJoin(trips.map((trip) => forkJoin({ trip: of(trip), tasks: this.travel.tasks(trip.id), events: this.travel.events(trip.id), bookings: this.travel.bookings(trip.id) })))
          : of([]),
      ),
    );
    return forkJoin({
      events: this.organisation.events({ start, end }),
      subscribed: this.organisation.subscribedEvents({ start, end }),
      personal: this.organisation.tasks(),
      chores: this.household.getTasks('open'),
      derived: this.links.calendar(start, end),
      finished: done ? this.household.getTasks('done') : of([]),
      travel: trips$,
    }).pipe(
      map(({ events, subscribed, personal, chores, derived, travel, finished }) => {
        const items: PlanItem[] = [
          ...events.map((e): PlanItem => ({ domain: 'organisation', kind: 'event', id: e.id, title: e.title, context: e.location, ...span(e.starts_at, e.ends_at, e.all_day), ...eventSharing(e) })),
          ...subscribed.map((e): PlanItem => ({ domain: 'organisation', kind: 'subscribed', id: e.id, title: e.title, context: e.subscription_name, ...span(e.starts_at, e.ends_at, e.all_day) })),
          ...derived
            .filter((d) => d.kind !== 'TRIP_ITINERARY' && !d.key.startsWith('trip:'))
            .map((d): PlanItem => ({ domain: d.domain, kind: 'deadline', id: d.key, title: d.title, context: d.context ?? '', date: d.date, end_date: null, time: null, source_type: d.source_type, source_id: d.source_id, ...(d.domain === 'haushalt' ? HOME : {}) })),
          ...travel.flatMap(({ trip, events: program, bookings }) => {
            const base = { domain: 'reisen' as const, trip_id: trip.id, context: trip.title, ...tripSharing(trip) };
            return [
              ...program.map((e): PlanItem => ({
                ...base, kind: 'event', id: e.id, title: e.title, ...span(e.starts_at, e.ends_at, !!e.untimed),
                ...(e.local ? { date: e.local.start_date, time: e.untimed ? null : e.local.start_time, end_date: e.local.end_date && e.local.end_date > e.local.start_date ? e.local.end_date : null } : {}),
              })),
              ...bookings.flatMap((b) => bookingMoments(b).map((m): PlanItem => ({
                ...base, kind: 'booking', id: m.key, title: m.title, date: m.day, end_date: null, time: /^\d\d:\d\d/.exec(m.time)?.[0] ?? null,
                ...(b.visibility === 'PRIVATE' ? { shared: false } : {}),
              }))),
            ];
          }),
        ];
        const tasks: PlanTask[] = [
          // Unteraufgaben stehen für sich, mit dem Namen der Hauptaufgabe
          ...personal.filter((t) => t.status !== 'DONE' && t.status !== 'ARCHIVED').map((t): PlanTask => ({
            domain: 'organisation', id: t.id, title: t.title, context: personal.find((p) => p.id === t.parent_id)?.title ?? t.project ?? '',
            due_date: t.due_date, due_time: t.due_time?.slice(0, 5) ?? null, can_complete: true,
          })),
          ...chores.filter((t) => !t.is_paused && (!t.assigned_to || t.assigned_to_name === ME)).map((t): PlanTask => ({
            domain: 'haushalt', id: t.id, title: t.title, context: '', due_date: t.due_date, due_time: t.due_time?.slice(0, 5) ?? null,
            can_complete: true, recurrence_days: t.recurrence_days, recurrence_months: t.recurrence_months, ...HOME,
          })),
          ...travel.filter(({ trip }) => trip.status !== 'DONE' && trip.end_date >= today).flatMap(({ trip, tasks: open }) =>
            open.filter((t) => t.status === 'OPEN' && (!t.assignee || t.assignee_name === ME)).map((t): PlanTask => ({
              domain: 'reisen', id: t.id, title: t.title, context: trip.title, trip_id: trip.id,
              due_date: t.due_date, due_time: t.due_time?.slice(0, 5) ?? null, can_complete: true, ...tripSharing(trip),
            })),
          ),
        ];
        const since = isoDay(new Date(Date.now() - 30 * 86_400_000));
        const closed = (row: Omit<PlanDone, 'context' | 'due_time' | 'can_complete'> & { context?: string }): PlanDone => ({ context: '', due_time: null, can_complete: false, ...row });
        const recent = [
          ...personal.filter((t) => t.status === 'DONE').map((t) => closed({ domain: 'organisation', id: t.id, title: t.title, due_date: t.due_date, done_on: t.completed_at ? isoDay(new Date(t.completed_at)) : null })),
          ...finished.filter((t) => t.last_done_by_name === ME).map((t) => closed({ domain: 'haushalt', id: t.id, title: t.title, due_date: t.due_date, done_on: t.last_done_at ? isoDay(new Date(t.last_done_at)) : null, ...HOME })),
          ...travel.flatMap(({ trip, tasks: all }) => all.filter((t) => t.status === 'DONE' && (!t.assignee || t.assignee_name === ME)).map((t) =>
            closed({ domain: 'reisen', id: t.id, trip_id: trip.id, title: t.title, context: trip.title, due_date: t.due_date, done_on: null, ...tripSharing(trip) }))),
        ].filter((t) => !t.done_on || t.done_on >= since).sort((a, b) => (b.done_on ?? '').localeCompare(a.done_on ?? ''));
        return {
          items: items.filter((i) => i.date <= end && (i.end_date ?? i.date) >= start), tasks,
          trips: travel.map(({ trip }) => trip).filter((t) => t.start_date <= end && t.end_date >= start)
            .map((t) => ({ id: t.id, title: t.title, destination: t.destination, start_date: t.start_date, end_date: t.end_date, ...tripSharing(t) })),
          ...(done ? { done: recent } : {}),
          truncated: false, failed: [],
        };
      }),
    );
  }
}
