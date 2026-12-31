import { DashboardPantryItem } from '../data/dashboard.models';
import { attentionRows, dashboardRooms, pantryLine, progressPercent } from './dashboard-logic';

const item = (over: Partial<DashboardPantryItem>): DashboardPantryItem => ({
  id: 1, name: 'Milch', states: [], total_text: '1 l', next_expiry: null, locations: [], on_list: false, ...over,
});

describe('dashboard-logic (Home Phase 09)', () => {
  it('progress: rounded share of done; null when nothing was due or done today', () => {
    expect(progressPercent({ done: 2, total: 5 })).toBe(40);
    expect(progressPercent({ done: 3, total: 3 })).toBe(100);
    expect(progressPercent({ done: 0, total: 0 })).toBeNull();
    expect(progressPercent(undefined)).toBeNull();
    expect(progressPercent({ done: 4, total: 3 })).toBe(100); // nie über 100 %
  });

  it('rooms: overdue before today before soon, words not only colour, legacy “Alle Räume” left out', () => {
    const rooms = dashboardRooms([
      { room: '', room_id: 2, room_name: 'Küche', room_icon: null, open: 2, overdue: 0, due_today: 1, next_in_days: null },
      { room: '', room_id: 1, room_name: 'Bad', room_icon: null, open: 1, overdue: 1, due_today: 0, next_in_days: null },
      { room: '', room_id: 3, room_name: 'Flur', room_icon: null, open: 1, overdue: 0, due_today: 0, next_in_days: 1 },
      { room: 'alle', room_id: null, room_name: null, room_icon: null, open: 4, overdue: 4, due_today: 0, next_in_days: null },
    ]);
    expect(rooms.map((r) => [r.label, r.level, r.text])).toEqual([
      ['Bad', 3, '1 überfällig'],
      ['Küche', 2, '1 heute'],
      ['Flur', 1, 'morgen'],
    ]);
  });

  it('pantry line: expiry first, then empty, then low with amount and location', () => {
    expect(pantryLine(item({ states: ['verbrauch_ueberschritten'], next_expiry: { date: '2026-12-12', kind: 'verbrauch' }, locations: ['Kühlschrank'] }), '2026-12-13'))
      .toBe('Verbrauchsdatum 12.12.2026 überschritten (gestern) · Kühlschrank');
    expect(pantryLine(item({ states: ['leer'] }), '2026-12-13')).toBe('Aufgebraucht');
    expect(pantryLine(item({ states: ['niedrig'], total_text: '2 Stk.', locations: ['Vorratsschrank'] }), '2026-12-13')).toBe('Wenig da – noch 2 Stk. · Vorratsschrank');
  });
});

describe('attentionRows („Im Blick“, V3)', () => {
  const pantry = (id: number, name: string, state: string, date: string | null, on_list = false) =>
    ({ id, name, states: [state], total_text: '1', next_expiry: date ? { date, kind: state === 'verbrauch_ueberschritten' ? 'verbrauch' : 'mhd' } : null, locations: [], on_list }) as never;
  const inventory = (days: number) => ({
    maintenance: [{ id: 1, entry_id: 9, entry_name: 'Heizung', title: 'Wartung', next_due: '2026-12-20', state: 'bald', days }], coverages: [],
  }) as never;
  const titles = (source: Partial<Parameters<typeof attentionRows>[0]>) =>
    attentionRows({ pantry: [], inventory: null, contracts: null, trips: [], ...source }, '2026-12-17').map((r) => r.title);

  it('keeps every area visible when many supplies expire', () => {
    const many = ['A', 'B', 'C', 'D'].map((n, i) => pantry(i, n, 'bald', '2026-12-18'));
    expect(titles({ pantry: many, inventory: inventory(3), contracts: { running: 3, expiring: 1 } })).toEqual(['A', '1 Vertrag bald kündbar', 'Wartung', 'B', 'C', 'D']);
  });
  it('puts everything overdue first, even from the same area', () => {
    const late = [pantry(1, 'Fisch', 'verbrauch_ueberschritten', '2026-12-16'), pantry(2, 'Hack', 'verbrauch_ueberschritten', '2026-12-15')];
    expect(titles({ pantry: late, inventory: inventory(-1), contracts: { running: 1, expiring: 1 } })).toEqual(['Fisch', 'Hack', 'Wartung', '1 Vertrag bald kündbar']);
  });
  it('leaves out low stock that is already on a list and says dates in words', () => {
    expect(titles({ pantry: [pantry(1, 'Nudeln', 'niedrig', null, true)] })).toEqual([]);
    const [row] = attentionRows({ pantry: [pantry(1, 'Hack', 'verbrauch_ueberschritten', '2026-12-16')], inventory: null, contracts: null, trips: [] }, '2026-12-17');
    expect([row.text, row.late]).toEqual(['Verbrauchsdatum war gestern', true]);
  });
});
