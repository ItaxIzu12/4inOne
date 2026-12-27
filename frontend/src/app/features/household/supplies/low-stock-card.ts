import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { HomeLinksApi, Id, LowStockState, homeLinkError } from '../../../shared/features/connections/home-links-api.service';

/**
 * „Wird knapp – auf die Einkaufsliste“ (Home Phase 08 § 3): Produkte unter dem Mindestbestand als Vorschlag für eine
 * gewählte Liste. Was schon offen auf einer Liste steht, wird nie ein zweites Mal angelegt und nie hochgezählt.
 * Die Automatik („von selbst auf die Liste“) ist standardmäßig aus und nur für Erwachsene schaltbar.
 */
@Component({
  selector: 'app-low-stock-card',
  imports: [AppIcon, AppSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './low-stock-card.html',
  styleUrls: ['../shared/household-common.scss', '../shared/home-links.scss', './low-stock-card.scss'],
})
export class LowStockCard {
  private readonly api = inject(HomeLinksApi);

  /** Wechselt bei jedem neu geladenen Vorrat – dann werden die Vorschläge neu geholt. */
  readonly revision = input<unknown>(null);
  readonly saved = output<string>();

  protected readonly state = signal<LowStockState | null>(null);
  protected readonly loadError = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly list = signal('');
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly autoOpen = signal(false);
  protected readonly autoList = signal('');

  protected readonly open = computed(() => (this.state()?.suggestions ?? []).filter((s) => !s.on_list));
  protected readonly listed = computed(() => (this.state()?.suggestions ?? []).filter((s) => s.on_list));
  protected readonly listOptions = computed<SelectOption[]>(() => (this.state()?.lists ?? []).map((l) => ({ value: String(l.id), label: l.name })));
  protected readonly autoOptions = computed<SelectOption[]>(() => [{ value: '', label: 'Aus' }, ...this.listOptions()]);
  protected readonly count = computed(() => this.open().filter((s) => this.picked().has(String(s.product))).length);

  constructor() {
    effect(() => {
      this.revision();
      untracked(() => this.load());
    });
  }

  protected load(): void {
    this.loadError.set('');
    this.api.lowStock().subscribe({
      next: (s) => this.apply(s),
      error: (e: unknown) => this.loadError.set(homeLinkError(e, 'Die Einkaufsvorschläge konnten nicht geladen werden.')),
    });
  }

  private apply(s: LowStockState): void {
    this.state.set(s);
    if (!s.lists.some((l) => String(l.id) === this.list())) this.list.set(s.lists[0] ? String(s.lists[0].id) : '');
    this.picked.set(new Set(s.suggestions.filter((x) => !x.on_list).map((x) => String(x.product))));
    this.autoList.set(s.auto.list ? String(s.auto.list.id) : '');
  }

  protected toggle(id: Id, on: boolean): void {
    this.picked.update((set) => {
      const next = new Set(set);
      if (on) next.add(String(id));
      else next.delete(String(id));
      return next;
    });
  }

  protected add(): void {
    const ids = this.open().filter((s) => this.picked().has(String(s.product))).map((s) => s.product);
    if (!ids.length || !this.list() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.api.addLowStock(this.list(), ids).subscribe({
      next: (r) => {
        this.busy.set(false);
        const s = this.state();
        if (s) this.apply({ ...s, suggestions: r.suggestions });
        const added = r.results.filter((x) => x.status === 'added').length;
        const already = r.results.filter((x) => x.status === 'on_list').length;
        const failed = r.results.filter((x) => x.status === 'failed' || x.status === 'not_found').length;
        const listName = this.state()?.lists.find((l) => String(l.id) === this.list())?.name ?? 'die Liste';
        const parts = [
          added ? `${added} auf „${listName}“ gesetzt` : '',
          already ? `${already} standen schon auf einer Liste` : '',
          failed ? `${failed} nicht möglich` : '',
        ].filter(Boolean);
        this.saved.emit(parts.join(' · ') + '.');
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(homeLinkError(e));
      },
    });
  }

  protected saveAuto(): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.api.setAutoList(this.autoList() || null).subscribe({
      next: (r) => {
        this.busy.set(false);
        const s = this.state();
        if (s) this.state.set({ ...s, auto: r });
        this.autoOpen.set(false);
        this.saved.emit(r.list ? `Knappe Produkte kommen von selbst auf „${r.list.name}“.` : 'Automatik ausgeschaltet.');
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(homeLinkError(e));
      },
    });
  }
}
