import { ChangeDetectionStrategy, Component, ElementRef, computed, input, model, output, signal, viewChild } from '@angular/core';
import { AppIcon, IconName } from '../../../../shared/ui/icons/app-icon';

export type QuickCreateKind = 'task' | 'event' | 'note' | 'project' | 'goal';

export interface QuickCreateSubmit {
  readonly kind: QuickCreateKind;
  readonly title: string;
}

const KINDS: { value: QuickCreateKind; label: string; icon: IconName; placeholder: string }[] = [
  { value: 'task', label: 'Aufgabe', icon: 'check-circle', placeholder: 'Neue Aufgabe …' },
  { value: 'event', label: 'Termin', icon: 'calendar', placeholder: 'Neuer Termin …' },
  { value: 'note', label: 'Notiz', icon: 'file-text', placeholder: 'Neue Notiz …' },
  // Planner Phase 04: Projekt und Ziel – Titel reicht, Meilensteine und Zieldatum später im Reiter Projekte & Ziele
  { value: 'project', label: 'Projekt', icon: 'folder', placeholder: 'Neues Projekt …' },
  { value: 'goal', label: 'Ziel', icon: 'flag', placeholder: 'Neues Ziel …' },
];

/**
 * Schnell anlegen (Planner Phase 03): eine Zeile, Enter legt an, Escape leert. Titel reicht – Details (Datum, Projekt,
 * Kalender) setzt man danach im Dialog (`details`, öffnet app-modal-form mit dem Titel). Keine Texterkennung von
 * Datum/Uhrzeit (wäre eine KI-/Parser-Funktion, nicht freigegeben). `kinds` begrenzt die Arten; bei einer Art
 * entfällt der Umschalter.
 *
 * Zustände: leer (Knopf inaktiv) · Eingabe · wird gespeichert (`busy`, Feld gesperrt, Ansage) · Fehler (`error`,
 * Feld behält den Text) · gespeichert (Feld leer, Fokus bleibt, Ansage „Angelegt“).
 */
@Component({
  selector: 'app-planner-quick-create',
  standalone: true,
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'planner-quick-create', '[class.has-error]': '!!error()', '[class.many-kinds]': 'kindOptions().length > 3' },
  template: `
    <form class="pqc" (submit)="submit($event)">
      @if (kindOptions().length > 1) {
        <div class="pqc__kinds" role="radiogroup" aria-label="Art" (keydown)="onKindKey($event)">
          @for (k of kindOptions(); track k.value) {
            <button type="button" role="radio" class="pqc__kind" [attr.aria-checked]="kind() === k.value" [attr.tabindex]="kind() === k.value ? 0 : -1"
              [attr.aria-label]="k.label" [attr.title]="k.label" (click)="kind.set(k.value)">
              <app-icon [name]="k.icon" aria-hidden="true" />
            </button>
          }
        </div>
      }
      <label class="pqc__field">
        <span class="sr-only">{{ current().label }} – Titel</span>
        <input #field type="text" class="pqc__input" maxlength="120" autocomplete="off" enterkeyhint="done"
          [placeholder]="current().placeholder" [value]="text()" [disabled]="busy()" [attr.aria-invalid]="error() ? 'true' : null"
          [attr.aria-describedby]="error() ? idPrefix() + 'error' : null"
          (input)="text.set(field.value)" (keydown.escape)="clear()" />
      </label>
      @if (detailKinds().includes(kind())) {
        <button type="button" class="pqc__more" [disabled]="busy()" (click)="openDetails()" aria-label="Mit Details anlegen" title="Mit Details anlegen">
          <app-icon name="more" aria-hidden="true" />
        </button>
      }
      <button type="submit" class="pqc__add" [disabled]="!canSubmit()" [attr.aria-busy]="busy()">
        <app-icon name="plus" aria-hidden="true" /><span class="pqc__add-label">Anlegen</span>
      </button>
    </form>
    @if (error()) {
      <p class="pqc__error" [id]="idPrefix() + 'error'" role="alert">{{ error() }}</p>
    }
    <p class="sr-only" aria-live="polite">{{ busy() ? 'Wird angelegt …' : announced() }}</p>
  `,
  styles: `
    :host { display: block; }
    .pqc {
      display: flex; align-items: center; gap: var(--space-1); min-height: 52px; padding: var(--space-1);
      border: var(--border-width) solid var(--border-control); border-radius: var(--radius-md); background: var(--surface-card);
      transition: border-color var(--motion-fast) var(--ease-standard);
    }
    .pqc:focus-within { outline: var(--focus-ring); outline-offset: var(--focus-offset, 2px); }
    :host(.has-error) .pqc { border-color: var(--error); }
    .pqc__kinds { display: flex; gap: 2px; padding-right: var(--space-1); border-right: var(--border-width) solid var(--border-subtle); }
    .pqc__kind, .pqc__more {
      display: grid; place-items: center; width: var(--control-height); height: var(--control-height); border: 0; border-radius: var(--radius-sm);
      background: none; color: var(--text-secondary); cursor: pointer;
    }
    .pqc__kind app-icon, .pqc__more app-icon { width: 18px; height: 18px; }
    .pqc__kind:hover, .pqc__more:hover:not(:disabled) { background: var(--surface-hover); color: var(--text-primary); }
    .pqc__kind[aria-checked='true'] { background: var(--organization-soft); color: var(--organization-accent); }
    .pqc__kind:focus-visible, .pqc__more:focus-visible, .pqc__add:focus-visible { outline: var(--focus-ring); outline-offset: 1px; }
    .pqc__field { flex: 1 1 auto; min-width: 0; }
    .pqc__input { width: 100%; height: var(--control-height); padding: 0 var(--space-2); border: 0; background: transparent; color: var(--text-primary); font: inherit; font-size: var(--fs-body); outline: none; }
    .pqc__input::placeholder { color: var(--field-placeholder); }
    .pqc__input:disabled { color: var(--text-secondary); }
    .pqc__add {
      display: inline-flex; align-items: center; gap: var(--space-1); height: var(--control-height); padding: 0 var(--space-4); border: 0;
      border-radius: var(--radius-sm); background: var(--organization-fill); color: var(--organization-on);
      font: inherit; font-size: var(--fs-button); font-weight: var(--fw-semibold); cursor: pointer;
    }
    .pqc__add app-icon { width: 18px; height: 18px; }
    .pqc__add:hover:not(:disabled) { background: color-mix(in srgb, var(--organization-fill) 88%, var(--lk-midnight)); }
    .pqc__add:disabled { background: var(--surface-pressed); color: var(--text-secondary); cursor: default; }
    .pqc__error { margin: var(--space-1) 0 0; font-size: var(--planner-meta-size); color: var(--error); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    @media (max-width: 480px) { .pqc__add { padding: 0; width: var(--control-height); justify-content: center; } .pqc__add-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); } }
    @media (max-width: 760px) { .pqc__input { font-size: 16px; } }
    /* Ab vier Arten am Handy: Arten als eigene Zeile über dem Feld, damit das Feld breit bleibt */
    @media (max-width: 560px) {
      :host(.many-kinds) .pqc { flex-wrap: wrap; }
      :host(.many-kinds) .pqc__kinds { flex: 1 0 100%; justify-content: space-between; padding: 0 0 var(--space-1); border-right: 0; border-bottom: var(--border-width) solid var(--border-subtle); }
      :host(.many-kinds) .pqc__field { flex: 1 1 0; min-width: 0; }
    }
    @media (prefers-reduced-motion: reduce) { .pqc { transition: none; } }
  `,
})
export class PlannerQuickCreate {
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  readonly kinds = input<readonly QuickCreateKind[]>(['task', 'event', 'note']);
  readonly kind = model<QuickCreateKind>('task');
  /** Arten mit Detail-Dialog (Knopf „Mit Details anlegen“); für Projekt und Ziel gibt es ihn erst mit Phase 09. */
  readonly detailKinds = input<readonly QuickCreateKind[]>(['task', 'event', 'note']);
  readonly busy = input(false);
  readonly error = input('');
  readonly idPrefix = input('pqc-');
  readonly created = output<QuickCreateSubmit>();
  readonly details = output<QuickCreateSubmit>();

  readonly text = signal('');
  readonly announced = signal('');
  readonly kindOptions = computed(() => KINDS.filter((k) => this.kinds().includes(k.value)));
  readonly current = computed(() => KINDS.find((k) => k.value === this.kind()) ?? KINDS[0]);
  readonly canSubmit = computed(() => !this.busy() && this.text().trim().length > 0);

  submit(event: Event): void {
    event.preventDefault();
    if (!this.canSubmit()) return;
    this.created.emit({ kind: this.kind(), title: this.text().trim() });
  }

  /** Die Seite ruft das nach erfolgreichem Speichern: Feld leeren, Fokus behalten, ansagen. */
  done(): void {
    this.announced.set(`${this.current().label} angelegt`);
    this.text.set('');
    this.field().nativeElement.value = '';
    this.field().nativeElement.focus();
  }

  clear(): void {
    this.text.set('');
    this.field().nativeElement.value = '';
  }

  openDetails(): void {
    this.details.emit({ kind: this.kind(), title: this.text().trim() });
  }

  onKindKey(event: KeyboardEvent): void {
    const opts = this.kindOptions().map((k) => k.value);
    const i = opts.indexOf(this.kind());
    const next = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (i + 1) % opts.length : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? (i - 1 + opts.length) % opts.length : -1;
    if (next < 0) return;
    event.preventDefault();
    this.kind.set(opts[next]);
    const buttons = (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="radio"]');
    queueMicrotask(() => buttons[next]?.focus());
  }
}
