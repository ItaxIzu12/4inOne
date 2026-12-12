import { signal } from '@angular/core';
import { Observable, Subscription } from 'rxjs';
import { NoteInput, PersonalNote } from '../data/organization-api.service';

/**
 * Autosave einer Notiz (Planner Phase 07, docs/planner/07-notes.md § 4).
 *
 * - Verzögert speichern: erst `delay` ms nach der letzten Änderung (sofort bei `flush`, z. B. beim Verlassen).
 * - Immer nur **eine** Anfrage unterwegs. Was währenddessen geschrieben wird, geht danach in einer neuen Anfrage raus –
 *   eine ältere Antwort kann also nie einen neueren Stand überschreiben.
 * - Jede Änderung trägt die zuletzt bestätigte `version`; der Server lehnt Veraltetes mit 409 ab (anderer Tab, anderes
 *   Gerät). Dann: Zustand „Konflikt“, die Fassung des Servers wird geladen, gespeichert wird erst nach einer Wahl.
 * - „Gespeichert“ erst nach bestätigter Antwort des Servers und nur, wenn seitdem nichts Neues geschrieben wurde.
 * - Fehler: ohne Verbindung (0) und Serverfehler (5xx, 429) mit wachsendem Abstand erneut versuchen; Prüffehler (400)
 *   nicht wiederholen, sondern anzeigen. Der Text bleibt dabei immer im Editor.
 */
export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'retrying' | 'offline' | 'error' | 'conflict';

export interface AutosaveOptions {
  delay?: number;
  /** Wartezeiten vor dem 1., 2., … erneuten Versuch; danach bleibt die letzte. */
  retries?: number[];
}
type SaveFn = (data: NoteInput, id: number | undefined) => Observable<PersonalNote>;
type LoadFn = (id: number) => Observable<PersonalNote>;

export interface NoteDraft {
  title: string;
  body: string;
}

export class NoteAutosave {
  readonly state = signal<SaveState>('idle');
  readonly savedAt = signal<Date | null>(null);
  readonly error = signal('');
  /** Fassung des Servers bei einem Konflikt. */
  readonly conflict = signal<PersonalNote | null>(null);
  /** Nach jeder bestätigten Speicherung: die Notiz, wie der Server sie hat. */
  readonly saved = signal<PersonalNote | null>(null);

  private id: number | undefined;
  private version: number | undefined;
  private latest: NoteDraft | null = null;
  /** Weitere Felder (Favorit, Ordner, Schlagwörter) – laufen durch dieselbe Warteschlange, damit die Version stimmt. */
  private meta: NoteInput = {};
  private confirmed: NoteDraft | null = null;
  /** Eine Anfrage unterwegs (eigene Markierung: synchrone Antworten kommen schon während subscribe an). */
  private busy = false;
  private inFlight: Subscription | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private readonly delay: number;
  private readonly retries: number[];

  constructor(
    private readonly save: SaveFn,
    private readonly load: LoadFn,
    options: AutosaveOptions = {},
  ) {
    this.delay = options.delay ?? 1000;
    this.retries = options.retries ?? [2000, 5000, 15000, 30000];
  }

  /** Neue oder geöffnete Notiz: Ausgangsstand ohne Speichern. */
  reset(note: PersonalNote | null, draft: NoteDraft): void {
    this.cancel();
    this.id = note?.id;
    this.version = note?.version;
    this.latest = null;
    this.meta = {};
    this.confirmed = { ...draft };
    this.attempt = 0;
    this.error.set('');
    this.conflict.set(null);
    this.state.set('idle');
    this.savedAt.set(null);
  }

  get noteId(): number | undefined {
    return this.id;
  }
  get currentVersion(): number | undefined {
    return this.version;
  }
  /** Ungespeichertes vorhanden (für „Seite verlassen?“ und den Entwurf im Gerät). */
  get pending(): boolean {
    return this.latest !== null || this.busy || Object.keys(this.meta).length > 0;
  }

  edit(draft: NoteDraft): void {
    if (this.state() === 'conflict') {
      this.latest = { ...draft };
      return; // erst entscheiden, dann speichern
    }
    if (this.confirmed && draft.title === this.confirmed.title && draft.body === this.confirmed.body && !this.busy) {
      this.latest = null;
      if (this.state() === 'dirty') this.state.set(this.savedAt() ? 'saved' : 'idle');
      this.clearTimer();
      return;
    }
    this.latest = { ...draft };
    if (this.state() !== 'saving') this.state.set('dirty');
    this.schedule(this.state() === 'error' || this.state() === 'offline' || this.state() === 'retrying' ? this.retryDelay() : this.delay);
  }

  /** Favorit, Ordner, Schlagwörter: gleich speichern (ohne Verzögerung), nach einer laufenden Anfrage. */
  setMeta(fields: NoteInput): void {
    Object.assign(this.meta, fields);
    if (this.state() === 'conflict') return;
    if (!this.busy) this.run();
  }

  /** Sofort speichern (Seite/Notiz verlassen, Tab im Hintergrund). */
  flush(): void {
    this.clearTimer();
    if ((this.latest || Object.keys(this.meta).length) && !this.busy && this.state() !== 'conflict') this.run();
  }

  /** Nach einem Prüffehler oder ohne Verbindung: jetzt erneut versuchen. */
  retry(): void {
    this.attempt = 0;
    this.flush();
  }

  /** Konflikt lösen: „mine“ überschreibt den Server bewusst, „theirs“ übernimmt die Fassung des Servers. */
  resolve(choice: 'mine' | 'theirs'): NoteDraft | null {
    const server = this.conflict();
    if (!server) return null;
    this.conflict.set(null);
    this.version = server.version;
    if (choice === 'theirs') {
      this.latest = null;
      this.confirmed = { title: server.title, body: server.body };
      this.state.set('saved');
      this.saved.set(server);
      return this.confirmed;
    }
    this.state.set('dirty');
    this.confirmed = { title: server.title, body: server.body };
    this.flush();
    return null;
  }

  /** Bestätigter Stand von außen (anderer Tab hat gespeichert, hier nichts offen). */
  adopt(note: PersonalNote): void {
    this.version = note.version;
    this.confirmed = { title: note.title, body: note.body };
    this.saved.set(note);
  }

  cancel(): void {
    this.clearTimer();
    this.inFlight?.unsubscribe();
    this.inFlight = null;
    this.busy = false;
  }

  private schedule(ms: number): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.busy) this.run();
    }, ms);
  }
  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  private retryDelay(): number {
    return this.retries[Math.min(this.attempt, this.retries.length - 1)];
  }

  private run(): void {
    const draft = this.latest ?? (Object.keys(this.meta).length && this.confirmed ? { ...this.confirmed } : null);
    if (!draft) return;
    if (!draft.title.trim() && !draft.body.trim()) {
      // Leere neue Notiz wird nicht angelegt (Felder warten mit); eine bestehende ganz zu leeren lehnt der Server ab
      this.latest = null;
      this.state.set(this.id ? 'error' : 'idle');
      if (this.id) this.error.set('Eine Notiz braucht einen Titel oder Inhalt.');
      return;
    }
    const meta = this.meta;
    this.meta = {};
    const textChanged = !this.confirmed || draft.title !== this.confirmed.title || draft.body !== this.confirmed.body || !this.id;
    this.latest = null;
    this.state.set('saving');
    const data: NoteInput = {
      ...meta,
      ...(textChanged ? { title: draft.title, body: draft.body, body_format: 'markdown' as const } : {}),
      ...(this.id && this.version !== undefined ? { version: this.version } : {}),
    };
    this.busy = true;
    const subscription = this.save(data, this.id).subscribe({
      next: (note) => {
        this.busy = false;
        this.inFlight = null;
        this.id = note.id;
        this.version = note.version;
        this.confirmed = { ...draft };
        this.attempt = 0;
        this.error.set('');
        this.saved.set(note);
        if (Object.keys(this.meta).length) {
          this.run(); // Feldänderung während der Anfrage
        } else if (this.latest && (this.latest.title !== draft.title || this.latest.body !== draft.body)) {
          // währenddessen weitergeschrieben: gleich hinterher, erst dann „Gespeichert“
          this.state.set('dirty');
          this.schedule(this.delay);
        } else {
          this.latest = null;
          this.savedAt.set(new Date());
          this.state.set('saved');
        }
      },
      error: (e: { status?: number; error?: Record<string, unknown> }) => {
        this.busy = false;
        this.inFlight = null;
        // der nicht gespeicherte Stand bleibt der neueste, sofern nicht schon weitergeschrieben wurde
        if (textChanged) this.latest ??= draft;
        this.meta = { ...meta, ...this.meta };
        const status = e?.status ?? 0;
        if (status === 409 && this.id) {
          this.state.set('conflict');
          this.load(this.id).subscribe({
            next: (server) => this.conflict.set(server),
            error: () => this.error.set('Die neuere Fassung konnte nicht geladen werden.'),
          });
          return;
        }
        if (status === 0 || status >= 500 || status === 429) {
          this.state.set(status === 0 ? 'offline' : 'retrying');
          this.schedule(this.retryDelay());
          this.attempt++;
          return;
        }
        this.state.set('error');
        this.error.set(firstMessage(e?.error) || 'Die Notiz konnte nicht gespeichert werden.');
      },
    });
    if (this.busy) this.inFlight = subscription;
  }
}

function firstMessage(error: Record<string, unknown> | undefined): string {
  if (!error) return '';
  for (const value of Object.values(error)) {
    if (typeof value === 'string') return value;
    if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  }
  return '';
}
