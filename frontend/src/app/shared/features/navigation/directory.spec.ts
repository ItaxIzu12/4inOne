import { DEFAULT_FAVORITES, DIRECTORY, DIRECTORY_ENTRIES, appPath, directoryEntry, directoryFor, entryForUrl, findEntries, primaryForUrl } from './directory';

describe('Verzeichnis „Alles“', () => {
  it('has unique keys the account accepts, and every default exists', () => {
    const keys = DIRECTORY_ENTRIES.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key).toMatch(/^[a-z0-9-]{1,40}$/); // backend/core/auth_views.py ProfileSerializer
    for (const key of DEFAULT_FAVORITES) expect(directoryEntry(key)).toBeDefined();
  });

  it('names no two functions alike', () => {
    const labels = DIRECTORY_ENTRIES.map((entry) => entry.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('finds the function for every address it links to, in the app and in the demo', () => {
    for (const entry of DIRECTORY_ENTRIES)
      for (const demo of [false, true]) {
        const query = entry.query ? `?${new URLSearchParams(entry.query)}` : '';
        expect(entryForUrl(appPath(entry.path, demo) + query)?.key).toBe(entry.key);
      }
  });

  it('offers every function of the brief in its group', () => {
    const labels = (key: string) => DIRECTORY.find((group) => group.key === key)!.entries.map((entry) => entry.label);
    expect(DIRECTORY.map((group) => group.label)).toEqual(['Planung', 'Zuhause', 'Finanzen', 'Reisen', 'Gemeinsam']);
    expect(labels('planung')).toEqual(expect.arrayContaining(['Kalender', 'Aufgaben', 'Notizen']));
    expect(labels('zuhause')).toEqual(expect.arrayContaining(['Einkauf', 'Haushaltsaufgaben', 'Geräte & Inventar', 'Haushaltsverträge']));
    expect(labels('finanzen')).toEqual(expect.arrayContaining(['Finanzübersicht', 'Transaktionen', 'Budgets', 'Sparziele', 'Verträge & Abos']));
    expect(labels('reisen')).toEqual(expect.arrayContaining(['Meine Reisen', 'Flüge & Bordkarten', 'Dokumente & Checklisten', 'Entdecken']));
    expect(labels('gemeinsam')).toEqual(['Personen & Gruppen', 'Geteilte Bereiche']);
  });

  it('keeps the keys that may already be stored as favourites', () => {
    const before = ['finance-overview', 'finance-transactions', 'finance-contracts', 'finance-budgets', 'finance-goals', 'household-uebersicht', 'household-aufgaben',
      'household-einkaufen', 'household-vorraete', 'household-inventar', 'household-einrichten', 'organization-today', 'organization-calendar', 'organization-tasks',
      'organization-notes', 'organization-projects', 'travel-uebersicht', 'travel-meine-reisen', 'travel-entdecken', 'travel-fluege', 'travel-dokumente', 'personen-gruppen'];
    for (const key of before) expect(directoryEntry(key), key).toBeDefined();
  });

  it('leaves out only what needs an account in the demo', () => {
    const demo = new Set(directoryFor(true).flatMap((group) => group.entries).map((entry) => entry.key));
    expect(DIRECTORY_ENTRIES.filter((entry) => !demo.has(entry.key)).map((entry) => entry.key)).toEqual(['geteilte-bereiche']);
    expect(findEntries('geteilt', true)).toEqual([]);
    expect(findEntries('geteilt').map((entry) => entry.key)).toEqual(['geteilte-bereiche']);
  });

  it('maps pages to exactly one main target', () => {
    expect(primaryForUrl('/')).toEqual({ target: 'today', exact: true });
    expect(primaryForUrl('/demo?q=x')).toEqual({ target: 'today', exact: true });
    expect(primaryForUrl('/alles')).toEqual({ target: 'all', exact: true });
    expect(primaryForUrl('/demo/plan?ansicht=aufgaben')).toEqual({ target: 'plan', exact: true });
    expect(primaryForUrl('/organisation?tab=calendar')).toEqual({ target: 'all', exact: false });
    expect(primaryForUrl('/organisation')).toEqual({ target: 'all', exact: false });
    expect(primaryForUrl('/reisen?trip=5&tab=packliste')).toEqual({ target: 'all', exact: false });
    expect(entryForUrl('/reisen?trip=5')?.key).toBe('travel-meine-reisen');
  });

  it('builds paths for app and demo', () => {
    expect([appPath('', false), appPath('', true), appPath('alles', false), appPath('alles', true)]).toEqual(['/', '/demo', '/alles', '/demo/alles']);
  });

  it('finds functions by the beginning of a word', () => {
    expect(findEntries('eink').map((e) => e.label)).toEqual(['Einkauf']);
    expect(findEntries('bordk').map((e) => e.key)).toEqual(['travel-fluege']);
    expect(findEntries('  ')).toEqual([]);
    // Verwandte Wörter finden auch, Namen stehen aber vorn
    expect(findEntries('termin').map((e) => e.key)).toEqual(['organization-calendar']);
    expect(findEntries('Versicherung').map((e) => e.key)).toEqual(['household-vertraege', 'finance-contracts']);
    expect(findEntries('finanz')[0].label).toBe('Finanzübersicht');
  });
});
