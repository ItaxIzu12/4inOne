import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Feedback } from '../../../shared/ui/save-feedback/save-feedback';
import { OrganisationApi, PersonalTask, TaskCompletion, TaskTimeBlock } from '../data/organization-api.service';
import { browserTimezone, isoToZoned, zonedToIso } from '../shared/calendar-logic';
import { isRecurring, localDay } from '../shared/organization-logic';
import { formatMinutes } from '../shared/task-logic';
import { SubmissionKey } from '../../../shared/utils/idempotency';

/**
 * Details einer Aufgabe im Formular (Planner Phase 06): Unteraufgaben, eingeplante Arbeitszeit (Zeitblöcke) und
 * Erledigt-Verlauf. Ein Zeitblock ist ein eigener Eintrag – Löschen entfernt nur den Block, nie die Aufgabe; eine
 * Aufgabe kann mehrere Blöcke haben, ohne verdoppelt zu werden. Fälligkeit und Schätzung bleiben davon getrennt.
 */
@Component({
  selector: 'app-org-task-details',
  standalone: true,
  imports: [AppIcon],
  template: `
    <section class="td" aria-labelledby="td-sub">
      <h3 id="td-sub" class="td__h">Unteraufgaben @if (subtasks().length) {<span>{{ doneCount() }}/{{ subtasks().length }}</span>}</h3>
      <ul class="td__list">
        @for (s of subtasks(); track s.id) {
          <li class="td__row">
            <label class="td__check">
              <input type="checkbox" [checked]="s.status === 'DONE'" [disabled]="busy()" (change)="toggleSub(s)" />
              <span [class.is-done]="s.status === 'DONE'">{{ s.title }}</span>
            </label>
            <button type="button" class="td__icon" [attr.aria-label]="'Unteraufgabe ' + s.title + ' löschen'" [disabled]="busy()" (click)="deleteSub(s)">
              <app-icon name="trash" aria-hidden="true" />
            </button>
          </li>
        }
      </ul>
      <form class="td__add" (submit)="addSub($event)">
        <app-icon name="plus" aria-hidden="true" />
        <label class="sr-only" for="td-new-sub">Neue Unteraufgabe</label>
        <input id="td-new-sub" maxlength="120" placeholder="Unteraufgabe hinzufügen …" [value]="newSub()" (input)="newSub.set($any($event.target).value)" />
        @if (newSub().trim()) {
          <button type="submit" class="td__go" [disabled]="busy()">Hinzufügen</button>
        }
      </form>
    </section>

    <section class="td" aria-labelledby="td-blocks">
      <h3 id="td-blocks" class="td__h">Eingeplante Zeit @if (plannedMinutes()) {<span>{{ plannedLabel() }}</span>}</h3>
      <p class="td__hint">Arbeitszeit im Kalender reservieren – unabhängig von der Fälligkeit. Ein Block lässt sich löschen, ohne die Aufgabe zu löschen.</p>
      <ul class="td__list">
        @for (b of blocks(); track b.id) {
          <li class="td__row">
            <app-icon name="clock" aria-hidden="true" class="td__lead" />
            <span class="td__text">{{ blockLabel(b) }}</span>
            <button type="button" class="td__icon" [attr.aria-label]="'Zeitblock ' + blockLabel(b) + ' entfernen'" [disabled]="busy()" (click)="deleteBlock(b)">
              <app-icon name="trash" aria-hidden="true" />
            </button>
          </li>
        }
      </ul>
      <form class="td__plan" (submit)="addBlock($event)">
        <label>Tag <input type="date" [value]="blockDay()" (input)="blockDay.set($any($event.target).value)" required /></label>
        <label>Beginn <input type="time" [value]="blockStart()" (input)="blockStart.set($any($event.target).value)" required /></label>
        <label
          >Dauer
          <select [value]="blockMinutes()" (change)="blockMinutes.set(+$any($event.target).value)">
            @for (m of durations; track m) {
              <option [value]="m" [selected]="m === blockMinutes()">{{ format(m) }}</option>
            }
          </select>
        </label>
        <button type="submit" class="td__go" [disabled]="busy() || !blockDay() || !blockStart()">Einplanen</button>
      </form>
      @if (blockError()) {
        <p class="td__error" role="alert">{{ blockError() }}</p>
      }
    </section>

    @if (completions().length) {
      <section class="td" aria-labelledby="td-history">
        <h3 id="td-history" class="td__h">Erledigt-Verlauf</h3>
        <ul class="td__history">
          @for (c of completions(); track c.id) {
            <li>{{ completionLabel(c) }}</li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    :host { display: grid; gap: var(--space-4); margin-top: var(--space-2, 8px); }
    .td { display: grid; gap: var(--space-2); }
    .td__h { display: flex; gap: var(--space-2); align-items: baseline; margin: 0; font-size: var(--fs-secondary); font-weight: var(--fw-semibold); color: var(--text-primary); }
    .td__h span { color: var(--text-muted); font-weight: 400; font-variant-numeric: tabular-nums; }
    .td__hint { margin: 0; color: var(--text-muted); font-size: var(--fs-caption); }
    .td__list, .td__history { margin: 0; padding: 0; list-style: none; display: grid; gap: 2px; }
    .td__row { display: flex; align-items: center; gap: var(--space-2); min-height: 44px; padding: 0 var(--space-1); border-radius: var(--radius-md); }
    .td__row:hover { background: var(--planner-row-hover); }
    .td__check { flex: 1; display: flex; align-items: center; gap: var(--space-2); min-height: 44px; cursor: pointer; }
    .td__check input { width: 18px; height: 18px; margin: 0; accent-color: var(--organization-accent); }
    .is-done { color: var(--text-muted); text-decoration: line-through; }
    .td__lead { width: 16px; height: 16px; color: var(--organization-accent); }
    .td__text { flex: 1; font-size: var(--fs-secondary); }
    .td__icon { display: grid; place-items: center; width: 44px; height: 44px; border: 0; border-radius: var(--radius-md); background: none; color: var(--text-secondary); cursor: pointer; }
    .td__icon app-icon { width: 16px; height: 16px; }
    .td__icon:hover { background: var(--planner-row-hover); color: var(--error); }
    .td__add { display: flex; align-items: center; gap: var(--space-2); padding: 0 var(--space-2); border: var(--border-width) dashed var(--border-subtle); border-radius: var(--radius-md); }
    .td__add app-icon { width: 16px; height: 16px; color: var(--organization-accent); }
    .td__add input { flex: 1; min-width: 0; min-height: 44px; border: 0; background: none; color: var(--text-primary); font: inherit; outline: none; }
    .td__plan { display: flex; flex-wrap: wrap; align-items: end; gap: var(--space-2); }
    .td__plan label { display: grid; gap: 2px; color: var(--text-secondary); font-size: var(--fs-caption); }
    .td__plan input, .td__plan select { min-height: 40px; padding: 0 var(--space-2); border: var(--border-width) solid var(--field-border, var(--border-strong)); border-radius: var(--radius-md); background: var(--field-bg, var(--surface-card)); color: var(--text-primary); font: inherit; font-size: var(--fs-secondary); }
    .td__go { min-height: 40px; padding: 0 var(--space-3); border: var(--border-width) solid var(--organization-accent); border-radius: var(--radius-md); background: var(--surface-card); color: var(--text-primary); font: inherit; font-size: var(--fs-secondary); font-weight: var(--fw-semibold); cursor: pointer; }
    .td__error { margin: 0; color: var(--error); font-size: var(--fs-caption); }
    .td__history li { color: var(--text-secondary); font-size: var(--fs-secondary); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  `,
})
export class OrgTaskDetails {
  private readonly api = inject(OrganisationApi);
  private readonly destroy = inject(DestroyRef);
  /** Noch einmal gesendet (etwa nach einem Verbindungsfehler) bleibt es ein Eintrag. */
  private readonly submission = new SubmissionKey();

  readonly task = input.required<PersonalTask>();
  /** Alle Aufgaben der Seite – daraus die Unteraufgaben. */
  readonly tasks = input<PersonalTask[]>([]);
  readonly changed = output<void>();
  readonly feedback = output<Feedback>();

  protected readonly busy = signal(false);
  protected readonly subtasks = computed(() =>
    this.tasks()
      .filter((t) => t.parent_id === this.task().id)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.id - b.id),
  );
  protected readonly doneCount = computed(() => this.subtasks().filter((s) => s.status === 'DONE').length);
  protected readonly newSub = signal('');

  protected readonly blocks = signal<TaskTimeBlock[]>([]);
  protected readonly completions = signal<TaskCompletion[]>([]);
  protected readonly durations = [15, 30, 45, 60, 90, 120, 180, 240];
  protected readonly blockDay = signal(localDay(new Date()));
  protected readonly blockStart = signal('09:00');
  protected readonly blockMinutes = signal(60);
  protected readonly blockError = signal('');
  protected readonly plannedMinutes = computed(() => this.blocks().reduce((sum, b) => sum + (new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 60000, 0));
  protected readonly plannedLabel = computed(() => {
    const est = this.task().estimated_minutes;
    return `${formatMinutes(this.plannedMinutes())}${est ? ` von ~${formatMinutes(est)}` : ''}`;
  });
  protected readonly format = formatMinutes;
  private readonly zone = browserTimezone();

  constructor() {
    effect(() => {
      const task = this.task();
      untracked(() => {
        this.blockDay.set(task.due_date && task.due_date >= localDay(new Date()) ? task.due_date : localDay(new Date()));
        if (task.estimated_minutes && this.durations.includes(task.estimated_minutes)) this.blockMinutes.set(task.estimated_minutes);
        this.load(task);
      });
    });
  }

  private load(task: PersonalTask): void {
    this.api.taskBlocks(task.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({ next: (rows) => this.blocks.set(rows), error: () => this.blocks.set([]) });
    if (isRecurring(task) || task.completed_at) {
      this.api.taskCompletions(task.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({ next: (rows) => this.completions.set(rows.slice(0, 10)), error: () => this.completions.set([]) });
    } else this.completions.set([]);
  }

  // ---- Unteraufgaben ----
  protected addSub(event: Event): void {
    event.preventDefault();
    const title = this.newSub().trim().slice(0, 120);
    if (!title || this.busy()) return;
    this.busy.set(true);
    this.api
      .saveTask({ title, parent_id: this.task().id })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.newSub.set('');
          this.changed.emit();
        },
        error: () => {
          this.busy.set(false);
          this.feedback.emit('Die Unteraufgabe konnte nicht gespeichert werden.');
        },
      });
  }
  protected toggleSub(s: PersonalTask): void {
    this.busy.set(true);
    this.api
      .saveTask({ status: s.status === 'DONE' ? 'REOPENED' : 'DONE' }, s.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.changed.emit();
        },
        error: () => {
          this.busy.set(false);
          this.feedback.emit('Die Unteraufgabe konnte nicht aktualisiert werden.');
        },
      });
  }
  protected deleteSub(s: PersonalTask): void {
    this.busy.set(true);
    this.api
      .remove('task', s.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.changed.emit();
          // Rückgängig: als neue Unteraufgabe mit gleichem Titel und Status wieder anlegen
          this.feedback.emit({
            message: `Unteraufgabe „${s.title}“ gelöscht.`,
            actionLabel: 'Rückgängig',
            action: () =>
              this.api
                .saveTask({ title: s.title, parent_id: this.task().id })
                .pipe(takeUntilDestroyed(this.destroy))
                .subscribe({ next: () => this.changed.emit(), error: () => this.feedback.emit('Das hat nicht geklappt.') }),
          });
        },
        error: () => {
          this.busy.set(false);
          this.feedback.emit('Die Unteraufgabe konnte nicht gelöscht werden.');
        },
      });
  }

  // ---- Zeitblöcke ----
  protected blockLabel(b: TaskTimeBlock): string {
    const zone = b.timezone || this.zone;
    const start = isoToZoned(b.starts_at, zone);
    const end = isoToZoned(b.ends_at, zone);
    const day = new Date(`${start.day}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
    return `${day}, ${start.time}–${end.time} Uhr`;
  }
  protected addBlock(event: Event): void {
    event.preventDefault();
    if (this.busy()) return;
    this.blockError.set('');
    const starts_at = zonedToIso(this.blockDay(), this.blockStart(), this.zone);
    const ends_at = new Date(new Date(starts_at).getTime() + this.blockMinutes() * 60000).toISOString();
    this.busy.set(true);
    const data = { task_id: this.task().id, starts_at, ends_at };
    this.api
      .saveTimeBlock(data, undefined, this.submission.for(data))
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (block) => {
          this.submission.reset();
          this.busy.set(false);
          this.blocks.update((rows) => [...rows, block].sort((a, b) => a.starts_at.localeCompare(b.starts_at)));
          this.changed.emit();
          this.feedback.emit(`Eingeplant: ${this.blockLabel(block)}.`);
        },
        error: (e: { error?: Record<string, string[]> }) => {
          this.busy.set(false);
          this.blockError.set(e?.error ? (Object.values(e.error).flat()[0] ?? '') || 'Der Zeitblock konnte nicht gespeichert werden.' : 'Der Zeitblock konnte nicht gespeichert werden.');
        },
      });
  }
  protected deleteBlock(b: TaskTimeBlock): void {
    this.busy.set(true);
    this.api
      .deleteTimeBlock(b.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.blocks.update((rows) => rows.filter((x) => x.id !== b.id));
          this.changed.emit();
          this.feedback.emit({
            message: 'Zeitblock entfernt – die Aufgabe bleibt.',
            actionLabel: 'Rückgängig',
            action: () =>
              this.api
                .saveTimeBlock({ task_id: b.task_id, starts_at: b.starts_at, ends_at: b.ends_at })
                .pipe(takeUntilDestroyed(this.destroy))
                .subscribe({ next: (block) => this.blocks.update((rows) => [...rows, block].sort((x, y) => x.starts_at.localeCompare(y.starts_at))) }),
          });
        },
        error: () => {
          this.busy.set(false);
          this.feedback.emit('Der Zeitblock konnte nicht entfernt werden.');
        },
      });
  }

  // ---- Verlauf ----
  protected completionLabel(c: TaskCompletion): string {
    const at = new Date(c.completed_at).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    if (!c.occurrence_date) return `Erledigt ${at} Uhr`;
    const due = new Date(`${c.occurrence_date}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
    return `Termin ${due} – erledigt ${at} Uhr`;
  }
}
