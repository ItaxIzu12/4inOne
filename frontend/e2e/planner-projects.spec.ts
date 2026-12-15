import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Planner Phase 08 (docs/planner/08-projects.md): Projekte & Ziele – Ansichten, Detail mit Meilensteinen und
// Aufgaben, Anlegen, Status, Archiv, Löschen, Notiz zum Projekt, Wege aus Übersicht und Verknüpfungen,
// Konflikt und Fehler mit nachgebautem Server, Handy und Barrierefreiheit. Die Demo hält Daten im Speicher.

const cards = (page: Page) => page.locator('.pgrid app-planner-project-card');
const detailTitle = (page: Page) => page.locator('#pd-title');
const toast = (page: Page) => page.locator('app-save-feedback');
const progress = (page: Page) => page.locator('.pd__head [role=progressbar]');

async function openDemo(page: Page, width = 1440, path = '/demo/organisation?tab=projects') {
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
  await page.setViewportSize({ width, height: 1000 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.addInitScript(() => localStorage.removeItem('4io-org-projekte-ansicht'));
  await page.goto(path);
}
async function openProject(page: Page, title: string) {
  await page.locator('.ppc__open', { hasText: title }).click();
  await expect(detailTitle(page)).toHaveValue(title);
}
const milestone = (page: Page, title: string) => page.locator('.ms__row', { hasText: title });

test('Ansichten, Detail, Meilensteine abhaken, anlegen, bearbeiten und umsortieren', async ({ page }) => {
  await openDemo(page);
  await expect(cards(page)).toHaveCount(5); // Aktiv: vier aktive + ein pausiertes (das geplante steht unter „Geplant“)
  await expect(page.locator('.tnav__item', { hasText: 'Ziele' })).toContainText('3');
  await page.locator('.tnav__item', { hasText: 'Ziele' }).click();
  await expect(cards(page)).toHaveCount(3);
  await page.locator('.tnav__item', { hasText: 'Alle' }).click();
  await page.getByRole('searchbox', { name: 'Projekte durchsuchen' }).fill('steuer');
  await expect(cards(page)).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Projekte durchsuchen' }).fill('');

  const umzug = page.locator('[data-project="1"]');
  await expect(umzug).toContainText('Nächster Schritt');
  await expect(umzug).toContainText('Umzugsfirma gebucht');
  await openProject(page, 'Umzug vorbereiten');
  await expect(page.locator('.pd__deadline')).toHaveText('noch 20 Tage');
  await expect(progress(page)).toHaveAttribute('aria-valuetext', '2 von 5 Meilensteinen erledigt, 40 Prozent');

  // abhaken zählt sofort
  await milestone(page, 'Umzugsfirma gebucht').getByRole('checkbox').click();
  await expect(progress(page)).toHaveAttribute('aria-valuetext', '3 von 5 Meilensteinen erledigt, 60 Prozent');

  // anlegen mit Enter
  await page.getByLabel('Neuer Meilenstein').fill('Schlüssel abgeben');
  await page.getByLabel('Neuer Meilenstein').press('Enter');
  await expect(milestone(page, 'Schlüssel abgeben')).toBeVisible();
  await expect(progress(page)).toHaveAttribute('aria-valuetext', '3 von 6 Meilensteinen erledigt, 50 Prozent');

  // bearbeiten: Name ändern
  await milestone(page, 'Schlüssel abgeben').getByRole('button', { name: /Aktionen für/ }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  await page.getByLabel('Name des Meilensteins').fill('Schlüssel an Vermieter');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(milestone(page, 'Schlüssel an Vermieter')).toBeVisible();

  // nach oben schieben
  await milestone(page, 'Schlüssel an Vermieter').getByRole('button', { name: /Aktionen für/ }).click();
  await page.getByRole('menuitem', { name: 'Nach oben' }).click();
  await expect(page.locator('.ms__title')).toHaveText([
    'Wohnung gefunden', 'Alte Wohnung gekündigt', 'Umzugsfirma gebucht', 'Ummelden beim Bürgeramt', 'Schlüssel an Vermieter', 'Übergabe der alten Wohnung',
  ]);

  // löschen mit Rückfrage
  await milestone(page, 'Schlüssel an Vermieter').getByRole('button', { name: /Aktionen für/ }).click();
  await page.getByRole('menuitem', { name: 'Löschen' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click();
  await expect(milestone(page, 'Schlüssel an Vermieter')).toHaveCount(0);

  // Zurück: Karte zeigt neuen Fortschritt und nächsten Schritt
  await page.getByRole('button', { name: 'Projekte & Ziele', exact: true }).click();
  await expect(umzug.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '3 von 5 Meilensteinen erledigt, 60 Prozent');
  await expect(umzug).toContainText('Ummelden beim Bürgeramt');
  await expect(umzug.locator('.ppc__open')).toBeFocused();
});

test('Titel, Beschreibung und Farbe speichern sofort nacheinander, Aufgaben übernehmen den neuen Titel', async ({ page }) => {
  await openDemo(page);
  await openProject(page, 'Steuererklärung 2025');
  await expect(page.locator('.pd__deadline')).toHaveText('3 Tage überfällig');
  await detailTitle(page).fill('Steuererklärung 2025 abgeben');
  await detailTitle(page).press('Enter');
  await page.getByLabel('Beschreibung').fill('Bis Ende Januar mit Elster.');
  await page.getByLabel('Beschreibung').blur();
  await page.getByRole('button', { name: 'Grün' }).click();
  await expect(page.getByRole('button', { name: 'Grün' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.pd')).toHaveAttribute('data-color', 'green');
  await page.getByRole('button', { name: 'Projekte & Ziele', exact: true }).click();
  await expect(page.locator('[data-project="3"]')).toContainText('Steuererklärung 2025 abgeben');
  await expect(page.locator('[data-project="3"]')).toContainText('Bis Ende Januar mit Elster.');
  // Aufgaben des Projekts tragen den neuen Titel (Altfeld) – im Reiter Aufgaben sichtbar
  await page.getByRole('tab', { name: 'Aufgaben' }).click();
  await expect(page.getByText('Steuererklärung 2025 abgeben').first()).toBeVisible();
});

test('Anlegen: Kopfknopf (Projekt) und Übersicht „Mit Details anlegen“ (Ziel); leerer Titel bleibt im Dialog', async ({ page }) => {
  await openDemo(page);
  await page.getByRole('button', { name: 'Projekt anlegen' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Neues Projekt' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Anlegen' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Bitte gib einen Titel ein.');
  await dialog.getByLabel('Titel').fill('Balkon bepflanzen');
  await dialog.getByLabel('Beschreibung').fill('Kräuter und Tomaten');
  await dialog.getByRole('button', { name: 'Anlegen' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(detailTitle(page)).toHaveValue('Balkon bepflanzen');
  await expect(toast(page)).toContainText('Projekt „Balkon bepflanzen“ angelegt.');
  await expect(page.locator('.pd__hint')).toContainText('Fortschritt zählt, sobald');

  await page.getByRole('tab', { name: 'Übersicht' }).click();
  const quick = page.locator('app-planner-quick-create');
  await quick.getByRole('radio', { name: 'Ziel' }).click();
  await quick.getByRole('textbox').fill('Mehr lesen');
  await quick.getByRole('button', { name: 'Mit Details anlegen' }).click();
  await expect(page.locator('#org-tab-projects')).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('heading', { name: 'Neues Ziel' })).toBeVisible();
  await expect(dialog.getByLabel('Titel')).toHaveValue('Mehr lesen');
  await expect(dialog.getByRole('radio', { name: /Ziel/ })).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('button', { name: 'Anlegen' }).click();
  await expect(detailTitle(page)).toHaveValue('Mehr lesen');
  await expect(page.locator('.pd__kind')).toContainText('Ziel');
});

test('Aufgaben im Projekt: neu anlegen, vorhandene zuordnen, abhaken zählt, herausnehmen mit Rückgängig', async ({ page }) => {
  await openDemo(page);
  await openProject(page, 'Steuererklärung 2025');
  await expect(progress(page)).toHaveAttribute('aria-valuetext', '1 von 3 Aufgaben erledigt, 33 Prozent');
  await page.getByLabel(/Neue Aufgabe für dieses/).fill('Belege an Steuerberater');
  await page.getByLabel(/Neue Aufgabe für dieses/).press('Enter');
  await expect(page.locator('.pd__task', { hasText: 'Belege an Steuerberater' })).toBeVisible();
  await expect(progress(page)).toHaveAttribute('aria-valuetext', '1 von 4 Aufgaben erledigt, 25 Prozent');

  await page.getByRole('button', { name: 'Vorhandene zuordnen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Aufgaben durchsuchen').fill('arzt');
  await dialog.getByRole('button', { name: /Arzttermin vereinbaren/ }).click();
  await expect(toast(page)).toContainText('„Arzttermin vereinbaren“ gehört jetzt zu „Steuererklärung 2025“.');
  await dialog.getByRole('button', { name: 'Schließen' }).click();
  await expect(page.locator('.pd__task', { hasText: 'Arzttermin vereinbaren' })).toBeVisible();

  // abhaken über die gemeinsame Aufgabenzeile
  await page.getByRole('button', { name: 'Elster-Zugang erneuern erledigen' }).click();
  await expect(progress(page)).toHaveAttribute('aria-valuetext', '2 von 5 Aufgaben erledigt, 40 Prozent');

  // herausnehmen
  await page.getByRole('button', { name: 'Arzttermin vereinbaren aus dem Projekt nehmen' }).click();
  await expect(page.locator('.pd__task', { hasText: 'Arzttermin vereinbaren' })).toHaveCount(0);
  await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.locator('.pd__task', { hasText: 'Arzttermin vereinbaren' })).toBeVisible();

  // Klick auf die Aufgabe öffnet den Aufgaben-Dialog
  await page.locator('.pd__task', { hasText: 'Belege an Steuerberater' }).locator('.ptr__main').click();
  await expect(page.getByRole('dialog')).toContainText('Aufgabe');
});

test('Status: abschließen mit Rückgängig, pausieren, Abgeschlossen-Ansicht, wieder aufnehmen', async ({ page }) => {
  await openDemo(page);
  await openProject(page, 'Halbmarathon laufen');
  await page.getByRole('button', { name: 'Abschließen' }).click();
  await expect(toast(page)).toContainText('„Halbmarathon laufen“ abgeschlossen – 3 Meilensteine noch offen.');
  await expect(page.locator('.pd__kind')).toContainText('Abgeschlossen');
  await expect(page.locator('.pd__deadline')).toHaveCount(0);
  await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.locator('.pd__kind')).toContainText('Aktiv');

  await page.getByRole('button', { name: /Weitere Aktionen für/ }).click();
  await page.getByRole('menuitem', { name: 'Pausieren' }).click();
  await expect(page.locator('.pd__kind')).toContainText('Pausiert');
  await page.getByRole('button', { name: 'Abschließen' }).click();
  await page.getByRole('button', { name: 'Projekte & Ziele', exact: true }).click();
  await page.locator('.tnav__item', { hasText: 'Abgeschlossen' }).click();
  await expect(cards(page)).toHaveCount(1);
  await openProject(page, 'Halbmarathon laufen');
  await expect(page.locator('.pd__muted', { hasText: 'Abgeschlossen am' })).toBeVisible();
  await page.getByRole('button', { name: 'Wieder aufnehmen' }).click();
  await expect(page.locator('.pd__kind')).toContainText('Aktiv');
});

test('Archiv: archivieren mit Rückgängig, nur lesbar, wiederherstellen; Löschen behält Aufgaben', async ({ page }) => {
  await openDemo(page);
  await openProject(page, 'Spanisch A2');
  await page.getByRole('button', { name: /Weitere Aktionen für/ }).click();
  await page.getByRole('menuitem', { name: 'Archivieren' }).click();
  await expect(toast(page)).toContainText('„Spanisch A2“ archiviert.');
  await expect(page.locator('.ppc__open', { hasText: 'Spanisch A2' })).toHaveCount(0);
  await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.locator('.ppc__open', { hasText: 'Spanisch A2' })).toBeVisible();

  await page.locator('.tnav__item', { hasText: 'Archiv' }).click();
  await openProject(page, 'Fahrrad verkaufen');
  await expect(page.locator('.pd__banner')).toContainText('Archiviert – nur lesbar');
  await expect(detailTitle(page)).toHaveAttribute('readonly', '');
  await expect(page.getByLabel('Neuer Meilenstein')).toHaveCount(0);
  await page.locator('.pd__banner').getByRole('button', { name: 'Wiederherstellen' }).click();
  await expect(page.locator('.pd__banner')).toHaveCount(0);
  await expect(page.getByLabel('Neuer Meilenstein')).toBeVisible();

  // Löschen: Aufgaben bleiben, ohne Projekt
  await page.getByRole('button', { name: 'Projekte & Ziele', exact: true }).click();
  await page.locator('.tnav__item', { hasText: 'Alle' }).click();
  await openProject(page, 'Umzug vorbereiten');
  await page.getByRole('button', { name: /Weitere Aktionen für/ }).click();
  await page.getByRole('menuitem', { name: 'Projekt löschen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Aufgaben und Notizen bleiben erhalten');
  await dialog.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expect(toast(page)).toContainText('„Umzug vorbereiten“ gelöscht. Aufgaben und Notizen sind erhalten.');
  await expect(page.locator('.ppc__open', { hasText: 'Umzug vorbereiten' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Aufgaben' }).click();
  await page.locator('.tnav__item', { hasText: 'Alle' }).click();
  await expect(page.getByText('Umzugskartons besorgen').first()).toBeVisible();
});

test('Notiz zum Projekt, Übersicht und Deep-Link öffnen das Projekt', async ({ page }) => {
  await openDemo(page, 1440, '/demo/organisation');
  await page.locator('section[aria-labelledby="proj-h"] .proj__item', { hasText: 'Halbmarathon laufen' }).click();
  await expect(detailTitle(page)).toHaveValue('Halbmarathon laufen');
  await page.getByRole('button', { name: 'Notiz', exact: true }).click();
  await expect(page.locator('#org-tab-notes')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Titel', { exact: true })).toBeFocused();
  await page.keyboard.type('Trainingsplan');
  await expect(page.locator('.npane__state')).toHaveText(/Gespeichert \d/);
  await page.getByRole('tab', { name: 'Projekte & Ziele' }).click();
  await openProject(page, 'Halbmarathon laufen');
  await expect(page.locator('.pd__note', { hasText: 'Trainingsplan' })).toBeVisible();
  await page.locator('.pd__note', { hasText: 'Trainingsplan' }).click();
  await expect(page.getByLabel('Titel', { exact: true })).toHaveValue('Trainingsplan');

  await page.goto('/demo/organisation?kind=project&id=3');
  await expect(detailTitle(page)).toHaveValue('Steuererklärung 2025');
  await expect(page).toHaveURL(/tab=projects/);
  await expect(page).not.toHaveURL(/kind=project/);
});

// ---- nachgebauter Server: Konflikt und Fehler ----

type Row = Record<string, any>;
async function mockServer(page: Page) {
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 'test' } }));
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 'test', user: { name: 'Mira', email: 'mira@example.com' } } }));
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true } }));
  await page.route('**/api/v1/notifications/**', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/connections/**', (r) => r.fulfill({ json: r.request().url().includes('summary') ? {} : [] }));
  const progress = { milestone_count: 1, milestones_done: 0, task_count: 0, tasks_done: 0, progress: 0 };
  const server = {
    project: { id: 1, kind: 'PROJECT', title: 'Garten', description: '', status: 'ACTIVE', start_date: null, target_date: null, completed_at: null, color: 'green', position: 0, archived_at: null, progress, next_milestone: null, version: 4, created_at: '', updated_at: '' } as Row,
    milestones: [{ id: 7, project_id: 1, title: 'Beet anlegen', due_date: null, done: false, done_at: null, position: 0, version: 1 }] as Row[],
    patches: [] as Row[],
    failMilestone: true,
  };
  await page.route('**/api/v1/organisation/**', async (r) => {
    const url = new URL(r.request().url());
    const method = r.request().method();
    const parts = url.pathname.split('/').filter(Boolean);
    const resource = parts[3];
    if (resource === 'projects') {
      if (method === 'PATCH') {
        const body = r.request().postDataJSON();
        server.patches.push(body);
        if (body.version !== server.project.version) return r.fulfill({ status: 409, json: { detail: 'Inzwischen geändert.', current_version: server.project.version } });
        Object.assign(server.project, body, { version: server.project.version + 1 });
        return r.fulfill({ json: server.project });
      }
      return r.fulfill({ json: parts[4] ? server.project : [server.project] });
    }
    if (resource === 'milestones') {
      if (method === 'PATCH' && server.failMilestone) {
        server.failMilestone = false;
        return r.fulfill({ status: 503, json: {} });
      }
      if (method === 'PATCH') {
        Object.assign(server.milestones[0], r.request().postDataJSON(), { version: 2 });
        return r.fulfill({ json: server.milestones[0] });
      }
      return r.fulfill({ json: server.milestones });
    }
    return r.fulfill({ json: [] });
  });
  return server;
}

test('nachgebauter Server: veraltete Version (409) lädt neu, Fehler beim Abhaken springt zurück', async ({ page }) => {
  const server = await mockServer(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/organisation?tab=projects');
  await openProject(page, 'Garten');
  server.project.version = 5; // woanders geändert
  server.project.title = 'Garten 2027';
  await detailTitle(page).fill('Mein Garten');
  await detailTitle(page).press('Enter');
  await expect(page.locator('.pd__error')).toContainText('Inzwischen woanders geändert');
  await expect(detailTitle(page)).toHaveValue('Garten 2027');
  expect(server.patches[0]).toEqual({ title: 'Mein Garten', version: 4 });
  // zweiter Versuch mit aktueller Version klappt
  await detailTitle(page).fill('Mein Garten');
  await detailTitle(page).press('Enter');
  await expect.poll(() => server.project.title).toBe('Mein Garten');

  const check = milestone(page, 'Beet anlegen').getByRole('checkbox');
  await check.click();
  await expect(check).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.pd__error', { hasText: 'Der Meilenstein konnte nicht geändert werden.' })).toBeVisible();
  await check.click();
  await expect(check).toHaveAttribute('aria-checked', 'true');
});

// ---- Handy und Barrierefreiheit ----

test('Handy (390 px): Ansichten als Zeile, Detail ohne Querscrollen, kein zweiter Hauptknopf', async ({ page }) => {
  await openDemo(page, 390);
  await expect(page.locator('app-mobile-action')).toContainText('Projekt anlegen');
  await expect(page.getByRole('button', { name: 'Neues Projekt' })).toBeHidden();
  await openProject(page, 'Umzug vorbereiten');
  await expect(page.locator('app-mobile-action')).toHaveCount(0);
  await expect(page.locator('.pnav')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole('button', { name: 'Projekte & Ziele', exact: true })).toBeInViewport();
});

test('Ziele und Fortschritt: Messwert, eigene Einschätzung, Geplant beginnen, Projekt dient einem Ziel', async ({ page }) => {
  await openDemo(page);
  // Messwert: Weg vom Start zum Ziel, als Text und für Bildschirmleser
  const notgroschen = page.locator('[data-project="6"]');
  await expect(notgroschen).toContainText('2.250 / 6.000 €');
  await openProject(page, 'Notgroschen aufbauen');
  await expect(progress(page)).toHaveAttribute('aria-valuetext', '2.250 von 6.000 € erreicht, 38 Prozent');
  await expect(page.locator('#pd-motivation')).toHaveValue(/Waschmaschine/);
  const current = page.locator('#pd-metric-metric_current');
  await current.fill('3.000');
  await current.press('Enter');
  await expect(progress(page)).toHaveAttribute('aria-valuetext', '3.000 von 6.000 € erreicht, 50 Prozent');
  await current.fill('viel');
  await current.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Bitte eine Zahl eintragen');

  // Eigene Einschätzung ist gekennzeichnet, nie als berechnet
  await page.locator('[aria-labelledby="pd-mode-l"]').first().click();
  await page.getByRole('option', { name: 'Selbst eingeschätzt' }).click();
  await expect(page.locator('.pd__head')).toContainText('Noch nicht eingeschätzt');
  await page.locator('#pd-metric-manual').fill('30');
  await page.locator('#pd-metric-manual').press('Enter');
  await expect(page.locator('.pd__manual')).toContainText('Selbst eingeschätzt am 10. Dez. 2026 – nicht berechnet');
  await expect(progress(page)).toHaveAttribute('aria-valuetext', 'Selbst eingeschätzt: 30 Prozent');

  // Geplant: eigene Ansicht, „Beginnen“ macht es aktiv; das Projekt dient dem Ziel „Halbmarathon laufen“
  await page.getByRole('button', { name: 'Projekte & Ziele', exact: true }).click();
  await page.locator('.tnav__item', { hasText: 'Geplant' }).click();
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page).first()).toContainText('Für Ziel');
  await expect(cards(page).first()).toContainText('Halbmarathon laufen');
  await openProject(page, 'Laufschuhe aussuchen');
  await page.locator('.pd__primary', { hasText: 'Beginnen' }).click();
  await expect(page.locator('.pd__kind')).toContainText('Aktiv');
  await page.getByRole('button', { name: 'Projekte & Ziele', exact: true }).click();
  await page.locator('.tnav__item', { hasText: 'Alle' }).click();
  await openProject(page, 'Halbmarathon laufen');
  const linked = page.locator('[aria-labelledby="pd-goal-projects-h"] .pd__note', { hasText: 'Laufschuhe aussuchen' });
  await expect(linked).toBeVisible();
  await linked.click();
  await expect(detailTitle(page)).toHaveValue('Laufschuhe aussuchen');
});

for (const width of [390, 1440]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`Projekte passen und sind barrierefrei bei ${width}px (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.addInitScript((s) => localStorage.setItem('4io-darstellung', s), scheme);
      await openDemo(page, width);
      await expect(cards(page).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      let result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(result.violations).toEqual([]);
      await openProject(page, 'Umzug vorbereiten');
      result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(result.violations).toEqual([]);
      // Ziel mit Messwert, Motivation, Erfolgskriterien (Ausbau 14.12.2026)
      await page.getByRole('button', { name: 'Projekte & Ziele', exact: true }).click();
      await openProject(page, 'Notgroschen aufbauen');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(result.violations).toEqual([]);
    });
  }
}
