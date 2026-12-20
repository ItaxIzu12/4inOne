import { InventoryItem } from '../data/inventory.models';
import {
  coverageState,
  coverageText,
  dueText,
  filterItems,
  fromInterval,
  intervalError,
  intervalText,
  inventoryErrorText,
  maintenanceState,
  nextAfterCompletion,
  parsePrice,
  previewDates,
  sortItems,
  toInterval,
} from './inventory-rules';

const today = new Date(2026, 11, 13);

function item(name: string, extra: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: name, name, kind: 'geraet', provider: '', model: '', retailer: '', category: '', room_name: null, item_type: 'haushaltsgeraet', is_archived: false,
    inventory: { next_maintenance: null, maintenance_count: 0, coverage: null, coverage_count: 0, document_count: 0 },
    ...extra,
  } as InventoryItem;
}

describe('inventory-rules', () => {
  it('stores weeks as days and years as months and reads them back', () => {
    expect(toInterval(2, 'wochen')).toEqual({ days: 14, months: null });
    expect(toInterval(5, 'jahre')).toEqual({ days: null, months: 60 });
    expect(fromInterval(14, null)).toEqual({ amount: 2, unit: 'wochen' });
    expect(fromInterval(null, 24)).toEqual({ amount: 2, unit: 'jahre' });
    expect(fromInterval(null, 3)).toEqual({ amount: 3, unit: 'monate' });
  });

  it('limits intervals like the server', () => {
    expect(intervalError('einmalig', 0, 'tage')).toBe('');
    expect(intervalError('erledigung', 0, 'monate')).toContain('ab 1');
    expect(intervalError('kalender', 731, 'tage')).toContain('730');
    expect(intervalError('kalender', 11, 'jahre')).toContain('10 Jahre');
    expect(intervalError('kalender', 10, 'jahre')).toBe('');
  });

  it('describes intervals', () => {
    expect(intervalText({ mode: 'einmalig', interval_days: null, interval_months: null })).toBe('einmalig');
    expect(intervalText({ mode: 'erledigung', interval_days: null, interval_months: 12 })).toBe('jährlich');
    expect(intervalText({ mode: 'kalender', interval_days: 14, interval_months: null })).toBe('alle 2 Wochen');
    expect(intervalText({ mode: 'kalender', interval_days: null, interval_months: 3 })).toBe('alle 3 Monate');
  });

  it('computes the next date after completion per mode', () => {
    const base = { interval_days: null, interval_months: 3, start_date: null, next_due: '2026-12-01' };
    expect(nextAfterCompletion({ ...base, mode: 'einmalig' }, '2026-12-13')).toBeNull();
    expect(nextAfterCompletion({ ...base, mode: 'erledigung' }, '2026-12-13')).toBe('2027-03-13');
    // Kalender: Serie ab 01.09., verspätet erledigt → nächster regulärer Termin, nicht ab Erledigung
    expect(nextAfterCompletion({ ...base, mode: 'kalender', start_date: '2026-09-01' }, '2026-12-13')).toBe('2027-03-01');
    // Kalender, früh erledigt: der anstehende Termin ist damit erledigt
    expect(nextAfterCompletion({ ...base, mode: 'kalender', start_date: '2026-09-01', next_due: '2027-03-01' }, '2026-12-13')).toBe('2027-06-01');
  });

  it('previews the next dates', () => {
    expect(previewDates({ mode: 'erledigung', interval_days: 30, interval_months: null, start_date: null, next_due: '2027-01-01' })).toEqual(['2027-01-01', '2027-01-31', '2027-03-02']);
    expect(previewDates({ mode: 'einmalig', interval_days: null, interval_months: null, start_date: null, next_due: '2027-01-01' })).toEqual(['2027-01-01']);
    expect(previewDates({ mode: 'kalender', interval_days: null, interval_months: 1, start_date: null, next_due: null })).toEqual([]);
  });

  it('derives maintenance and coverage states', () => {
    expect(maintenanceState('2026-12-10', null, today)).toBe('ueberfaellig');
    expect(maintenanceState('2026-12-27', null, today)).toBe('bald');
    expect(maintenanceState('2026-12-28', null, today)).toBe('geplant');
    expect(maintenanceState(null, '2026-12-01', today)).toBe('erledigt');
    expect(maintenanceState(null, null, today)).toBe('ohne_termin');
    expect(coverageState(null, '2026-12-12', today)).toBe('abgelaufen');
    expect(coverageState(null, '2027-02-11', today)).toBe('bald');
    expect(coverageState(null, '2027-02-12', today)).toBe('aktiv');
    expect(coverageState('2027-01-01', '2029-01-01', today)).toBe('kuenftig');
  });

  it('writes readable due and coverage texts', () => {
    expect(dueText('2026-12-10', 'ueberfaellig', today)).toBe('Überfällig seit 3 Tagen');
    expect(dueText('2026-12-14', 'bald', today)).toBe('Fällig morgen');
    expect(dueText('2027-05-01', 'geplant', today)).toBe('Fällig am 01.05.2027');
    expect(dueText(null, 'erledigt', today)).toBe('Erledigt');
    expect(coverageText('2026-01-01', 'abgelaufen', today)).toBe('Abgelaufen am 01.01.2026');
    expect(coverageText('2027-01-01', 'aktiv', today)).toBe('Bis 01.01.2027');
  });

  it('parses prices with comma or point and rejects the rest', () => {
    expect(parsePrice('')).toBeNull();
    expect(parsePrice('649')).toBe('649.00');
    expect(parsePrice('1.299,90')).toBe('1299.90');
    expect(parsePrice('12.5')).toBe('12.50');
    expect(parsePrice('-3')).toBeUndefined();
    expect(parsePrice('1,234')).toBeUndefined();
    expect(parsePrice('abc')).toBeUndefined();
    expect(parsePrice('123456789')).toBeUndefined();
  });

  it('filters by view, search, type and room; archived only in the archive', () => {
    const items = [
      item('Waschmaschine', { provider: 'Bosch', inventory: { next_maintenance: { id: 1, title: 'Filter', date: '2026-12-20', state: 'bald' }, maintenance_count: 1, coverage: null, coverage_count: 0, document_count: 0 } }),
      item('Sofa', { item_type: 'moebel', room_id: 7, retailer: 'Möbelhaus' } as Partial<InventoryItem>),
      item('Kaffeemaschine', { inventory: { next_maintenance: null, maintenance_count: 0, coverage: { kind: 'garantie', end_date: '2027-01-20', state: 'bald' }, coverage_count: 1, document_count: 0 } }),
      item('Alter Trockner', { is_archived: true }),
    ];
    const f = { view: 'alle' as const, search: '', type: '' as const, room: '' };
    expect(filterItems(items, f).map((i) => i.name)).toEqual(['Waschmaschine', 'Sofa', 'Kaffeemaschine']);
    expect(filterItems(items, { ...f, view: 'wartung' }).map((i) => i.name)).toEqual(['Waschmaschine']);
    expect(filterItems(items, { ...f, view: 'garantie' }).map((i) => i.name)).toEqual(['Kaffeemaschine']);
    expect(filterItems(items, { ...f, view: 'archiv' }).map((i) => i.name)).toEqual(['Alter Trockner']);
    expect(filterItems(items, { ...f, search: 'bosch' }).map((i) => i.name)).toEqual(['Waschmaschine']);
    expect(filterItems(items, { ...f, search: 'möbel' }).map((i) => i.name)).toEqual(['Sofa']);
    expect(filterItems(items, { ...f, type: 'moebel' }).map((i) => i.name)).toEqual(['Sofa']);
    expect(filterItems(items, { ...f, room: '7' }).map((i) => i.name)).toEqual(['Sofa']);
    expect(sortItems(items.slice(0, 3)).map((i) => i.name)).toEqual(['Waschmaschine', 'Kaffeemaschine', 'Sofa']);
  });

  it('turns server and demo errors into one readable sentence', () => {
    expect(inventoryErrorText({ status: 400, error: { end_date: ['Das Ende darf nicht vor dem Beginn liegen.'] } })).toBe('Das Ende darf nicht vor dem Beginn liegen.');
    expect(inventoryErrorText({ status: 409, error: { detail: 'Inzwischen geändert.', current: {} } })).toBe('Inzwischen geändert.');
    expect(inventoryErrorText({ status: 403 })).toBe('Dafür fehlt dir die Berechtigung.');
    expect(inventoryErrorText(new Error('kaputt'))).toBe('kaputt');
  });
});
