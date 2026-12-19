import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { Editor, JSONContent } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { AppIcon, IconName } from '../../../shared/ui/icons/app-icon';
import { NoteFormat } from '../data/organization-api.service';
import { PmNode, docToMarkdown, isSafeUrl, markdownToDoc, normalizeUrl, textToDoc } from '../shared/note-format';

/** Was der Editor zeigen soll. `revision` erhöhen, um denselben Stand neu zu laden (anderer Tab, Konflikt). */
export interface NoteEditorContent {
  key: string | number;
  revision: number;
  body: string;
  format: NoteFormat;
}

type Block = 'p' | 'h1' | 'h2' | 'h3';
const BLOCKS: { key: Block; label: string }[] = [
  { key: 'p', label: 'Text' },
  { key: 'h1', label: 'Überschrift 1' },
  { key: 'h2', label: 'Überschrift 2' },
  { key: 'h3', label: 'Überschrift 3' },
];

/**
 * Schreibfläche der Notizen (Planner Phase 07, docs/planner/07-notes.md § 1) – TipTap/ProseMirror mit genau den
 * Formaten, die das Speicherformat kennt: Überschriften 1–3, Absätze, fett, kursiv, Aufzählung, nummerierte Liste,
 * Checkliste, Links (nur http, https, mailto, tel), Rückgängig/Wiederholen. Alles andere ist abgeschaltet; was beim
 * Einfügen nicht ins Schema passt, wird zu Text. Inhalt geht als JSON hinein und als Lumiknot-Markdown hinaus –
 * nie als HTML.
 *
 * Kurzbefehle wie gewohnt (⌘/Strg+B, I, Z, ⇧Z, ⌘/Strg+K für Link); Markdown-Kürzel beim Tippen („# “, „- “, „1. “,
 * „[ ] “). Am Handy steht die Leiste über der Tastatur (visualViewport).
 */
@Component({
  selector: 'app-note-editor',
  standalone: true,
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './note-editor.html',
  styleUrl: './note-editor.scss',
  host: { '[class.is-readonly]': 'readonly()', '[style.--kb-offset.px]': 'keyboard()' },
})
export class NoteEditor {
  readonly content = input.required<NoteEditorContent>();
  readonly readonly = input(false);
  readonly label = input('Notizinhalt');
  readonly changed = output<string>();

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('surface');
  private readonly destroyRef = inject(DestroyRef);
  private editor: Editor | null = null;
  private loaded: { key: string | number; revision: number } | null = null;
  private lastEmitted = '';

  protected readonly blocks = BLOCKS;
  protected readonly block = signal<Block>('p');
  protected readonly active = signal<Record<string, boolean>>({});
  protected readonly canUndo = signal(false);
  protected readonly canRedo = signal(false);
  protected readonly linkOpen = signal(false);
  protected readonly linkValue = signal('');
  protected readonly linkError = signal('');
  protected readonly blockMenu = signal(false);
  /** Höhe der Bildschirmtastatur (Handy), damit die Leiste darüber bleibt. */
  protected readonly keyboard = signal(0);

  protected readonly marks: { key: 'bold' | 'italic'; label: string; icon: IconName; shortcut: string }[] = [
    { key: 'bold', label: 'Fett', icon: 'bold', shortcut: 'Mod-B' },
    { key: 'italic', label: 'Kursiv', icon: 'italic', shortcut: 'Mod-I' },
  ];
  protected readonly lists: { key: 'bulletList' | 'orderedList' | 'taskList'; label: string; icon: IconName }[] = [
    { key: 'bulletList', label: 'Aufzählung', icon: 'list' },
    { key: 'orderedList', label: 'Nummerierte Liste', icon: 'list-ordered' },
    { key: 'taskList', label: 'Checkliste', icon: 'list-checks' },
  ];

  constructor() {
    afterNextRender(() => {
      this.editor = new Editor({
        element: this.host().nativeElement,
        editable: !this.readonly(),
        content: this.toDoc(this.content()) as JSONContent,
        extensions: [
          StarterKit.configure({
            heading: { levels: [1, 2, 3] },
            blockquote: false,
            code: false,
            codeBlock: false,
            horizontalRule: false,
            strike: false,
            underline: false,
            link: {
              openOnClick: false,
              autolink: true,
              linkOnPaste: true,
              defaultProtocol: 'https',
              protocols: ['mailto', 'tel'],
              isAllowedUri: (url) => isSafeUrl(url),
              shouldAutoLink: (url) => isSafeUrl(url) || isSafeUrl(`https://${url}`),
              HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
            },
          }),
          TaskList,
          TaskItem.configure({ nested: true, a11y: { checkboxLabel: (node, checked) => `${node.textContent || 'Punkt'} – ${checked ? 'erledigt' : 'offen'}` } }),
          Placeholder.configure({ placeholder: 'Schreib los …' }),
        ],
        editorProps: {
          attributes: {
            role: 'textbox',
            'aria-multiline': 'true',
            'aria-label': this.label(),
            class: 'ne-prose',
            spellcheck: 'true',
          },
          handleKeyDown: (_view, event) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
              event.preventDefault();
              this.openLink();
              return true;
            }
            return false;
          },
        },
        onUpdate: () => this.emit(),
        onSelectionUpdate: () => this.sync(),
        onTransaction: () => this.sync(),
      });
      const c = this.content();
      this.loaded = { key: c.key, revision: c.revision };
      this.lastEmitted = this.currentMarkdown();
      this.sync();
      this.watchKeyboard();
    });

    // Andere Notiz oder neuer Stand von außen: Inhalt ersetzen, ohne eine Änderung zu melden
    effect(() => {
      const c = this.content();
      untracked(() => {
        if (!this.editor || (this.loaded?.key === c.key && this.loaded.revision === c.revision)) return;
        this.loaded = { key: c.key, revision: c.revision };
        // ohne Fokus: wohin der Cursor gehört (Titel oder Text), entscheidet der Notizbereich
        this.editor.commands.setContent(this.toDoc(c) as JSONContent, { emitUpdate: false });
        // frischer Verlauf: „Rückgängig“ darf nie den Text der vorher geöffneten Notiz zurückholen
        const { doc, plugins } = this.editor.state;
        this.editor.view.updateState(EditorState.create({ doc, plugins }));
        this.lastEmitted = this.currentMarkdown();
        this.linkOpen.set(false);
        this.sync();
      });
    });
    effect(() => {
      const ro = this.readonly();
      untracked(() => this.editor?.setEditable(!ro, false));
    });
    this.destroyRef.onDestroy(() => this.editor?.destroy());
  }

  /** Fokus in die Schreibfläche (z. B. nach „Neue Notiz“ und Enter im Titel). */
  focus(): void {
    if (!this.editor) return;
    this.editor.view.dom.focus(); // sofort – TipTaps focus() kommt verzögert, schnelles Tippen landete sonst im Titel
    this.editor.commands.focus('end');
  }

  private toDoc(c: NoteEditorContent): PmNode {
    return c.format === 'text' ? textToDoc(c.body) : markdownToDoc(c.body);
  }
  private currentMarkdown(): string {
    return this.editor ? docToMarkdown(this.editor.getJSON() as PmNode) : '';
  }
  private emit(): void {
    const md = this.currentMarkdown();
    if (md === this.lastEmitted) return;
    this.lastEmitted = md;
    this.changed.emit(md);
  }
  private sync(): void {
    const e = this.editor;
    if (!e) return;
    this.active.set({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      link: e.isActive('link'),
      bulletList: e.isActive('bulletList'),
      orderedList: e.isActive('orderedList'),
      taskList: e.isActive('taskList'),
    });
    this.block.set(e.isActive('heading', { level: 1 }) ? 'h1' : e.isActive('heading', { level: 2 }) ? 'h2' : e.isActive('heading', { level: 3 }) ? 'h3' : 'p');
    this.canUndo.set(e.can().undo());
    this.canRedo.set(e.can().redo());
  }

  protected blockLabel(): string {
    return BLOCKS.find((b) => b.key === this.block())!.label;
  }
  protected setBlock(key: Block): void {
    const chain = this.editor?.chain().focus();
    if (!chain) return;
    if (key === 'p') chain.setParagraph().run();
    else chain.setHeading({ level: Number(key[1]) as 1 | 2 | 3 }).run();
    this.blockMenu.set(false);
  }
  protected blockKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') this.blockMenu.set(false);
  }
  protected toggleMark(mark: 'bold' | 'italic'): void {
    const chain = this.editor?.chain().focus();
    if (mark === 'bold') chain?.toggleBold().run();
    else chain?.toggleItalic().run();
  }
  protected toggleList(list: 'bulletList' | 'orderedList' | 'taskList'): void {
    const chain = this.editor?.chain().focus();
    if (list === 'bulletList') chain?.toggleBulletList().run();
    else if (list === 'orderedList') chain?.toggleOrderedList().run();
    else chain?.toggleTaskList().run();
  }
  protected undo(): void {
    this.editor?.chain().focus().undo().run();
  }
  protected redo(): void {
    this.editor?.chain().focus().redo().run();
  }

  protected openLink(): void {
    if (!this.editor || this.readonly()) return;
    this.linkValue.set((this.editor.getAttributes('link')['href'] as string | undefined) ?? '');
    this.linkError.set('');
    this.linkOpen.set(true);
    setTimeout(() => (this.host().nativeElement.parentElement?.querySelector('#note-link') as HTMLInputElement | null)?.focus());
  }
  protected applyLink(event: Event): void {
    event.preventDefault();
    const e = this.editor;
    if (!e) return;
    const raw = this.linkValue().trim();
    if (!raw) return this.removeLink();
    const href = normalizeUrl(raw);
    if (!href) {
      this.linkError.set('Bitte eine Web-Adresse, E-Mail oder Telefonnummer (http, https, mailto, tel).');
      return;
    }
    const chain = e.chain().focus().extendMarkRange('link');
    if (e.state.selection.empty && !e.isActive('link')) chain.insertContent({ type: 'text', text: raw, marks: [{ type: 'link', attrs: { href } }] }).run();
    else chain.setLink({ href }).run();
    this.linkOpen.set(false);
  }
  protected removeLink(): void {
    this.editor?.chain().focus().extendMarkRange('link').unsetLink().run();
    this.linkOpen.set(false);
  }
  protected closeLink(): void {
    this.linkOpen.set(false);
    this.editor?.commands.focus();
  }

  private watchKeyboard(): void {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const update = () => this.keyboard.set(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    this.destroyRef.onDestroy(() => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    });
  }
}
