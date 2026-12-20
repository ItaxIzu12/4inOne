import { ScrollHint } from '../../../shared/ui/directives/scroll-hint';
import { TemplateMenu } from '../shared/template-menu';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { StatusLabel, StatusTone } from '../../../shared/ui/data/status-label';
import { HomeLinksApi, TripShoppingState, homeLinkError } from '../../../shared/features/connections/home-links-api.service';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { PackingCategory, PackingItem } from '../data/travel-api.service';
import { PACKING_META, PACKING_ORDER, PackingView, packingGroups, percent } from '../shared/travel-logic';

/** Reise › Packliste: Artikel eintippen und Enter (Kategorie optional), nach Kategorie gruppiert abhaken, Fortschritt
 * „12 von 24 gepackt“. Seit 31.10.2026 oben Kategorie-Kacheln mit Ring (antippen springt zur Gruppe) und ein ruhiger
 * Fertig-Moment, wenn alles gepackt ist. Kein Inventarsystem. */
@Component({
  selector: 'app-trip-packing',
  imports: [TemplateMenu, AppIcon, AppSelect, ScrollHint, StatusLabel],
  templateUrl: './trip-packing.html',
  styleUrls: ['../shared/trip-common.scss', './trip-packing.scss'],
})
export class TripPacking {
  private readonly links = inject(HomeLinksApi);
  readonly items = input.required<PackingItem[]>();
  /** Travel TC5: Reise, deren markierte Punkte auf die Einkaufsliste können (null = ohne Einkaufsliste). */
  readonly tripId = input<number | null>(null);
  readonly canEdit = input(true);
  readonly busy = input(false);
  readonly quickAdd = output<{ title: string; category: PackingCategory }>();
  readonly toggle = output<PackingItem>();
  readonly edit = output<PackingItem>();
  readonly add = output<void>();
  readonly suggest = output<void>();
  readonly reset = output<void>();
  /** R2: frühere Reisen mit Packliste – daraus lässt sich eine Auswahl übernehmen. */
  readonly copySources = input<{ id: number; label: string }[]>([]);
  readonly copyFrom = output<number>();
  /** Eigene Vorlagen (Reisen V2 Stufe 4) */
  readonly templates = input<{ id: number; label: string }[]>([]);
  readonly templateNote = input('');
  readonly useTemplate = output<number>();
  readonly saveTemplate = output<string>();
  readonly copyOpen = signal(false);

  readonly view = signal<PackingView>('all');
  readonly collapsed = signal<ReadonlySet<PackingCategory>>(new Set());
  readonly confirmReset = signal(false);
  readonly draft = signal('');
  readonly category = signal<PackingCategory | ''>('');
  readonly categoryOptions: SelectOption[] = [
    { value: '', label: 'Ohne Kategorie' },
    ...PACKING_ORDER.filter((c) => c !== 'SONSTIGES').map((c) => ({ value: c, label: PACKING_META[c].label })),
  ];

  readonly packed = computed(() => this.items().filter((i) => i.is_packed).length);
  readonly pct = computed(() => percent(this.packed(), this.items().length));
  readonly groups = computed(() => packingGroups(this.items(), this.view()));
  /** Kacheln oben: jede Kategorie mit Ring „2/4“ — immer über die ganze Kategorie, unabhängig von der Ansicht. */
  readonly tiles = computed(() =>
    packingGroups(this.items(), 'all').map((g) => ({ ...g, short: g.label.replace(/^Wichtige /, ''), pct: percent(g.packed, g.total) })),
  );
  readonly allPacked = computed(() => this.items().length > 0 && this.packed() === this.items().length);

  // ------------------------------------------------------------------ Travel TC5: Packliste → Einkaufsliste
  readonly shopping = signal<TripShoppingState | null>(null);
  readonly shoppingBusy = signal(false);
  readonly shoppingStatus = signal('');
  readonly shoppingError = signal('');
  private readonly shoppingByItem = computed(() => new Map((this.shopping()?.items ?? []).map((r) => [Number(r.packing_item), r])));
  /** Zustand eines Punkts in Worten: auf der Liste · gekauft · muss ich kaufen – sonst nichts. */
  buyLabel(item: PackingItem): { text: string; tone: StatusTone } | null {
    const row = this.shoppingByItem().get(item.id);
    if (row?.status === 'bought') return { text: 'Gekauft', tone: 'success' };
    if (row) return { text: 'Auf der Einkaufsliste', tone: 'info' };
    return item.to_buy ? { text: 'Kaufen', tone: 'neutral' } : null;
  }
  readonly toBuyOpen = computed(() => this.shopping()?.to_buy_open ?? 0);

  constructor() {
    // Neu laden, wenn sich die Reise oder die Markierungen ändern (Editor, Vorlage, Löschen)
    effect(() => {
      const id = this.tripId();
      this.items().map((i) => `${i.id}:${i.to_buy ? 1 : 0}`).join();
      untracked(() => this.loadShopping(id));
    });
  }

  private loadShopping(id: number | null): void {
    if (id === null) return this.shopping.set(null);
    this.links.tripShopping(id).subscribe({
      next: (s) => this.shopping.set(s),
      error: () => this.shopping.set(null), // ohne Zustand keine Zusatzanzeige, die Packliste bleibt nutzbar
    });
  }

  addToShopping(): void {
    const id = this.tripId();
    if (id === null || this.shoppingBusy()) return;
    this.shoppingBusy.set(true);
    this.shoppingError.set('');
    this.shoppingStatus.set('');
    this.links.addTripShopping(id).subscribe({
      next: (s) => {
        this.shoppingBusy.set(false);
        this.shopping.set(s);
        const created = (s.results ?? []).filter((r) => r.status === 'created').length;
        const listName = s.items.find((r) => r.list_name)?.list_name;
        this.shoppingStatus.set(
          created === 0 ? 'Stand schon alles auf der Einkaufsliste.'
            : `${created === 1 ? '1 Sache' : `${created} Sachen`} auf ${listName ? `„${listName}“` : 'die Einkaufsliste'} gesetzt.`,
        );
      },
      error: (e: unknown) => {
        this.shoppingBusy.set(false);
        this.shoppingError.set(homeLinkError(e));
      },
    });
  }

  /** Kachel antippen: Gruppe aufklappen (bei Bedarf „Alle“ zeigen) und dorthin springen. */
  jump(category: PackingCategory): void {
    if (!this.groups().some((g) => g.category === category)) this.view.set('all');
    this.collapsed.update((set) => {
      const next = new Set(set);
      next.delete(category);
      return next;
    });
    setTimeout(() => {
      const target = document.getElementById('pk-sec-' + category);
      if (!target) return;
      const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
      target.querySelector<HTMLButtonElement>('.group__head')?.focus({ preventScroll: true });
    });
  }

  toggleGroup(category: PackingCategory) {
    this.collapsed.update((set) => {
      const next = new Set(set);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  }
  /** Auch per Enter im Feld (siehe einkauf-tab submitNew): nicht vom Zustand des gesperrten Knopfs abhängig. */
  submit(event: Event): void {
    event.preventDefault();
    const input = (event.target as HTMLElement).closest('form')?.querySelector<HTMLInputElement>('#packing-quick');
    const title = (input?.value ?? this.draft()).trim();
    if (!title || this.busy()) return;
    // Ausdrücklich leeren (siehe einkauf-tab submitNew).
    if (input) input.value = '';
    this.quickAdd.emit({ title, category: this.category() || 'SONSTIGES' });
    this.draft.set('');
    if (this.view() === 'done') this.view.set('all');
  }
  doReset() {
    this.confirmReset.set(false);
    this.reset.emit();
  }
}
