import { Subject, of, throwError } from 'rxjs';
import { NoteInput, PersonalNote } from '../data/organization-api.service';
import { NoteAutosave } from './note-autosave';

const note = (version: number, extra: Partial<PersonalNote> = {}): PersonalNote => ({
  id: 7, title: 'T', body: 'B', pinned: false, version, created_at: '', updated_at: '', ...extra,
});

describe('NoteAutosave', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('speichert verzögert und meldet „gespeichert“ erst nach Bestätigung', () => {
    const reply = new Subject<PersonalNote>();
    const save = vi.fn((_: NoteInput, __?: number) => reply.asObservable());
    const a = new NoteAutosave(save, () => of(note(1)), { delay: 500 });
    a.reset(note(1), { title: 'T', body: 'B' });
    a.edit({ title: 'T', body: 'B1' });
    a.edit({ title: 'T', body: 'B12' });
    expect(a.state()).toBe('dirty');
    vi.advanceTimersByTime(499);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toMatchObject({ body: 'B12', version: 1, body_format: 'markdown' });
    expect(a.state()).toBe('saving');
    reply.next(note(2, { body: 'B12' }));
    expect(a.state()).toBe('saved');
    expect(a.currentVersion).toBe(2);
  });

  it('schickt nie zwei Anfragen gleichzeitig; Neueres folgt mit der neuen Version', () => {
    const replies: Subject<PersonalNote>[] = [];
    const save = vi.fn((_: NoteInput, __?: number) => {
      replies.push(new Subject<PersonalNote>());
      return replies[replies.length - 1].asObservable();
    });
    const a = new NoteAutosave(save, () => of(note(1)), { delay: 100 });
    a.reset(note(1), { title: 'T', body: 'B' });
    a.edit({ title: 'T', body: 'eins' });
    vi.advanceTimersByTime(100);
    a.edit({ title: 'T', body: 'eins zwei' });
    vi.advanceTimersByTime(1000);
    expect(save).toHaveBeenCalledTimes(1); // erste läuft noch
    replies[0].next(note(2, { body: 'eins' }));
    expect(a.state()).toBe('dirty'); // nicht „gespeichert“: der neuere Stand fehlt noch
    vi.advanceTimersByTime(100);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0]).toMatchObject({ body: 'eins zwei', version: 2 });
    replies[1].next(note(3, { body: 'eins zwei' }));
    expect(a.state()).toBe('saved');
  });

  it('versucht es ohne Verbindung erneut und verliert dabei nichts', () => {
    let fail = true;
    const save = vi.fn((d: NoteInput) => (fail ? throwError(() => ({ status: 0 })) : of(note(2, { body: d.body }))));
    const a = new NoteAutosave(save, () => of(note(1)), { delay: 100, retries: [1000, 3000] });
    a.reset(note(1), { title: 'T', body: 'B' });
    a.edit({ title: 'T', body: 'offline geschrieben' });
    vi.advanceTimersByTime(100);
    expect(a.state()).toBe('offline');
    vi.advanceTimersByTime(1000);
    expect(save).toHaveBeenCalledTimes(2);
    fail = false;
    vi.advanceTimersByTime(3000);
    expect(save).toHaveBeenCalledTimes(3);
    expect(save.mock.calls[2][0].body).toBe('offline geschrieben');
    expect(a.state()).toBe('saved');
  });

  it('wiederholt Prüffehler nicht und zeigt die Meldung', () => {
    const save = vi.fn(() => throwError(() => ({ status: 400, error: { body: ['Links sind nur mit http, https, mailto oder tel erlaubt.'] } })));
    const a = new NoteAutosave(save, () => of(note(1)), { delay: 100 });
    a.reset(note(1), { title: 'T', body: 'B' });
    a.edit({ title: 'T', body: '[x](javascript:1)' });
    vi.advanceTimersByTime(10_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(a.state()).toBe('error');
    expect(a.error()).toContain('Links');
    expect(a.pending).toBe(true);
  });

  it('erkennt Konflikte (409), lädt die Fassung des Servers und speichert erst nach einer Wahl', () => {
    const server = note(5, { body: 'von woanders' });
    const save = vi.fn((d: NoteInput) => (d.version === 1 ? throwError(() => ({ status: 409 })) : of(note(6, { body: d.body }))));
    const a = new NoteAutosave(save, () => of(server), { delay: 100 });
    a.reset(note(1), { title: 'T', body: 'B' });
    a.edit({ title: 'T', body: 'meins' });
    vi.advanceTimersByTime(100);
    expect(a.state()).toBe('conflict');
    expect(a.conflict()).toEqual(server);
    a.edit({ title: 'T', body: 'meins mehr' });
    vi.advanceTimersByTime(5000);
    expect(save).toHaveBeenCalledTimes(1); // kein Überschreiben ohne Entscheidung
    a.resolve('mine');
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0]).toMatchObject({ body: 'meins mehr', version: 5 });
    expect(a.state()).toBe('saved');
  });

  it('„Fassung übernehmen“ verwirft den eigenen Stand ohne zu speichern', () => {
    const a = new NoteAutosave(() => throwError(() => ({ status: 409 })), () => of(note(5, { body: 'neu' })), { delay: 10 });
    a.reset(note(1), { title: 'T', body: 'B' });
    a.edit({ title: 'T', body: 'alt' });
    vi.advanceTimersByTime(10);
    expect(a.resolve('theirs')).toEqual({ title: 'T', body: 'neu' });
    expect(a.pending).toBe(false);
    expect(a.currentVersion).toBe(5);
  });

  it('legt eine leere neue Notiz nicht an und die erste Speicherung erzeugt sie (POST, dann PATCH)', () => {
    const save = vi.fn((d: NoteInput, id?: number) => of(note(id ? 2 : 1, { body: d.body })));
    const a = new NoteAutosave(save, () => of(note(1)), { delay: 10 });
    a.reset(null, { title: '', body: '' });
    a.edit({ title: '', body: '   ' });
    vi.advanceTimersByTime(10);
    expect(save).not.toHaveBeenCalled();
    a.edit({ title: '', body: 'Idee' });
    vi.advanceTimersByTime(10);
    expect(save.mock.calls[0][1]).toBeUndefined();
    expect(save.mock.calls[0][0].version).toBeUndefined();
    a.edit({ title: '', body: 'Idee 2' });
    vi.advanceTimersByTime(10);
    expect(save.mock.calls[1][1]).toBe(7);
    expect(save.mock.calls[1][0].version).toBe(1);
  });
});

describe('NoteAutosave: weitere Felder', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('speichert Favorit sofort, nur das Feld, und reiht es hinter eine laufende Anfrage', () => {
    const replies: Subject<PersonalNote>[] = [];
    const save = vi.fn((_: NoteInput, __?: number) => {
      replies.push(new Subject<PersonalNote>());
      return replies[replies.length - 1].asObservable();
    });
    const a = new NoteAutosave(save, () => of(note(1)), { delay: 100 });
    a.reset(note(1), { title: 'T', body: 'B' });
    a.setMeta({ pinned: true });
    expect(save.mock.calls[0][0]).toEqual({ pinned: true, version: 1 });
    a.edit({ title: 'T', body: 'B2' });
    a.setMeta({ folder_id: 3 });
    expect(save).toHaveBeenCalledTimes(1);
    replies[0].next(note(2, { pinned: true }));
    expect(save.mock.calls[1][0]).toEqual({ folder_id: 3, title: 'T', body: 'B2', body_format: 'markdown', version: 2 });
    replies[1].next(note(3));
    expect(a.state()).toBe('saved');
    expect(a.pending).toBe(false);
  });
});
