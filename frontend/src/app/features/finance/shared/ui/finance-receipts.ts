import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { FinanceReceipt, PrivateFinanceApi } from '../../data/private-finance-api.service';
import { saveBlob } from '../finance-csv';

/**
 * Belege einer gespeicherten Transaktion (D26): Foto oder PDF, privat. Hochladen und Löschen wirken sofort (nicht erst
 * beim Speichern des Formulars). Prüfung, Neukodierung ohne Fotodaten und Grenzen (10 MB, 5 je Transaktion) im Backend.
 */
@Component({
  selector: 'app-finance-receipts',
  standalone: true,
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="rcp" aria-labelledby="rcp-h">
      <h3 id="rcp-h" class="rcp__h">Belege <span class="rcp__opt">(optional)</span></h3>
      @if (items().length) {
        <ul class="rcp__list">
          @for (r of items(); track r.id) {
            <li class="rcp__item">
              <app-icon [name]="r.content_type === 'application/pdf' ? 'file-text' : 'image'" aria-hidden="true" />
              <button type="button" class="rcp__name" (click)="openReceipt(r)" [attr.aria-label]="r.name + ' öffnen'">{{ r.name }}</button>
              <span class="rcp__size num">{{ size(r.size) }}</span>
              <button type="button" class="rcp__remove" [disabled]="busy()" (click)="remove(r)" [attr.aria-label]="r.name + ' löschen'">
                <app-icon name="close" aria-hidden="true" />
              </button>
            </li>
          }
        </ul>
      }
      @if (items().length < 5) {
        <label class="rcp__add" [class.is-busy]="busy()">
          <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" (change)="upload($event)" [disabled]="busy()" />
          <app-icon name="upload" aria-hidden="true" /> {{ busy() ? 'Wird hochgeladen …' : 'Foto oder PDF anhängen' }}
        </label>
      }
      <p class="rcp__hint"><app-icon name="lock" aria-hidden="true" /> Nur du siehst die Belege. Standort und Kameradaten werden aus Fotos entfernt.</p>
      @if (error()) { <p class="rcp__error" role="alert">{{ error() }}</p> }
    </section>
  `,
  styles: `
    .rcp { display: grid; gap: var(--space-2); }
    .rcp__h { margin: 0; font-size: var(--fs-label); font-weight: var(--fw-bold); }
    .rcp__opt { font-weight: var(--fw-regular); color: var(--text-secondary); }
    .rcp__list { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-1); }
    .rcp__item { display: grid; grid-template-columns: 20px minmax(0, 1fr) auto 44px; align-items: center; gap: var(--space-2);
      min-height: 44px; padding: 0 0 0 var(--space-3); border: var(--border-width) solid var(--border-subtle); border-radius: var(--radius-md); }
    .rcp__item app-icon { width: 18px; height: 18px; color: var(--text-secondary); }
    .rcp__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; border: 0; background: none;
      color: var(--text-link); font: inherit; font-size: var(--fs-secondary); text-decoration: underline; cursor: pointer; min-height: 44px; }
    .rcp__size { font-size: var(--fs-meta); color: var(--text-secondary); }
    .rcp__remove { display: grid; place-items: center; width: 44px; height: 44px; border: 0; background: none; color: var(--text-secondary); cursor: pointer; border-radius: var(--radius-md); }
    .rcp__remove:hover { color: var(--error); }
    .rcp__add { position: relative; display: inline-flex; align-items: center; justify-content: center; gap: var(--space-2); min-height: var(--control-height);
      border: var(--border-width) dashed var(--border-control); border-radius: var(--radius-md); color: var(--area-accent, var(--text-primary));
      font-size: var(--fs-secondary); font-weight: var(--fw-semibold); cursor: pointer; }
    .rcp__add input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
    .rcp__add:focus-within { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
    .rcp__add.is-busy { opacity: var(--state-disabled-opacity); }
    .rcp__add app-icon, .rcp__hint app-icon { width: 16px; height: 16px; }
    .rcp__hint { display: flex; gap: var(--space-2); align-items: center; margin: 0; font-size: var(--fs-meta); color: var(--text-secondary); }
    .rcp__error { margin: 0; color: var(--error); font-size: var(--fs-secondary); }
    button:focus-visible { outline: var(--focus-ring); outline-offset: 2px; }
  `,
})
export class FinanceReceipts {
  private readonly api = inject(PrivateFinanceApi);
  private readonly destroyRef = inject(DestroyRef);
  readonly transaction = input.required<number>();
  readonly changed = output<number>();
  readonly items = signal<FinanceReceipt[]>([]);
  readonly busy = signal(false);
  readonly error = signal('');

  constructor() {
    effect(() => {
      const id = this.transaction();
      this.api.receipts(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (list) => this.items.set(list),
        error: () => this.error.set('Die Belege konnten nicht geladen werden.'),
      });
    });
  }

  size(bytes: number) {
    return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(bytes / 1000))} kB`;
  }
  upload(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.busy.set(true);
    this.error.set('');
    this.api.uploadReceipt(this.transaction(), file).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (receipt) => {
        this.items.update((list) => [...list, receipt]);
        this.busy.set(false);
        this.changed.emit(this.items().length);
      },
      error: (e) => {
        this.busy.set(false);
        const message = e?.error?.file;
        this.error.set(Array.isArray(message) ? message[0] : message || 'Der Beleg konnte nicht hochgeladen werden.');
      },
    });
  }
  remove(receipt: FinanceReceipt) {
    this.busy.set(true);
    this.api.deleteReceipt(this.transaction(), receipt.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.items.update((list) => list.filter((r) => r.id !== receipt.id));
        this.busy.set(false);
        this.changed.emit(this.items().length);
      },
      error: () => {
        this.busy.set(false);
        this.error.set('Der Beleg konnte nicht gelöscht werden.');
      },
    });
  }
  openReceipt(receipt: FinanceReceipt) {
    // Über die API (mit Anmeldung) laden und lokal öffnen bzw. speichern — nie eine öffentliche Datei-URL.
    this.api.receiptBlob(this.transaction(), receipt.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (blob) => saveBlob(blob, receipt.name),
      error: () => this.error.set('Der Beleg konnte nicht geöffnet werden.'),
    });
  }
}
