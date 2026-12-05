import { StatusLabel, StatusTone } from '../../../shared/ui/data/status-label';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, input, model, output, signal } from '@angular/core';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { RowMenu, RowMenuItem } from '../../../shared/ui/data/row-menu';
import { SearchField } from '../../../shared/ui/data/search-field';
import { Segmented, SegmentOption } from '../../../shared/ui/data/segmented';
import { AppSelect } from '../../../shared/ui/form/select';
import { Trip } from '../data/travel-api.service';
import { TRIP_FILTERS, TRIP_SORTS, TripFilter, TripSort, TripView, canArchive, filterCounts, filterTrips } from './trip-list-logic';
import { TripCoverImage } from '../shared/trip-cover-image';
import { STATUS_LABELS, STATUS_LABEL_TONE, STATUS_TONE, groupTrips, localDay, packingShare, placeParts, shortRange, tripPhase, whenText } from '../shared/travel-logic';
import { TripPass } from '../shared/trip-pass';

const MONTH_ABBR = ['JAN', 'FEB', 'MÄR', 'APR', 'MAI', 'JUN', 'JUL', 'AUG', 'SEP', 'OKT', 'NOV', 'DEZ'];

/** Meine Reisen („Von hier nach dort“, 31.10.2026): die laufende bzw. nächste Reise als Bordkarte in der Reisefarbe,
 * alle weiteren kommenden als Karten mit Kalenderblatt, Countdown und Vorbereitung, daneben „Neue Reise“. Vergangene
 * als kompakte Zeilen (zunächst die letzten {@link PAST_PREVIEW}), Abgesagt eingeklappt. Ohne Coverbild — es gibt
 * keine echten Bilder je Reise, und ein Stockfoto würde etwas vortäuschen. */
/** So viele vergangene Reisen sind zunächst sichtbar; der Rest kommt über „Alle anzeigen“. */
const PAST_PREVIEW = 3;
/** Gewählte Ansicht (Karten/Liste) bleibt auf dem Gerät – keine persönlichen Daten. */
const VIEW_KEY = 'lumiknot.reisen.meine-reisen.ansicht';

export type TripAction = 'edit' | 'duplicate' | 'archive' | 'unarchive' | 'delete';
export interface TripActionEvent {
  trip: Trip;
  action: TripAction;
}

function storedView(): TripView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'rows' ? 'rows' : 'cards';
  } catch {
    return 'cards';
  }
}

@Component({
  selector: 'app-trip-list',
  imports: [AppIcon, NgTemplateOutlet, TripPass, StatusLabel, RowMenu, SearchField, Segmented, AppSelect, TripCoverImage],
  templateUrl: './trip-list.html',
  styleUrls: ['../shared/trip-common.scss', './trip-list.scss'],
})
export class TripList {
  readonly trips = input.required<Trip[]>();
  /** Anzahl der Entwürfe (eigene Liste darunter) – für den Filter „Entwürfe“. */
  readonly draftCount = input(0);
  readonly open = output<number>();
  readonly create = output<void>();
  readonly action = output<TripActionEvent>();
  /** Suche und Filter gehören der Seite: sie gelten auch für die Entwürfe darunter. */
  readonly query = model('');
  readonly filter = model<TripFilter>('all');
  readonly sort = signal<TripSort>('date');
  readonly view = signal<TripView>(storedView());

  protected readonly sortOptions = TRIP_SORTS.map((o) => ({ value: o.value, label: o.label }));
  protected readonly viewOptions: SegmentOption<TripView>[] = [
    { value: 'cards', label: 'Karten', icon: 'grid' },
    { value: 'rows', label: 'Liste', icon: 'list' },
  ];
  readonly counts = computed(() => filterCounts(this.trips(), this.today));
  protected readonly filterOptions = computed<SegmentOption<TripFilter>[]>(() => {
    const counts = { ...this.counts(), draft: this.draftCount() };
    // Leere Spezialfilter (Archiv, Entwürfe, Abgesagt) blenden sich aus, damit die Leiste kurz bleibt
    return TRIP_FILTERS.filter((f) => !['archived', 'draft', 'cancelled'].includes(f.value) || counts[f.value] > 0 || f.value === this.filter())
      .map((f) => ({ value: f.value, label: f.value === 'all' ? f.label : `${f.label} ${counts[f.value]}` }));
  });
  /** Ohne Suche, Filter und mit Standard-Sortierung: die redaktionelle Gliederung (Bordkarte, Gruppen). */
  readonly isDefault = computed(() => this.filter() === 'all' && !this.query().trim() && this.sort() === 'date' && this.view() === 'cards');
  readonly active = computed(() => this.trips().filter((t) => !t.archived));
  readonly results = computed(() => filterTrips(this.trips(), this.filter(), this.query(), this.sort(), this.today));

  constructor() {
    effect(() => {
      const view = this.view();
      try {
        localStorage.setItem(VIEW_KEY, view);
      } catch {
        /* privater Modus: Ansicht gilt nur für diese Sitzung */
      }
    });
  }

  resetFilters(): void {
    this.query.set('');
    this.filter.set('all');
    this.sort.set('date');
  }
  setSort(value: string): void {
    this.sort.set((TRIP_SORTS.find((s) => s.value === value)?.value ?? 'date') as TripSort);
  }
  /** Bearbeiten-Aktionen nur mit Recht an der Reise selbst (wie TripAccessPermission im Backend). */
  actionsFor(trip: Trip): RowMenuItem[] {
    if (trip.my_role !== 'OWNER') return [];
    const items: RowMenuItem[] = [
      { key: 'edit', label: 'Bearbeiten', icon: 'edit' },
      { key: 'duplicate', label: 'Duplizieren', icon: 'repeat' },
    ];
    if (trip.archived) items.push({ key: 'unarchive', label: 'Aus dem Archiv holen', icon: 'archive' });
    else if (canArchive(trip, this.today)) items.push({ key: 'archive', label: 'Archivieren', icon: 'archive' });
    items.push({ key: 'delete', label: 'Löschen', icon: 'trash', danger: true });
    return items;
  }
  act(trip: Trip, key: string): void {
    this.action.emit({ trip, action: key as TripAction });
  }
  places(trip: Trip): string {
    return [this.place(trip), ...(trip.places ?? [])].filter(Boolean).join(' · ');
  }

  readonly labels = STATUS_LABELS;
  readonly tone = STATUS_TONE;
  readonly labelTone = STATUS_LABEL_TONE;
  protected readonly range = shortRange;
  readonly today = localDay(new Date());
  readonly groups = computed(() => groupTrips(this.active(), this.today));
  readonly cancelledOpen = signal(false);
  readonly pastOpen = signal(false);

  /** Laufende Reisen (meist eine) — ganz oben, hervorgehoben. */
  readonly ongoing = computed(() => this.groups().upcoming.filter((t) => this.isOngoing(t)));
  /** Kommende Reisen ohne die laufenden: die nächste als Karte, der Rest als Zeilen. */
  private readonly ahead = computed(() => this.groups().upcoming.filter((t) => !this.isOngoing(t)));
  readonly next = computed(() => this.ahead()[0] ?? null);
  readonly later = computed(() => this.ahead().slice(1));
  readonly pastShown = computed(() => (this.pastOpen() ? this.groups().past : this.groups().past.slice(0, PAST_PREVIEW)));
  readonly pastHidden = computed(() => this.groups().past.length - this.pastShown().length);

  /** Kalenderblatt: Monat (Kürzel) und Tag des ersten Reisetags. */
  leaf(trip: Trip): { month: string; day: number } {
    const [, m, d] = trip.start_date.split('-').map(Number);
    return { month: MONTH_ABBR[m - 1], day: d };
  }
  place(trip: Trip): string {
    return placeParts(trip.destination).place || trip.destination;
  }
  /** Packliste der Karte — getrennt von den Aufgaben (die stehen als Text daneben). */
  packing(trip: Trip) {
    return packingShare(trip.packing_packed, trip.packing_total);
  }
  statusTone(trip: Trip): StatusTone {
    return this.labelTone[this.tone[trip.status]];
  }
  statusLabel(trip: Trip): string {
    return this.labels[trip.status];
  }
  when(trip: Trip): string {
    return whenText(trip, this.today);
  }
  isPast(trip: Trip): boolean {
    return tripPhase(trip, this.today) === 'past';
  }
  isOngoing(trip: Trip): boolean {
    return tripPhase(trip, this.today) === 'ongoing';
  }
}
