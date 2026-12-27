import { BoardingPass } from '../shared/boarding-logic';
import { Component, computed, inject, input, output, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FEDERAL_STATES, workdayHolidays } from '../../../core/region/holidays';
import { HomeRegion } from '../../../core/region/home-region';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { ConnectionsSection } from '../../../shared/features/connections/connections-section';
import { TravelDocument, Trip, TripBooking, TripEvent, TripStatus, TripTask } from '../data/travel-api.service';
import { tripOpenPoints } from '../shared/overview-logic';
import { canArchive } from '../shared/trip-lifecycle';
import { TripCoverImage } from '../shared/trip-cover-image';
import { TripPrivateNote } from './trip-private-note';
import { TRANSPORT_LABELS, cancellationInfo, dueLabel, filterTasks, formatMoney, initials, localDay, nights, peopleLabel, workdays, percent, transportIcon, itinerary, tripDays, tripPhase, urgentTasks } from '../shared/travel-logic';
import { lifecycleAction, tripLifecycle } from '../shared/trip-lifecycle';
import { TripPass } from '../shared/trip-pass';
import { BoardingPasses } from '../shared/boarding/boarding-passes';

import type { TripTab } from '../shared/travel-logic';
export type { TripTab };

/** So viele offene Aufgaben zeigt „Bis zur Abreise“; der Rest steht in der Planung. */
const NEXT_TASKS = 4;

/**
 * Reise › Übersicht („Von hier nach dort“, 31.10.2026): oben die Bordkarte (Abreise → Ziel, Tage bis zur Abreise,
 * gezählte Vorbereitung, Marken in die Reiter). Darunter links „Bis zur Abreise“ — die nächsten offenen Aufgaben
 * auf einer Linie bis zur Abreise-Marke —, rechts Packliste (Ring), Budget (was übrig ist) und wer mitreist. Zuletzt
 * „Gehört zu dieser Reise“ (Verknüpfungen mit Terminen, Aufgaben, Sparzielen und Haushalt, samt Vorschlägen) und
 * die Reisedetails. Konkrete Zahlen statt eines erfundenen Scores; jede Karte führt in ihren Reiter.
 */
import { TripOfflineCard } from '../shared/offline/trip-offline-card';
import { TripConsequencesCard } from './trip-consequences';
import { TripHomePrep } from './trip-home-prep';
import { TripSuggestionsCard } from './trip-suggestions-card';
@Component({
  selector: 'app-trip-overview',
  imports: [AppIcon, BoardingPasses, ConnectionsSection, TripConsequencesCard, TripCoverImage, TripHomePrep, TripPass, TripOfflineCard, TripPrivateNote, RouterLink, TripSuggestionsCard],
  templateUrl: './trip-overview.html',
  styleUrls: ['../shared/trip-common.scss', './trip-overview.scss'],
})
export class TripOverview {
  readonly trip = input.required<Trip>();
  readonly tasks = input<TripTask[]>([]);
  readonly packed = input(0);
  readonly packingTotal = input(0);
  readonly tasksOpen = input(0);
  readonly tasksTotal = input(0);
  readonly budgetSpent = input(0);
  readonly budgetTotal = input(0);
  readonly canEdit = input(true);
  readonly openTab = output<TripTab>();
  /** Reise-Dialog öffnen (z. B. um die Stornofrist einzutragen). */
  readonly editTrip = output<void>();
  /** Bordkarte ohne passenden Flug: Vorschlag an die Seite weiterreichen (öffnet den Buchungsdialog vorbelegt). */
  readonly suggestFlight = output<NonNullable<BoardingPass['suggestion']>>();

  readonly today = localDay(new Date());
  readonly transportLabels = TRANSPORT_LABELS;
  protected readonly initials = initials;
  readonly phase = computed(() => tripPhase(this.trip(), this.today));
  /** Lebenszyklus (shared/trip-lifecycle.ts) bestimmt, was vorn steht: vor der Reise Vorbereitung, Budget und
   * Buchungen; unterwegs Heute, Unterkunft und Bordkarten; danach Rückblick mit tatsächlichen Ausgaben. */
  readonly lifecycle = computed(() => tripLifecycle(this.trip(), this.today));
  readonly isPlanned = computed(() => this.lifecycle() === 'planned');
  readonly isOngoing = computed(() => this.lifecycle() === 'ongoing');
  readonly isFinished = computed(() => this.lifecycle() === 'completed' || this.lifecycle() === 'cancelled');
  /** Beenden, Abschluss zurücknehmen oder wieder aufnehmen – nur wer die Reise verwaltet. */
  readonly action = computed(() => (this.canEdit() && this.trip().my_role === 'OWNER' ? lifecycleAction(this.trip(), this.today) : null));
  readonly changeStatus = output<TripStatus>();
  /** Ein Vorschlag hat etwas gespeichert (Travel TC2): die Seite lädt die Reise-Daten neu. */
  readonly suggestionApplied = output<void>();
  private readonly homePrep = viewChild(TripHomePrep);

  /** TC6: ein angenommener Vorschlag kann Vorbereitungsaufgaben angelegt haben – die Karte lädt dann neu. */
  protected suggestionDone(): void {
    this.homePrep()?.reload();
    this.suggestionApplied.emit();
  }
  protected chooseHomePrep(): void {
    this.homePrep()?.choose();
  }
  readonly events = input<TripEvent[]>([]);
  /** Unterwegs: was heute ansteht (Programm und Buchungen, in Ortszeit). */
  readonly todayEntries = computed(() =>
    itinerary(this.trip(), this.events(), this.today, this.bookings()).find((d) => d.today)?.entries ?? [],
  );
  /** Unterwegs: die Unterkunft von heute Nacht – gebucht oder als Freitext an der Reise. */
  readonly tonightStay = computed(() => {
    const stay = this.bookings().find(
      (b) => b.kind === 'STAY' && b.status !== 'CANCELLED' && b.start_date <= this.today && (b.end_date ?? b.start_date) > this.today,
    );
    if (stay) return [stay.title, stay.address].filter((v) => v?.trim()).join(' · ');
    const t = this.trip();
    return t.accommodation ? [t.accommodation, t.accommodation_area].filter(Boolean).join(' · ') : '';
  });
  readonly daysText = computed(() => {
    const days = tripDays(this.trip());
    return days === 1 ? '1 Tag' : `${days} Tage`;
  });
  readonly length = computed(() => {
    const days = tripDays(this.trip());
    const n = nights(this.trip());
    return `${days === 1 ? '1 Tag' : days + ' Tage'}${n ? ' · ' + (n === 1 ? '1 Nacht' : n + ' Nächte') : ''}`;
  });
  private readonly region = inject(HomeRegion);
  /** Travel E3: Bundesland aus dem Profil; seine Feiertage auf Werktagen des Zeitraums, beim Namen genannt. */
  readonly federalState = this.region.state;
  readonly tripHolidays = computed(() => workdayHolidays(this.trip().start_date, this.trip().end_date, this.federalState()));
  readonly workdaysNote = computed(() => {
    const state = this.federalState();
    if (!state) return '(Mo–Fr, Feiertage nicht abgezogen)';
    const names = this.tripHolidays().map((h) => h.name);
    return names.length ? `(ohne ${names.join(', ')} · ${FEDERAL_STATES[state]})` : `(Mo–Fr, kein Feiertag ${state === 'SL' ? 'im' : 'in'} ${FEDERAL_STATES[state]})`;
  });
  /** Travel TC4: „3 Werktage“ im Zeitraum; bleibt keiner übrig, steht da warum. */
  readonly workdaysText = computed(() => {
    const n = workdays(this.trip(), this.federalState());
    return n === 0 ? (this.tripHolidays().length ? 'Keine – nur freie Tage' : 'Keine – nur Wochenende') : n === 1 ? '1 Werktag' : `${n} Werktage`;
  });
  readonly people = computed(() => this.trip().participants);
  readonly peopleText = computed(() => peopleLabel(this.people().length || 1));
  readonly packPct = computed(() => percent(this.packed(), this.packingTotal()));
  readonly budgetPct = computed(() => percent(this.budgetSpent(), this.budgetTotal()));
  readonly budgetLeft = computed(() => this.budgetTotal() - this.budgetSpent());
  readonly transportIcon = computed(() => transportIcon(this.trip().transport_type));

  /** Die nächsten offenen Aufgaben; „vor der Abreise“ bis zum ersten Reisetag, danach „unterwegs“. */
  readonly nextTasks = computed(() =>
    filterTasks(this.tasks(), 'open', null)
      .slice(0, NEXT_TASKS)
      .map((task) => ({ task, due: dueLabel(task.due_date, this.today), during: !!task.due_date && task.due_date >= this.trip().start_date })),
  );
  /** R1: dringend = überfällig oder in höchstens zwei Tagen fällig; als Marke auf der Bordkarte. */
  readonly urgentCount = computed(() => urgentTasks(this.tasks(), this.today).length);
  readonly moreTasks = computed(() => Math.max(0, this.tasksOpen() - NEXT_TASKS));
  /** Wo die Abreise-Marke in der Linie steht: vor der ersten Aufgabe, die in die Reise fällt oder kein Datum hat. */
  readonly departIndex = computed(() => {
    const i = this.nextTasks().findIndex((n) => n.during || !n.task.due_date);
    return i === -1 ? this.nextTasks().length : i;
  });
  readonly departLabel = computed(() =>
    new Date(`${this.trip().start_date}T12:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }),
  );
  readonly hasDetails = computed(() => {
    const t = this.trip();
    return !!(t.departure || t.accommodation || t.transport_type || t.transport_note || t.notes || t.free_cancellation_until || t.places?.length);
  });
  /** Buchungen der Reise (Reisen V2 Stufe 3): Stornofrist einer Unterkunftsbuchung, wenn die Reise selbst keine hat. */
  readonly bookings = input<TripBooking[]>([]);
  readonly cancellation = computed(() => {
    const trip = this.trip();
    if (trip.free_cancellation_until) return cancellationInfo(trip, this.today);
    const next = this.bookings()
      .filter((b) => b.kind === 'STAY' && b.status !== 'CANCELLED' && b.free_cancellation_until && b.free_cancellation_until >= this.today)
      .sort((a, b) => a.free_cancellation_until!.localeCompare(b.free_cancellation_until!))[0];
    return next ? cancellationInfo({ free_cancellation_until: next.free_cancellation_until, status: trip.status }, this.today) : null;
  });

  /** Reise-Detail (docs/travel/TRAVEL_TRIP_DETAIL.md): Dokumente der Person für „Noch zu klären“. */
  readonly documents = input<TravelDocument[]>([]);
  /** Rückblick: ins Archiv legen (`true`) oder zurückholen (`false`). */
  readonly archive = output<boolean>();
  /** Geplante Reise in höchstens 14 Tagen: offene Buchungen, Fristen, ablaufende Dokumente, Check-in. */
  readonly openPoints = computed(() => tripOpenPoints(this.trip(), this.bookings(), this.documents(), this.today));
  readonly isOwner = computed(() => this.canEdit() && this.trip().my_role === 'OWNER');
  readonly canArchiveHere = computed(() => this.isOwner() && canArchive(this.trip(), this.today));
  /** „Ausgleich prüfen“ nur, wenn es etwas auszugleichen gibt: mehrere Mitreisende und Ausgaben. */
  readonly showSettle = computed(() => this.trip().participants.length > 1 && this.budgetSpent() > 0);
  readonly archivedSince = computed(() => {
    const at = this.trip().archived_at;
    return at ? new Date(at).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  });

  money(value: number): string {
    return formatMoney(value, this.trip().currency, true);
  }
}
