import type { FederalState } from '../region/holidays';
import { HttpClient } from '@angular/common/http';
import { DOCUMENT, Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Observable, from, map, tap, switchMap, shareReplay } from 'rxjs';
import { API_BASE_URL } from '../api.config';
import { clearOfflineData } from '../offline/offline-keys';

export interface AuthUser {
  name: string;
  email: string;
  /** Heimatwährung für Umrechnungen (Einstellungen → Profil); fehlt bei älteren Antworten → EUR. */
  home_currency?: string;
  /** Erst mit bestätigter E-Mail-Adresse erscheinen Kontakt-Einladungen in der App (core/email_verification.py). */
  email_verified?: boolean;
  /** Admin-Panel im Menü zeigen (backend/monitoring/) — die Rechte prüft der Server bei jeder Anfrage selbst. */
  is_admin?: boolean;
  /** Konto löschen: false = Konto nur über Google/Apple → Bestätigung mit der E-Mail-Adresse statt Passwort. */
  has_password?: boolean;
  /** O1: Erinnerung per E-Mail – 'off' (Standard), 'daily' oder 'weekly' (montags). */
  reminder_email?: 'off' | 'daily' | 'weekly';
  /** D41: weltweite Ortssuche (OpenStreetMap) – null = noch nicht gefragt, false = abgelehnt, true = zugestimmt. */
  external_places?: boolean | null;
  /** Planner Phase 05: erster Wochentag im Kalender (ISO: 1 = Montag, 6 = Samstag, 7 = Sonntag). */
  week_start?: 1 | 6 | 7;
  /** Travel E3: Bundesland für gesetzliche Feiertage; '' = nicht angegeben. */
  federal_state?: FederalState | '';
  /** D42: Favoriten der Navigation (Schlüssel aus dem Verzeichnis „Alles“); null = nie geändert. */
  favorites?: string[] | null;
  /** V3: was sich beim Öffnen der App zuerst zeigt. */
  start_view?: StartView;
}

export type StartView = 'today' | 'plan' | 'all';

/** Änderbare Profilangaben (PATCH /auth/me/). */
export type ProfileChanges = Partial<Pick<AuthUser, 'name' | 'home_currency' | 'reminder_email' | 'week_start' | 'federal_state' | 'favorites' | 'start_view'>> & { external_places?: boolean };

export type SocialProvider = 'google' | 'apple';
export type SocialProviders = Record<SocialProvider, boolean>;
export interface SocialPending {
  step: 'link' | 'mfa' | null;
  provider?: SocialProvider;
  /** maskiert, z. B. „l•••@example.com“ */
  email?: string;
  /** false: Konto entstand über einen anderen Anbieter und hat noch kein Passwort */
  has_password?: boolean;
}

/** Ein angemeldetes Gerät (siehe Einstellungen → Aktive Sitzungen). */
export interface LoginSession {
  id: string;
  device: string;
  created_at: string;
  last_seen: string;
  current: boolean;
}

export interface AuthResponse {
  access: string;
  user: AuthUser;
}

/**
 * Hinweis-Cookie für den Webserver (deploy/nginx): „angemeldet: ja“. Die Startseite / ist für Besucher vorgerendert
 * (Landingpage); wer angemeldet ist, bekommt dort sein Dashboard. Mit diesem Hinweis liefert nginx unter / die normale
 * App statt der vorgerenderten Landingpage aus — sonst blitzte sie bei jedem Aufruf kurz auf.
 * Enthält nur „1“: kein Geheimnis, keine Kennung, gibt keine Rechte (die Anmeldung selbst hängt am httpOnly-Cookie).
 */
export const SIGNED_IN_HINT = '4io_signed_in';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  // ARCHITEKTUR.md §3.1: Access-Token AUSSCHLIESSLICH im Speicher (Signal),
  // NIE in localStorage/sessionStorage — sonst könnte eine XSS-Lücke ihn
  // direkt auslesen. Das Refresh-Token sieht dieser Service nie: es steckt
  // in einem httpOnly-Cookie, das der Browser automatisch mitschickt und
  // das JavaScript nicht auslesen kann (siehe login/register/refresh unten).
  private readonly _accessToken = signal<string | null>(null);
  readonly accessToken = this._accessToken.asReadonly();
  readonly isAuthenticated = computed(() => this._accessToken() !== null);

  // Nur für Anzeige (Begrüßung im Dashboard, Initialen im Header) — keine
  // sicherheitsrelevante Information, siehe core/auth_views.py::_user_payload.
  private readonly _currentUser = signal<AuthUser | null>(null);
  readonly currentUser = this._currentUser.asReadonly();

  private csrfRequest?: Observable<{ csrfToken: string }>;

  private cookiePost<T>(path: string, body: unknown): Observable<T> {
    this.csrfRequest ??= this.http
      .get<{ csrfToken: string }>(`${API_BASE_URL}/auth/csrf/`, { withCredentials: true })
      .pipe(shareReplay(1));
    return this.csrfRequest.pipe(
      switchMap(({ csrfToken }) =>
        this.http.post<T>(`${API_BASE_URL}/auth/${path}/`, body, {
          withCredentials: true,
          headers: { 'X-CSRFToken': csrfToken },
        }),
      ),
    );
  }

  login(
    email: string,
    password: string,
    remember = true,
    mfaCode = '',
  ): Observable<AuthResponse | { mfa_required: true }> {
    return this.cookiePost<AuthResponse | { mfa_required: true }>('login', {
      email,
      password,
      remember,
      mfa_code: mfaCode,
    }).pipe(
      tap((res) => {
        if ('access' in res) this.applySession(res);
      }),
    );
  }

  register(
    name: string,
    email: string,
    password: string,
    confirmPassword: string,
    acceptPrivacy: boolean,
  ): Observable<AuthResponse> {
    return this.cookiePost<AuthResponse>('register', {
      name,
      email,
      password,
      confirm_password: confirmPassword,
      accept_privacy: acceptPrivacy,
    }).pipe(tap((res) => this.applySession(res)));
  }

  // ---------- Anmeldung mit Google/Apple (backend core/social_views.py, docs/SOCIAL_LOGIN.md) ----------
  /** Welche Anmeldewege eingerichtet sind — die Knöpfe erscheinen nur dafür. */
  socialProviders(): Observable<SocialProviders> {
    return this.http.get<SocialProviders>(`${API_BASE_URL}/auth/oauth/providers/`);
  }
  /** Adresse, zu der der Browser navigiert: das Backend leitet von dort zum Anbieter weiter (state/nonce/PKCE). */
  socialStartUrl(provider: SocialProvider): string {
    return `${API_BASE_URL}/auth/oauth/${provider}/start/`;
  }
  /** Was nach der Rückkehr vom Anbieter noch offen ist (Konto verknüpfen oder Zwei-Faktor). */
  socialPending(): Observable<SocialPending> {
    return this.http.get<SocialPending>(`${API_BASE_URL}/auth/oauth/pending/`, { withCredentials: true });
  }
  socialCancel(): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/auth/oauth/pending/`, { withCredentials: true });
  }
  /** Bestehendes Konto verknüpfen — nur mit dessen Passwort (und Zwei-Faktor-Code, falls eingeschaltet). */
  socialLink(password: string, mfaCode = ''): Observable<AuthResponse | { mfa_required: true }> {
    return this.cookiePost<AuthResponse | { mfa_required: true }>('oauth/link', { password, mfa_code: mfaCode }).pipe(
      tap((res) => {
        if ('access' in res) this.applySession(res);
      }),
    );
  }
  socialMfa(code: string): Observable<AuthResponse> {
    return this.cookiePost<AuthResponse>('oauth/mfa', { code }).pipe(tap((res) => this.applySession(res)));
  }

  /** Versucht, die Sitzung über das httpOnly-Refresh-Cookie wiederherzustellen
   * (z. B. nach einem Seiten-Reload, bei dem das In-Memory-Token weg ist).
   * Setzt auch currentUser neu — ohne das bliebe der Header nach einem
   * reinen Refresh zwar "eingeloggt", aber mit leerem Profil-Icon (kein
   * Name/keine Initialen), weil applySession() sonst nur bei login()/
   * register() läuft. */
  refresh(): Observable<AuthResponse> {
    return this.cookiePost<AuthResponse>('refresh', {}).pipe(tap((res) => this.applySession(res)));
  }

  logout(): Observable<void> {
    // Push (E8): dieses Gerät vorher austragen, solange das Zugangs-Token noch gilt – sonst bekäme ein geteiltes Gerät
    // weiter Mitteilungen für das abgemeldete Konto. Nie blockierend: höchstens 3 Sekunden, Fehler ohne Folgen.
    return from(this.leavePush()).pipe(
      switchMap(() => this.cookiePost<void>('logout', {})),
      tap(() => this.forceLogout()),
    );
  }

  private async leavePush(): Promise<void> {
    const sub = await this.currentPushSubscription();
    if (!sub) return;
    const request = new Promise<void>((resolve) =>
      this.http.post<void>(`${API_BASE_URL}/push/unsubscribe/`, { endpoint: sub.endpoint }).subscribe({ complete: resolve, error: () => resolve() }),
    );
    await Promise.race([request, new Promise<void>((resolve) => setTimeout(resolve, 3000))]);
  }

  private async currentPushSubscription(): Promise<PushSubscription | null> {
    if (!this.browser || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      return (await registration?.pushManager?.getSubscription()) ?? null;
    } catch {
      return null;
    }
  }

  /** Räumt nur den lokalen Zustand auf, ohne das Backend zu benachrichtigen —
   * für den Fall, dass die Sitzung dort bereits ungültig ist (z. B. vom
   * authInterceptor nach einem gescheiterten Refresh-Versuch aufgerufen,
   * siehe auth.interceptor.ts). Ein zusätzlicher Logout-Aufruf wäre hier
   * sinnlos: das Refresh-Token, das serverseitig geblacklistet werden
   * müsste, ist ohnehin bereits abgelaufen/ungültig. */
  forceLogout(): void {
    this._accessToken.set(null);
    this._currentUser.set(null);
    this.setSignedInHint(false);
    this._offline.set(false);
    // Offline-Einkaufsliste gehört zur Sitzung – beim Abmelden (oder abgelaufener Sitzung) vom Gerät löschen
    clearOfflineData();
    // Push im Browser beenden; der Server erfährt es beim nächsten Versand (410) und löscht das Abo
    void this.currentPushSubscription().then((sub) => sub?.unsubscribe()).catch(() => undefined);
  }

  /** Beim Start ohne Netz (22.11.2026): die Sitzung ist nicht ungültig, nur nicht prüfbar. Dann nicht abmelden, sondern
   * die Offline-Ansicht zeigen (auth.guard → /offline); mit Netz lädt die Seite neu. */
  private readonly _offline = signal(false);
  readonly offline = this._offline.asReadonly();
  markOffline(): void {
    this._offline.set(true);
  }
  /** War die Person zuletzt angemeldet (Hinweis-Cookie für den Webserver)? */
  hasSignedInHint(): boolean {
    return (this.document.cookie ?? '').split(';').some((c) => c.trim() === `${SIGNED_IN_HINT}=1`);
  }

  requestPasswordReset(email: string): Observable<{ detail: string }> {
    return this.http.post<{ detail: string }>(`${API_BASE_URL}/auth/password-reset/request/`, {
      email,
    });
  }

  confirmPasswordReset(token: string, password: string): Observable<{ detail: string }> {
    return this.http.post<{ detail: string }>(`${API_BASE_URL}/auth/password-reset/confirm/`, {
      token,
      password,
    });
  }

  /** Aktuelle Kontodaten neu laden (z. B. nach der E-Mail-Bestätigung). */
  reloadProfile(): Observable<AuthUser> {
    return this.http.get<AuthUser>(`${API_BASE_URL}/auth/me/`).pipe(tap((user) => this._currentUser.set(user)));
  }

  /** E-Mail-Adresse bestätigen — der Link aus der Mail ist der Nachweis, eine Anmeldung ist nicht nötig. */
  verifyEmail(token: string): Observable<{ detail: string }> {
    return this.http.post<{ detail: string }>(`${API_BASE_URL}/auth/email/verify/`, { token });
  }

  /** `dev_link` kommt nur lokal (DEBUG + Mails im Server-Log), siehe core/email_verification.py. */
  resendVerification(): Observable<{ detail: string; dev_link?: string }> {
    return this.http.post<{ detail: string; dev_link?: string }>(`${API_BASE_URL}/auth/email/resend/`, {});
  }

  /** Eigenen Namen ändern; die Anzeige (Menü, Begrüßung) folgt sofort. */
  updateProfile(changes: ProfileChanges): Observable<AuthUser> {
    return this.http
      .patch<AuthUser>(`${API_BASE_URL}/auth/me/`, changes)
      .pipe(tap((user) => this._currentUser.set(user)));
  }

  /** Löscht das eigene Konto endgültig (core/auth_views.py ProfileView.delete) — nur mit Bestätigung: Passwort oder,
   * bei Konten nur über Google/Apple, die eigene E-Mail-Adresse (das Backend prüft beides).
   * withCredentials: true, damit das Backend das httpOnly-Refresh-Cookie löschen kann (wie bei logout()). */
  deleteAccount(confirm: { password?: string; confirm_email?: string }): Observable<void> {
    return this.http
      .delete<void>(`${API_BASE_URL}/auth/me/`, { withCredentials: true, body: confirm })
      .pipe(tap(() => this.forceLogout()));
  }

  /** DSGVO-Datenexport (datenexport/views.py): alle eigenen Daten als ZIP. Als Blob über den HttpClient, weil der
   * Aufruf das Zugangs-Token braucht — ein einfacher Link hätte es nicht. */
  exportData(): Observable<{ blob: Blob; filename: string }> {
    return this.http.get(`${API_BASE_URL}/auth/export/`, { responseType: 'blob', observe: 'response' }).pipe(
      map((response) => ({
        blob: response.body as Blob,
        filename: /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? 'lumiknot-daten.zip',
      })),
    );
  }

  // Mit Cookies: nur so erkennt das Backend, WELCHES der Geräte gerade fragt („Dieses Gerät“).
  sessions(): Observable<LoginSession[]> {
    return this.http.get<LoginSession[]>(`${API_BASE_URL}/auth/sessions/`, { withCredentials: true });
  }

  revokeSession(id: string): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/auth/sessions/${id}/`, { withCredentials: true });
  }

  revokeOtherSessions(): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/auth/sessions/`, { withCredentials: true });
  }

  private applySession(res: AuthResponse): void {
    this._accessToken.set(res.access);
    this._currentUser.set(res.user);
    this.setSignedInHint(true);
  }

  /** Setzt bzw. löscht den Hinweis für den Webserver (siehe SIGNED_IN_HINT). So lange wie das Refresh-Cookie (7 Tage). */
  private setSignedInHint(on: boolean): void {
    if (!this.browser) return;
    const secure = this.document.location?.protocol === 'https:' ? '; Secure' : '';
    this.document.cookie = `${SIGNED_IN_HINT}=${on ? '1' : ''}; Path=/; Max-Age=${on ? 60 * 60 * 24 * 7 : 0}; SameSite=Lax${secure}`;
  }
}
