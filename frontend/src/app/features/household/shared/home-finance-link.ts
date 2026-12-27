import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Observable } from 'rxjs';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { Field } from '../../../shared/ui/form/field';
import {
  FinanceBookingInput,
  FinanceLinkState,
  HomeLinksApi,
  Id,
  LinkedTransaction,
  homeLinkError,
} from '../../../shared/features/connections/home-links-api.service';

const AMOUNT = /^\d{1,7}([.,]\d{1,2})?$/;
const NEW_CATEGORY = '__name__';

/**
 * „In Finanzen“ (Home Phase 08, docs/home/HOME_CONNECTION_ENGINE.md § 3/6): einen abgeschlossenen Einkauf oder eine
 * Anschaffung freiwillig als eigene Ausgabe buchen oder mit einer vorhandenen Buchung verknüpfen. Die Buchung gehört
 * immer der Person, die bucht (ADR-001) – andere sehen hier nichts. Erfolg erst nach der Antwort des Servers.
 */
@Component({
  selector: 'app-home-finance-link',
  imports: [AppIcon, AppDatePicker, AppSelect, Field],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home-finance-link.html',
  styleUrls: ['./household-common.scss', './home-links.scss'],
})
export class HomeFinanceLink {
  private readonly api = inject(HomeLinksApi);

  /** purchase = abgeschlossener Einkauf · asset = Gegenstand aus dem Inventar */
  readonly kind = input.required<'purchase' | 'asset'>();
  readonly sourceId = input.required<Id>();
  readonly changed = output<FinanceLinkState>();

  protected readonly state = signal<FinanceLinkState | null>(null);
  protected readonly loadError = signal('');
  protected readonly hidden = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly editing = signal(false);
  protected readonly duplicates = signal<LinkedTransaction[]>([]);
  protected readonly showHistory = signal(false);

  protected readonly amount = signal('');
  protected readonly date = signal('');
  protected readonly description = signal('');
  protected readonly category = signal('');
  protected readonly categoryName = signal('');
  protected readonly submitted = signal(false);

  protected readonly uid = Math.random().toString(36).slice(2, 8);
  protected readonly title = computed(() => (this.kind() === 'purchase' ? 'In Finanzen' : 'Anschaffung in Finanzen'));
  protected readonly categoryOptions = computed<SelectOption[]>(() => [
    ...(this.state()?.categories ?? []).map((c) => ({ value: String(c.id), label: c.name })),
    { value: NEW_CATEGORY, label: 'Neue Kategorie …' },
  ]);
  protected readonly amountError = computed(() => {
    if (!this.submitted()) return '';
    const v = this.amount().trim();
    if (!v) return 'Bitte gib den Betrag in Euro an.';
    if (!AMOUNT.test(v) || Number(v.replace(',', '.')) <= 0) return 'Bitte einen Betrag wie 23,45 angeben.';
    return '';
  });

  constructor() {
    effect(() => {
      this.kind();
      this.sourceId();
      untracked(() => this.load());
    });
  }

  protected load(): void {
    this.loadError.set('');
    this.request(this.kind() === 'purchase' ? this.api.purchaseFinance(this.sourceId()) : this.api.assetFinance(this.sourceId()), false);
  }

  protected start(): void {
    const s = this.state();
    if (!s?.defaults) return;
    const match = s.categories.find((c) => c.name.toLowerCase() === s.defaults!.category_name.toLowerCase());
    this.amount.set((s.defaults.amount ?? '').replace('.', ','));
    this.date.set(s.defaults.date);
    this.description.set(s.defaults.description);
    this.category.set(match ? String(match.id) : NEW_CATEGORY);
    this.categoryName.set(match ? '' : s.defaults.category_name);
    this.submitted.set(false);
    this.duplicates.set([]);
    this.error.set('');
    this.editing.set(true);
  }

  protected cancel(): void {
    this.editing.set(false);
    this.duplicates.set([]);
    this.error.set('');
  }

  protected book(confirmNew = false): void {
    this.submitted.set(true);
    if (this.amountError() || this.busy()) return;
    const input: FinanceBookingInput = {
      amount: this.amount().trim().replace(',', '.'),
      date: this.date(),
      description: this.description().trim(),
    };
    if (this.category() && this.category() !== NEW_CATEGORY) input.category = Number(this.category());
    else if (this.categoryName().trim()) input.category_name = this.categoryName().trim();
    if (confirmNew) input.confirm_new = true;
    this.send(input);
  }

  protected link(tx: LinkedTransaction): void {
    if (this.busy()) return;
    this.send({ transaction: tx.id });
  }

  protected unlink(): void {
    if (this.busy()) return;
    this.error.set('');
    this.request(this.kind() === 'purchase' ? this.api.unbookPurchase(this.sourceId()) : this.api.unbookAsset(this.sourceId()), true);
  }

  private send(input: FinanceBookingInput): void {
    this.error.set('');
    const call = this.kind() === 'purchase' ? this.api.bookPurchase(this.sourceId(), input) : this.api.bookAsset(this.sourceId(), input);
    this.busy.set(true);
    call.subscribe({
      next: (s) => {
        this.busy.set(false);
        this.state.set(s);
        this.editing.set(false);
        this.duplicates.set([]);
        this.changed.emit(s);
      },
      error: (e: { status?: number; error?: { code?: string; candidates?: LinkedTransaction[] } }) => {
        this.busy.set(false);
        if (e?.status === 409 && e.error?.code === 'possible_duplicate') {
          this.duplicates.set(e.error.candidates ?? []);
          return;
        }
        this.error.set(homeLinkError(e));
        // Ein anderer Weg hat inzwischen gebucht: den echten Stand zeigen
        if (e?.status === 409) this.load();
      },
    });
  }

  private request(call: Observable<FinanceLinkState>, emit: boolean): void {
    this.busy.set(true);
    call.subscribe({
      next: (s) => {
        this.busy.set(false);
        this.state.set(s);
        if (emit) this.changed.emit(s);
      },
      error: (e: { status?: number }) => {
        this.busy.set(false);
        if (this.state()) this.error.set(homeLinkError(e));
        // Kein Zugriff (z. B. Kinderkonto, fremder Gegenstand): der Block erscheint gar nicht
        else if (e?.status === 403 || e?.status === 404) this.hidden.set(true);
        else this.loadError.set(homeLinkError(e, 'Ob das schon in Finanzen steht, konnte nicht geladen werden.'));
      },
    });
  }

  protected euro(value: string): string {
    return `${Number(value).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  }
  protected day(iso: string): string {
    return new Date(`${iso.slice(0, 10)}T12:00`).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  protected moment(iso: string): string {
    return new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
}
