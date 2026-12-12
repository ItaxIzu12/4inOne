import { Component, DestroyRef, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwPush } from '@angular/service-worker';
import { firstValueFrom } from 'rxjs';
import { AppIcon } from '../../shared/ui/icons/app-icon';
import { PushApi, PushDevice, PushPreferences, PushTopic } from './push-api.service';

type Availability = 'checking' | 'unsupported' | 'ios-home' | 'server-off' | 'ready';

/** Gerätename für die Liste – nur grob (Browser auf System), keine Kennung. */
export function deviceLabel(ua: string): string {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const system = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return system ? `${browser} auf ${system}` : browser;
}

/**
 * Einstellungen → Profil → Push-Mitteilungen (Reisen V2 E8, docs/DECISIONS.md D36): pro Gerät einschalten, Themen
 * wählen, Geräte entfernen, Probe schicken. Braucht den Service Worker (Produktionsbuild, angemeldet) und einen Browser
 * mit Push; auf iPhone/iPad nur als Home-Bildschirm-App. In Entwicklung, Demo und Tests: Hinweis statt Knopf, ohne
 * Abruf.
 */
@Component({
  selector: 'app-push-settings',
  imports: [AppIcon],
  templateUrl: './push-settings.html',
  styleUrls: ['./profile.css'],
})
export class PushSettings {
  private readonly api = inject(PushApi);
  private readonly sw = inject(SwPush, { optional: true });
  private readonly destroy = inject(DestroyRef);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly availability = signal<Availability>('checking');
  readonly publicKey = signal('');
  readonly preferences = signal<PushPreferences>({ checkin: true, departure: true, trip_start: true, calendar: true, household: true });
  readonly devices = signal<PushDevice[]>([]);
  readonly currentEndpoint = signal<string | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly note = signal('');
  readonly thisDevice = computed(() => {
    const endpoint = this.currentEndpoint();
    return endpoint ? (this.devices().find((d) => endpoint.endsWith(d.endpoint_hint)) ?? null) : null;
  });
  readonly topics: { key: PushTopic; label: string; hint: string }[] = [
    { key: 'checkin', label: 'Online-Check-in ist offen', hint: 'Sobald der Check-in für einen Flug öffnet (wenn bei der Buchung hinterlegt).' },
    { key: 'departure', label: 'Abflug oder Abfahrt in 3 Stunden', hint: 'Für Flüge und Züge mit Uhrzeit.' },
    { key: 'trip_start', label: 'Morgen geht’s los', hint: 'Am Abend vor dem ersten Reisetag, 18 Uhr.' },
    { key: 'calendar', label: 'Termin-Erinnerungen', hint: 'Zu Terminen, bei denen du im Kalender eine Erinnerung gesetzt hast.' },
    // Home Phase 04 (haushalt/reminders.py): an die zuständige Person, sonst an wen die Erinnerung gesetzt hat
    { key: 'household', label: 'Haushalt', hint: 'Erinnerungen an Haushaltsaufgaben, die dir zugeteilt sind oder die du ohne Zuständige gesetzt hast.' },
  ];

  constructor() {
    if (!this.browser) return;
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const pushCapable = 'PushManager' in window && 'Notification' in window;
    if (ios && !standalone && !pushCapable) {
      this.availability.set('ios-home');
      return;
    }
    if (!this.sw?.isEnabled || !pushCapable) {
      this.availability.set('unsupported');
      return;
    }
    this.sw.subscription.pipe(takeUntilDestroyed(this.destroy)).subscribe((sub) => this.currentEndpoint.set(sub?.endpoint ?? null));
    this.load();
  }

  load(): void {
    this.api.overview().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (o) => {
        this.publicKey.set(o.public_key);
        this.preferences.set(o.preferences);
        this.devices.set(o.devices);
        this.availability.set(o.enabled ? 'ready' : 'server-off');
      },
      error: () => {
        this.availability.set('ready');
        this.error.set('Die Einstellungen konnten nicht geladen werden.');
      },
    });
  }

  async turnOn(): Promise<void> {
    if (!this.sw || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.note.set('');
    try {
      const sub = await this.sw.requestSubscription({ serverPublicKey: this.publicKey() });
      const device = await firstValueFrom(this.api.subscribe(sub.toJSON(), deviceLabel(navigator.userAgent)));
      this.devices.update((list) => [device, ...list.filter((d) => d.id !== device.id)]);
      this.currentEndpoint.set(sub.endpoint);
      this.note.set('Auf diesem Gerät eingeschaltet.');
    } catch (err) {
      const denied = typeof Notification !== 'undefined' && Notification.permission === 'denied';
      this.error.set(
        denied
          ? 'Mitteilungen sind für Lumiknot in diesem Browser blockiert. Erlaube sie in den Website-Einstellungen und versuche es erneut.'
          : (err as { error?: { endpoint?: string[]; detail?: string } })?.error?.endpoint?.[0] ??
              (err as { error?: { detail?: string } })?.error?.detail ??
              'Einschalten hat nicht geklappt. Bitte versuche es erneut.',
      );
      // Halb eingeschaltet (Browser ja, Server nein) aufräumen, damit nichts ins Leere läuft
      if (!denied) await this.sw.unsubscribe().catch(() => undefined);
    } finally {
      this.busy.set(false);
    }
  }

  async turnOff(): Promise<void> {
    if (!this.sw || this.busy()) return;
    const endpoint = this.currentEndpoint();
    this.busy.set(true);
    this.error.set('');
    this.note.set('');
    try {
      if (endpoint) await firstValueFrom(this.api.unsubscribe(endpoint));
      await this.sw.unsubscribe().catch(() => undefined);
      this.devices.update((list) => list.filter((d) => !endpoint || !endpoint.endsWith(d.endpoint_hint)));
      this.currentEndpoint.set(null);
      this.note.set('Auf diesem Gerät ausgeschaltet.');
    } catch {
      this.error.set('Ausschalten hat nicht geklappt. Bitte versuche es erneut.');
    } finally {
      this.busy.set(false);
    }
  }

  toggleTopic(topic: PushTopic, value: boolean): void {
    const before = this.preferences();
    this.preferences.set({ ...before, [topic]: value });
    this.api.setPreferences({ [topic]: value }).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (p) => this.preferences.set(p),
      error: () => {
        this.preferences.set(before);
        this.error.set('Die Einstellung konnte nicht gespeichert werden.');
      },
    });
  }

  remove(device: PushDevice): void {
    this.error.set('');
    const isThis = this.thisDevice()?.id === device.id;
    this.api.removeDevice(device.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.devices.update((list) => list.filter((d) => d.id !== device.id));
        if (isThis) {
          this.currentEndpoint.set(null);
          void this.sw?.unsubscribe().catch(() => undefined);
        }
      },
      error: () => this.error.set('Das Gerät konnte nicht entfernt werden.'),
    });
  }

  sendTest(): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.note.set('');
    this.api.test().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.note.set(r.sent ? `Probe an ${r.sent === 1 ? 'ein Gerät' : r.sent + ' Geräte'} geschickt.` : 'Kein Gerät hat die Probe angenommen. Schalte Push dort neu ein.');
        if (r.sent < r.devices) this.load();
      },
      error: (err: { status?: number; error?: { detail?: string } }) => {
        this.busy.set(false);
        this.error.set(err?.status === 429 ? 'Bitte warte etwas, bevor du die nächste Probe schickst.' : (err?.error?.detail ?? 'Die Probe konnte nicht geschickt werden.'));
      },
    });
  }

  date(iso: string): string {
    return new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
}
