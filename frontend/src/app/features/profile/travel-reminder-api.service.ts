import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { API_BASE_URL } from '../../core/api.config';

/** Travel R4 (backend reisen/reminder_views.py): Reise-Erinnerungen je Art, Glocke und Push getrennt. */
export type ReminderChannel = 'inapp' | 'push';
export type ReminderSetting = Record<ReminderChannel, boolean>;
export interface ReminderKind {
  key: string;
  label: string;
  hint: string;
}
export interface ReminderSettings {
  kinds: ReminderKind[];
  settings: Record<string, ReminderSetting>;
}

@Injectable({ providedIn: 'root' })
export class TravelReminderApi {
  private readonly http = inject(HttpClient);
  private readonly url = `${API_BASE_URL}/reisen/reminder-settings/`;

  load() {
    return this.http.get<ReminderSettings>(this.url);
  }
  change(kind: string, channel: ReminderChannel, value: boolean) {
    return this.http.patch<ReminderSettings>(this.url, { [kind]: { [channel]: value } });
  }
}
