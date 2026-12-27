import { DashboardPantryItem } from '../data/dashboard.models';
import { dashboardRooms, pantryLine, progressPercent } from './dashboard-logic';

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
