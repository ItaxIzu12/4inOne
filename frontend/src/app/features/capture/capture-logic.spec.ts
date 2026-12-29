import { CaptureDraft, CaptureKind, interpret } from './capture-logic';

const NOW = { day: '2026-10-14', time: '09:00' }; // Mittwoch
const read = (text: string, kind?: CaptureKind) => interpret(text, NOW, kind);
type Expected = Partial<CaptureDraft>;

describe('Schnellerfassung', () => {
  const sentences: [string, Expected][] = [
    // Die drei Beispiele aus dem Plan
    ['Bäcker 4,50', { kind: 'expense', title: 'Bäcker', amount: '4.50', date: '2026-10-14' }],
    ['Zahnarzt morgen 10 Uhr', { kind: 'event', title: 'Zahnarzt', date: '2026-10-15', time: '10:00' }],
    ['Milch', { kind: 'shopping', items: [{ name: 'Milch', quantity: '' }] }],
    // Geld
    ['Kino 12 €', { kind: 'expense', title: 'Kino', amount: '12.00' }],
    ['12€ Kino', { kind: 'expense', title: 'Kino', amount: '12.00' }],
    ['4,50', { kind: 'expense', title: '', amount: '4.50' }],
    ['Sofa 1.299,90 Euro gestern', { kind: 'expense', title: 'Sofa', amount: '1299.90', date: '2026-10-13' }],
    ['Bäcker 4,50 Montag', { kind: 'expense', title: 'Bäcker', date: '2026-10-12' }],
    ['Tanken 60,10 am 2.10.', { kind: 'expense', title: 'Tanken', date: '2026-10-02' }],
    ['Milch 1,19', { kind: 'expense', title: 'Milch', amount: '1.19' }],
    ['Gehalt 2.400 €', { kind: 'income', title: 'Gehalt', amount: '2400.00' }],
    ['+20 € Oma', { kind: 'income', title: 'Oma', amount: '20.00' }],
    // Noch nicht ausgegeben oder nicht eindeutig: keine Buchung, der Betrag bleibt lesbar
    ['Miete 800 € überweisen', { kind: 'task', title: 'Miete 800 € überweisen', amount: null }],
    ['Strom 80 € morgen', { kind: 'task', title: 'Strom 80 €', date: '2026-10-15' }],
    ['Konzert 45 € Freitag 20 Uhr', { kind: 'event', title: 'Konzert 45 €', date: '2026-10-16', time: '20:00' }],
    ['Bäcker 4,50 3,20', { kind: 'task', title: 'Bäcker 4,50 3,20', amount: null }],
    // Termine
    ['Meeting 14-16 Uhr', { kind: 'event', title: 'Meeting', date: '2026-10-14', time: '14:00', endTime: '16:00' }],
    ['Yoga 8 Uhr', { kind: 'event', title: 'Yoga', date: '2026-10-15', time: '08:00' }],
    ['Essen mit Lena heute Abend 8 Uhr', { kind: 'event', title: 'Essen mit Lena', date: '2026-10-14', time: '20:00' }],
    ['Kino Freitagabend', { kind: 'event', title: 'Kino, abends', date: '2026-10-16', time: null }],
    ['Geburtstag Lena 12.3.', { kind: 'event', title: 'Geburtstag Lena', date: '2027-03-12', time: null }],
    ['Friseur Freitag, 16.10. um 9:30', { kind: 'event', title: 'Friseur', date: '2026-10-16', time: '09:30' }],
    ['Hochzeit 3. Mai 2027', { kind: 'event', title: 'Hochzeit', date: '2027-05-03' }],
    ['Elternabend nächsten Mittwoch 19.30 Uhr', { kind: 'event', title: 'Elternabend', date: '2026-10-21', time: '19:30' }],
    // Aufgaben
    ['Steuer bis 31.10.', { kind: 'task', title: 'Steuer', date: '2026-10-31' }],
    ['Zahnarzt anrufen', { kind: 'task', title: 'Zahnarzt anrufen', date: null }],
    ['Oma anrufen morgen 18 Uhr', { kind: 'task', title: 'Oma anrufen', date: '2026-10-15', time: '18:00' }],
    ['Paket in 3 Tagen abholen', { kind: 'task', title: 'Paket abholen', date: '2026-10-17' }],
    ['Keller entrümpeln', { kind: 'task', title: 'Keller entrümpeln' }],
    ['Geschenk kaufen', { kind: 'task', title: 'Geschenk kaufen' }],
    ['Reisepass', { kind: 'task', title: 'Reisepass' }],
    ['Feier', { kind: 'task', title: 'Feier' }],
    ['Müll jeden Montag', { kind: 'task', title: 'Müll jeden Montag', date: null }],
    ['Urlaub 3.8. bis 9.8.', { kind: 'task', title: 'Urlaub 3.8. bis 9.8.', date: null }],
    ['Unsinn 45.13.', { kind: 'task', title: 'Unsinn 45.13.', date: null }],
    // Einkauf
    ['2 l Hafermilch', { kind: 'shopping', items: [{ name: 'Hafermilch', quantity: '2 l' }] }],
    ['Milch 1,50 l', { kind: 'shopping', items: [{ name: 'Milch', quantity: '1,50 l' }] }],
    ['3 Äpfel, Brot und Butter', { kind: 'shopping', items: [{ name: 'Äpfel', quantity: '3' }, { name: 'Brot', quantity: '' }, { name: 'Butter', quantity: '' }] }],
    ['brötchen holen', { kind: 'shopping', items: [{ name: 'brötchen', quantity: '' }] }],
    // Selbst benannt
    ['Notiz: WLAN Gast 12,50', { kind: 'note', title: 'WLAN Gast 12,50' }],
    ['Aufgabe: Milch', { kind: 'task', title: 'Milch' }],
    ['Einkauf: Blumen', { kind: 'shopping', items: [{ name: 'Blumen', quantity: '' }] }],
  ];
  for (const [text, expected] of sentences) it(`„${text}“ → ${expected.kind}`, () => expect(read(text)).toMatchObject(expected));

  it('liest denselben Satz neu, wenn die Art von Hand gewählt ist', () => {
    expect(read('Bäcker 4', 'expense')).toMatchObject({ title: 'Bäcker', amount: '4.00' });
    expect(read('Bäcker 4,50', 'task')).toMatchObject({ title: 'Bäcker 4,50', amount: null });
    expect(read('Milch', 'event')).toMatchObject({ title: 'Milch', date: null });
    expect(read('Milch', 'expense')).toMatchObject({ title: 'Milch', amount: null });
    expect(read('Zahnarzt morgen 10 Uhr', 'note').title).toBe('Zahnarzt morgen 10 Uhr');
  });

  it('erfindet keinen Titel, wenn nur Tag und Uhrzeit dastehen', () => {
    expect(read('morgen 10 Uhr')).toMatchObject({ kind: 'event', title: '', date: '2026-10-15' });
  });

  it('kommt mit jeder Eingabe zurecht', () => {
    for (const text of ['', '   ', ':', ',,,', '€', '99 Uhr', '29.2.', '-', 'und', '1'.repeat(200)]) expect(() => read(text)).not.toThrow();
  });
});
