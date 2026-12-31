import { NgTemplateOutlet } from '@angular/common';
import { NavigationV3 } from '../../../shared/features/navigation/navigation-v3';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { DoneToggle } from '../../../shared/ui/done-toggle/done-toggle';
import { ErrorNoticeDirective } from '../../../shared/ui/error-notice/error-notice';
import { Field } from '../../../shared/ui/form/field';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { Modal } from '../../../shared/ui/modal/modal';
import { parseMoneyInput } from '../../../shared/ui/currency/money-input';
import { isNetworkError } from '../../../core/offline/offline-keys';
import { CompleteShoppingResult, Id, ShoppingItemDto } from '../data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';
import { addDaysIso, estimateAmount, sliderMax, todayIso } from '../shared/household-logic';
import { MAX_BACKDATE_DAYS, MAX_STORE_LENGTH, ShoppingUnit, normalizeQuantity, purchaseDateError } from '../shared/shopping-rules';

interface Line {
  item: ShoppingItemDto;
  bought: boolean;
  /** Bestätigte Menge (Text, wie auf der Liste). */
  quantity: string;
}

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/**
 * Ausdrücklicher Einkaufsabschluss (Home Phase 05, docs/home/HOME_SHOPPING_WORKFLOW.md): Abhaken allein bucht und
 * speichert nichts. Hier bestätigt man, was wirklich gekauft wurde (nicht Bekommenes bleibt auf der Liste), korrigiert
 * Mengen, wählt Datum und Geschäft und – wer darf – einen Betrag, der wie bisher als private Ausgabe gebucht wird.
 * Jede geöffnete Abschlussrunde hat eine eigene Anfrage-ID: ein zweites Absenden (Doppeltipp, Wiederholen nach
 * Verbindungsabbruch) schließt nichts doppelt ab.
 */
@Component({
  selector: 'app-shopping-checkout',
  imports: [NgTemplateOutlet, AppIcon, AppDatePicker, DoneToggle, ErrorNoticeDirective, Field, Modal],
  templateUrl: './shopping-checkout.html',
  styleUrls: ['../shared/household-common.scss', './shopping-checkout.scss'],
})
export class ShoppingCheckout {
  private readonly provider = inject(HAUSHALT_DATA_PROVIDER);

  protected readonly navigationV3 = inject(NavigationV3).enabled;
  readonly open = input.required<boolean>();
  readonly listId = input.required<Id | null>();
  /** Die abgehakten Einträge – Ausgangspunkt, alle zunächst „gekauft“. */
  readonly items = input.required<ShoppingItemDto[]>();
  readonly canBook = input(false);
  readonly pricePerItem = input(3.5);
  readonly stores = input<string[]>([]);
  readonly units = input<readonly ShoppingUnit[]>([]);
  readonly closed = output<void>();
  readonly completed = output<CompleteShoppingResult>();

  protected readonly lines = signal<Line[]>([]);
  protected readonly date = signal(todayIso());
  protected readonly store = signal('');
  protected readonly amount = signal(0);
  protected readonly sliderMax = signal(50);
  private amountTouched = false;
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);
  private requestId = newRequestId();

  protected readonly today = todayIso();
  protected readonly earliest = addDaysIso(-MAX_BACKDATE_DAYS);
  protected readonly maxStore = MAX_STORE_LENGTH;
  protected readonly bought = computed(() => this.lines().filter((l) => l.bought));
  protected readonly kept = computed(() => this.lines().length - this.bought().length);
  protected readonly storeChips = computed(() => {
    const typed = this.store().trim().toLowerCase();
    return this.stores().filter((s) => s.toLowerCase() !== typed).slice(0, 4);
  });

  constructor() {
    // Beim Öffnen frisch beginnen: alle abgehakten als gekauft, heute, neue Anfrage-ID
    // Lädt die Liste neu, während der Dialog offen ist (zurück in den Tab, wieder Netz), bleiben die Eingaben
    // erhalten: nur hinzugekommene Artikel kommen dazu, verschwundene fallen weg.
    let wasOpen = false;
    effect(() => {
      const open = this.open();
      const items = this.items();
      untracked(() => {
        if (open && !wasOpen) this.reset(items);
        else if (open) this.merge(items);
        wasOpen = open;
      });
    });
  }

  private merge(items: ShoppingItemDto[]): void {
    const previous = new Map(this.lines().map((l) => [String(l.item.id), l]));
    this.lines.set(items.map((item) => {
      const kept = previous.get(String(item.id));
      return kept ? { ...kept, item } : { item, bought: true, quantity: item.quantity };
    }));
    this.refreshEstimate();
  }

  private reset(items: ShoppingItemDto[]): void {
    this.lines.set(items.map((item) => ({ item, bought: true, quantity: item.quantity })));
    this.date.set(todayIso());
    this.store.set('');
    this.error.set(null);
    this.submitting.set(false);
    this.amountTouched = false;
    this.requestId = newRequestId();
    this.refreshEstimate();
  }

  private refreshEstimate(): void {
    if (this.amountTouched) return;
    const estimate = estimateAmount(this.pricePerItem(), this.bought().length);
    this.amount.set(estimate);
    this.sliderMax.set(sliderMax(estimate));
  }

  protected toggleLine(index: number): void {
    this.lines.update((lines) => lines.map((l, i) => (i === index ? { ...l, bought: !l.bought } : l)));
    this.error.set(null);
    this.refreshEstimate();
  }

  protected setQuantity(index: number, value: string): void {
    this.lines.update((lines) => lines.map((l, i) => (i === index ? { ...l, quantity: value } : l)));
  }

  protected lineLabel(line: Line): string {
    return line.bought ? `${line.item.name}: gekauft – antippen, wenn nicht bekommen` : `${line.item.name}: nicht bekommen, bleibt auf der Liste`;
  }

  // ---------- Betrag (wie bisher: Regler, ±50 Cent, genauer Betrag) ----------
  protected formatEuro(value: number): string {
    return euro.format(value);
  }
  protected exactValue(): string {
    return this.amount().toFixed(2).replace('.', ',');
  }
  protected setAmountFromSlider(value: string): void {
    this.amountTouched = true;
    this.amount.set(Number(value));
  }
  /** Schon beim Tippen gilt der Betrag als selbst gesetzt – kein Vorschlag überschreibt ihn mehr. */
  protected markAmountTyped(): void {
    this.amountTouched = true;
  }
  protected setAmountFromInput(value: string): void {
    const parsed = parseMoneyInput(value);
    if (parsed === null) return;
    this.amountTouched = true;
    this.amount.set(parsed);
    if (parsed > this.sliderMax()) this.sliderMax.set(sliderMax(parsed));
  }
  protected nudge(delta: number): void {
    this.amountTouched = true;
    this.amount.update((a) => Math.max(0, Math.round((a + delta) * 2) / 2));
    if (this.amount() > this.sliderMax()) this.sliderMax.set(sliderMax(this.amount()));
  }

  protected close(): void {
    if (!this.submitting()) this.closed.emit();
  }

  protected submit(withExpense: boolean): void {
    if (this.submitting()) return;
    const error = this.validate(withExpense);
    if (error) {
      this.error.set(error);
      return;
    }
    const lines = this.lines().map((line) => {
      const changed = line.bought && line.quantity.trim() !== line.item.quantity;
      return changed
        ? { item_id: line.item.id, bought: true, quantity: line.quantity.trim() }
        : { item_id: line.item.id, bought: line.bought };
    });
    this.submitting.set(true);
    this.error.set(null);
    this.provider
      .completePurchase({
        shopping_list: this.listId(),
        lines,
        purchased_on: this.date(),
        store: this.store().trim(),
        amount: withExpense ? Math.round(this.amount() * 100) / 100 : null,
        request_id: this.requestId,
      })
      .subscribe({
        next: (result) => {
          this.submitting.set(false);
          this.completed.emit(result);
        },
        error: (e: unknown) => {
          this.submitting.set(false);
          this.error.set(this.describe(e));
        },
      });
  }

  private validate(withExpense: boolean): string | null {
    if (!this.bought().length) return 'Mindestens ein Artikel muss gekauft sein. Sonst einfach abbrechen – die Liste bleibt, wie sie ist.';
    for (const line of this.bought()) {
      const result = normalizeQuantity(null, '', line.quantity, this.units());
      if (!result.ok) return `„${line.item.name}“: ${result.error}`;
    }
    const dateError = purchaseDateError(this.date(), todayIso());
    if (dateError) return dateError;
    if (this.store().trim().length > MAX_STORE_LENGTH) return `Der Name des Geschäfts ist zu lang (höchstens ${MAX_STORE_LENGTH} Zeichen).`;
    if (withExpense) {
      const amount = Math.round(this.amount() * 100) / 100;
      if (amount <= 0 || amount >= 1_000_000) return 'Bitte einen Betrag größer als 0 € wählen.';
    }
    return null;
  }

  private describe(e: unknown): string {
    if (isNetworkError(e)) {
      return 'Keine Verbindung – der Einkauf ist noch nicht abgeschlossen. Einfach noch einmal tippen, sobald du Netz hast; doppelt wird nichts gespeichert.';
    }
    if (e instanceof HttpErrorResponse && e.status === 400 && e.error) {
      const body = e.error as Record<string, unknown>;
      const first = Object.values(body).flat()[0];
      if (typeof first === 'string') return first;
    }
    return 'Der Einkauf konnte nicht abgeschlossen werden. Bitte noch einmal versuchen.';
  }
}
