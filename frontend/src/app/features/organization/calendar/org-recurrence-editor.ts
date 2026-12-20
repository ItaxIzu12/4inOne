import { Component, computed, input, model } from '@angular/core';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { FREQ_OPTIONS, Freq, MAX_COUNT, MAX_INTERVAL, RRULE_DAYS, RULE_DAY_LABEL, RecurrenceDraft, RuleDay, RuleEnd, describeRule, draftError, draftToRule } from '../shared/calendar-logic';

/**
 * Eigene Wiederholung (Planner Phase 05): „alle N Tage/Wochen/Monate/Jahre“, bei Wochen die Wochentage, Ende nie, an
 * einem Datum oder nach N Terminen. Erzeugt eine RRULE-Teilmenge (calendar-logic.ts draftToRule), die der Server noch
 * einmal prüft (backend/core/rrule.py). Kompliziertere Regeln (z. B. „jeden 2. Dienstag“) bleiben beim Import erhalten
 * und werden nur beschrieben.
 */
@Component({
  selector: 'app-org-recurrence-editor',
  standalone: true,
  imports: [AppSelect, AppDatePicker],
  template: `
    <fieldset class="rec">
      <legend class="sr-only">Eigene Wiederholung</legend>
      <div class="rec__row">
        <label class="rec__label" for="rec-interval">Alle</label>
        <input id="rec-interval" class="rec__num" type="number" inputmode="numeric" min="1" [max]="maxInterval" [value]="draft().interval" (input)="patch({ interval: num($event) })" />
        <app-select class="rec__freq" inputId="rec-freq" ariaLabelledby="rec-freq-label" [options]="freqOptions()" [value]="draft().freq" (valueChange)="setFreq($event)" />
        <span class="sr-only" id="rec-freq-label">Einheit</span>
      </div>
      @if (draft().freq === 'WEEKLY') {
        <div class="rec__days" role="group" aria-label="An diesen Wochentagen">
          @for (d of days; track d) {
            <button type="button" class="rec__day" [attr.aria-pressed]="draft().days.includes(d)" (click)="toggleDay(d)">{{ dayLabel[d] }}</button>
          }
        </div>
      }
      <div class="rec__end" role="radiogroup" aria-label="Ende der Wiederholung">
        <label><input type="radio" name="rec-end" [checked]="draft().end === 'never'" (change)="setEnd('never')" />Endet nie</label>
        <label class="rec__inline"><input type="radio" name="rec-end" [checked]="draft().end === 'until'" (change)="setEnd('until')" />Am
          <app-date-picker mode="date" [value]="draft().until" [min]="startDay()" [disabled]="draft().end !== 'until'" ariaLabelledby="rec-until-label" (valueChange)="patch({ until: $event })" />
          <span class="sr-only" id="rec-until-label">Letzter Tag der Wiederholung</span>
        </label>
        <label class="rec__inline"><input type="radio" name="rec-end" [checked]="draft().end === 'count'" (change)="setEnd('count')" />Nach
          <input class="rec__num" type="number" inputmode="numeric" min="1" [max]="maxCount" [value]="draft().count" [disabled]="draft().end !== 'count'" aria-label="Anzahl der Termine" (input)="patch({ count: num($event) })" />
          Terminen
        </label>
      </div>
      @if (error()) {
        <p class="rec__error" role="alert">{{ error() }}</p>
      } @else {
        <p class="rec__summary">Wiederholt sich {{ summary() }}.</p>
      }
    </fieldset>
  `,
  styleUrl: './org-recurrence-editor.scss',
})
export class OrgRecurrenceEditor {
  readonly draft = model.required<RecurrenceDraft>();
  readonly startDay = input('');
  protected readonly days = RRULE_DAYS;
  protected readonly dayLabel = RULE_DAY_LABEL;
  protected readonly maxInterval = MAX_INTERVAL;
  protected readonly maxCount = MAX_COUNT;
  protected readonly freqOptions = computed<SelectOption[]>(() =>
    FREQ_OPTIONS.map((f) => ({ value: f.value, label: this.draft().interval === 1 ? f.one : f.many })),
  );
  readonly error = computed(() => draftError(this.draft(), this.startDay()));
  protected readonly summary = computed(() => describeRule('custom', draftToRule(this.draft())));

  protected num(event: Event): number {
    return Math.trunc(Number((event.target as HTMLInputElement).value));
  }
  protected patch(changes: Partial<RecurrenceDraft>): void {
    this.draft.set({ ...this.draft(), ...changes });
  }
  protected setFreq(value: string): void {
    this.patch({ freq: value as Freq });
  }
  protected setEnd(end: RuleEnd): void {
    this.patch({ end });
  }
  protected toggleDay(day: RuleDay): void {
    const days = this.draft().days;
    this.patch({ days: days.includes(day) ? days.filter((d) => d !== day) : [...days, day] });
  }
}
