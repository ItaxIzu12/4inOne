import { DestroyRef, computed, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { IconName } from '../../../shared/ui/icons/app-icon';
import { SelectOption } from '../../../shared/ui/form/select';
import { ReisenApi, Trip } from '../data/travel-api.service';
import { buildTripSuggestions, SuggestedPackingItem, SuggestedTask } from './trip-suggestions';
import { BAGGAGE_OPTIONS, CLIMATE_OPTIONS, TRANSPORT_TYPE_OPTIONS, TRAVEL_TYPE_OPTIONS } from './trip-options';
import { PACKING_META, PACKING_ORDER, dueLabel, localDay, shortRange } from './travel-logic';

export type SuggestionScope = 'all' | 'tasks' | 'packing';

/**
 * Vorschläge (Smart Setup, regelbasiert und optional) — Zustand und Ablauf, aus travel.ts gelöst (Reisen V2 Stufe 0,
 * 30.11.2026; Verhalten unverändert). Nicht null: Teaser- oder Prüf-Stufe ist offen. Erscheint direkt nach dem Anlegen
 * einer Reise oder auf Wunsch („Vorlage verwenden“, „Vorschläge ansehen“, „Packliste übernehmen“) — nie beim
 * Bearbeiten, und übernommen wird nur, was angehakt ist.
 */
export class SmartSetup {
  constructor(
    private readonly api: ReisenApi,
    private readonly destroy: DestroyRef,
    /** Nach dem Übernehmen: Listen der Reise und Reiseliste neu laden. */
    private readonly afterSave: (tripId: number) => void,
  ) {}

  readonly trip = signal<Trip | null>(null);
  readonly review = signal(false);
  /** Aus der Planung nur Aufgaben, aus der Packliste nur Packstücke; direkt nach dem Anlegen beides. */
  readonly scope = signal<SuggestionScope>('all');
  readonly suggestions = signal<{ packing: SuggestedPackingItem[]; tasks: SuggestedTask[] }>({ packing: [], tasks: [] });
  readonly packingChecked = signal<boolean[]>([]);
  readonly tasksChecked = signal<boolean[]>([]);
  /** R2: Ist gesetzt, stammen die Vorschläge aus der Packliste dieser früheren Reise statt aus der Vorlage. */
  readonly source = signal<Trip | null>(null);
  /** Stufe 4: Name einer eigenen Vorlage, aus der die Vorschläge stammen */
  readonly template = signal<string | null>(null);
  readonly saving = signal(false);
  readonly error = signal('');

  readonly packingGroups = computed(() => {
    const items = this.suggestions().packing;
    return PACKING_ORDER.map((category) => ({
      category,
      label: PACKING_META[category].label,
      icon: PACKING_META[category].icon,
      entries: items.map((item, index) => ({ item, index })).filter((entry) => entry.item.category === category),
    })).filter((group) => group.entries.length > 0);
  });
  readonly empty = computed(() => !this.suggestions().packing.length && !this.suggestions().tasks.length);
  readonly total = computed(() => this.suggestions().packing.length + this.suggestions().tasks.length);
  readonly selected = computed(() => this.packingChecked().filter(Boolean).length + this.tasksChecked().filter(Boolean).length);
  readonly allSelected = computed(() => this.selected() === this.total());

  readonly head = computed(() => {
    const template = this.template();
    if (template) return { title: `Vorlage „${template}“`, icon: 'clipboard' as IconName, empty: 'Alles aus dieser Vorlage steht schon auf deiner Liste.' };
    const source = this.source();
    if (source) return { title: `Packliste von „${source.title}“`, icon: 'luggage' as IconName, empty: 'Alles aus dieser Packliste steht schon auf deiner.' };
    const scope = this.scope();
    if (scope === 'tasks') return { title: 'Vorschläge für die Planung', icon: 'list' as IconName, empty: 'Alle vorgeschlagenen Aufgaben stehen schon in deiner Planung.' };
    if (scope === 'packing') return { title: 'Vorschläge für die Packliste', icon: 'luggage' as IconName, empty: 'Alle vorgeschlagenen Dinge stehen schon auf deiner Packliste.' };
    return { title: `Vorschläge für ${this.trip()?.title ?? 'deine Reise'}`, icon: 'bulb' as IconName, empty: 'Alles Vorgeschlagene steht schon auf deinen Listen.' };
  });

  /** Worauf die (festen, regelbasierten) Vorlagen beruhen — ehrlich, ohne „KI“. */
  readonly basis = computed(() => {
    const trip = this.trip();
    if (!trip) return '';
    if (this.template()) return 'Aus deiner eigenen Vorlage. Wähle aus, was du übernehmen möchtest.';
    const source = this.source();
    if (source) return `Aus deiner Reise ${source.title} (${shortRange(source)}). Wähle aus, was du übernehmen möchtest – alles ist zunächst ungepackt.`;
    const label = (options: SelectOption[], value: string) => (value ? options.find((o) => o.value === value)?.label : undefined);
    const facts = [
      label(TRAVEL_TYPE_OPTIONS, trip.travel_type),
      label(CLIMATE_OPTIONS, trip.climate),
      label(TRANSPORT_TYPE_OPTIONS, trip.transport_type),
      ...BAGGAGE_OPTIONS.filter((o) => trip.baggage?.includes(o.value)).map((o) => o.label),
    ].filter((f): f is string => !!f);
    return facts.length
      ? `Passend zu ${facts.join(' · ')}. Wähle aus, was du übernehmen möchtest.`
      : 'Allgemeine Vorlage. Mit Reiseart, Wetter am Ziel, Transport und Gepäck werden die Vorschläge genauer.';
  });

  readonly submitLabel = computed(() => {
    const n = this.selected();
    if (!n) return 'Nichts ausgewählt';
    if (this.scope() === 'tasks') return n === 1 ? '1 Aufgabe übernehmen' : `${n} Aufgaben übernehmen`;
    if (this.scope() === 'packing') return `${n} Artikel übernehmen`;
    return n === 1 ? '1 Vorschlag übernehmen' : `${n} Vorschläge übernehmen`;
  });

  dueText(date: string | null): string {
    if (!date) return '';
    const due = dueLabel(date, localDay(new Date()));
    return due.urgent ? due.text : `Bis ${due.text}`;
  }

  /** Vorlage für eine Reise öffnen (Teaser-Stufe); schon vorhandene Einträge fehlen. */
  open(
    trip: Trip,
    hasItem: (title: string) => boolean = () => false,
    hasTask: (title: string) => boolean = () => false,
    scope: SuggestionScope = 'all',
  ): void {
    const all = buildTripSuggestions(trip);
    this.show(trip, {
      packing: scope === 'tasks' ? [] : all.packing.filter((i) => !hasItem(i.title)),
      tasks: scope === 'packing' ? [] : all.tasks.filter((t) => !hasTask(t.title)),
    }, scope, null, false);
  }

  /** Stufe 4: Einträge einer eigenen Vorlage zur Auswahl (gleich in der Prüf-Stufe). */
  openTemplate(trip: Trip, name: string, scope: 'packing' | 'tasks', packing: SuggestedPackingItem[], tasks: SuggestedTask[]): void {
    this.show(trip, { packing, tasks }, scope, null, true);
    this.template.set(name);
  }

  /** R2: Packstücke einer früheren Reise zur Auswahl (gleich in der Prüf-Stufe). */
  openCopy(trip: Trip, source: Trip, packing: SuggestedPackingItem[]): void {
    this.show(trip, { packing, tasks: [] }, 'packing', source, true);
  }

  private show(
    trip: Trip,
    suggestions: { packing: SuggestedPackingItem[]; tasks: SuggestedTask[] },
    scope: SuggestionScope,
    source: Trip | null,
    review: boolean,
  ): void {
    this.source.set(source);
    this.template.set(null);
    this.scope.set(scope);
    this.suggestions.set(suggestions);
    this.packingChecked.set(suggestions.packing.map(() => true));
    this.tasksChecked.set(suggestions.tasks.map(() => true));
    this.review.set(review);
    this.error.set('');
    this.trip.set(trip);
  }

  toggleAll(): void {
    const next = !this.allSelected();
    this.packingChecked.update((flags) => flags.map(() => next));
    this.tasksChecked.update((flags) => flags.map(() => next));
  }
  skip(): void {
    if (!this.saving()) this.trip.set(null);
  }
  startReview(): void {
    this.review.set(true);
  }
  togglePacking(index: number): void {
    this.packingChecked.update((flags) => flags.map((v, i) => (i === index ? !v : v)));
  }
  toggleTask(index: number): void {
    this.tasksChecked.update((flags) => flags.map((v, i) => (i === index ? !v : v)));
  }

  accept(): void {
    const trip = this.trip();
    if (!trip || this.saving()) return;
    const packing = this.suggestions().packing.filter((_, i) => this.packingChecked()[i]);
    const tasks = this.suggestions().tasks.filter((_, i) => this.tasksChecked()[i]);
    if (!packing.length && !tasks.length) {
      this.trip.set(null);
      return;
    }
    this.saving.set(true);
    this.error.set('');
    // Ganz normale Einträge über die bestehenden Endpunkte — danach wie jeder andere bearbeit- und löschbar.
    forkJoin([
      ...packing.map((item) =>
        this.api.savePackingItem({ trip: trip.id, title: item.title, quantity: item.quantity, category: item.category, is_packed: false }),
      ),
      ...tasks.map((task) => this.api.saveTask({ trip: trip.id, title: task.title, due_date: task.due_date, status: 'OPEN' })),
    ])
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.trip.set(null);
          this.afterSave(trip.id);
        },
        error: () => {
          this.saving.set(false);
          this.error.set('Einige Vorschläge konnten nicht übernommen werden. Bitte versuche es erneut.');
        },
      });
  }
}
