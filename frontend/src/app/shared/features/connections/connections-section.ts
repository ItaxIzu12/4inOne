import { ErrorNoticeDirective } from '../../ui/error-notice/error-notice';
import { Component, computed, effect, ElementRef, inject, input, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { DEMO_MODE } from '../../../core/demo-context';
import { AppIcon, IconName } from '../../ui/icons/app-icon';
import {
  ConnectedObject,
  ConnectionDomain,
  ConnectionDto,
  ConnectionObjectType,
  ConnectionOption,
  ConnectionsApi,
  LinkSuggestionDto,
} from './connections-api.service';

type Step = 'type' | 'object' | 'confirm';

/** Wie jede Art in der Oberfläche heißt und aussieht. Technische Begriffe (Source, Target, ID) bleiben intern. */
const KIND: Record<ConnectionObjectType, { label: string; icon: IconName }> = {
  TASK: { label: 'Aufgabe', icon: 'check' },
  CALENDAR_EVENT: { label: 'Termin', icon: 'calendar' },
  SAVINGS_GOAL: { label: 'Sparziel', icon: 'finance' },
  HOUSEHOLD_TASK: { label: 'Haushaltsaufgabe', icon: 'household' },
  TRIP: { label: 'Reise', icon: 'travel' },
  DEVICE: { label: 'Gerät', icon: 'device' },
  CONTRACT: { label: 'Vertrag', icon: 'file-text' },
  BUDGET: { label: 'Budget', icon: 'finance' },
  TRANSACTION: { label: 'Transaktion', icon: 'finance' },
  PAYMENT_RULE: { label: 'Wiederkehrende Zahlung', icon: 'finance' },
  PROJECT: { label: 'Projekt', icon: 'flag' },
  NOTE: { label: 'Notiz', icon: 'file-text' },
};

/** Wohin eine Verbindung führt: die Seite des Objekts, das es dort öffnet (Deep-Link per Query-Parameter). */
export function linkFor(object: ConnectedObject): { path: string[]; query: Record<string, string | number> } {
  switch (object.type) {
    case 'TASK':
      return { path: ['/organisation'], query: { kind: 'task', id: object.id } };
    case 'CALENDAR_EVENT':
      return { path: ['/organisation'], query: { kind: 'event', id: object.id } };
    case 'NOTE':
      return { path: ['/organisation'], query: { kind: 'note', id: object.id } };
    case 'HOUSEHOLD_TASK':
      return { path: ['/haushalt'], query: { tab: 'aufgaben', task: object.id } };
    case 'SAVINGS_GOAL':
      return { path: ['/finanzen'], query: { goal: object.id } };
    case 'TRANSACTION':
      return { path: ['/finanzen'], query: { tab: 'transactions', tx: object.id } };
    case 'PAYMENT_RULE':
      return { path: ['/finanzen'], query: { tab: 'transactions', art: 'recurring' } };
    case 'PROJECT':
      // Planner Phase 08: öffnet das Projekt/Ziel im Reiter Projekte & Ziele
      return { path: ['/organisation'], query: { kind: 'project', id: object.id } };
    case 'TRIP':
      return { path: ['/reisen'], query: { trip: object.id } };
    // Home Phase 03: Geräte unter Inventar, Verträge unter Übersicht › Verträge
    case 'DEVICE':
      return { path: ['/haushalt'], query: { tab: 'inventar', entry: object.id } };
    case 'CONTRACT':
      return { path: ['/haushalt'], query: { bereich: 'vertraege', entry: object.id } };
    default:
      return { path: ['/'], query: {} };
  }
}

/** Verständliche Meldung je Fehlerart — nie die technische Antwort des Servers. */
export function connectionErrorMessage(error: unknown, fallback: string): string {
  const status = (error as { status?: number } | null)?.status;
  switch (status) {
    case 0:
      return 'Keine Verbindung zum Server. Bitte prüfe deine Internetverbindung und versuche es noch einmal.';
    case 403:
      return 'Dafür fehlt dir die Berechtigung. Diesen Eintrag kannst du nur ansehen.';
    case 404:
      return 'Dieser Eintrag ist nicht mehr verfügbar.';
    case 409:
      return 'Diese Verknüpfung besteht bereits.';
    case 429:
      return 'Zu viele Änderungen in kurzer Zeit. Bitte warte einen Moment.';
    default:
      return fallback;
  }
}

/** Ab so vielen Treffern lohnt sich das Suchfeld. */
const SEARCH_FROM = 8;

/**
 * „Verknüpft“ — zeigt, was mit diesem Objekt zusammengehört, und lässt neue
 * Verbindungen hinzufügen. Wiederverwendbar auf jeder Bearbeiten-Ansicht:
 *
 *   <app-connections objectType="SAVINGS_GOAL" [objectId]="goalId()" />
 *
 * Die Oberfläche zeigt nur, was das Backend liefert (es filtert nach
 * Berechtigung). Eine Verbindung ändert nie Daten der verbundenen Objekte.
 * Der Assistent (3 Schritte) klappt hier im Abschnitt auf, ohne zweites
 * Modal über dem Modal — so bleiben Fokusführung und Escape eindeutig.
 * Ohne Anmeldung (Demo) und ohne gespeichertes Objekt erscheint nichts.
 */
@Component({
  selector: 'app-connections',
  standalone: true,
  imports: [ErrorNoticeDirective, AppIcon, RouterLink],
  templateUrl: './connections-section.html',
  styleUrl: './connections-section.css',
})
export class ConnectionsSection {
  private readonly api = inject(ConnectionsApi);
  private readonly auth = inject(AuthService);

  readonly objectType = input.required<ConnectionObjectType>();
  readonly objectId = input<number | string | null>(null);
  /** Überschrift — im Dialog „Verknüpft mit“, als Karte z. B. „Gehört zu dieser Reise“. */
  readonly heading = input('Verknüpft mit');
  /** `card`: eigenständige Karte auf einer Seite (weiß, mit Rand) statt grauer Abschnitt im Dialog. */
  readonly variant = input<'section' | 'card'>('section');
  /** In der Demo führen Links in die Demo-Seiten, nicht zur Anmeldung. */
  private readonly demo = inject(DEMO_MODE);

  protected readonly kind = KIND;
  /** Die Kennung für die API: mit Konto nur positive Zahlen (wie das Backend). In der Demo haben Haushaltsaufgaben,
   *  Geräte und Verträge Text-Kennungen („demo-task-1“) – dort gelten auch die, sonst fehlten dort die Verknüpfungen. */
  private readonly numericId = computed(() => {
    const id = this.objectId();
    if (typeof id === 'number' && Number.isInteger(id) && id > 0) return id;
    return this.demo && typeof id === 'string' && id.trim() ? (id as unknown as number) : null;
  });
  protected readonly enabled = computed(() => (this.demo || this.auth.isAuthenticated()) && this.numericId() !== null);

  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly items = signal<ConnectionDto[]>([]);
  /** Zeilen mit fertigem Link — Objekte, die sich pro Änderungszyklus nicht neu erzeugen (sonst NG0100). */
  protected readonly rows = computed(() =>
    this.items().flatMap((item) => (item.other ? [{ item, other: item.other, link: this.linkTo(item.other) }] : [])),
  );
  /** Vorschläge „Das könnte zusammengehören“ — höchstens drei, vom Server ausgewählt und begründet. */
  protected readonly suggestions = signal<LinkSuggestionDto[]>([]);
  protected readonly suggestionBusy = signal<string | null>(null);
  protected readonly suggestionRows = computed(() =>
    this.suggestions().flatMap((s) => (s.other ? [{ suggestion: s, other: s.other }] : [])),
  );
  protected readonly message = signal('');
  protected readonly actionError = signal('');
  protected readonly removingId = signal<number | null>(null);

  // Assistent
  protected readonly step = signal<Step | null>(null);
  protected readonly options = signal<ConnectionOption[] | null>(null);
  protected readonly chosenType = signal<ConnectionOption | null>(null);
  protected readonly candidates = signal<ConnectedObject[] | null>(null);
  /** Leer = kein Fehler; sonst die verständliche Meldung. */
  protected readonly candidatesError = signal('');
  protected readonly query = signal('');
  protected readonly chosen = signal<ConnectedObject | null>(null);
  protected readonly saving = signal(false);
  /** Ohne Suche nur, was erkennbar dazu passt (13.11.2026) – sonst bot eine Reise z. B. „Badmintonschuhe“ an.
   *  Mit Suche alles Gefundene (Passendes zuerst): verknüpfen darf man weiterhin alles, was erlaubt ist. */
  protected readonly shownCandidates = computed(() => {
    const rows = this.candidates() ?? [];
    return this.loadedQuery() ? rows : rows.filter((r) => r.fits !== false);
  });
  /** So viele Einträge sind wegen „passt nicht erkennbar“ ausgeblendet. */
  protected readonly hiddenCandidates = computed(() => (this.loadedQuery() ? 0 : (this.candidates() ?? []).filter((r) => r.fits === false).length));
  /** Der Suchbegriff, zu dem die angezeigte Liste gehört. Die Liste wechselt erst, wenn die Ergebnisse für den neuen
   *  Begriff da sind – vorher sprang sie beim Tippen (erst alles, dann leer, dann „Nichts gefunden“). */
  protected readonly loadedQuery = signal('');
  /** Neue Suchergebnisse werden geladen; die bisherige Liste bleibt so lange stehen. */
  protected readonly searching = signal(false);
  // Auch solange noch Ergebnisse einer Suche angezeigt werden (loadedQuery) – sonst verschwand das Feld beim Löschen
  // des Begriffs kurz, bis die volle Liste da war
  protected readonly showSearch = computed(
    () =>
      (this.candidates()?.length ?? 0) >= SEARCH_FROM || this.query() !== '' || this.loadedQuery() !== '' || this.hiddenCandidates() > 0,
  );

  private readonly addButton = viewChild<ElementRef<HTMLButtonElement>>('addButton');
  private readonly stepHeading = viewChild<ElementRef<HTMLElement>>('stepHeading');
  private loadToken = 0;
  private searchTimer?: ReturnType<typeof setTimeout>;
  private candidateToken = 0;
  protected readonly titleId = `connections-h-${nextHeadingId++}`;
  protected readonly suggestionsTitleId = `${this.titleId}-s`;

  constructor() {
    effect(() => {
      const enabled = this.enabled();
      const id = this.numericId();
      const type = this.objectType();
      untracked(() => {
        this.cancel(false);
        this.suggestions.set([]);
        if (enabled && id !== null) this.load(type, id);
      });
    });
  }

  /** Wie linkFor, in der Demo mit /demo davor. */
  protected linkTo(object: ConnectedObject): { path: string[]; query: Record<string, string | number> } {
    const link = linkFor(object);
    return this.demo ? { ...link, path: ['/demo' + (link.path[0] === '/' ? '' : link.path[0])] } : link;
  }

  protected typeOf(object: ConnectedObject) {
    return this.kind[object.type] ?? { label: object.type, icon: 'link' as IconName };
  }

  protected domainClass(domain: ConnectionDomain): string {
    return `dom-${domain}`;
  }

  protected load(type = this.objectType(), id = this.numericId()): void {
    if (id === null) return;
    const token = ++this.loadToken;
    this.status.set('loading');
    this.api.list(type, id).subscribe({
      next: (rows) => {
        if (token !== this.loadToken) return;
        this.items.set(rows);
        this.status.set('ready');
        this.loadSuggestions(type, id, token);
      },
      error: () => {
        if (token !== this.loadToken) return;
        this.status.set('error');
      },
    });
  }

  /** Vorschläge sind ein Zusatz: schlägt der Abruf fehl, bleibt der Abschnitt einfach ohne sie. */
  private loadSuggestions(type: ConnectionObjectType, id: number, token: number): void {
    this.api.suggestions(type, id).subscribe({
      next: (rows) => {
        if (token === this.loadToken) this.suggestions.set(rows);
      },
      error: () => {
        if (token === this.loadToken) this.suggestions.set([]);
      },
    });
  }

  // ---------- Vorschläge: Verknüpfen oder Nicht relevant ----------

  protected acceptSuggestion(suggestion: LinkSuggestionDto): void {
    if (this.suggestionBusy() !== null) return;
    this.suggestionBusy.set(suggestion.key);
    this.actionError.set('');
    this.api.acceptSuggestion(suggestion.key).subscribe({
      next: () => {
        this.suggestionBusy.set(null);
        this.dropSuggestion(suggestion.key);
        this.message.set(`Mit „${suggestion.other?.title ?? ''}“ verknüpft.`);
        this.load(); // die neue Verbindung erscheint unter „Verknüpft mit“
      },
      error: (error) => this.suggestionFailed(suggestion, error, 'Die Verknüpfung konnte nicht angelegt werden.'),
    });
  }

  protected dismissSuggestion(suggestion: LinkSuggestionDto): void {
    if (this.suggestionBusy() !== null) return;
    this.suggestionBusy.set(suggestion.key);
    this.actionError.set('');
    this.api.dismissSuggestion(suggestion.key).subscribe({
      next: () => {
        this.suggestionBusy.set(null);
        this.dropSuggestion(suggestion.key);
        this.message.set('Vorschlag ausgeblendet. Er wird nicht wieder angezeigt.');
      },
      error: (error) => this.suggestionFailed(suggestion, error, 'Der Vorschlag konnte nicht ausgeblendet werden.'),
    });
  }

  private suggestionFailed(suggestion: LinkSuggestionDto, error: { status?: number } | null, fallback: string): void {
    this.suggestionBusy.set(null);
    if (error?.status === 404) {
      // Gilt nicht mehr (inzwischen verknüpft, gelöscht oder keine Rechte mehr): leise entfernen.
      this.dropSuggestion(suggestion.key);
      this.actionError.set('Dieser Vorschlag gilt nicht mehr.');
      return;
    }
    this.actionError.set(connectionErrorMessage(error, `${fallback} Bitte versuche es noch einmal.`));
  }

  private dropSuggestion(key: string): void {
    this.suggestions.update((rows) => rows.filter((row) => row.key !== key));
  }

  // ---------- Verbindung lösen ----------

  protected remove(item: ConnectionDto): void {
    if (this.removingId() !== null) return;
    this.removingId.set(item.id);
    this.actionError.set('');
    this.api.remove(item.id).subscribe({
      next: () => {
        this.removingId.set(null);
        this.items.update((rows) => rows.filter((row) => row.id !== item.id));
        this.message.set(`Verbindung zu „${item.other?.title ?? ''}“ entfernt. Beide Einträge bleiben erhalten.`);
      },
      error: (error) => {
        this.removingId.set(null);
        this.actionError.set(
          connectionErrorMessage(error, 'Die Verbindung konnte nicht entfernt werden. Bitte versuche es noch einmal.'),
        );
        // Schon weg oder nicht mehr sichtbar: aus der Liste nehmen, die Meldung bleibt stehen.
        if (error?.status === 404) this.items.update((rows) => rows.filter((row) => row.id !== item.id));
      },
    });
  }

  // ---------- Assistent: Was → Womit → Bestätigen ----------

  protected start(): void {
    this.actionError.set('');
    this.message.set('');
    this.options.set(null);
    this.step.set('type');
    this.api.options(this.objectType(), this.numericId() ?? undefined).subscribe({
      next: (options) => this.options.set(options),
      error: (error) => {
        this.options.set([]);
        this.actionError.set(
          connectionErrorMessage(error, 'Die Auswahl konnte nicht geladen werden. Bitte versuche es noch einmal.'),
        );
      },
    });
    this.focusHeadingSoon();
  }

  protected pickType(option: ConnectionOption): void {
    this.chosenType.set(option);
    this.query.set('');
    this.loadedQuery.set('');
    this.candidates.set(null);
    this.chosen.set(null);
    this.step.set('object');
    this.loadCandidates();
    this.focusHeadingSoon();
  }

  protected loadCandidates(): void {
    const id = this.numericId();
    const option = this.chosenType();
    if (id === null || !option) return;
    const query = this.query();
    const token = ++this.candidateToken;
    this.candidatesError.set('');
    // Erste Liste: „Wird geladen …“ (pickType leert sie). Bei einer neuen Suche bleibt die bisherige Liste stehen,
    // bis die Antwort für genau diesen Begriff da ist.
    this.searching.set(this.candidates() !== null);
    this.api.candidates(this.objectType(), id, option.type, query).subscribe({
      next: (rows) => {
        if (token !== this.candidateToken) return; // veraltete Antwort (schneller weitergetippt)
        this.searching.set(false);
        this.loadedQuery.set(query);
        this.candidates.set(rows);
      },
      error: (error) => {
        if (token !== this.candidateToken) return;
        this.searching.set(false);
        this.loadedQuery.set(query);
        this.candidates.set([]);
        this.candidatesError.set(connectionErrorMessage(error, 'Die Liste konnte nicht geladen werden.'));
      },
    });
  }

  protected onSearch(value: string): void {
    const query = value.trim();
    if (query === this.query()) return; // nur Leerzeichen getippt – nichts neu laden
    this.query.set(query);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.loadCandidates(), 250);
  }

  protected pickObject(object: ConnectedObject): void {
    this.chosen.set(object);
    this.step.set('confirm');
    this.focusHeadingSoon();
  }

  protected back(): void {
    const current = this.step();
    this.actionError.set('');
    if (current === 'confirm') this.step.set('object');
    else if (current === 'object') this.step.set('type');
    else this.cancel();
    this.focusHeadingSoon();
  }

  protected confirm(): void {
    const id = this.numericId();
    const other = this.chosen();
    if (id === null || !other || this.saving()) return;
    this.saving.set(true);
    this.actionError.set('');
    this.api.create(this.objectType(), id, other.type, other.id).subscribe({
      next: () => {
        this.saving.set(false);
        this.cancel(true);
        this.message.set(`Mit „${other.title}“ verknüpft.`);
        this.load();
      },
      error: (error) => {
        this.saving.set(false);
        this.actionError.set(
          connectionErrorMessage(error, 'Die Verknüpfung konnte nicht angelegt werden. Bitte versuche es noch einmal.'),
        );
      },
    });
  }

  /** Assistent schließen; der Fokus geht zurück auf „Verbindung hinzufügen“. */
  protected cancel(restoreFocus = true): void {
    clearTimeout(this.searchTimer);
    this.step.set(null);
    this.chosenType.set(null);
    this.chosen.set(null);
    this.candidates.set(null);
    this.query.set('');
    this.loadedQuery.set('');
    this.searching.set(false);
    this.candidateToken++;
    // Erst nach dem Rendern: „Verbindung hinzufügen“ existiert im Assistenten-Modus noch nicht.
    if (restoreFocus) setTimeout(() => this.addButton()?.nativeElement.focus());
  }

  protected onKeydown(event: KeyboardEvent): void {
    // Escape schließt nur den Assistenten, nicht den umgebenden Dialog.
    if (event.key === 'Escape' && this.step() !== null) {
      event.stopPropagation();
      this.cancel();
    }
  }

  private focusHeadingSoon(): void {
    setTimeout(() => this.stepHeading()?.nativeElement.focus());
  }
}

let nextHeadingId = 0;
