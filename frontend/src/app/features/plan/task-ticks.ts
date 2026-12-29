import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable } from 'rxjs';
import { connectionErrorMessage } from '../../shared/features/connections/connections-section';
import { Feedback, feedbackAction, feedbackText } from '../../shared/ui/save-feedback/save-feedback';
import { PlanCompletion, PlanTask } from './plan-api.service';

/** Eindeutig je Fälligkeit: Eine Routine rückt nach dem Abhaken weiter und ist dann eine neue Zeile. */
export const taskKey = (task: PlanTask): string => `${task.domain}-task-${task.id}-${task.due_date ?? ''}`;

interface Ticked {
  task: PlanTask;
  undo: () => Observable<unknown>;
}

/**
 * Abhaken und Rückgängig für „Heute“ und „Plan“: was in dieser Sitzung abgehakt wurde (bleibt durchgestrichen stehen,
 * damit ein Vertipper sichtbar und umkehrbar ist), was gerade läuft, und die Rückmeldung. Gehört zur Seite.
 */
@Injectable()
export class TaskTicks {
  private readonly completion = inject(PlanCompletion);
  readonly ticked = signal<ReadonlyMap<string, Ticked>>(new Map());
  readonly done = computed<ReadonlySet<string>>(() => new Set(this.ticked().keys()));
  readonly busy = signal<ReadonlySet<string>>(new Set());

  private readonly feedback = signal<Feedback | null>(null);
  readonly stamp = signal(0);
  readonly message = computed(() => feedbackText(this.feedback()));
  readonly actionLabel = computed(() => feedbackAction(this.feedback())?.actionLabel ?? '');
  private readonly last = signal<string | null>(null);
  /** Gerade abgehakt, solange die Meldung mit „Rückgängig“ steht: Diese Zeile rückt noch nicht weg. */
  readonly recent = computed(() => (this.actionLabel() ? this.last() : null));

  /** Nach jeder Änderung: Seite still neu laden (Routinen rücken weiter). */
  changed: () => void = () => undefined;
  /** Vor dem Neuladen: Aufgabe ist wieder offen. */
  reopened: (task: PlanTask) => void = () => undefined;

  toggle(task: PlanTask): void {
    const key = taskKey(task);
    if (this.busy().has(key)) return;
    const ticked = this.ticked().get(key);
    if (ticked) this.reopen(key, ticked);
    else
      this.run(key, this.completion.complete(task), (undo) => {
        const entry = { task, undo };
        this.ticked.update((all) => new Map(all).set(key, entry));
        this.last.set(key);
        this.say({ message: `„${task.title}“ erledigt.`, actionLabel: 'Rückgängig', action: () => this.reopen(key, entry) });
      });
  }
  private reopen(key: string, entry: Ticked): void {
    if (this.busy().has(key)) return;
    this.run(key, entry.undo(), () => {
      this.ticked.update((all) => new Map([...all].filter(([k]) => k !== key)));
      this.reopened(entry.task);
      this.say(`„${entry.task.title}“ ist wieder offen.`);
    });
  }
  private run<T>(key: string, request: Observable<T>, then: (result: T) => void): void {
    this.busy.update((all) => new Set(all).add(key));
    const free = () => this.busy.update((all) => new Set([...all].filter((k) => k !== key)));
    // Bewusst nicht an die Seite gebunden: Wer gleich weitergeht, hat trotzdem abgehakt
    request.subscribe({
      next: (result) => {
        free();
        then(result);
        this.changed();
      },
      error: (e) => {
        free();
        this.say(`Das hat nicht geklappt. ${connectionErrorMessage(e, 'Bitte versuche es noch einmal.')}`);
      },
    });
  }

  private say(feedback: Feedback): void {
    this.feedback.set(feedback);
    this.stamp.update((n) => n + 1);
  }
  dismiss(): void {
    this.feedback.set(null);
  }
  runAction(): void {
    const action = feedbackAction(this.feedback())?.action;
    this.dismiss();
    action?.();
  }
}

/** Was der Haken tut, für Screenreader. */
export const tickLabel = (title: string, done: boolean): string => (done ? `${title} wieder öffnen` : `${title} als erledigt markieren`);
