import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, effect, inject, input, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { ErrorNoticeDirective } from '../../../shared/ui/error-notice/error-notice';
import { ReisenApi } from '../data/travel-api.service';

/**
 * Reise › Übersicht › „Meine Notiz“ (Spezifikation § 4.8, docs/travel/TRAVEL_TRIP_DETAIL.md § 4): je Person und Reise,
 * nur für sie sichtbar – auch mit Rolle „Ansehen“ schreibbar. Direkt hier bearbeiten (kein Dialog): Textfeld,
 * „Speichern“ / „Abbrechen“. Leer speichern entfernt die Notiz. Die gemeinsame Reisenotiz bleibt in „Reisedetails“.
 */
@Component({
  selector: 'app-trip-private-note',
  imports: [AppIcon, ErrorNoticeDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../shared/trip-common.scss'],
  template: `
    <section class="card pnote" aria-labelledby="pnote-title">
      <div class="card-head">
        <h2 id="pnote-title" class="card-title"><app-icon name="lock" aria-hidden="true" />Meine Notiz</h2>
        @if (!editing() && loaded() && text()) {
          <button type="button" class="link" (click)="edit()">Bearbeiten</button>
        }
      </div>
      <p class="pnote__scope">Nur für dich sichtbar – auch deine Mitreisenden sehen sie nicht.</p>
      @if (!loaded()) {
        <p class="muted" role="status">{{ loadError() || 'Wird geladen …' }}</p>
      } @else if (editing()) {
        <label class="sr-only" for="pnote-text">Meine Notiz</label>
        <textarea #field id="pnote-text" class="pnote__field" rows="4" maxlength="5000" [value]="draft()"
          (input)="draft.set(field.value)" (keydown.escape)="cancel()"></textarea>
        @if (error()) {
          <p class="field-error" [appErrorNotice]="error()">{{ error() }}</p>
        }
        <div class="pnote__actions">
          <button type="button" class="primary" [disabled]="saving()" (click)="save()">{{ saving() ? 'Wird gespeichert …' : 'Speichern' }}</button>
          <button type="button" class="secondary" [disabled]="saving()" (click)="cancel()">Abbrechen</button>
        </div>
      } @else if (text()) {
        <p class="pnote__text">{{ text() }}</p>
        @if (savedNote()) {
          <p class="pnote__saved" role="status"><app-icon name="check" aria-hidden="true" />Gespeichert</p>
        }
      } @else {
        <p class="muted">Gedanken, Erinnerungen oder Überraschungen, die nur dich angehen.</p>
        @if (savedNote()) {
          <p class="pnote__saved" role="status"><app-icon name="check" aria-hidden="true" />Notiz entfernt</p>
        }
        <button type="button" class="secondary pnote__start" (click)="edit()"><app-icon name="edit" aria-hidden="true" />Notiz schreiben</button>
      }
    </section>
  `,
  styles: [
    `
    :host {
      display: block;
    }
    .pnote__scope {
      margin: 0 0 var(--space-3);
      color: var(--text-secondary);
      font-size: var(--fs-meta);
    }
    .pnote__text {
      margin: 0;
      color: var(--text-primary);
      font-size: var(--fs-body);
      line-height: 1.6;
      white-space: pre-line;
      overflow-wrap: anywhere;
    }
    .pnote__field {
      width: 100%;
      min-height: 6.5rem;
      padding: var(--space-3);
      border: var(--border-width) solid var(--field-border, var(--border-control));
      border-radius: var(--field-radius, var(--radius-md));
      background: var(--field-bg, var(--surface-card));
      color: var(--text-primary);
      font: inherit;
      font-size: 16px;
      line-height: 1.5;
      resize: vertical;
    }
    .pnote__field:focus-visible {
      outline: var(--focus-ring);
      outline-offset: var(--focus-offset);
    }
    .field-error {
      margin: var(--space-2) 0 0;
      color: var(--error);
      font-size: var(--fs-meta);
      font-weight: 700;
    }
    .pnote__actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      margin-top: var(--space-3);
    }
    .pnote__start {
      margin-top: var(--space-3);
    }
    .pnote__saved {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: var(--space-2) 0 0;
      color: var(--success-text, var(--success));
      font-size: var(--fs-meta);
      font-weight: 600;
    }
    .pnote__saved app-icon {
      width: 16px;
      height: 16px;
    }
  `,
  ],
})
export class TripPrivateNote {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly field = viewChild<ElementRef<HTMLTextAreaElement>>('field');
  readonly tripId = input.required<number>();

  readonly text = signal('');
  readonly draft = signal('');
  readonly loaded = signal(false);
  readonly loadError = signal('');
  readonly editing = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly savedNote = signal(false);

  constructor() {
    effect((onCleanup) => {
      const id = this.tripId();
      this.loaded.set(false);
      this.loadError.set('');
      this.editing.set(false);
      this.savedNote.set(false);
      const sub = this.api.myNote(id).subscribe({
        next: (note) => {
          this.text.set(note.text);
          this.loaded.set(true);
        },
        error: () => this.loadError.set('Deine Notiz konnte nicht geladen werden.'),
      });
      onCleanup(() => sub.unsubscribe());
    });
  }

  edit(): void {
    this.draft.set(this.text());
    this.error.set('');
    this.savedNote.set(false);
    this.editing.set(true);
    afterNextRender(() => this.field()?.nativeElement.focus(), { injector: this.injector });
  }
  cancel(): void {
    if (this.saving()) return;
    this.editing.set(false);
  }
  save(): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.api
      .saveMyNote(this.tripId(), this.draft())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (note) => {
          this.saving.set(false);
          this.text.set(note.text);
          this.editing.set(false);
          this.savedNote.set(true);
        },
        error: (err: { error?: { text?: string[] } }) => {
          this.saving.set(false);
          this.error.set(err?.error?.text?.[0] || 'Die Notiz konnte nicht gespeichert werden. Bitte versuche es erneut.');
        },
      });
  }
}
