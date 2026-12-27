import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { Id } from '../data/household-api.service';
import { InventoryApi } from '../data/inventory-api.service';
import { MaintenanceMode, MaintenancePlanDto } from '../data/inventory.models';
import { formatDate } from '../shared/contracts-logic';
import { todayIso } from '../shared/household-logic';
import {
  IntervalUnit,
  MODE_LABEL,
  REMINDER_OPTIONS,
  fromInterval,
  intervalError,
  inventoryErrorText,
  previewDates,
  toInterval,
} from '../shared/inventory-rules';

const MODE_OPTIONS: SelectOption[] = (Object.keys(MODE_LABEL) as MaintenanceMode[]).map((key) => ({ value: key, label: MODE_LABEL[key] }));
const UNIT_OPTIONS: SelectOption[] = [
  { value: 'tage', label: 'Tage' },
  { value: 'wochen', label: 'Wochen' },
  { value: 'monate', label: 'Monate' },
  { value: 'jahre', label: 'Jahre' },
];
const MODE_HINT: Record<MaintenanceMode, string> = {
  einmalig: 'Ein Termin, danach erledigt.',
  kalender: 'Feste Termine ab dem ersten – verspätetes Erledigen verschiebt die Serie nicht.',
  erledigung: 'Der nächste Termin zählt ab dem Tag, an dem du die Wartung erledigst.',
};

/**
 * Wartungsplan anlegen oder bearbeiten (Home Phase 07, docs/home/HOME_MAINTENANCE_MANAGEMENT.md): einmalig, nach Kalender
 * oder nach Erledigung – dieselben Regeln wie wiederkehrende Aufgaben (Home Phase 04). Die Vorschau zeigt die nächsten
 * Termine; die Erinnerung geht als Push an die Erwachsenen im Haushalt (Thema „Haushalt“).
 */
@Component({
  selector: 'app-inventory-plan-form',
  imports: [AppDatePicker, AppSelect, Field, ModalForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal-form
      [open]="open()"
      [title]="plan() ? 'Wartung bearbeiten' : 'Wartung planen'"
      [submitLabel]="plan() ? 'Speichern' : 'Planen'"
      submitIcon="check"
      icon="wrench"
      [saving]="saving()"
      [error]="error()"
      [deleteLabel]="plan() ? (plan()!.last_done ? '' : 'Wartung löschen') : ''"
      (submitted)="submit()"
      (deleted)="remove()"
      (closed)="closed.emit()"
    >
      <app-field label="Was ist zu tun?" [error]="titleError()">
        <input id="plan-title" type="text" maxlength="80" autocomplete="off" placeholder="z. B. Filter wechseln, Entkalken" [value]="title()" (input)="title.set($any($event.target).value)" />
      </app-field>
      <app-field label="Wiederholung" [hint]="modeHint()">
        <app-select [options]="modeOptions" [value]="mode()" (valueChange)="mode.set($any($event))" />
      </app-field>
      @if (mode() !== 'einmalig') {
        <div class="field-row">
          <app-field label="Alle" [error]="intervalErr()">
            <input id="plan-amount" type="number" min="1" inputmode="numeric" [value]="amount()" (input)="amount.set(+$any($event.target).value)" />
          </app-field>
          <app-field label="Einheit">
            <app-select [options]="unitOptions" [value]="unit()" (valueChange)="unit.set($any($event))" />
          </app-field>
        </div>
      }
      <div class="field-row">
        <app-field [label]="mode() === 'einmalig' ? 'Termin' : 'Nächster Termin'" [optional]="mode() !== 'einmalig'" [error]="dueError()"
          [hint]="mode() !== 'einmalig' && !due() ? 'Leer: ein Intervall nach der letzten Wartung.' : ''">
          <app-date-picker mode="date" inputId="plan-due" [clearable]="mode() !== 'einmalig'" [value]="due()" (valueChange)="due.set($event)" />
        </app-field>
        @if (!plan()) {
          <app-field label="Zuletzt erledigt" [optional]="true">
            <app-date-picker mode="date" inputId="plan-last" [max]="today" [clearable]="true" [value]="last()" (valueChange)="last.set($event)" />
          </app-field>
        }
      </div>
      @if (preview().length > 1) {
        <p class="muted small">Nächste Termine: {{ preview().join(' · ') }}</p>
      }
      <app-field label="Erinnerung" hint="Als Push an die Erwachsenen im Haushalt, um 9 Uhr.">
        <app-select [options]="reminderOptions" [value]="reminder()" (valueChange)="reminder.set($event)" />
      </app-field>
      <app-field label="Notizen" [optional]="true">
        <textarea id="plan-notes" rows="2" maxlength="1000" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea>
      </app-field>
    </app-modal-form>
  `,
  styleUrls: ['../shared/household-common.scss'],
})
export class InventoryPlanForm {
  private readonly api = inject(InventoryApi);

  readonly open = input.required<boolean>();
  readonly entryId = input.required<Id | null>();
  readonly plan = input<MaintenancePlanDto | null>(null);
  readonly closed = output<void>();
  readonly saved = output<MaintenancePlanDto>();
  readonly deleted = output<MaintenancePlanDto>();

  protected readonly modeOptions = MODE_OPTIONS;
  protected readonly unitOptions = UNIT_OPTIONS;
  protected readonly reminderOptions = REMINDER_OPTIONS;
  protected readonly today = todayIso();
  protected readonly title = signal('');
  protected readonly mode = signal<MaintenanceMode>('erledigung');
  protected readonly amount = signal(3);
  protected readonly unit = signal<IntervalUnit>('monate');
  protected readonly due = signal('');
  protected readonly last = signal('');
  protected readonly reminder = signal('');
  protected readonly notes = signal('');
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly titleError = signal('');
  protected readonly dueError = signal('');

  protected readonly modeHint = computed(() => MODE_HINT[this.mode()]);
  protected readonly intervalErr = computed(() => intervalError(this.mode(), this.amount(), this.unit()));
  protected readonly preview = computed(() => {
    if (this.intervalErr() || !this.due()) return [];
    const { days, months } = toInterval(this.amount(), this.unit());
    return previewDates({ mode: this.mode(), interval_days: days, interval_months: months, start_date: this.due(), next_due: this.due() }).map(formatDate);
  });

  constructor() {
    let wasOpen = false;
    effect(() => {
      const open = this.open();
      untracked(() => {
        if (open && !wasOpen) this.fill(this.plan());
        wasOpen = open;
      });
    });
  }

  private fill(p: MaintenancePlanDto | null): void {
    const interval = fromInterval(p?.interval_days ?? null, p?.interval_months ?? null);
    this.title.set(p?.title ?? '');
    this.mode.set(p?.mode ?? 'erledigung');
    this.amount.set(interval.amount);
    this.unit.set(interval.unit);
    this.due.set(p?.next_due ?? '');
    this.last.set('');
    this.reminder.set(p?.reminder_days == null ? '' : String(p.reminder_days));
    this.notes.set(p?.notes ?? '');
    this.error.set('');
    this.titleError.set('');
    this.dueError.set('');
    this.saving.set(false);
  }

  protected submit(): void {
    if (this.saving()) return;
    this.titleError.set(this.title().trim() ? '' : 'Bitte der Wartung einen Namen geben.');
    this.dueError.set(this.mode() === 'einmalig' && !this.due() ? 'Bitte den Termin angeben.' : '');
    if (this.titleError() || this.dueError() || this.intervalErr()) return;
    const { days, months } = this.mode() === 'einmalig' ? { days: null, months: null } : toInterval(this.amount(), this.unit());
    const input = {
      title: this.title().trim(),
      mode: this.mode(),
      interval_days: days,
      interval_months: months,
      next_due: this.due() || null,
      reminder_days: this.reminder() === '' ? null : Number(this.reminder()),
      notes: this.notes().trim(),
    };
    const p = this.plan();
    this.saving.set(true);
    const request = p
      ? this.api.updatePlan(p.id, { ...input, version: p.version })
      : this.api.createPlan({ ...input, entry_id: this.entryId()!, last_done: this.last() || null });
    request.subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.saved.emit(saved);
      },
      error: (e: { status?: number; error?: { current?: MaintenancePlanDto } }) => {
        this.saving.set(false);
        if (e?.status === 409 && e.error?.current) {
          this.fill(e.error.current);
          this.saved.emit(e.error.current);
        }
        this.error.set(inventoryErrorText(e));
      },
    });
  }

  protected remove(): void {
    const p = this.plan();
    if (!p) return;
    this.api.deletePlan(p.id).subscribe({ next: () => this.deleted.emit(p), error: (e: unknown) => this.error.set(inventoryErrorText(e)) });
  }
}
