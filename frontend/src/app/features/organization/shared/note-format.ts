/**
 * Speicherformat der Notizen (Planner Phase 07, docs/planner/07-notes.md § 2): „Lumiknot-Markdown“.
 *
 * Erlaubt: Überschriften `#`–`###`, Absätze (einzelner Zeilenumbruch = Zeilenumbruch im Absatz), `**fett**`,
 * `_kursiv_` (auch `*kursiv*` beim Lesen), `- ` Aufzählung, `1. ` nummerierte Liste, `- [ ]`/`- [x]` Checkliste,
 * Einrückung um zwei Leerzeichen je Ebene, `[Text](URL)` mit http, https, mailto oder tel und Backslash-Escapes.
 *
 * Gelesen wird direkt in das JSON-Dokument des Editors (ProseMirror) – **nie über HTML/innerHTML**. Darum kann
 * eingeschleuster HTML-Text nichts ausführen: `<script>` bleibt sichtbarer Text. Unsichere Links werden zu Text.
 * Ohne Angular, damit die Logik einzeln getestet werden kann.
 */

export interface PmMark {
  type: 'bold' | 'italic' | 'link';
  attrs?: { href: string };
}
export interface PmNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PmNode[];
  text?: string;
  marks?: PmMark[];
}

export const NOTE_MAX_LENGTH = 50_000;
const SCHEMES = ['http://', 'https://', 'mailto:', 'tel:'];

/** Erlaubte Link-Ziele (Allowlist; entspricht `note_format.safe_url` im Backend). */
export function isSafeUrl(url: string): boolean {
  const value = url.trim();
  const lower = value.toLowerCase();
  if (value.length > 2000 || /[\s\u0000-\u001f]/.test(value)) return false;
  if (!SCHEMES.some((s) => lower.startsWith(s))) return false;
  if (lower.startsWith('http')) return value.length > lower.indexOf('//') + 2;
  return value.length > lower.indexOf(':') + 1;
}

/** Eingegebenes Link-Ziel ergänzen: „lumiknot.de“ → „https://lumiknot.de“, Mail-Adresse → „mailto:…“. */
export function normalizeUrl(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  if (isSafeUrl(value)) return value;
  if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(value)) return `mailto:${value}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null; // anderes Schema (javascript:, data: …) – nie
  const candidate = `https://${value.replace(/^\/+/, '')}`;
  return /^https:\/\/[^\s/]+\.[^\s/]+/.test(candidate) && isSafeUrl(candidate) ? candidate : null;
}

// ------------------------------------------------------------------------------------------------ Lesen (Markdown → Dokument)

const HEADING = /^(#{1,3}) (.*)$/;
const ITEM = /^( *)([-*]|\d+\.) (?:\[( |x|X)\] )?(.*)$/;
const ITEM_KIND = /^( *)([-*]|\d+\.) (\[( |x|X)\] )?/;

type ListKind = 'bulletList' | 'orderedList' | 'taskList';
function itemKind(line: string): ListKind | null {
  const m = ITEM_KIND.exec(line);
  if (!m) return null;
  if (/\d/.test(m[2][0])) return 'orderedList';
  return m[3] ? 'taskList' : 'bulletList';
}
const indentOf = (line: string) => /^ */.exec(line)![0].length;

export function markdownToDoc(markdown: string): PmNode {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const content: PmNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      content.push(node('heading', inline(heading[2]), { level: heading[1].length }));
      i++;
      continue;
    }
    if (ITEM.test(line)) {
      const [list, next] = parseList(lines, i, indentOf(line));
      content.push(list);
      i = next;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !HEADING.test(lines[i]) && !ITEM.test(lines[i])) para.push(lines[i++]);
    content.push(node('paragraph', joinLines(para)));
  }
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

function parseList(lines: string[], start: number, indent: number): [PmNode, number] {
  const kind = itemKind(lines[start])!;
  const items: PmNode[] = [];
  let i = start;
  const first = ITEM.exec(lines[start])!;
  const startNumber = kind === 'orderedList' ? Number.parseInt(first[2], 10) || 1 : 1;
  while (i < lines.length) {
    const m = ITEM.exec(lines[i]);
    if (!m || m[1].length !== indent || itemKind(lines[i]) !== kind) break;
    const textLines = [m[4]];
    const nested: PmNode[] = [];
    i++;
    while (i < lines.length && lines[i].trim() && indentOf(lines[i]) > indent) {
      if (ITEM.test(lines[i])) {
        const [list, next] = parseList(lines, i, indentOf(lines[i]));
        nested.push(list);
        i = next;
      } else if (!nested.length) {
        textLines.push(lines[i].trim() === lines[i] ? lines[i] : lines[i].slice(indent + 2));
        i++;
      } else break;
    }
    const paragraph = node('paragraph', joinLines(textLines));
    items.push(
      kind === 'taskList'
        ? node('taskItem', [paragraph, ...nested], { checked: m[3]?.toLowerCase() === 'x' })
        : node('listItem', [paragraph, ...nested]),
    );
  }
  return [node(kind, items, kind === 'orderedList' ? { start: startNumber } : undefined), i];
}

function node(type: string, content: PmNode[], attrs?: Record<string, unknown>): PmNode {
  const n: PmNode = { type };
  if (attrs) n.attrs = attrs;
  if (content.length) n.content = content;
  return n;
}
function joinLines(lines: string[]): PmNode[] {
  const out: PmNode[] = [];
  lines.forEach((line, index) => {
    if (index) out.push({ type: 'hardBreak' });
    out.push(...inline(line));
  });
  return out;
}

type Token =
  | { kind: 'text'; text: string }
  | { kind: 'delim'; mark: 'bold' | 'italic'; raw: string; open: boolean; close: boolean; pair?: boolean }
  | { kind: 'link'; href: string | null; inner: Token[] };
const WORD = /[\p{L}\p{N}]/u;
const ESCAPABLE = '\\*_[]#()-+.!`>';

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const push = (t: string) => {
    const last = tokens[tokens.length - 1];
    if (last?.kind === 'text') last.text += t;
    else tokens.push({ kind: 'text', text: t });
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '\\' && i + 1 < text.length && ESCAPABLE.includes(text[i + 1])) {
      push(text[i + 1]);
      i += 2;
    } else if (c === '*' && text[i + 1] === '*') {
      tokens.push({ kind: 'delim', mark: 'bold', raw: '**', open: true, close: true });
      i += 2;
    } else if (c === '*') {
      tokens.push({ kind: 'delim', mark: 'italic', raw: c, open: true, close: true });
      i++;
    } else if (c === '_') {
      // wie im Backend (note_format.markdown_to_text): „_“ im Wort und mehrere „_“ hintereinander bleiben Text
      let end = i;
      while (text[end] === '_') end++;
      const before = text[i - 1] ?? ' ';
      const after = text[end] ?? ' ';
      if (end - i > 1) push(text.slice(i, end));
      else {
        const open = !WORD.test(before) && !/\s/.test(after);
        const close = !WORD.test(after) && !/\s/.test(before);
        if (open || close) tokens.push({ kind: 'delim', mark: 'italic', raw: '_', open, close });
        else push('_');
      }
      i = end;
    } else if (c === '[') {
      const end = linkEnd(text, i);
      if (end) {
        const href = text.slice(end.urlStart, end.urlEnd);
        tokens.push({ kind: 'link', href: isSafeUrl(href) ? href : null, inner: tokenize(text.slice(i + 1, end.textEnd)) });
        i = end.urlEnd + 1;
      } else {
        push('[');
        i++;
      }
    } else {
      push(c);
      i++;
    }
  }
  return tokens;
}

/** `[Text](Ziel)` ab Position `open` – Ende von Text und Ziel oder null. */
function linkEnd(text: string, open: number): { textEnd: number; urlStart: number; urlEnd: number } | null {
  let depth = 0;
  for (let i = open + 1; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (c === '[') depth++;
    else if (c === ']') {
      if (depth) {
        depth--;
        continue;
      }
      if (text[i + 1] !== '(') return null;
      const close = text.indexOf(')', i + 2);
      if (close < 0) return null;
      const url = text.slice(i + 2, close);
      return /\s/.test(url) || !url ? null : { textEnd: i, urlStart: i + 2, urlEnd: close };
    }
  }
  return null;
}

/** Fett/Kursiv nur, wo es ein Gegenstück gibt (öffnendes, dann schließendes Zeichen); Einzelgänger bleiben Text. */
function pairDelims(tokens: Token[]): void {
  for (const raw of ['**', '_', '*']) {
    let pending: Extract<Token, { kind: 'delim' }> | null = null;
    for (const t of tokens) {
      if (t.kind !== 'delim' || t.raw !== raw) continue;
      t.pair = false;
      if (pending && t.close) {
        pending.pair = t.pair = true;
        pending = null;
      } else if (t.open) pending = t;
    }
  }
}

function inline(text: string, marks: PmMark[] = []): PmNode[] {
  const tokens = tokenize(text);
  return build(tokens, marks);
}
function build(tokens: Token[], base: PmMark[]): PmNode[] {
  pairDelims(tokens);
  const out: PmNode[] = [];
  const active = new Set<'bold' | 'italic'>();
  const emit = (t: string, link?: PmMark) => {
    if (!t) return;
    const marks: PmMark[] = [...base.filter((m) => m.type === 'link' || !active.has(m.type)), ...[...active].sort().map((type) => ({ type }))];
    if (link) marks.push(link);
    const clean = marks.filter((m, i) => marks.findIndex((x) => x.type === m.type) === i);
    const prev = out[out.length - 1];
    if (prev && prev.type === 'text' && sameMarks(prev.marks ?? [], clean)) prev.text += t;
    else out.push(clean.length ? { type: 'text', text: t, marks: clean } : { type: 'text', text: t });
  };
  for (const t of tokens) {
    if (t.kind === 'text') emit(t.text);
    else if (t.kind === 'delim') {
      if (!t.pair) emit(t.raw);
      else active.has(t.mark) ? active.delete(t.mark) : active.add(t.mark);
    } else {
      const inner = build(t.inner, [...base, ...[...active].map((type) => ({ type }) as PmMark)]);
      for (const n of inner) {
        const marks = [...(n.marks ?? [])];
        if (t.href) marks.push({ type: 'link', attrs: { href: t.href } });
        const prev = out[out.length - 1];
        if (prev && prev.type === 'text' && sameMarks(prev.marks ?? [], marks)) prev.text = (prev.text ?? '') + (n.text ?? '');
        else out.push(marks.length ? { ...n, marks } : { type: 'text', text: n.text });
      }
    }
  }
  return out;
}
function sameMarks(a: PmMark[], b: PmMark[]): boolean {
  const key = (m: PmMark[]) => m.map((x) => `${x.type}:${x.attrs?.href ?? ''}`).sort().join('|');
  return key(a) === key(b);
}

/** Ältere Notizen (Format „text“): nichts wird als Markdown gelesen; Zeilen mit „•“ oder „-“ werden Aufzählung. */
export function textToDoc(text: string): PmNode {
  const content: PmNode[] = [];
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim());
    let para: string[] = [];
    let items: string[] = [];
    const flush = () => {
      if (para.length) content.push(node('paragraph', para.flatMap((l, i) => (i ? [{ type: 'hardBreak' }, ...plain(l)] : plain(l)))));
      if (items.length) content.push(node('bulletList', items.map((l) => node('listItem', [node('paragraph', plain(l))]))));
      para = [];
      items = [];
    };
    for (const line of lines) {
      const bullet = /^\s*[•\-–]\s+(.*)$/.exec(line);
      if (bullet) {
        if (para.length) flush();
        items.push(bullet[1]);
      } else {
        if (items.length) flush();
        para.push(line);
      }
    }
    flush();
  }
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}
const plain = (t: string): PmNode[] => (t ? [{ type: 'text', text: t }] : []);

// ------------------------------------------------------------------------------------------------ Schreiben (Dokument → Markdown)

export function docToMarkdown(doc: PmNode): string {
  return (doc.content ?? [])
    .map((block) => blockToMarkdown(block, ''))
    .filter((b) => b.trim())
    .join('\n\n')
    .trim();
}

function blockToMarkdown(block: PmNode, indent: string): string {
  switch (block.type) {
    case 'heading': {
      const level = Math.min(3, Math.max(1, Number(block.attrs?.['level']) || 1));
      const text = inlineToMarkdown((block.content ?? []).map((n) => (n.type === 'hardBreak' ? { type: 'text', text: ' ' } : n)));
      return text.trim() ? `${'#'.repeat(level)} ${text}` : '';
    }
    case 'paragraph':
      return paragraphLines(block, indent).join('\n');
    case 'bulletList':
    case 'orderedList':
    case 'taskList': {
      const start = Number(block.attrs?.['start']) || 1;
      return (block.content ?? [])
        .map((item, index) => {
          const marker =
            block.type === 'orderedList' ? `${start + index}. ` : block.type === 'taskList' ? `- [${item.attrs?.['checked'] ? 'x' : ' '}] ` : '- ';
          return itemToMarkdown(item, indent, marker);
        })
        .join('\n');
    }
    default:
      // Unbekanntes (z. B. eingefügter Inhalt, den der Editor nicht kennt) als Text
      return escapeLineStarts(inlineToMarkdown(collectText(block)), indent);
  }
}

function itemToMarkdown(item: PmNode, indent: string, marker: string): string {
  const parts: string[] = [];
  const children = item.content ?? [];
  const inner = `${indent}  `;
  let first = true;
  for (const child of children) {
    if (child.type === 'paragraph' || child.type === 'heading') {
      const lines = child.type === 'heading' ? [blockToMarkdown({ ...child, type: 'paragraph' }, '')] : paragraphLines(child, '');
      for (const line of lines.flatMap((l) => l.split('\n'))) {
        if (first) {
          // Marker immer mit Leerzeichen, auch bei leerem Punkt – sonst läse der Parser ihn nicht als Listenpunkt
          parts.push(`${indent}${marker}${line}`);
          first = false;
        } else parts.push(inner + escapeLineStart(line));
      }
    } else parts.push(blockToMarkdown(child, inner));
  }
  if (first) parts.unshift(`${indent}${marker}`);
  return parts.join('\n');
}

function paragraphLines(block: PmNode, indent: string): string[] {
  const segments: PmNode[][] = [[]];
  for (const n of block.content ?? []) {
    if (n.type === 'hardBreak') segments.push([]);
    else segments[segments.length - 1].push(n);
  }
  return segments.map((s) => indent + escapeLineStart(inlineToMarkdown(s)));
}

const escapeText = (t: string) => t.replace(/([\\*_[\]])/g, '\\$1');
function escapeLineStart(line: string): string {
  return line.replace(/^(\s*)(#{1,6} |[-*+] |\d+\. )/, (_, lead: string, marker: string) =>
    lead + (/\d/.test(marker[0]) ? `${marker.slice(0, -2)}\\. ` : `\\${marker}`),
  );
}
function escapeLineStarts(text: string, indent: string): string {
  return text
    .split('\n')
    .map((l) => indent + escapeLineStart(l))
    .join('\n');
}

function inlineToMarkdown(nodes: PmNode[]): string {
  let out = '';
  let i = 0;
  while (i < nodes.length) {
    const href = linkOf(nodes[i]);
    let j = i;
    while (j < nodes.length && linkOf(nodes[j]) === href) j++;
    const run = marked(nodes.slice(i, j));
    out += href && isSafeUrl(href) ? `[${run}](${href})` : run;
    i = j;
  }
  return out;
}
const linkOf = (n: PmNode) => n.marks?.find((m) => m.type === 'link')?.attrs?.href ?? null;

/** Fett (`**`) und kursiv (`_`) mit einem Stapel – Marken öffnen und schließen in sauberer Reihenfolge. */
function marked(nodes: PmNode[]): string {
  let out = '';
  const stack: ('bold' | 'italic')[] = [];
  const sign = { bold: '**', italic: '_' };
  for (const n of nodes) {
    const text = n.text ?? '';
    if (!text) continue;
    const want = new Set((n.marks ?? []).map((m) => m.type).filter((t): t is 'bold' | 'italic' => t === 'bold' || t === 'italic'));
    const firstBad = stack.findIndex((m) => !want.has(m));
    if (firstBad >= 0) while (stack.length > firstBad) out += sign[stack.pop()!];
    for (const m of ['bold', 'italic'] as const) if (want.has(m) && !stack.includes(m)) (stack.push(m), (out += sign[m]));
    out += escapeText(text);
  }
  while (stack.length) out += sign[stack.pop()!];
  return out;
}

function collectText(n: PmNode): PmNode[] {
  if (n.type === 'text') return [n];
  return (n.content ?? []).flatMap((c, i) => (i && c.type !== 'text' ? [{ type: 'text', text: ' ' }, ...collectText(c)] : collectText(c)));
}

// ------------------------------------------------------------------------------------------------ Klartext (Vorschau, Suche, Export)

/** Lesbarer Klartext: Listen mit „•“/„1.“/„[ ]“, Links als „Text (URL)“. */
export function docToText(doc: PmNode): string {
  const lines: string[] = [];
  const walk = (n: PmNode, indent: string, marker = '') => {
    switch (n.type) {
      case 'paragraph':
      case 'heading':
        lines.push(indent + marker + textOf(n));
        return;
      case 'bulletList':
      case 'orderedList':
      case 'taskList':
        (n.content ?? []).forEach((item, index) => {
          const m = n.type === 'orderedList' ? `${(Number(n.attrs?.['start']) || 1) + index}. ` : n.type === 'taskList' ? `[${item.attrs?.['checked'] ? 'x' : ' '}] ` : '• ';
          (item.content ?? []).forEach((child, k) => walk(child, k ? `${indent}  ` : indent, k ? '' : m));
        });
        return;
      default:
        (n.content ?? []).forEach((c) => walk(c, indent));
    }
  };
  (doc.content ?? []).forEach((b) => walk(b, ''));
  return lines.join('\n').trim();
}
function textOf(n: PmNode): string {
  return (n.content ?? [])
    .map((c) => {
      if (c.type === 'hardBreak') return '\n';
      const href = linkOf(c);
      return href && href !== c.text ? `${c.text} (${href})` : (c.text ?? '');
    })
    .join('');
}

/** Klartext einer gespeicherten Notiz (beide Formate) – für Liste, Suche und Export. */
export function noteText(body: string, format: 'text' | 'markdown' | undefined): string {
  return format === 'text' ? body : docToText(markdownToDoc(body));
}

/** Markdown einer gespeicherten Notiz (ältere Klartext-Notizen maskiert) – für den Export. */
export function noteMarkdown(body: string, format: 'text' | 'markdown' | undefined): string {
  return format === 'text' ? docToMarkdown(textToDoc(body)) : body;
}

/** Eingetippter Klartext (Schnellnotiz) als Lumiknot-Markdown: Sternchen & Co. bleiben Text, „- “-Zeilen Aufzählung. */
export function escapeMarkdown(text: string): string {
  return noteMarkdown(text, 'text');
}
