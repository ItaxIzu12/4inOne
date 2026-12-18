import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Planner Phase 07 (docs/planner/07-notes.md): Editor mit Formaten, Autosave mit Fehlern und Wiederholung,
// Konflikte über die Version, Suche, Archiv, Export, XSS-Schutz und Darstellung am Handy.
// Die Demo hält Daten im Speicher; für Fehler und Konflikte steht ein nachgebauter Server bereit.

const editor = (page: Page) => page.getByRole('textbox', { name: 'Notizinhalt' });
const prose = (page: Page) => page.locator('.ne-prose');
const state = (page: Page) => page.locator('.npane__state');
const toast = (page: Page) => page.locator('app-save-feedback');
const rowTitles = (page: Page) => page.locator('.nrow .note__title');

async function openDemo(page: Page, width = 1440) {
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
  await page.setViewportSize({ width, height: 1000 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/organisation?tab=notes');
  await expect(rowTitles(page).first()).toBeVisible();
}
async function openNote(page: Page, title: string) {
  await page.locator('.nrow__main', { hasText: title }).click();
  await expect(page.getByLabel('Titel', { exact: true })).toHaveValue(title);
}

type Note = Record<string, any>;
/** Angemeldet mit nachgebautem Server: Versionen und 409 wie im Backend, Fehler gezielt einschaltbar. */
async function mockServer(page: Page, notes: Note[]) {
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 'test' } }));
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 'test', user: { name: 'Mira', email: 'mira@example.com' } } }));
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true } }));
  await page.route('**/api/v1/notifications/**', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/connections/**', (r) => r.fulfill({ json: r.request().url().includes('summary') ? {} : [] }));
  const server = { notes, patches: [] as Note[], failNext: [] as { status: number; json?: unknown }[] };
  await page.route('**/api/v1/organisation/**', async (r) => {
    const url = new URL(r.request().url());
    const method = r.request().method();
    const parts = url.pathname.split('/').filter(Boolean);
    const resource = parts[3];
    const id = Number(parts[4]);
    if (resource !== 'notes') return r.fulfill({ json: [] });
    const note = server.notes.find((n) => n.id === id);
    if (method === 'GET') return r.fulfill({ json: id ? note : server.notes.filter((n) => !n.archived_at) });
    if (method === 'PATCH') {
      const body = r.request().postDataJSON();
      server.patches.push(body);
      const fail = server.failNext.shift();
      if (fail) return r.fulfill({ status: fail.status, json: fail.json ?? {} });
      if (body.version !== undefined && body.version !== note!.version) {
        return r.fulfill({ status: 409, json: { detail: 'Der Eintrag wurde inzwischen geändert.', current_version: note!.version } });
      }
      const { version: _v, ...changes } = body;
      Object.assign(note!, changes, { version: note!.version + 1, updated_at: new Date().toISOString() });
      return r.fulfill({ json: note });
    }
    if (method === 'POST') {
      const body = r.request().postDataJSON();
      const created = { id: 100 + server.notes.length, pinned: false, folder_id: null, tag_ids: [], archived_at: null, body_format: 'markdown', ...body, version: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      server.notes.push(created);
      return r.fulfill({ status: 201, json: created });
    }
    return r.fulfill({ json: {} });
  });
  return server;
}
const serverNote = (extra: Note = {}): Note => ({
  id: 1, title: 'Packliste', body: 'Pass einpacken', body_format: 'markdown', pinned: false, folder_id: null, tag_ids: [], archived_at: null,
  version: 1, created_at: '2026-12-09T09:00:00Z', updated_at: '2026-12-09T09:00:00Z', ...extra,
});
async function openServer(page: Page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/organisation?tab=notes');
  await openNote(page, 'Packliste');
}
async function typeAtEnd(page: Page, text: string) {
  await editor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(text);
}

test('neue Notiz: Formate per Leiste und Kürzel, Autosave, Rundreise über das Speicherformat, Suche', async ({ page }) => {
  await openDemo(page);
  await page.getByRole('button', { name: /^(Neue Notiz|Notiz erstellen)$/ }).filter({ visible: true }).first().click();
  await expect(page.getByLabel('Titel', { exact: true })).toBeFocused();
  await page.keyboard.type('Wochenende');
  await page.keyboard.press('Enter'); // weiter in den Text
  await page.keyboard.type('## Packen');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- Pass');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Ticket');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('[ ] Hotel buchen');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Fett', exact: true }).click();
  await page.keyboard.type('wichtig');
  await expect(page.getByRole('button', { name: 'Fett', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(state(page)).toHaveText(/Gespeichert \d/);
  await expect(rowTitles(page).first()).toHaveText('Wochenende');

  // andere Notiz öffnen und zurück: der Inhalt kommt aus dem gespeicherten Markdown
  await openNote(page, 'Reiseideen');
  await openNote(page, 'Wochenende');
  await expect(prose(page).locator('h2')).toHaveText('Packen');
  await expect(prose(page).locator('ul:not([data-type]) > li')).toHaveText(['Pass', 'Ticket']);
  await expect(prose(page).locator('ul[data-type="taskList"] li > div')).toHaveText(['Hotel buchen']);
  await expect(prose(page).locator('strong')).toHaveText('wichtig');
  // Rückgängig reicht nie in die vorher geöffnete Notiz
  await editor(page).click();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ControlOrMeta+z');
  await expect(prose(page).locator('h2')).toHaveText('Packen');

  const search = page.getByLabel('Notizen durchsuchen');
  await search.fill('hotel');
  await expect(rowTitles(page)).toHaveText(['Wochenende']);
  await search.fill('gibt es nicht');
  await expect(page.getByText('Keine Notiz passt zu Suche und Filter.')).toBeVisible();
});

test('Links: nur sichere Adressen; Markdown-Kürzel im Text bleiben Text', async ({ page }) => {
  await openDemo(page);
  await openNote(page, 'Fragen für Arzttermin');
  await typeAtEnd(page, ' Termin');
  await page.keyboard.press('Shift+Home');
  await page.getByRole('button', { name: 'Link', exact: true }).click();
  await page.getByLabel('Link-Adresse').fill('javascript:alert(1)');
  await page.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'http, https, mailto, tel' })).toBeVisible();
  await page.getByLabel('Link-Adresse').fill('praxis.example.org');
  await page.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(prose(page).locator('a')).toHaveAttribute('href', 'https://praxis.example.org');
  await expect(prose(page).locator('a')).toHaveAttribute('rel', /noopener/);
  await expect(state(page)).toHaveText(/Gespeichert \d/);
});

test('Archiv: archivieren mit Rückgängig, nur lesen, wiederherstellen; Export als Markdown', async ({ page }) => {
  await openDemo(page);
  await openNote(page, 'Reiseideen');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Weitere Aktionen für diese Notiz' }).click();
  await page.getByRole('menuitem', { name: 'Als Markdown exportieren' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Reiseideen.md');
  const text = await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'));
  expect(text.startsWith('# Reiseideen\n\n## Herbst')).toBe(true);
  expect(text).toContain('- [x] Unterkunft mit Küche');

  await page.getByRole('button', { name: 'Weitere Aktionen für diese Notiz' }).click();
  await page.getByRole('menuitem', { name: 'Archivieren' }).click();
  await expect(toast(page)).toContainText('Notiz archiviert.');
  await expect(rowTitles(page)).not.toContainText(['Reiseideen']);
  await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
  await expect(rowTitles(page)).toContainText(['Reiseideen']);

  const nav = page.getByRole('navigation', { name: 'Notiz-Ansichten' });
  await nav.getByRole('button', { name: /Archiv/ }).click();
  await openNote(page, 'Alte Einkaufsliste');
  await expect(page.getByText('Archiviert – zum Bearbeiten erst wiederherstellen.')).toBeVisible();
  await expect(prose(page)).toHaveAttribute('contenteditable', 'false');
  await expect(page.getByRole('toolbar', { name: 'Formatierung' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Wiederherstellen', exact: true }).click();
  await expect(nav.getByRole('button', { name: /Alle Notizen/ })).toHaveAttribute('aria-current', 'page');
  await expect(rowTitles(page)).toContainText(['Alte Einkaufsliste']);
  await expect(prose(page)).toHaveAttribute('contenteditable', 'true');
});

test('Ordner, Favorit und ältere Klartext-Notiz', async ({ page }) => {
  await openDemo(page);
  const nav = page.getByRole('navigation', { name: 'Notiz-Ansichten' });
  await nav.getByRole('button', { name: 'Neuer Ordner' }).click();
  await page.getByLabel('Name des neuen Ordners').fill('Gesundheit');
  await page.getByLabel('Name des neuen Ordners').press('Enter');
  await openNote(page, 'Fragen für Arzttermin');
  // ältere Klartext-Notiz: Zeilen bleiben Zeilen, nichts wird als Markdown gedeutet
  await expect(prose(page).locator('p')).toHaveText(['Blutwerte besprechenImpfung auffrischen?Rezept verlängern']);
  await page.getByRole('combobox', { name: 'Ordner', exact: true }).selectOption({ label: 'Gesundheit' });
  await page.getByRole('button', { name: 'Als Favorit markieren', exact: true }).click();
  await expect(state(page)).toHaveText(/Gespeichert \d/);
  await nav.getByRole('button', { name: /^Gesundheit/ }).click();
  await expect(rowTitles(page)).toHaveText(['Fragen für Arzttermin']);
  await nav.getByRole('button', { name: /^Favoriten/ }).click();
  await expect(rowTitles(page)).toContainText(['Fragen für Arzttermin', 'Reiseideen']);
});

test('Speicherfehler: ohne Server wird wiederholt, nichts geht verloren; Prüffehler wird gezeigt statt wiederholt', async ({ page }) => {
  const server = await mockServer(page, [serverNote()]);
  await openServer(page);
  server.failNext.push({ status: 503 });
  await typeAtEnd(page, ' und Ladekabel');
  await expect(state(page)).toHaveText(/neuer Versuch/);
  await expect(page.getByText('Dein Text bleibt hier, bis er gespeichert ist.')).toBeVisible();
  await expect(state(page)).toHaveText(/Gespeichert \d/, { timeout: 10_000 });
  expect(server.notes[0].body).toBe('Pass einpacken und Ladekabel');
  expect(server.patches.map((p) => p.version)).toEqual([1, 1]); // zweiter Versuch, gleiche Version – kein Doppel

  server.failNext.push({ status: 400, json: { body: ['Links sind nur mit http, https, mailto oder tel erlaubt.'] } });
  await typeAtEnd(page, '!');
  await expect(page.getByRole('alert').filter({ hasText: 'Links sind nur mit http' })).toBeVisible();
  await page.waitForTimeout(3000);
  expect(server.patches).toHaveLength(3); // kein Endlos-Wiederholen
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(state(page)).toHaveText(/Gespeichert \d/);
  expect(server.notes[0].body).toBe('Pass einpacken und Ladekabel!');
});

test('Konflikt: ein neuerer Stand von woanders wird nie still überschrieben', async ({ page }) => {
  const server = await mockServer(page, [serverNote()]);
  await openServer(page);
  // anderes Gerät speichert inzwischen
  Object.assign(server.notes[0], { body: 'Vom Handy geändert', version: 2 });
  await typeAtEnd(page, ' und Adapter');
  const banner = page.getByRole('alert').filter({ hasText: 'woanders geändert' });
  await expect(banner).toBeVisible();
  expect(server.notes[0].body).toBe('Vom Handy geändert');
  await banner.getByRole('button', { name: 'Andere Fassung laden' }).click();
  await expect(prose(page)).toHaveText('Vom Handy geändert');
  await expect(banner).toHaveCount(0);

  Object.assign(server.notes[0], { body: 'Noch einmal geändert', version: 3 });
  await typeAtEnd(page, ' – meins');
  await expect(banner).toBeVisible();
  await banner.getByRole('button', { name: 'Meine Fassung behalten' }).click();
  await expect(state(page)).toHaveText(/Gespeichert \d/);
  expect(server.notes[0].body).toBe('Vom Handy geändert – meins');
  expect(server.notes[0].version).toBe(4);

  Object.assign(server.notes[0], { body: 'Dritte Fassung', version: 5 });
  await typeAtEnd(page, ' Kopie bitte');
  await banner.getByRole('button', { name: 'Meine als Kopie sichern' }).click();
  await expect(toast(page)).toContainText('Deine Fassung liegt jetzt als Kopie vor.');
  expect(server.notes.find((n) => n.title === 'Packliste (Kopie)')?.body).toBe('Vom Handy geändert – meins Kopie bitte');
  await expect(prose(page)).toHaveText('Dritte Fassung');
});

test('XSS: HTML und unsichere Links aus gespeicherten Notizen werden nie ausgeführt', async ({ page }) => {
  const body = '<img src=x onerror="window.__xss=1"> <script>window.__xss=2</script>\n\n[klick](javascript:window.__xss=3) [gut](https://example.org)';
  await mockServer(page, [serverNote({ body })]);
  await openServer(page);
  await expect(prose(page)).toContainText('<img src=x onerror="window.__xss=1">');
  await expect(prose(page).locator('img, script, iframe')).toHaveCount(0);
  await expect(prose(page).locator('a')).toHaveCount(1);
  await expect(prose(page).locator('a')).toHaveAttribute('href', 'https://example.org');
  await expect(page.locator('.nrow__line').first()).toContainText('<img');
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
});

test('Handy: Liste, dann Editor im ganzen Bildschirm mit Leiste unten; zurück speichert', async ({ page }) => {
  await openDemo(page, 390);
  await openNote(page, 'Reiseideen');
  const pane = (await page.locator('.npane').boundingBox())!;
  expect(pane.x).toBe(0);
  expect(pane.width).toBe(390);
  expect(pane.height).toBeGreaterThanOrEqual(1000 - 1);
  const bar = (await page.getByRole('toolbar', { name: 'Formatierung' }).boundingBox())!;
  expect(bar.y + bar.height).toBeGreaterThan(1000 - 2);
  await expect(page.getByRole('button', { name: 'Fett', exact: true })).toBeInViewport();
  const bold = (await page.getByRole('button', { name: 'Fett', exact: true }).boundingBox())!;
  expect(bold.height).toBeGreaterThanOrEqual(44);
  await typeAtEnd(page, ' Mitbringsel');
  await page.getByRole('button', { name: 'Notizen', exact: true }).click();
  await expect(rowTitles(page).first()).toBeVisible();
  await expect(page.locator('.nrow__line').first()).toBeVisible();
  await openNote(page, 'Reiseideen');
  await expect(prose(page)).toContainText('Mitbringsel');
});

for (const width of [390, 1440]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`Notizen passen und sind barrierefrei bei ${width}px (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.addInitScript((s) => localStorage.setItem('4io-darstellung', s), scheme);
      await openDemo(page, width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      let result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(result.violations).toEqual([]);
      await openNote(page, 'Reiseideen');
      await page.getByRole('button', { name: /Absatzformat/ }).click();
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
      result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(result.violations).toEqual([]);
    });
  }
}
