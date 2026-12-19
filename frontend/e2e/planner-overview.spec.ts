import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Planner Phase 04 (docs/planner/04-overview.md): Übersicht als Tageszentrale – Agenda, Tagesfokus, Aufgaben,
// Demnächst, Notizen, Projekte, Schnell anlegen. Demo-Daten (In-Memory) bzw. nachgebaute API für Fehlerfälle.

test.describe('Übersicht in der Demo', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('http://localhost:8000/api/**', (route) => route.abort());
    // Fester Vormittag: der Zahnarzt (16:00) kommt noch, nichts ist „vorbei“
    await page.clock.setFixedTime(new Date('2026-12-09T10:00:00'));
  });

  test('Tagesfokus: zwei gewählt, eine dritte dazu, dann ist Schluss; Abhaken zählt mit', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/demo/organisation');
    const focus = page.locator('section[aria-labelledby="focus-h"]');
    await expect(focus.locator('app-planner-task-row')).toHaveCount(2);
    await expect(focus).toContainText('0 von 2 erledigt');
    await focus.getByRole('button', { name: /Aufgabe wählen/ }).click();
    // Vorschläge: Überfälliges zuerst
    await expect(focus.locator('.focus-pick__option').first()).toContainText('Steuerunterlagen sortieren');
    await focus.locator('.focus-pick__option').first().click();
    await expect(focus.locator('app-planner-task-row')).toHaveCount(3);
    await expect(focus).toContainText('Drei Aufgaben sind genug');
    // die gewählte Aufgabe steht nicht noch einmal unter „Aufgaben“
    await expect(page.locator('section[aria-labelledby="day-tasks-h"]')).not.toContainText('Steuerunterlagen sortieren');
    await focus.getByRole('button', { name: 'Präsentation vorbereiten erledigen' }).click();
    await expect(focus).toContainText('1 von 3 erledigt');
    // herausnehmen gibt den Platz wieder frei, die Aufgabe bleibt
    await focus.getByRole('button', { name: 'Steuerunterlagen sortieren aus dem Tagesfokus nehmen' }).click();
    await expect(focus.locator('app-planner-task-row')).toHaveCount(2);
    await expect(page.locator('section[aria-labelledby="day-tasks-h"]')).toContainText('Steuerunterlagen sortieren');
  });

  test('Agenda, Demnächst mit Herkunft, Notizen und Projekte führen in die Unterseiten', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/demo/organisation');
    const agenda = page.locator('section[aria-labelledby="line-h"]');
    // Planner Phase 06: eingeplante Arbeitszeit (Zeitblock „Präsentation vorbereiten“, 14 Uhr) steht mit im Tagesablauf
    await expect(agenda.locator('.line__event b')).toHaveText(['Präsentation vorbereiten', 'Zahnarzt', 'Badminton']);
    const soon = page.locator('section[aria-labelledby="soon-h"]');
    await expect(soon.locator('.soon__item').first()).toContainText('übermorgen');
    await expect(soon).toContainText('Aufgabe');
    await expect(page.locator('section[aria-labelledby="recent-h"] .recent__item')).toHaveCount(3);
    await expect(page.locator('section[aria-labelledby="proj-h"]')).toContainText('Zieldatum überschritten');
    await page.locator('section[aria-labelledby="proj-h"]').getByRole('button', { name: /^Alle/ }).click();
    await expect(page.locator('#org-tab-projects')).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Übersicht', exact: true }).click();
    await agenda.getByRole('button', { name: 'Kalender öffnen' }).click();
    await expect(page.locator('#org-tab-calendar')).toHaveAttribute('aria-selected', 'true');
  });

  test('Schnell anlegen: Aufgabe für heute, Ziel, Notiz direkt; Termin öffnet das Formular mit Titel', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/demo/organisation');
    const quick = page.locator('app-planner-quick-create');
    const field = quick.getByRole('textbox');
    await field.fill('Müll rausbringen');
    await field.press('Enter');
    await expect(page.locator('section[aria-labelledby="day-tasks-h"]')).toContainText('Müll rausbringen');
    await quick.getByRole('radio', { name: 'Ziel' }).click();
    await expect(field).toHaveAttribute('placeholder', /Ziel/);
    await field.fill('Mehr lesen');
    await field.press('Enter');
    await expect(page.locator('.ov-quick__done')).toContainText('Ziel „Mehr lesen“ angelegt');
    await expect(page.locator('section[aria-labelledby="proj-h"] .count')).toHaveText('5'); // vier aktive in der Demo + das neue
    await quick.getByRole('radio', { name: 'Notiz' }).click();
    await expect(field).toHaveAttribute('placeholder', /Notiz/);
    await field.fill('Ideen für Weihnachten');
    await field.press('Enter');
    await expect(page.locator('section[aria-labelledby="recent-h"] .recent__item').first()).toContainText('Ideen für Weihnachten');
    await quick.getByRole('radio', { name: 'Termin' }).click();
    await expect(field).toHaveAttribute('placeholder', /Termin/);
    await field.fill('Friseur');
    await field.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Termin hinzufügen' })).toBeVisible();
    await expect(dialog.getByLabel('Titel')).toHaveValue('Friseur');
  });

  for (const width of [390, 1440]) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`passt und ist barrierefrei bei ${width}px (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.addInitScript((s) => localStorage.setItem('4io-darstellung', s), scheme);
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/demo/organisation');
        await expect(page.locator('section[aria-labelledby="focus-h"] app-planner-task-row')).toHaveCount(2);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        // Reihenfolge: Agenda vor Fokus vor Aufgaben vor Demnächst (Handy untereinander, Rechner zwei Spalten)
        const top = async (id: string) => (await page.locator(`section[aria-labelledby="${id}"]`).boundingBox())!.y;
        expect(await top('line-h')).toBeLessThanOrEqual(await top('focus-h'));
        expect(await top('focus-h')).toBeLessThan(await top('day-tasks-h'));
        expect(await top('day-tasks-h')).toBeLessThan(await top('soon-h'));
        const result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(result.violations).toEqual([]);
      });
    }
  }
});

/** Angemeldet mit nachgebauter API: leere Listen, Fokus und verbundene Einträge einstellbar. */
async function mockApi(page: Page, focus: (method: string, attempt: number) => { status: number; json?: unknown }) {
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 'test' } }));
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 'test', user: { name: 'Mira', email: 'mira@example.com' } } }));
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true } }));
  await page.route('**/api/v1/notifications/**', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/onboarding/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/v1/connections/**', (r) => r.fulfill({ json: [] }));
  const tasks = [{ id: 7, title: 'Rechnung zahlen', description: '', due_date: '2026-12-01', due_time: null, priority: 'HIGH', status: 'OPEN', project: '' }];
  await page.route('**/api/v1/organisation/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/tasks/')) return r.fulfill({ json: tasks });
    return r.fulfill({ json: [] });
  });
  let attempt = 0;
  await page.route('**/api/v1/organisation/focus/**', (r) => {
    const answer = focus(r.request().method(), attempt++);
    return r.fulfill({ status: answer.status, json: answer.json ?? {} });
  });
}

test('API-Fehler: Fokus mit „Erneut versuchen“, abgelehnte Wahl mit der Meldung des Servers', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-09T10:00:00'));
  await mockApi(page, (method, attempt) =>
    method === 'GET' ? (attempt === 0 ? { status: 500 } : { status: 200, json: [] }) : { status: 400, json: { task_id: ['Höchstens 3 Aufgaben im Tagesfokus.'] } },
  );
  await page.goto('/organisation');
  const focus = page.locator('section[aria-labelledby="focus-h"]');
  await expect(focus.getByRole('alert')).toContainText('Tagesfokus nicht geladen');
  await focus.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(focus).toContainText('Wähle bis zu drei Aufgaben');
  await focus.getByRole('button', { name: /Aufgabe wählen/ }).click();
  await focus.locator('.focus-pick__option', { hasText: 'Rechnung zahlen' }).click();
  await expect(focus.getByRole('alert')).toContainText('Höchstens 3 Aufgaben im Tagesfokus.');
  // überfällige Aufgabe steht in der Übersicht unter „Überfällig“
  await expect(page.locator('section[aria-labelledby="day-tasks-h"] .task-group--late')).toBeVisible();
});
