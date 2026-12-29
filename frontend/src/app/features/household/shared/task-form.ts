import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { HouseholdPeople } from './household-people.service';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { ConnectionsSection } from '../../../shared/features/connections/connections-section';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { Field } from '../../../shared/ui/form/field';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { AppTimePicker } from '../../../shared/ui/form/time-picker';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { ScopeNote } from '../../../shared/ui/scope-note/scope-note';
import { Effort, Id, MemberLoadDto, Recurrence, TaskDto, TaskInput, TaskPriority } from '../data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';
import { todayIso } from './household-logic';
import { PRIORITIES } from './tasks-logic';
import { CategorySelect, RoomSelect } from './masterdata-pickers';
import { REMINDER_OPTIONS, WEEKDAYS, WeekdayCode, buildWeeklyRule, calendarDates, parseWeeklyRule } from './recurrence-logic';
import { HomeMasterDataStore } from '../data/masterdata.store';
import { SubmissionKey } from '../../../shared/utils/idempotency';

/** Wiederholung im Formular (Home Phase 04, docs/home/HOME_RECURRENCE_RULES.md):
 * „Nach Kalender“ – einfache Rhythmen, „alle X Tage/Wochen/Monate“ oder bestimmte Wochentage (Wochenregel);
 * „Nach Erledigung“ – X Tage/Wochen/Monate nach dem letzten Erledigen. */
type RepeatChoice = Recurrence | 'every_days' | 'every_weeks' | 'every_months' | 'weekdays' | 'after_done';
type AfterUnit = 'tage' | 'wochen' | 'monate';
const RECURRENCE_OPTIONS: { value: RepeatChoice | null; label: string }[] = [
  { value: null, label: 'Einmalig' },
  { value: 'daily', label: 'Täglich' },
  { value: 'weekly', label: 'Wöchentlich' },
  { value: 'weekdays', label: 'An bestimmten Wochentagen' },
  { value: 'monthly', label: 'Monatlich' },
  { value: 'yearly', label: 'Jährlich' },
  { value: 'every_days', label: 'Alle X Tage' },
  { value: 'every_weeks', label: 'Alle X Wochen' },
  { value: 'every_months', label: 'Alle X Monate' },
  { value: 'after_done', label: 'Nach dem Erledigen …' },
];

export const EFFORT_LABELS: Record<Effort, string> = { 1: 'Klein', 2: 'Mittel', 3: 'Groß' };

/** Was nach dem Speichern passiert ist — die Reiter laden neu und zeigen die Meldung. */
export interface TaskFormChange {
  message: string;
  deletedId?: Id;
}

/**
 * Formular für Aufgaben und Routinen (Anlegen, Bearbeiten, Löschen) — eine
 * gemeinsame Komponente für den Aufgaben- und den Routinen-Reiter, damit es
 * nur eine Aufgabenlogik gibt. Die Reiter öffnen es über openNew()/openEdit()
 * und laden nach (changed) neu.
 */
@Component({
  selector: 'app-task-form',
  standalone: true,
  imports: [AppIcon, ConnectionsSection, Field, ModalForm, AppSelect, AppDatePicker, AppTimePicker, RoomSelect, CategorySelect, ScopeNote],
  templateUrl: './task-form.html',
  styleUrls: ['./household-common.scss', './task-form.scss'],
})
export class TaskForm {
  private readonly provider = inject(HAUSHALT_DATA_PROVIDER);
  /** Noch einmal gesendet (etwa nach einem Verbindungsfehler) bleibt es ein Eintrag. */
  private readonly submission = new SubmissionKey();
  /** Wer die Aufgabe sieht — mit Namen (fehlt außerhalb der Haushalt-Seite). */
  protected readonly people = inject(HouseholdPeople, { optional: true });

  readonly members = input<MemberLoadDto[]>([]);
  /** Beschriftung: „Neue Aufgabe“ / „Neue Routine“; Routinen starten wöchentlich. */
  readonly kind = input<'aufgabe' | 'routine'>('aufgabe');
  readonly changed = output<TaskFormChange>();

  protected readonly recurrenceSelectOptions: SelectOption[] = RECURRENCE_OPTIONS.map((o) => ({ value: o.value ?? '', label: o.label }));
  protected readonly assigneeOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Alle / wer Zeit hat' },
    ...this.members().map((m) => ({ value: String(m.user_id), label: m.name })),
  ]);
  protected readonly effortOptions: Effort[] = [1, 2, 3];
  protected readonly effortLabels = EFFORT_LABELS;
  /** Räume aus den Stammdaten (Haushalt V2); bereitgestellt von der Haushalt-Seite. */
  private readonly masterData = inject(HomeMasterDataStore);
  protected readonly priorityOptions = PRIORITIES;

  protected readonly formOpen = signal(false);
  protected readonly editingId = signal<Id | null>(null);
  protected readonly formTitle = signal('');
  protected readonly formDescription = signal('');
  protected readonly formRecurrence = signal<RepeatChoice | null>(null);
  /** X bei „alle X Tage/Wochen“. */
  protected readonly formEvery = signal('2');
  protected readonly isEvery = computed(() => ['every_days', 'every_weeks', 'every_months'].includes(this.formRecurrence() ?? ''));
  // Home Phase 04
  protected readonly weekdays = WEEKDAYS;
  protected readonly formWeekdays = signal<WeekdayCode[]>([]);
  protected readonly formWeekInterval = signal('1');
  protected readonly weekIntervalOptions: SelectOption[] = [
    { value: '1', label: 'Jede Woche' },
    { value: '2', label: 'Jede 2. Woche' },
    { value: '3', label: 'Jede 3. Woche' },
    { value: '4', label: 'Jede 4. Woche' },
  ];
  protected readonly formAfterUnit = signal<AfterUnit>('tage');
  protected readonly afterUnitOptions: SelectOption[] = [
    { value: 'tage', label: 'Tage' },
    { value: 'wochen', label: 'Wochen' },
    { value: 'monate', label: 'Monate' },
  ];
  protected readonly formCategoryId = signal<Id | null>(null);
  protected readonly formReminder = signal<number | null>(null);
  protected readonly reminderOptions: SelectOption[] = [
    { value: '', label: 'Keine Erinnerung' },
    ...REMINDER_OPTIONS.map((o) => ({ value: String(o.value), label: o.label })),
  ];
  protected readonly everyLabel = computed(() =>
    ({ every_days: 'Alle wie viele Tage?', every_weeks: 'Alle wie viele Wochen?', every_months: 'Alle wie viele Monate?' })[
      this.formRecurrence() as 'every_days'
    ] ?? '',
  );
  protected readonly everyMax = computed(() => ({ every_days: 365, every_weeks: 52, every_months: 24 })[this.formRecurrence() as 'every_days'] ?? 365);
  /** Vorschau der nächsten Termine „Nach Kalender“ – dieselbe Rechnung wie backend recurrence.py (ohne Gewähr bei
   * eigenen Regeln vom Server). „Nach Erledigung“ hängt vom Erledigungstag ab – dort steht ein Satz statt Daten. */
  protected readonly preview = computed<string>(() => {
    const choice = this.formRecurrence();
    const start = this.formDue();
    if (!choice || !start) return '';
    if (choice === 'after_done') {
      const n = Number(this.formEvery()) || 1;
      const unit = { tage: n === 1 ? 'Tag' : 'Tage', wochen: n === 1 ? 'Woche' : 'Wochen', monate: n === 1 ? 'Monat' : 'Monate' }[this.formAfterUnit()];
      return `Danach jeweils ${n} ${unit} nach dem Erledigen – wer später erledigt, verschiebt den nächsten Termin mit.`;
    }
    const n = Number(this.formEvery()) || 1;
    let rule = '';
    let days: number | null = null;
    let months: number | null = null;
    if (choice === 'weekdays') {
      if (!this.formWeekdays().length) return '';
      rule = buildWeeklyRule(this.formWeekdays(), Number(this.formWeekInterval()));
    } else if (choice === 'daily' || choice === 'weekly' || choice === 'every_days' || choice === 'every_weeks') {
      days = { daily: 1, weekly: 7, every_days: n, every_weeks: 7 * n }[choice];
    } else {
      months = { monthly: 1, yearly: 12, every_months: n }[choice as 'monthly'];
    }
    const dates = calendarDates(start, rule, days, months, start, 4);
    const fmt = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
    return dates.length ? 'Nächste Termine: ' + dates.map((d) => fmt.format(new Date(`${d}T12:00:00`))).join(' · ') : '';
  });

  protected toggleWeekday(code: WeekdayCode): void {
    this.formWeekdays.update((days) => (days.includes(code) ? days.filter((d) => d !== code) : [...days, code]));
  }
  /** Wochentag einer wöchentlichen Wiederholung — ergibt sich aus dem Datum. */
  protected readonly weekdayHint = computed(() => {
    const due = this.formDue();
    const choice = this.formRecurrence();
    if (!due || !(choice === 'weekly' || choice === 'every_weeks' || choice === 'every_months' || choice === 'monthly')) return '';
    if (choice === 'monthly' || choice === 'every_months') {
      const day = Number(due.split('-')[2]);
      return day > 28 ? `Immer am ${day}. – in kürzeren Monaten am letzten Tag` : `Immer am ${day}. des Monats`;
    }
    const [y, m, d] = due.split('-').map(Number);
    return `Immer ${new Intl.DateTimeFormat('de-DE', { weekday: 'long' }).format(new Date(y, m - 1, d))}s`;
  });
  protected readonly formDue = signal('');
  protected readonly formTime = signal('');
  protected readonly formEffort = signal<Effort>(1);
  /** Raum als Stammdaten-Id; `formEverywhere` = „Alle Räume“. */
  protected readonly formRoomId = signal<Id | null>(null);
  protected readonly formEverywhere = signal(false);
  protected readonly formDuration = signal('');
  protected readonly formPriority = signal<TaskPriority>('mittel');
  protected readonly formAssignee = signal<Id | null>(null);
  protected readonly formRotate = signal(false);
  protected readonly formRotation = signal<Id[]>([]);
  protected readonly formError = signal<string | null>(null);
  protected readonly formSaving = signal(false);

  /** H3: Beschreibung, Uhrzeit, Aufwand, Raum, Dauer und Priorität stehen hinter „Mehr Angaben“ – beim Bearbeiten
   * aufgeklappt, sobald eine davon gesetzt ist. */
  protected readonly moreOpen = signal(false);
  protected readonly moreSummary = computed(() => {
    const parts = [
      this.formDescription().trim() ? 'Beschreibung' : '',
      this.formTime() ? `${this.formTime()} Uhr` : '',
      this.formEverywhere() ? 'Alle Räume' : (this.masterData.room(this.formRoomId())?.name ?? ''),
      this.formDuration() ? `${this.formDuration()} Min.` : '',
      this.formPriority() !== 'mittel' ? `Priorität ${this.formPriority()}` : '',
      this.masterData.category(this.formCategoryId())?.name ?? '',
      this.formReminder() !== null ? 'Erinnerung' : '',
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'Beschreibung, Uhrzeit, Kategorie, Erinnerung, Raum, Dauer, Priorität';
  });

  protected readonly canRotate = computed(() => this.formRecurrence() !== null && this.members().length >= 2);

  openNew(): void {
    this.editingId.set(null);
    this.formTitle.set('');
    this.formDescription.set('');
    this.formRecurrence.set(this.kind() === 'routine' ? 'weekly' : null);
    this.formEvery.set('2');
    this.formTime.set('');
    this.formDue.set(todayIso());
    this.formEffort.set(1);
    this.formRoomId.set(null);
    this.formEverywhere.set(false);
    this.formDuration.set('');
    this.formPriority.set('mittel');
    this.formAssignee.set(null);
    this.formRotate.set(false);
    this.formRotation.set([]);
    this.formWeekdays.set([]);
    this.formWeekInterval.set('1');
    this.formAfterUnit.set('tage');
    this.formCategoryId.set(null);
    this.formReminder.set(null);
    this.formError.set(null);
    this.moreOpen.set(false);
    this.formOpen.set(true);
  }

  openEdit(task: TaskDto): void {
    this.editingId.set(task.id);
    this.formTitle.set(task.title);
    this.formDescription.set(task.description ?? '');
    this.formRecurrence.set(this.choiceFor(task));
    this.formTime.set(task.due_time ? task.due_time.slice(0, 5) : '');
    this.formDue.set(task.due_date ?? '');
    this.formEffort.set(task.effort);
    this.formRoomId.set(task.room_id ?? null);
    this.formEverywhere.set(task.room === 'alle' && task.room_id == null);
    this.formDuration.set(task.duration_minutes ? String(task.duration_minutes) : '');
    this.formPriority.set(task.priority ?? 'mittel');
    this.formAssignee.set(task.assigned_to);
    this.formRotate.set(task.rotate);
    this.formRotation.set([...task.rotation_member_ids]);
    this.formCategoryId.set(task.category_id ?? null);
    this.formReminder.set(task.reminder_offset_minutes ?? null);
    this.formError.set(null);
    this.moreOpen.set(
      !!(task.description || task.due_time || task.room || task.duration_minutes || (task.priority && task.priority !== 'mittel') || task.effort !== 1 ||
        task.category_id || task.reminder_offset_minutes != null),
    );
    this.formOpen.set(true);
  }

  /** Gespeicherte Intervalle → Auswahl im Formular (z. B. 14 Tage → „alle 2 Wochen“). */
  private choiceFor(task: TaskDto): RepeatChoice | null {
    this.formWeekdays.set([]);
    this.formWeekInterval.set('1');
    this.formAfterUnit.set('tage');
    if (task.recurrence_mode === 'erledigung') {
      const days = task.recurrence_days;
      if (task.recurrence_months) {
        this.formAfterUnit.set('monate');
        this.formEvery.set(String(task.recurrence_months));
      } else if (days && days % 7 === 0) {
        this.formAfterUnit.set('wochen');
        this.formEvery.set(String(days / 7));
      } else this.formEvery.set(String(days ?? 7));
      return 'after_done';
    }
    const weekly = parseWeeklyRule(task.rrule);
    if (weekly) {
      this.formWeekdays.set([...weekly.days]);
      this.formWeekInterval.set(String(Math.min(weekly.interval, 4)));
      return 'weekdays';
    }
    if (task.recurrence) return task.recurrence;
    if (task.recurrence_months && task.recurrence_months !== 1 && task.recurrence_months !== 12) {
      this.formEvery.set(String(task.recurrence_months));
      return 'every_months';
    }
    if (task.recurrence_days) {
      const weeks = task.recurrence_days % 7 === 0;
      this.formEvery.set(String(weeks ? task.recurrence_days / 7 : task.recurrence_days));
      return weeks ? 'every_weeks' : 'every_days';
    }
    if (task.recurrence_months) return 'monthly';
    return null;
  }

  protected closeForm(): void {
    this.formOpen.set(false);
  }

  protected setRecurrence(value: string): void {
    this.formRecurrence.set(value === '' ? null : (value as RepeatChoice));
    if (value === '') this.formRotate.set(false);
    if (value === 'weekdays' && !this.formWeekdays().length && this.formDue()) {
      // Vorauswahl: der Wochentag des Datums
      const [y, m, d] = this.formDue().split('-').map(Number);
      this.formWeekdays.set([WEEKDAYS[(new Date(y, m - 1, d).getDay() + 6) % 7].code]);
    }
    if (value === 'after_done' && !this.isEvery()) this.formEvery.set('7');
  }

  protected setAssignee(value: string): void {
    const member = this.members().find((m) => String(m.user_id) === value);
    this.formAssignee.set(member ? member.user_id : null);
  }

  protected toggleRotate(checked: boolean): void {
    this.formRotate.set(checked);
    if (checked && this.formRotation().length === 0) {
      // Vorauswahl: alle Mitglieder — der häufigste Fall.
      this.formRotation.set(this.members().map((m) => m.user_id));
    }
  }

  protected toggleRotationMember(id: Id, checked: boolean): void {
    this.formRotation.update((ids) => (checked ? [...ids, id] : ids.filter((existing) => existing !== id)));
  }

  protected isInRotation(id: Id): boolean {
    return this.formRotation().includes(id);
  }

  protected submit(): void {
    if (this.formSaving()) return;
    const title = this.formTitle().trim();
    if (!title) {
      this.formError.set('Bitte beschreibe die Aufgabe kurz.');
      return;
    }
    const duration = this.formDuration().trim() ? Number(this.formDuration()) : null;
    if (duration !== null && !(Number.isInteger(duration) && duration >= 1 && duration <= 600)) {
      this.formError.set('Bitte die Dauer in ganzen Minuten angeben (1 bis 600).');
      return;
    }
    const repeat = this.repeatInput();
    if (typeof repeat === 'string') {
      this.formError.set(repeat);
      return;
    }
    const rotate = this.canRotate() && this.formRotate();
    if (rotate && this.formRotation().length < 2) {
      this.formError.set('Für „reihum“ bitte mindestens zwei Personen auswählen.');
      return;
    }
    const input: TaskInput = {
      title,
      description: this.formDescription().trim(),
      ...repeat,
      category_id: this.formCategoryId(),
      reminder_offset_minutes: this.formDue() ? this.formReminder() : null,
      due_date: this.formDue() || null,
      due_time: this.formDue() && this.formTime() ? this.formTime() : null,
      effort: this.formEffort(),
      room: this.formEverywhere() ? 'alle' : '',
      room_id: this.formEverywhere() ? null : this.formRoomId(),
      duration_minutes: duration,
      priority: this.formPriority(),
      assigned_to: this.formAssignee(),
      rotate,
      rotation_member_ids: rotate ? this.formRotation() : [],
    };
    const id = this.editingId();
    this.formSaving.set(true);
    this.formError.set(null);
    const request = id === null ? this.provider.createTask(input, this.submission.for(input)) : this.provider.updateTask(id, input);
    const routine = this.kind() === 'routine';
    request.subscribe({
      next: () => {
        this.submission.reset();
        this.formSaving.set(false);
        this.formOpen.set(false);
        this.changed.emit({
          message:
            id === null
              ? routine ? 'Routine angelegt.' : 'Aufgabe angelegt.'
              : routine ? 'Routine gespeichert.' : 'Aufgabe gespeichert.',
        });
      },
      error: () => {
        this.formSaving.set(false);
        this.formError.set('Speichern hat nicht geklappt. Bitte Eingaben prüfen und noch einmal versuchen.');
      },
    });
  }

  /** Wiederholung als API-Felder – oder eine Fehlermeldung. Nur die zum Modell gehörenden Felder gehen mit; das
   * Backend leert die übrigen (TaskSerializer._resolve_recurrence). */
  private repeatInput(): Partial<TaskInput> | string {
    const choice = this.formRecurrence();
    if (choice === null) return { recurrence_mode: '', recurrence: null, rrule: '' };
    if (choice === 'daily' || choice === 'weekly' || choice === 'monthly' || choice === 'yearly') {
      return { recurrence_mode: 'kalender', recurrence: choice, rrule: '' };
    }
    if (choice === 'weekdays') {
      if (!this.formWeekdays().length) return 'Bitte mindestens einen Wochentag wählen.';
      return { recurrence_mode: 'kalender', rrule: buildWeeklyRule(this.formWeekdays(), Number(this.formWeekInterval())) };
    }
    const n = Number(this.formEvery());
    const unit = choice === 'after_done' ? this.formAfterUnit() : ({ every_days: 'tage', every_weeks: 'wochen', every_months: 'monate' } as const)[choice];
    const max = { tage: 365, wochen: 52, monate: 24 }[unit];
    if (!Number.isInteger(n) || n < 1 || n > max) return `Bitte eine ganze Zahl von 1 bis ${max} ${{ tage: 'Tagen', wochen: 'Wochen', monate: 'Monaten' }[unit]} angeben.`;
    const mode = choice === 'after_done' ? 'erledigung' : 'kalender';
    return unit === 'monate'
      ? { recurrence_mode: mode, recurrence_months: n, recurrence_days: null, rrule: '' }
      : { recurrence_mode: mode, recurrence_days: unit === 'wochen' ? 7 * n : n, recurrence_months: null, rrule: '' };
  }

  protected deleteEditing(): void {
    const id = this.editingId();
    if (id === null || this.formSaving()) return;
    this.formSaving.set(true);
    this.provider.deleteTask(id).subscribe({
      next: () => {
        this.formSaving.set(false);
        this.formOpen.set(false);
        this.changed.emit({ message: this.kind() === 'routine' ? 'Routine gelöscht.' : 'Aufgabe gelöscht.', deletedId: id });
      },
      error: () => {
        this.formSaving.set(false);
        this.formError.set('Löschen hat nicht geklappt. Bitte noch einmal versuchen.');
      },
    });
  }
}
