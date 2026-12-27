import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ReminderChannel, ReminderKind, ReminderSetting, TravelReminderApi } from './travel-reminder-api.service';

/**
 * Einstellungen → Profil → Reise-Erinnerungen (Travel R4, docs/travel/TRAVEL_REMINDER_SYSTEM.md § 5): je Art ein
 * Haken für die Glocke und einer für Push. Speichert sofort; bei Fehler zurück auf den alten Wert. Unabhängig davon,
 * ob Push auf diesem Gerät geht – Push wirkt auf allen Geräten, auf denen es eingeschaltet ist.
 */
@Component({
  selector: 'app-travel-reminder-settings',
  templateUrl: './travel-reminder-settings.html',
  styleUrls: ['./profile.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TravelReminderSettings {
  private readonly api = inject(TravelReminderApi);
  private readonly destroy = inject(DestroyRef);

  readonly kinds = signal<ReminderKind[]>([]);
  readonly settings = signal<Record<string, ReminderSetting>>({});
  readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  readonly error = signal('');

  constructor() {
    this.api.load().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (r) => {
        this.kinds.set(r.kinds);
        this.settings.set(r.settings);
        this.state.set('ready');
      },
      error: () => this.state.set('failed'),
    });
  }

  value(kind: string, channel: ReminderChannel): boolean {
    return this.settings()[kind]?.[channel] ?? false;
  }

  toggle(kind: string, channel: ReminderChannel, value: boolean): void {
    const before = this.settings();
    this.error.set('');
    this.settings.set({ ...before, [kind]: { ...before[kind], [channel]: value } });
    this.api.change(kind, channel, value).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (r) => this.settings.set(r.settings),
      error: () => {
        this.settings.set(before);
        this.error.set('Die Einstellung konnte nicht gespeichert werden.');
      },
    });
  }
}
