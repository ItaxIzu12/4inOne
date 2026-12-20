import { doneToday } from '../shared/home-logic';
import { earlierToday } from './demo-household-data-provider';

// Demo: „heute erledigt“ bleibt auch kurz nach Mitternacht auf heute (20.12.2026; vorher fiel „vor 3 Stunden“ um
// 0:30 Uhr auf gestern, und die Übersicht zeigte „0 von 3 erledigt“).
describe('earlierToday', () => {
  it('geht tagsüber die angegebenen Stunden zurück', () => {
    const now = new Date(2026, 11, 20, 15, 0);
    expect(new Date(earlierToday(3, now)).getTime()).toBe(new Date(2026, 11, 20, 12, 0).getTime());
  });

  it('geht kurz nach Mitternacht nicht vor den Tagesbeginn zurück', () => {
    const now = new Date(2026, 11, 20, 0, 30);
    expect(new Date(earlierToday(3, now)).getTime()).toBe(new Date(2026, 11, 20, 0, 0).getTime());
  });

  it('zählt für die Übersicht als heute erledigt', () => {
    const now = new Date(2026, 11, 20, 0, 30);
    const tasks = [{ id: 'a', last_done_at: earlierToday(3, now) }, { id: 'b', last_done_at: earlierToday(2, now) }];
    expect(doneToday(tasks as never, now)).toBe(2);
  });
});
