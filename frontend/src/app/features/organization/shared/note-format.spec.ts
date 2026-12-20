import { PmNode, docToMarkdown, docToText, isSafeUrl, markdownToDoc, normalizeUrl, noteMarkdown, textToDoc } from './note-format';

const roundtrip = (md: string) => docToMarkdown(markdownToDoc(md));
const allText = (n: PmNode): string => (n.text ?? '') + (n.content ?? []).map(allText).join('');
const linksOf = (n: PmNode): string[] => [
  ...(n.marks ?? []).filter((m) => m.type === 'link').map((m) => m.attrs!.href),
  ...(n.content ?? []).flatMap(linksOf),
];

describe('note-format: Lumiknot-Markdown', () => {
  it('liest Überschriften, Absätze, Marken, Listen, Checklisten und Links', () => {
    const doc = markdownToDoc('# Reise\n\nErst **packen**, dann _los_.\nZweite Zeile\n\n- Pass\n  - Kopie\n- [Karte](https://maps.example.org)\n\n1. eins\n2. zwei\n\n- [x] gebucht\n- [ ] bezahlt');
    expect(doc.content!.map((n) => n.type)).toEqual(['heading', 'paragraph', 'bulletList', 'orderedList', 'taskList']);
    expect(doc.content![0].attrs).toEqual({ level: 1 });
    const para = doc.content![1].content!;
    expect(para.find((n) => n.text === 'packen')!.marks).toEqual([{ type: 'bold' }]);
    expect(para.find((n) => n.text === 'los')!.marks).toEqual([{ type: 'italic' }]);
    expect(para.some((n) => n.type === 'hardBreak')).toBe(true);
    expect(doc.content![2].content![0].content![1].type).toBe('bulletList');
    expect(doc.content![4].content!.map((i) => i.attrs!['checked'])).toEqual([true, false]);
    expect(linksOf(doc)).toEqual(['https://maps.example.org']);
  });

  it('schreibt verlustfrei zurück (Rundreise)', () => {
    const md = [
      '## Plan',
      'Erst **packen**, dann _los_ – mit **_beidem_**.\nZweite Zeile',
      '- Pass\n  - Kopie\n  - Foto\n- [Karte](https://maps.example.org)',
      '3. drei\n4. vier',
      '- [x] gebucht\n- [ ] bezahlt',
      'Sterne \\* und \\_ und \\[Klammern\\] bleiben Text',
    ].join('\n\n');
    expect(roundtrip(md)).toBe(md);
    expect(roundtrip(roundtrip(md))).toBe(md);
  });

  it('maskiert Zeilenanfänge, die sonst Markdown wären', () => {
    const doc: PmNode = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '# keine Überschrift' }, { type: 'hardBreak' }, { type: 'text', text: '- kein Punkt' }, { type: 'hardBreak' }, { type: 'text', text: '1. keine Zahl' }] }] };
    const md = docToMarkdown(doc);
    expect(md).toBe('\\# keine Überschrift\n\\- kein Punkt\n1\\. keine Zahl');
    expect(markdownToDoc(md)).toEqual(doc);
  });

  it('macht aus HTML und unsicheren Links nur Text (XSS)', () => {
    const doc = markdownToDoc('<img src=x onerror=alert(1)> [klick](javascript:alert(1)) [mail](mailto:a@b.de) [d](data:text/html,x)');
    expect(linksOf(doc)).toEqual(['mailto:a@b.de']);
    expect(allText(doc)).toContain('<img src=x onerror=alert(1)>');
    expect(allText(doc)).toContain('klick');
    // Schreiben lässt unsichere Links ebenfalls fallen
    const unsafe: PmNode = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }] };
    expect(docToMarkdown(unsafe)).toBe('x');
  });

  it('prüft Link-Ziele nach Allowlist', () => {
    expect(isSafeUrl('https://lumiknot.de')).toBe(true);
    expect(isSafeUrl('tel:+49301234')).toBe(true);
    for (const bad of ['javascript:alert(1)', 'JAVASCRIPT:x', ' java\tscript:x', 'data:text/html,x', '//evil.example', 'https://', 'vbscript:x']) {
      expect(isSafeUrl(bad)).toBe(false);
    }
    expect(normalizeUrl('lumiknot.de/hilfe')).toBe('https://lumiknot.de/hilfe');
    expect(normalizeUrl('ich@example.org')).toBe('mailto:ich@example.org');
    expect(normalizeUrl('javascript:alert(1)')).toBeNull();
  });

  it('übernimmt ältere Klartext-Notizen ohne Markdown zu deuten', () => {
    const doc = textToDoc('Einkauf **sofort**\n• Milch\n- Brot\n\n# kein Titel');
    expect(doc.content!.map((n) => n.type)).toEqual(['paragraph', 'bulletList', 'paragraph']);
    expect(allText(doc.content![0])).toBe('Einkauf **sofort**');
    expect(noteMarkdown('# kein Titel', 'text')).toBe('\\# kein Titel');
  });

  it('erzeugt lesbaren Klartext', () => {
    expect(docToText(markdownToDoc('# Titel\n\n- [x] fertig\n1. eins\n\n[Hilfe](https://a.de)'))).toBe('Titel\n[x] fertig\n1. eins\nHilfe (https://a.de)');
  });
});

describe('note-format: Unterstriche', () => {
  it('liest „_“ im Wort und Mehrfach-„_“ als Text, „_kursiv_“ als Marke', () => {
    const md = 'snake_case_name und window.__xss=1 und _kursiv_ und a_b';
    const doc = markdownToDoc(md);
    const texts = doc.content![0].content!;
    expect(texts.map((t) => t.text).join('')).toBe('snake_case_name und window.__xss=1 und kursiv und a_b');
    expect(texts.find((t) => t.text === 'kursiv')!.marks).toEqual([{ type: 'italic' }]);
  });
});
