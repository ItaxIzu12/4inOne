import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { API_BASE_URL } from '../../core/api.config';

/** Web Push (Reisen V2 E8, backend core/push_views.py): Geräte und Themen der eigenen Person. */
export type PushTopic = 'checkin' | 'departure' | 'trip_start' | 'calendar' | 'household';
export type PushPreferences = Record<PushTopic, boolean>;
export interface PushDevice {
  id: number;
  label: string;
  created_at: string;
  last_success_at: string | null;
  /** Letzte 24 Zeichen der Push-Adresse – erkennt „dieses Gerät“, ohne die Adresse zurückzugeben */
  endpoint_hint: string;
}
export interface PushOverview {
  enabled: boolean;
  public_key: string;
  preferences: PushPreferences;
  devices: PushDevice[];
}

@Injectable({ providedIn: 'root' })
export class PushApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/push`;

  overview() {
    return this.http.get<PushOverview>(`${this.base}/`);
  }
  subscribe(subscription: PushSubscriptionJSON, label: string) {
    return this.http.post<PushDevice>(`${this.base}/subscriptions/`, { endpoint: subscription.endpoint, keys: subscription.keys, label });
  }
  unsubscribe(endpoint: string) {
    return this.http.post<void>(`${this.base}/unsubscribe/`, { endpoint });
  }
  removeDevice(id: number) {
    return this.http.delete<void>(`${this.base}/subscriptions/${id}/`);
  }
  setPreferences(changes: Partial<PushPreferences>) {
    return this.http.patch<PushPreferences>(`${this.base}/preferences/`, changes);
  }
  test() {
    return this.http.post<{ sent: number; devices: number }>(`${this.base}/test/`, {});
  }
}
