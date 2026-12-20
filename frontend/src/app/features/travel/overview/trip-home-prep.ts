import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import {
  HomeLinksApi,
  TripPrepState,
  TripPrepTemplate,
  homeLinkError,
} from '../../../shared/features/connections/home-links-api.service';
import { Trip } from '../data/travel-api.service';

interface Choice {
  key: string;
  on: boolean;
  due: string;
}

/**
 * „Zuhause vorbereiten“ (Home Phase 08 § 6): aus festen Vorlagen (Müll, Lebensmittel, Wäsche, Pflanzen, Fenster)
 * Aufgaben für den eigenen Haushalt anlegen – ohne KI, je Vorlage höchstens einmal. Verschiebt sich die Reise, ziehen
 * unberührte offene Aufgaben mit; nach einer Absage bleiben sie stehen, bis man sie hier ausdrücklich entfernt.
 */
@Component({
  selector: 'app-trip-home-prep',
  imports: [AppIcon, AppDatePicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trip-home-prep.html',
  styleUrls: ['../shared/trip-common.scss', './trip-home-prep.scss'],
})
export class TripHomePrep {
  private readonly api = inject(HomeLinksApi);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly trip = input.required<Trip>();

  protected readonly state = signal<TripPrepState | null>(null);
  protected readonly hidden = signal(false);
  protected readonly loadError = signal('');
  protected readonly error = signal('');
  protected readonly status = signal('');
  protected readonly busy = signal(false);
  protected readonly editing = signal(false);
  protected readonly choices = signal<Choice[]>([]);
  protected readonly confirmRemove = signal(false);
  protected readonly showHistory = signal(false);

  protected readonly linked = computed(() => (this.state()?.templates ?? []).filter((t) => t.task));
  protected readonly free = computed(() => (this.state()?.templates ?? []).filter((t) => !t.task));
  protected readonly chosen = computed(() => this.choices().filter((c) => c.on).length);
  protected readonly startDate = computed(() => this.trip().start_date ?? '');
  protected readonly today = new Date().toLocaleDateString('sv-SE');

  constructor() {
    effect(() => {
      const t = this.trip();
      t.start_date;
      t.status;
      untracked(() => this.load());
    });
  }

  /** Neu laden, wenn anderswo Vorbereitungsaufgaben entstanden sind (TC6 „Vorschläge zur Reise“). */
  reload(): void {
    this.load();
  }

  /** TC6 „Selbst auswählen“: Auswahl öffnen und die Karte zeigen; der Fokus geht auf die Überschrift. */
  choose(): void {
    if (this.state()?.available && this.free().length && !this.editing()) this.start();
    const heading = this.host.nativeElement.querySelector<HTMLElement>('#thp-h');
    heading?.setAttribute('tabindex', '-1');
    heading?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    heading?.focus({ preventScroll: true });
  }

  protected load(): void {
    this.loadError.set('');
    this.api.tripPreparation(this.trip().id).subscribe({
      next: (s) => this.state.set(s),
      error: (e: { status?: number }) => {
        if (e?.status === 403 || e?.status === 404) this.hidden.set(true);
        else this.loadError.set(homeLinkError(e, 'Die Vorbereitung zu Hause konnte nicht geladen werden.'));
      },
    });
  }

  protected start(): void {
    this.choices.set(this.free().map((t) => ({ key: t.key, on: t.recommended, due: t.due ?? '' })));
    this.error.set('');
    this.status.set('');
    this.editing.set(true);
  }

  protected template(key: string): TripPrepTemplate | undefined {
    return this.state()?.templates.find((t) => t.key === key);
  }

  protected patch(key: string, change: Partial<Choice>): void {
    this.choices.update((list) => list.map((c) => (c.key === key ? { ...c, ...change } : c)));
  }

  protected create(): void {
    const picked = this.choices().filter((c) => c.on);
    if (!picked.length || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.api.createTripPreparation(this.trip().id, picked.map((c) => ({ key: c.key, ...(c.due ? { due_date: c.due } : {}) }))).subscribe({
      next: (s) => {
        this.busy.set(false);
        this.state.set(s);
        this.editing.set(false);
        const created = (s.results ?? []).filter((r) => r.status === 'created').length;
        const existing = (s.results ?? []).filter((r) => r.status === 'exists').length;
        this.status.set([created ? `${created} Aufgaben im Haushalt angelegt` : '', existing ? `${existing} gab es schon` : ''].filter(Boolean).join(' · ') + '.');
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(homeLinkError(e));
      },
    });
  }

  protected remove(key: string | null): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.confirmRemove.set(false);
    this.api.removeTripPreparation(this.trip().id, key).subscribe({
      next: (s) => {
        this.busy.set(false);
        this.state.set(s);
        this.status.set(key ? 'Aufgabe archiviert.' : 'Offene Aufgaben archiviert.');
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(homeLinkError(e));
      },
    });
  }

  protected day(iso: string | null): string {
    return iso ? new Date(`${iso.slice(0, 10)}T12:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }) : 'ohne Datum';
  }
  protected moment(iso: string): string {
    return new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
}
