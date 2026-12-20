import { Component, input, model } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { REMINDER_OPTIONS, reminderLabel } from '../shared/calendar-logic';

/** Zustand des einzigen Kanals für Termin-Erinnerungen: Web Push. 'off' = auf dem Server eingerichtet, aber bei der
 *  Person (noch) kein Gerät oder Thema „Termin-Erinnerungen“ aus. Ohne Push auf dem Server zeigt das Formular die
 *  Erinnerungen gar nicht (nur funktionierende Kanäle). */
export type ReminderChannel = 'on' | 'off' | 'demo';

/** Erinnerungen an einen Termin (Planner Phase 05): Vorläufe als Schalter; Versand per Push (organisation/reminder_push.py). */
@Component({
  selector: 'app-org-reminder-picker',
  standalone: true,
  imports: [AppIcon, RouterLink],
  template: `
    <div class="rem" role="group" aria-labelledby="rem-h">
      <p class="rem__label" id="rem-h">Erinnerung</p>
      <div class="rem__chips">
        @for (o of options; track o.minutes) {
          <button type="button" class="rem__chip" [attr.aria-pressed]="selected().includes(o.minutes)" [disabled]="disabled()" (click)="toggle(o.minutes)">
            {{ label(o.minutes) }}
          </button>
        }
      </div>
      @if (channel() === 'off') {
        <p class="rem__hint"><app-icon name="bell" aria-hidden="true" />Erinnerungen kommen als Push-Mitteilung. Schalte sie unter
          <a routerLink="/einstellungen/profil" [fragment]="'push'">Profil › Push-Mitteilungen</a> auf diesem Gerät ein.</p>
      } @else if (channel() === 'demo') {
        <p class="rem__hint"><app-icon name="bell" aria-hidden="true" />In deinem Konto kommen Erinnerungen als Push-Mitteilung.</p>
      } @else if (allDay() && selected().length) {
        <p class="rem__hint">Bei ganztägigen Terminen erinnert Lumiknot um 9 Uhr.</p>
      }
    </div>
  `,
  styleUrl: './org-reminder-picker.scss',
})
export class OrgReminderPicker {
  readonly selected = model<number[]>([]);
  readonly allDay = input(false);
  readonly channel = input<ReminderChannel>('on');
  readonly disabled = input(false);
  protected readonly options = REMINDER_OPTIONS;

  protected label(minutes: number): string {
    return reminderLabel(minutes, this.allDay());
  }
  protected toggle(minutes: number): void {
    const list = this.selected();
    this.selected.set(list.includes(minutes) ? list.filter((m) => m !== minutes) : [...list, minutes].sort((a, b) => a - b));
  }
}
