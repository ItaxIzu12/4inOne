import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { HouseholdMember } from '../../../core/household/household-api.service';
import { LinkHints } from '../../../shared/features/connections/link-hints';
import { DoneToggle } from '../../../shared/ui/done-toggle/done-toggle';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { DashboardTasks } from '../data/dashboard.models';
import { Id, TaskDto } from '../data/household-api.service';
import { relativeDay } from '../shared/household-logic';
import { isRecurring, repeatLabel } from '../shared/recurrence-logic';
import { durationLabel, room } from '../shared/tasks-logic';

type LinkItems = Record<string, ReturnType<LinkHints['items']>>;

/** Haushalt › Übersicht in der neuen Navigation (V3): linke Seite der Klappkarte. Nur Anzeige; gespeichert wird in UebersichtTab. */
@Component({
  selector: 'app-fold-tasks',
  imports: [AppIcon, DoneToggle, LinkHints],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page" aria-labelledby="fold-tasks">
      <h2 id="fold-tasks">Heute zu tun</h2>
      @if (tasks(); as t) {
        <p class="sub" aria-live="polite">{{ summary() }}</p>
        <ul class="rows">
          @for (task of t.due; track task.id) {
            <li class="row" [class.is-done]="justDone() === task.id">
              <app-done-toggle [label]="task.title + ' als erledigt markieren'" [done]="justDone() === task.id"
                [disabled]="completing() === task.id || justDone() === task.id" (toggle)="complete.emit(task)" />
              <span class="row__text">
                <span class="row__name">{{ task.title }}</span>
                <small>@if (task.is_overdue) {<span class="late">{{ late(task) }}</span>}{{ detail(task) }}</small>
                <app-link-hints [items]="links()[task.id]" />
              </span>
              @if (who(task); as w) {<span class="who" [attr.data-tone]="w.tone" [attr.title]="w.name"><span aria-hidden="true">{{ w.initial }}</span><span class="sr-only">{{ w.label }}</span></span>}
            </li>
          }
        </ul>
        @if (count() > t.due.length) {
          <button type="button" class="rest" (click)="all.emit()">und {{ count() - t.due.length }} weitere</button>
        }
      } @else if (failed()) {
        <p class="sub">Die Aufgaben konnten nicht geladen werden. <button type="button" class="btn-link" (click)="retry.emit()">Erneut versuchen</button></p>
      }
      @if (upcoming().length) {
        <h3 class="part">Nächste Routinen</h3>
        <ul class="rows">
          @for (task of upcoming().slice(0, 3); track task.id) {
            <li class="row" [class.is-done]="justDone() === task.id">
              <app-done-toggle [label]="task.title + ' schon jetzt erledigen'" [done]="justDone() === task.id"
                [disabled]="completing() === task.id || justDone() === task.id" (toggle)="complete.emit(task)" />
              <span class="row__text"><span class="row__name">{{ task.title }}</span><small>{{ next(task) }}</small></span>
              @if (who(task); as w) {<span class="who" [attr.data-tone]="w.tone" [attr.title]="w.name"><span aria-hidden="true">{{ w.initial }}</span><span class="sr-only">{{ w.label }}</span></span>}
            </li>
          }
        </ul>
      }
      <div class="foot">
        <button type="button" class="plus" (click)="add.emit()"><app-icon name="plus" aria-hidden="true" />Aufgabe hinzufügen</button>
        <button type="button" class="link" (click)="all.emit()">Alle<span class="sr-only"> Aufgaben</span><app-icon name="arrow" aria-hidden="true" /></button>
      </div>
    </section>
  `,
  styleUrls: ['../shared/household-common.scss', './fold.scss'],
  styles: `
    .rest { margin-left: 40px; }
    .who {
      display: grid;
      flex: none;
      place-items: center;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: var(--finance-soft);
      color: var(--finance-accent);
      font-size: var(--fs-meta);
      font-weight: var(--fw-semibold);
    }
    .who[data-tone='1'] { background: var(--household-soft); color: var(--household-accent); }
    .who[data-tone='2'] { background: var(--travel-soft); color: var(--travel-accent); }
    .who[data-tone='3'] { background: var(--organization-soft); color: var(--organization-accent); }
    .who[data-tone='4'] { background: var(--warning-soft); color: var(--warning); }
    .who[data-tone='0'] { border: 1.5px dashed var(--border-control); background: none; color: var(--text-secondary); }
  `,
})
export class FoldTasks {
  readonly tasks = input<DashboardTasks | null>(null);
  readonly failed = input(false);
  readonly upcoming = input<TaskDto[]>([]);
  readonly links = input<LinkItems>({});
  /** Mitglieder wie im Seitenkopf – gleiche Reihenfolge, gleiche Farbe. Allein im Haushalt bleiben die Kreise weg. */
  readonly people = input<HouseholdMember[]>([]);
  readonly completing = input<Id | null>(null);
  readonly justDone = input<Id | null>(null);
  readonly complete = output<TaskDto>();
  readonly add = output<void>();
  readonly all = output<void>();
  readonly retry = output<void>();

  protected readonly count = computed(() => (this.tasks()?.due_today ?? 0) + (this.tasks()?.overdue ?? 0));
  protected readonly summary = computed(() => {
    const t = this.tasks();
    if (!t) return '';
    const n = this.count();
    if (!n) return t.done_today ? 'Für heute ist alles erledigt' : 'Heute ist nichts fällig';
    return [
      `${n === 1 ? '1 Aufgabe' : `${n} Aufgaben`}${t.minutes ? `, etwa ${durationLabel(t.minutes)}` : ''}`,
      t.progress.done ? `${t.progress.done} von ${t.progress.total} erledigt` : '',
    ].filter(Boolean).join(' · ');
  });

  protected late(task: TaskDto): string {
    const text = task.due_date ? relativeDay(task.due_date) : 'überfällig';
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
  protected detail(task: TaskDto): string {
    const parts = [
      !task.is_overdue && task.due_time ? `${task.due_time.slice(0, 5)} Uhr` : '',
      room(task)?.label ?? '', durationLabel(task.duration_minutes), task.priority === 'hoch' ? 'Wichtig' : '',
    ].filter(Boolean).join(' · ');
    return task.is_overdue && parts ? ` · ${parts}` : parts;
  }
  protected next(task: TaskDto): string {
    const day = task.due_date ? relativeDay(task.due_date) : '';
    return [day.charAt(0).toUpperCase() + day.slice(1), room(task)?.label ?? '', isRecurring(task) ? repeatLabel(task) : ''].filter(Boolean).join(' · ');
  }
  protected who(task: TaskDto): { name: string; label: string; initial: string; tone: number } | null {
    const people = this.people();
    if (people.length < 2) return null;
    const name = task.assigned_to_name;
    if (!name) return { name: 'Noch niemand', label: 'Noch niemand zuständig', initial: '?', tone: 0 };
    const index = people.findIndex((p) => p.name === name || name.startsWith(`${p.name} `));
    return { name, label: `Zuständig: ${name}`, initial: name.trim().charAt(0).toUpperCase(), tone: index < 0 ? 5 : (index % 5) + 1 };
  }
}
