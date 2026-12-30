import { Component, DestroyRef, HostListener, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, of, switchMap, tap } from 'rxjs';
import { AttachmentField } from '../../../shared/features/attachments/attachment-field';
import { ConnectionsSection } from '../../../shared/features/connections/connections-section';
import { ConfirmDialog } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { RowMenu, RowMenuItem } from '../../../shared/ui/data/row-menu';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Feedback } from '../../../shared/ui/save-feedback/save-feedback';
import { NoteFolder, OrganisationApi, PersonalNote, PlannerTag } from '../data/organization-api.service';
import { NOTE_MAX_LENGTH, escapeMarkdown, noteMarkdown, noteText } from '../shared/note-format';
import { noteEdited, noteLines, noteTitle } from '../shared/organization-logic';
import { NoteAutosave, SaveState } from './note-autosave';
import { NoteEditor, NoteEditorContent } from './note-editor';

/** Längste Schnellnotiz (eine Zeile im Eingabefeld); längere schreibt man im Editor. */
export const QUICK_NOTE_MAX = 500;

/** Was die Hülle von außen verlangt: Notiz öffnen (Deep-Link, Übersicht) oder eine neue beginnen. */
export interface NoteRequest {
  kind: 'open' | 'new';
  id?: number;
  title?: string;
  /** Reiner Text aus der Schnellerfassung */
  body?: string;
  /** Planner Phase 08: neue Notiz gehört gleich zu diesem Projekt/Ziel („Notiz zum Projekt“). */
  project_id?: number;
  stamp: number;
}
/** Meldung an die Hülle, damit Übersicht und Suche dieselben Notizen sehen. */
export interface NotesChanged {
  note?: PersonalNote;
  removed?: number;
  reload?: boolean;
}

type NoteView = 'all' | 'favorites' | 'recent' | 'archive' | `folder:${number}`;
type NoteSort = 'edited' | 'created' | 'title';
const VIEWS: { key: NoteView; label: string; icon: 'file-text' | 'star' | 'clock' | 'archive' }[] = [
  { key: 'all', label: 'Alle Notizen', icon: 'file-text' },
  { key: 'favorites', label: 'Favoriten', icon: 'star' },
  { key: 'recent', label: 'Zuletzt bearbeitet', icon: 'clock' },
  { key: 'archive', label: 'Archiv', icon: 'archive' },
];
const SORTS: { key: NoteSort; label: string }[] = [
  { key: 'edited', label: 'Zuletzt bearbeitet' },
  { key: 'created', label: 'Zuletzt erstellt' },
  { key: 'title', label: 'Titel (A–Z)' },
];
const RECENT_DAYS = 7;
const VIEW_KEY = '4io-org-notizen-ansicht';
const SORT_KEY = '4io-org-notizen-sortierung';
const CHANNEL = 'lumiknot-notes';

const STATE_TEXT: Record<SaveState, string> = {
  idle: '',
  dirty: 'Ungespeicherte Änderungen',
  saving: 'Speichert …',
  saved: 'Gespeichert',
  retrying: 'Speichern fehlgeschlagen – neuer Versuch gleich',
  offline: 'Offline – wird gespeichert, sobald die Verbindung zurück ist',
  error: 'Nicht gespeichert',
  conflict: 'Woanders geändert',
};

/**
 * Notizen (Planner Phase 07, docs/planner/07-notes.md): links Ansichten, Ordner und Schlagwörter, in der Mitte die
 * ruhige Liste, rechts die Schreibfläche mit Autosave. Am Handy erst die Liste, dann der Editor im ganzen Bildschirm.
 *
 * Gespeichert wird in diesem Baustein (NoteAutosave), nicht mehr im Dialog der Hülle. Die Hülle bekommt jede
 * bestätigte Änderung über `changed`, damit Übersicht, Suche und Verknüpfungen dieselben Notizen sehen.
 * Andere Tabs desselben Browsers erfahren über einen BroadcastChannel, dass eine Notiz neu gespeichert wurde – nur Id
 * und Version, nie der Inhalt.
 */
@Component({
  selector: 'app-org-notes',
  standalone: true,
  imports: [AppIcon, RowMenu, ConfirmDialog, NoteEditor, AttachmentField, ConnectionsSection],
  templateUrl: './org-notes.html',
  styleUrls: ['../shared/org-common.scss', '../shared/planner-nav.scss', './org-notes.scss'],
})
export class OrgNotes {
  private readonly api = inject(OrganisationApi);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly loadFile = (id: number) => this.api.fileBlob(id);

  readonly notes = input<PersonalNote[]>([]);
  readonly busy = input(false);
  readonly request = input<NoteRequest | null>(null);
  readonly changed = output<NotesChanged>();
  readonly feedback = output<Feedback>();
  readonly quickNote = output<string>();

  private readonly editorRef = viewChild(NoteEditor);
  private readonly attachments = viewChild(AttachmentField);

  protected readonly views = VIEWS;
  protected readonly sorts = SORTS;
  protected readonly quickMax = QUICK_NOTE_MAX;
  protected readonly maxLength = NOTE_MAX_LENGTH;
  protected readonly title = noteTitle;
  protected readonly edited = noteEdited;

  // ---- Navigation, Suche, Sortierung ----
  protected readonly view = signal<NoteView>(readStored(VIEW_KEY, 'all') as NoteView);
  protected readonly sort = signal<NoteSort>(readStored(SORT_KEY, 'edited') as NoteSort);
  protected readonly query = signal('');
  protected readonly tagFilter = signal<number | null>(null);
  protected readonly quickDraft = signal('');
  protected readonly folders = signal<NoteFolder[]>([]);
  protected readonly tags = signal<PlannerTag[]>([]);
  protected readonly archived = signal<PersonalNote[] | null>(null);
  protected readonly newFolder = signal<string | null>(null);
  protected readonly renaming = signal<number | null>(null);
  protected readonly folderError = signal('');
  protected readonly deletingFolder = signal<NoteFolder | null>(null);
  protected readonly folderMenu: RowMenuItem[] = [
    { key: 'rename', label: 'Umbenennen', icon: 'edit' },
    { key: 'delete', label: 'Ordner löschen', icon: 'trash', danger: true },
  ];

  // ---- Geöffnete Notiz ----
  /** Id der geöffneten Notiz; `null` mit `isNew` = neue, noch nicht gespeicherte Notiz. */
  protected readonly selectedId = signal<number | null>(null);
  protected readonly isNew = signal(false);
  /** Letzter bestätigter Stand vom Server (Favorit, Ordner, Schlagwörter, Anhänge, Archiv). */
  protected readonly current = signal<PersonalNote | null>(null);
  protected readonly draftTitle = signal('');
  protected readonly draftBody = signal('');
  protected readonly editorContent = signal<NoteEditorContent>({ key: 'none', revision: 0, body: '', format: 'markdown' });
  private readonly savers = new Set<NoteAutosave>();
  protected readonly saver = signal<NoteAutosave>(this.makeSaver());
  protected readonly tagInput = signal('');
  protected readonly deleting = signal(false);
  protected readonly discarding = signal<(() => void) | null>(null);
  private channel: BroadcastChannel | null = null;
  private revision = 0;

  protected readonly editing = computed(() => this.selectedId() !== null || this.isNew());
  protected readonly isArchived = computed(() => !!this.current()?.archived_at);
  protected readonly stateText = computed(() => {
    const s = this.saver();
    const state = s.state();
    if (state === 'saved' && s.savedAt()) return `Gespeichert ${time(s.savedAt()!)}`;
    if (state === 'error') return s.error() || STATE_TEXT.error;
    return STATE_TEXT[state];
  });
  protected readonly tooLong = computed(() => this.draftBody().length > NOTE_MAX_LENGTH);

  private readonly folderName = computed(() => new Map(this.folders().map((f) => [f.id, f.name])));
  private readonly tagName = computed(() => new Map(this.tags().map((t) => [t.id, t.name])));
  private readonly searchText = computed(() => {
    const map = new Map<number, string>();
    for (const n of [...this.notes(), ...(this.archived() ?? [])]) map.set(n.id, `${n.title}\n${noteText(n.body, n.body_format)}`.toLocaleLowerCase('de'));
    return map;
  });
  protected readonly counts = computed(() => {
    const list = this.notes();
    const since = Date.now() - RECENT_DAYS * 86_400_000;
    const folders: Record<number, number> = {};
    for (const n of list) if (n.folder_id) folders[n.folder_id] = (folders[n.folder_id] ?? 0) + 1;
    return {
      all: list.length,
      favorites: list.filter((n) => n.pinned).length,
      recent: list.filter((n) => Date.parse(n.updated_at) >= since).length,
      archive: this.archived()?.length ?? null,
      folders,
    };
  });
  protected readonly usedTags = computed(() => {
    const used = new Set(this.notes().flatMap((n) => n.tag_ids ?? []));
    return this.tags().filter((t) => used.has(t.id) || t.id === this.tagFilter());
  });
  protected readonly viewLabel = computed(() => {
    const v = this.view();
    if (v.startsWith('folder:')) return this.folderName().get(Number(v.slice(7))) ?? 'Ordner';
    return VIEWS.find((x) => x.key === v)?.label ?? 'Notizen';
  });
  protected readonly visible = computed(() => {
    const v = this.view();
    const q = this.query().trim().toLocaleLowerCase('de');
    const tag = this.tagFilter();
    const index = this.searchText();
    const since = Date.now() - RECENT_DAYS * 86_400_000;
    let list = v === 'archive' ? (this.archived() ?? []) : this.notes();
    if (v === 'favorites') list = list.filter((n) => n.pinned);
    else if (v === 'recent') list = list.filter((n) => Date.parse(n.updated_at) >= since);
    else if (v.startsWith('folder:')) list = list.filter((n) => n.folder_id === Number(v.slice(7)));
    if (tag) list = list.filter((n) => n.tag_ids?.includes(tag));
    if (q) list = list.filter((n) => index.get(n.id)?.includes(q));
    const sort = v === 'recent' ? 'edited' : this.sort();
    return [...list].sort((a, b) =>
      sort === 'title'
        ? noteTitle(a).localeCompare(noteTitle(b), 'de', { sensitivity: 'base' })
        : sort === 'created'
          ? b.created_at.localeCompare(a.created_at)
          : b.updated_at.localeCompare(a.updated_at),
    );
  });
  protected readonly noteTags = computed(() => (this.current()?.tag_ids ?? []).map((id) => ({ id, name: this.tagName().get(id) ?? '…' })));
  protected readonly noteMenu = computed<RowMenuItem[]>(() => {
    const items: RowMenuItem[] = [];
    if (this.current()) {
      items.push({ key: 'md', label: 'Als Markdown exportieren', icon: 'download' }, { key: 'txt', label: 'Als Text exportieren', icon: 'download' });
      items.push(this.isArchived() ? { key: 'restore', label: 'Wiederherstellen', icon: 'archive' } : { key: 'archive', label: 'Archivieren', icon: 'archive' });
    }
    items.push({ key: 'delete', label: this.current() ? 'Notiz löschen' : 'Verwerfen', icon: 'trash', danger: true });
    return items;
  });

  constructor() {
    this.api.noteFolders().pipe(takeUntilDestroyed()).subscribe({ next: (f) => this.folders.set(f), error: () => undefined });
    this.api.tags().pipe(takeUntilDestroyed()).subscribe({ next: (t) => this.tags.set(t), error: () => undefined });
    if (this.view() === 'archive') this.loadArchive();
    if (this.view().startsWith('folder:')) this.view.set('all'); // Ordner könnte inzwischen fehlen

    effect(() => {
      const r = this.request();
      if (!r) return;
      untracked(() => {
        if (r.kind === 'new') this.startNew(r.title ?? '', r.project_id ?? null, escapeMarkdown(r.body ?? ''));
        else if (r.id) {
          const note = this.notes().find((n) => n.id === r.id);
          if (note) this.open(note);
          else this.api.note(r.id).subscribe({ next: (n) => this.open(n), error: () => this.feedback.emit('Diese Notiz gibt es nicht mehr.') });
        }
      });
    });

    // Neue Anhänge gleich hochladen (Autosave-Prinzip), sobald die Notiz eine Id hat
    effect(() => {
      const box = this.attachments();
      const id = this.selectedId();
      if (!box || !id || !box.dirty()) return;
      untracked(() =>
        box
          .commit((file) => this.api.uploadNoteFile(id, file), (fileId) => this.api.removeFile(fileId))
          .pipe(switchMap(() => this.api.note(id)))
          .subscribe({
            next: (n) => {
              this.current.update((c) => (c && c.id === n.id ? { ...c, attachments: n.attachments, version: n.version } : c));
              this.saver().adopt({ ...n, title: this.draftTitle(), body: this.draftBody() });
              this.changed.emit({ note: n });
            },
            error: (e: { error?: { file?: string[] } }) => this.feedback.emit(e?.error?.file?.[0] ?? 'Der Anhang konnte nicht gespeichert werden.'),
          }),
      );
    });

    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(CHANNEL);
      this.channel.onmessage = (e: MessageEvent<{ id: number; version?: number; removed?: boolean }>) => this.fromOtherTab(e.data);
    }
    this.destroyRef.onDestroy(() => {
      for (const s of this.savers) s.flush();
      this.channel?.close();
    });
  }

  // ------------------------------------------------------------------ Navigation

  protected setView(v: NoteView): void {
    this.view.set(v);
    if (!v.startsWith('folder:')) store(VIEW_KEY, v);
    if (v === 'archive' && this.archived() === null) this.loadArchive();
  }
  protected setSort(value: string): void {
    this.sort.set(value as NoteSort);
    store(SORT_KEY, value);
  }
  protected toggleTag(id: number): void {
    this.tagFilter.update((t) => (t === id ? null : id));
  }
  private loadArchive(): void {
    this.api.archivedNotes().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (l) => this.archived.set(l), error: () => this.archived.set([]) });
  }
  protected viewCount(v: NoteView): number | null {
    const c = this.counts();
    return v === 'all' ? c.all : v === 'favorites' ? c.favorites : v === 'recent' ? c.recent : v === 'archive' ? c.archive : null;
  }
  protected isView(v: NoteView): boolean {
    return this.view() === v;
  }
  protected folderView(id: number): NoteView {
    return `folder:${id}`;
  }

  protected submitQuick(event: Event): void {
    event.preventDefault();
    const text = this.quickDraft().trim();
    if (!text || this.busy()) return;
    this.quickNote.emit(text.slice(0, QUICK_NOTE_MAX));
    this.quickDraft.set('');
  }

  // ---- Ordner ----
  protected saveFolder(event: Event, id?: number): void {
    event.preventDefault();
    const input = (event.target as HTMLFormElement).querySelector('input');
    const name = (input?.value ?? '').trim();
    if (!name) {
      this.newFolder.set(null);
      this.renaming.set(null);
      return;
    }
    this.api.saveNoteFolder({ name }, id).subscribe({
      next: (f) => {
        this.folders.update((list) => (id ? list.map((x) => (x.id === id ? f : x)) : [...list, f]));
        this.newFolder.set(null);
        this.renaming.set(null);
        this.folderError.set('');
      },
      error: (e: { error?: { name?: string[] } }) => this.folderError.set(e?.error?.name?.[0] ?? 'Der Ordner konnte nicht gespeichert werden.'),
    });
  }
  protected folderChoice(folder: NoteFolder, key: string): void {
    if (key === 'rename') {
      this.renaming.set(folder.id);
      this.folderError.set('');
      setTimeout(() => (document.getElementById(`folder-${folder.id}`) as HTMLInputElement | null)?.select());
    } else if (key === 'delete') this.deletingFolder.set(folder);
  }
  protected doDeleteFolder(): void {
    const folder = this.deletingFolder();
    if (!folder) return;
    this.api.deleteNoteFolder(folder.id).subscribe({
      next: () => {
        this.folders.update((list) => list.filter((f) => f.id !== folder.id));
        if (this.view() === `folder:${folder.id}`) this.setView('all');
        this.current.update((c) => (c?.folder_id === folder.id ? { ...c, folder_id: null } : c));
        this.deletingFolder.set(null);
        this.changed.emit({ reload: true });
        this.feedback.emit(`Ordner „${folder.name}“ gelöscht – die Notizen sind noch da.`);
      },
      error: () => this.feedback.emit('Der Ordner konnte nicht gelöscht werden.'),
    });
  }
  protected focusNew(): void {
    setTimeout(() => document.getElementById('folder-new')?.focus());
  }

  // ------------------------------------------------------------------ Öffnen, neu, schließen

  /** Vor dem Wechsel: offene Fehler/Konflikte nicht stillschweigend verlieren. */
  private leave(next: () => void): void {
    const s = this.saver();
    if ((s.state() === 'error' || s.state() === 'conflict') && s.pending) {
      this.discarding.set(next);
      return;
    }
    s.flush(); // läuft im Hintergrund zu Ende
    next();
  }
  protected confirmDiscard(): void {
    const next = this.discarding();
    this.discarding.set(null);
    this.saver().cancel();
    next?.();
  }

  protected select(note: PersonalNote): void {
    if (note.id === this.selectedId()) return;
    this.leave(() => this.open(note));
  }
  private open(note: PersonalNote): void {
    this.prune();
    const saver = this.makeSaver();
    saver.reset(note, { title: note.title, body: this.markdownOf(note) });
    this.saver.set(saver);
    this.selectedId.set(note.id);
    this.isNew.set(false);
    this.current.set(note);
    this.draftTitle.set(note.title);
    this.draftBody.set(this.markdownOf(note));
    this.editorContent.set({ key: note.id, revision: ++this.revision, body: note.body, format: note.body_format ?? 'markdown' });
    this.tagInput.set('');
    if (note.archived_at && this.view() !== 'archive') this.setView('archive');
  }
  protected newNote(): void {
    this.leave(() => this.startNew(''));
  }
  private startNew(title: string, projectId: number | null = null, body = ''): void {
    this.prune();
    const saver = this.makeSaver();
    saver.reset(null, { title: '', body: '' });
    this.saver.set(saver);
    this.selectedId.set(null);
    this.isNew.set(true);
    const v = this.view();
    const folder = v.startsWith('folder:') ? Number(v.slice(7)) : null;
    const tag = this.tagFilter();
    this.current.set(null);
    this.draftTitle.set(title);
    this.draftBody.set(body);
    this.editorContent.set({ key: `new-${++this.revision}`, revision: this.revision, body, format: 'markdown' });
    if (v === 'archive') this.setView('all');
    // neue Notiz übernimmt Ordner und Schlagwort der aktuellen Ansicht
    if (folder || tag || v === 'favorites') saver.setMeta({ ...(folder ? { folder_id: folder } : {}), ...(tag ? { tag_ids: [tag] } : {}), ...(v === 'favorites' ? { pinned: true } : {}) });
    if (projectId) saver.setMeta({ project_id: projectId });
    if (title || body) saver.edit({ title, body });
    setTimeout(() => (title || body ? this.editorRef()?.focus() : document.getElementById('note-title-input')?.focus()));
  }
  protected close(): void {
    this.leave(() => {
      this.selectedId.set(null);
      this.isNew.set(false);
      this.current.set(null);
    });
  }

  // ------------------------------------------------------------------ Schreiben

  protected onTitle(value: string): void {
    this.draftTitle.set(value);
    this.saver().edit({ title: value, body: this.draftBody() });
  }
  protected titleKey(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.editorRef()?.focus();
    }
  }
  protected onBody(markdown: string): void {
    this.draftBody.set(markdown);
    if (markdown.length > NOTE_MAX_LENGTH) return; // Hinweis statt Fehler vom Server
    this.saver().edit({ title: this.draftTitle(), body: markdown });
  }

  protected toggleFavorite(note?: PersonalNote): void {
    const target = note ?? this.current();
    if (!target) {
      const pinned = !(this.pendingPinned ?? false);
      this.pendingPinned = pinned;
      this.saver().setMeta({ pinned });
      return;
    }
    const pinned = !target.pinned;
    if (target.id === this.selectedId()) {
      this.current.update((c) => (c ? { ...c, pinned } : c));
      this.saver().setMeta({ pinned });
      return;
    }
    // Stern in der Liste (nicht geöffnete Notiz): eigene Anfrage mit Version
    this.api.saveNote({ pinned, version: target.version }, target.id).subscribe({
      next: (n) => this.serverSaved(n),
      error: () => this.feedback.emit('Favorit konnte nicht geändert werden. Bitte lade die Seite neu.'),
    });
  }
  /** Stern einer neuen, noch leeren Notiz. */
  protected pendingPinned: boolean | null = null;
  protected favoriteOn(): boolean {
    return this.current()?.pinned ?? this.pendingPinned ?? false;
  }

  protected setFolder(value: string): void {
    const folder_id = value ? Number(value) : null;
    this.current.update((c) => (c ? { ...c, folder_id } : c));
    this.saver().setMeta({ folder_id });
  }
  protected currentFolder(): number | null {
    return this.current()?.folder_id ?? null;
  }

  protected addTag(event: Event): void {
    event.preventDefault();
    const name = this.tagInput().trim().replace(/^#/, '');
    if (!name) return;
    const existing = this.tags().find((t) => t.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'));
    const tag$: Observable<PlannerTag> = existing ? of(existing) : this.api.createTag(name).pipe(tap((t) => this.tags.update((l) => [...l, t])));
    tag$.subscribe({
      next: (t) => {
        const ids = [...new Set([...(this.current()?.tag_ids ?? []), t.id])];
        this.current.update((c) => (c ? { ...c, tag_ids: ids } : c));
        this.saver().setMeta({ tag_ids: ids });
        this.tagInput.set('');
      },
      error: () => this.feedback.emit('Das Schlagwort konnte nicht angelegt werden.'),
    });
  }
  protected removeTag(id: number): void {
    const ids = (this.current()?.tag_ids ?? []).filter((t) => t !== id);
    this.current.update((c) => (c ? { ...c, tag_ids: ids } : c));
    this.saver().setMeta({ tag_ids: ids });
  }

  protected retry(): void {
    this.saver().retry();
  }

  // ---- Konflikt ----
  protected keepMine(): void {
    this.saver().resolve('mine');
  }
  protected takeTheirs(): void {
    const server = this.saver().conflict();
    if (!server) return;
    this.saver().resolve('theirs');
    this.applyServer(server);
  }
  protected saveCopy(): void {
    const server = this.saver().conflict();
    if (!server) return;
    const title = `${this.draftTitle().trim() || noteTitle({ title: '', body: this.draftBody(), body_format: 'markdown' })} (Kopie)`.slice(0, 120);
    this.api.saveNote({ title, body: this.draftBody(), body_format: 'markdown', folder_id: this.current()?.folder_id ?? null }).subscribe({
      next: (copy) => {
        this.changed.emit({ note: copy });
        this.broadcast({ id: copy.id, version: copy.version });
        this.saver().resolve('theirs');
        this.applyServer(server);
        this.feedback.emit({ message: 'Deine Fassung liegt jetzt als Kopie vor.', actionLabel: 'Kopie öffnen', action: () => this.select(copy) });
      },
      error: () => this.feedback.emit('Die Kopie konnte nicht gespeichert werden. Dein Text ist noch im Editor.'),
    });
  }
  private applyServer(note: PersonalNote): void {
    this.current.set(note);
    this.draftTitle.set(note.title);
    this.draftBody.set(this.markdownOf(note));
    this.editorContent.set({ key: note.id, revision: ++this.revision, body: note.body, format: note.body_format ?? 'markdown' });
    this.changed.emit({ note });
  }

  // ---- Menü: Export, Archiv, Löschen ----
  protected noteChoice(key: string): void {
    const note = this.current();
    if (key === 'delete') {
      if (!note) return this.discardNew();
      this.deleting.set(true);
    } else if (!note) return;
    else if (key === 'md' || key === 'txt') this.download(note, key);
    else if (key === 'archive') this.archive(note);
    else if (key === 'restore') this.restore(note);
  }
  private discardNew(): void {
    this.saver().cancel();
    this.isNew.set(false);
    this.pendingPinned = null;
  }
  private download(note: PersonalNote, format: 'md' | 'txt'): void {
    this.saver().flush();
    this.api.exportNote(note.id, format).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${fileName(noteTitle(note))}.${format}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: () => this.feedback.emit('Der Export hat nicht geklappt. Bitte versuch es noch einmal.'),
    });
  }
  protected archive(note: PersonalNote): void {
    const s = this.saver();
    if (s.pending) {
      s.flush();
      this.feedback.emit('Einen Moment – die letzte Änderung wird noch gespeichert.');
      return;
    }
    this.api.archiveNote(note.id).subscribe({
      next: (n) => {
        this.changed.emit({ removed: n.id });
        this.archived.update((l) => (l ? [n, ...l.filter((x) => x.id !== n.id)] : l));
        this.broadcast({ id: n.id, version: n.version });
        this.selectedId.set(null);
        this.current.set(null);
        this.feedback.emit({ message: 'Notiz archiviert.', actionLabel: 'Rückgängig', action: () => this.restore(n, false) });
      },
      error: () => this.feedback.emit('Die Notiz konnte nicht archiviert werden.'),
    });
  }
  protected restore(note: PersonalNote, openAfter = true): void {
    this.api.restoreNote(note.id).subscribe({
      next: (n) => {
        this.archived.update((l) => (l ? l.filter((x) => x.id !== n.id) : l));
        this.changed.emit({ note: n });
        this.broadcast({ id: n.id, version: n.version });
        if (openAfter) {
          this.setView('all');
          this.open(n);
          this.feedback.emit('Notiz wiederhergestellt.');
        }
      },
      error: () => this.feedback.emit('Die Notiz konnte nicht wiederhergestellt werden.'),
    });
  }
  protected doDelete(): void {
    const note = this.current();
    if (!note) return;
    this.saver().cancel();
    this.api.removeNote(note.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.archived.update((l) => (l ? l.filter((x) => x.id !== note.id) : l));
        this.changed.emit({ removed: note.id });
        this.broadcast({ id: note.id, removed: true });
        this.selectedId.set(null);
        this.current.set(null);
        this.feedback.emit('Notiz gelöscht.');
      },
      error: () => {
        this.deleting.set(false);
        this.feedback.emit('Die Notiz konnte nicht gelöscht werden.');
      },
    });
  }

  // ------------------------------------------------------------------ Speichern, andere Tabs

  private makeSaver(): NoteAutosave {
    const saver = new NoteAutosave(
      (data, id) => this.api.saveNote(data, id).pipe(tap((n) => this.serverSaved(n, saver))),
      (id) => this.api.note(id),
    );
    this.savers.add(saver);
    return saver;
  }
  /** Fertige Hintergrund-Speicherungen vergessen. */
  private prune(): void {
    for (const s of this.savers) if (!s.pending && s !== this.saver()) this.savers.delete(s);
    this.pendingPinned = null;
  }
  private serverSaved(note: PersonalNote, saver?: NoteAutosave): void {
    this.changed.emit({ note });
    this.broadcast({ id: note.id, version: note.version });
    if (saver && saver === this.saver() && this.isNew() && this.selectedId() === null) {
      // erste Speicherung einer neuen Notiz: ab jetzt ist sie eine normale, geöffnete Notiz
      this.isNew.set(false);
      this.selectedId.set(note.id);
      this.pendingPinned = null;
    }
    if (note.id === this.selectedId()) {
      // Felder vom Server; Titel/Inhalt bleiben die des Editors (dort wird evtl. schon weitergeschrieben)
      this.current.update((c) => ({ ...(c ?? note), ...note, title: this.draftTitle(), body: this.draftBody(), body_format: 'markdown' }));
    }
  }
  private broadcast(message: { id: number; version?: number; removed?: boolean }): void {
    this.channel?.postMessage(message);
  }
  private fromOtherTab(message: { id: number; version?: number; removed?: boolean }): void {
    if (!message || typeof message.id !== 'number') return;
    if (message.removed) {
      this.changed.emit({ removed: message.id });
      if (message.id === this.selectedId()) {
        this.saver().cancel();
        this.selectedId.set(null);
        this.current.set(null);
        this.feedback.emit('Diese Notiz wurde in einem anderen Fenster gelöscht.');
      }
      return;
    }
    this.api.note(message.id).subscribe({
      next: (note) => {
        if (note.archived_at) this.changed.emit({ removed: note.id });
        else this.changed.emit({ note });
        if (note.id !== this.selectedId()) return;
        const s = this.saver();
        if ((s.currentVersion ?? 0) >= (note.version ?? 0)) return;
        if (!s.pending && s.state() !== 'conflict') {
          // hier nichts offen: neueren Stand übernehmen
          s.adopt(note);
          this.applyServer(note);
        }
        // sonst meldet die nächste Speicherung den Konflikt (409) – nichts wird still überschrieben
      },
      error: () => undefined,
    });
  }

  @HostListener('window:beforeunload', ['$event'])
  protected beforeUnload(event: BeforeUnloadEvent): void {
    const open = [...this.savers].filter((s) => s.pending);
    if (!open.length) return;
    open.forEach((s) => s.flush());
    event.preventDefault();
    event.returnValue = '';
  }
  @HostListener('document:visibilitychange')
  protected hidden(): void {
    if (document.visibilityState === 'hidden') for (const s of this.savers) s.flush();
  }

  // ------------------------------------------------------------------ Darstellung

  /** Inhalt im Speicherformat; ältere Klartext-Notizen so, wie der Editor sie beim ersten Speichern schreibt. */
  private markdownOf(note: PersonalNote): string {
    return noteMarkdown(note.body, note.body_format);
  }
  protected preview(note: PersonalNote): string {
    const lines = noteLines(note, 2);
    return (note.title.trim() ? lines[0] : lines[1]) ?? '';
  }
  protected folderOf(note: PersonalNote): string {
    return note.folder_id ? (this.folderName().get(note.folder_id) ?? '') : '';
  }
}

function readStored(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}
function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* privat/voll: dann eben ohne Merken */
  }
}
function time(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function fileName(title: string): string {
  return (title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 80) || 'Notiz').replace(/\s+/g, ' ');
}
