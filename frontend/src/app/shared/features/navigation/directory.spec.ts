import { DEFAULT_FAVORITES, DIRECTORY_ENTRIES, appPath, directoryEntry, entryForUrl, findEntries, primaryForUrl } from './directory';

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
    expect(findEntries('eink').map((e) => e.label)).toContain('Einkaufslisten');
    expect(findEntries('bordk').map((e) => e.key)).toEqual(['travel-fluege']);
    expect(findEntries('  ')).toEqual([]);
  });
});
