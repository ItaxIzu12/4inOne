import { daysBeforeLabel, dueFromDaysBefore, itemsOf, progressOf, rowsOf } from './checklist-template-logic';

describe('Checklisten: Fortschritt', () => {
  it('zählt erledigte Einträge und rundet', () => {
    expect(progressOf([{ d: true }, { d: false }, { d: false }], (i) => i.d)).toEqual({ done: 1, total: 3, percent: 33, complete: false });
    expect(progressOf([{ d: true }, { d: true }], (i) => i.d)).toEqual({ done: 2, total: 2, percent: 100, complete: true });
  });
  it('leere Liste ist 0 % und nicht fertig', () => {
    expect(progressOf([], () => true)).toEqual({ done: 0, total: 0, percent: 0, complete: false });
  });
});

describe('Checklisten: Vorlagen', () => {
  it('rechnet „Tage vorher“ in ein Datum der Reise um', () => {
    expect(dueFromDaysBefore('2027-03-10', 30)).toBe('2027-02-08');
    expect(dueFromDaysBefore('2027-03-10', 0)).toBe('2027-03-10');
    expect(dueFromDaysBefore('2027-03-10', undefined)).toBeNull();
    expect(dueFromDaysBefore(null, 3)).toBeNull();
  });

  it('beschriftet Termine verständlich', () => {
    expect(daysBeforeLabel(undefined)).toBe('ohne Termin');
    expect(daysBeforeLabel(0)).toBe('am Reisetag');
    expect(daysBeforeLabel(1)).toBe('1 Tag vorher');
    expect(daysBeforeLabel(14)).toBe('2 Wochen vorher');
    expect(daysBeforeLabel(90)).toBe('90 Tage vorher');
  });

  it('Packliste: leere und doppelte Zeilen fallen weg, Menge 1 wird weggelassen', () => {
    const rows = [
      { title: ' Ladekabel ', category: 'TECHNIK' as const, quantity: '', daysBefore: '' },
      { title: 'ladekabel', category: 'TECHNIK' as const, quantity: '2', daysBefore: '' },
      { title: '', category: 'SONSTIGES' as const, quantity: '', daysBefore: '' },
      { title: 'Socken', category: 'KLEIDUNG' as const, quantity: '5', daysBefore: '9' },
    ];
    expect(itemsOf('PACKING', rows)).toEqual({ items: [{ title: 'Ladekabel', category: 'TECHNIK' }, { title: 'Socken', category: 'KLEIDUNG', quantity: 5 }], error: '' });
  });

  it('prüft Menge und Tage wie das Backend', () => {
    const row = { title: 'X', category: 'SONSTIGES' as const, quantity: '100', daysBefore: '400' };
    expect(itemsOf('PACKING', [row]).error).toContain('1 bis 99');
    expect(itemsOf('TASKS', [row]).error).toContain('0 bis 365');
    expect(itemsOf('TASKS', [{ ...row, daysBefore: '' }]).items).toEqual([{ title: 'X' }]);
    expect(itemsOf('TASKS', []).error).toContain('mindestens einen');
  });

  it('Vorlage ↔ Editorzeilen bleiben verlustfrei', () => {
    const tpl = { items: [{ title: 'Visum', days_before: 30 }, { title: 'Packen', days_before: 0 }, { title: 'Karten' }] };
    expect(itemsOf('TASKS', rowsOf(tpl)).items).toEqual(tpl.items);
  });
});
