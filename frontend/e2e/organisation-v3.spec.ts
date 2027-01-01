import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Organisation in der neuen Navigation (docs/DESIGN_SYSTEM.md): Kalenderblatt, Formulare, Aufgabenliste in der Demo.
// Serien, Zeitzonen, Erinnerungen und geteilte Kalender gegen die echte Datenbank: e2e-fullstack/organisation-v3.spec.ts.
async function open(page: Page, width = 1280, mode: 'light' | 'dark' = 'light', tab = 'today') {
  await page.addInitScript((m) => {
    localStorage.setItem('lumiknot-navigation', 'v3');
    localStorage.setItem('4io-darstellung', m);
  }, mode);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: mode });
  await page.setViewportSize({ width, height: 844 });
  await page.clock.setFixedTime(new Date('2026-12-17T10:00:00'));
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(`/demo/organisation?tab=${tab}`);
  await expect(tab === 'today' ? day(page).locator('.event').first() : page.locator('app-planner-task-row').first()).toBeVisible();
}
const day = (page: Page) => page.getByRole('region', { name: /Dezember 2026/ });
const todo = (page: Page) => page.getByRole('region', { name: 'Zu tun' });

test('the calendar page shows today, every task stands there once', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('heading', { name: 'Heute, Donnerstag, 17. Dezember 2026' })).toBeVisible();
  await expect(day(page).locator('.event')).toHaveCount(3);
  await expect(todo(page)).toContainText('3 Aufgaben offen, eine ist überfällig');
  await expect(todo(page)).toContainText('Seit 2 Tagen überfällig');
  await expect(page.locator('app-org-leaf').getByText('Präsentation vorbereiten', { exact: true })).toHaveCount(1);
  await expect(page.getByRole('tab')).toHaveCount(5);
});

test('turn the page by keyboard and come back to today', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Nächster Tag' }).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /^Montag, 21. Dezember/ })).toBeVisible();
  await expect(day(page)).toContainText('Teammeeting');
  await expect(day(page)).toContainText('Kalender von Lena');
  await page.getByRole('button', { name: 'Zurück zu heute' }).click();
  await expect(day(page)).toContainText('Zahnarzt');
});

test('a new event needs only a title; the rest is one tap away', async ({ page }) => {
  await open(page, 390);
  await page.getByRole('button', { name: 'Nächster Tag' }).click();
  await day(page).getByRole('button', { name: 'Termin hinzufügen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('18.12.2026')).toBeVisible();
  await expect(dialog.getByText('Ort', { exact: true })).toHaveCount(0);
  const reminder = dialog.getByRole('button', { name: /^Erinnerung/ });
  await expect(reminder).toContainText('Keine');
  await reminder.click();
  await dialog.getByRole('button', { name: '1 Std. vorher' }).click();
  await expect(reminder).toContainText('1 Std. vorher');
  await dialog.getByRole('button', { name: /Ort, Kategorie/ }).click();
  await expect(dialog.getByRole('combobox', { name: 'Ort' })).toBeFocused();
  await dialog.locator('#entry-title').fill('Elternabend');
  await dialog.getByRole('button', { name: 'Termin speichern' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(day(page)).toContainText('Elternabend');
});

test('a series asks in plain words and starts with the single date', async ({ page }) => {
  await open(page);
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Nächster Tag' }).click();
  await day(page).getByRole('button', { name: /Teammeeting/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('radio', { name: /Nur Montag, 21. Dezember/ })).toBeChecked();
  await expect(dialog.getByText('Wiederholen', { exact: true })).toHaveCount(0);
  await dialog.getByRole('radio', { name: /Alle Termine der Serie/ }).check();
  await expect(dialog.getByText('Wiederholen', { exact: true })).toBeVisible();
});

test('task list: three views first, grouped by urgency, tools on request', async ({ page }) => {
  await open(page, 390, 'light', 'tasks');
  const nav = page.getByRole('navigation', { name: 'Aufgaben-Ansichten' });
  await expect(nav.getByRole('button', { name: 'Inbox' })).toBeHidden();
  await nav.getByRole('button', { name: 'Mehr' }).click();
  await expect(nav.getByRole('button', { name: 'Inbox' })).toBeVisible();
  await nav.getByRole('button', { name: /^Alle/ }).click();
  for (const group of ['Überfällig', 'Demnächst', 'Ohne Datum']) await expect(page.locator('app-org-tasks').getByRole('heading', { name: group })).toBeVisible();
  await page.getByRole('button', { name: 'Suchen und ordnen' }).click();
  await page.getByRole('searchbox').fill('Geschenk');
  await expect(page.locator('app-org-tasks app-planner-task-row, app-org-tasks .row').filter({ hasText: 'Geschenk kaufen' }).first()).toBeVisible();
  await expect(page.getByText('Arzttermin vereinbaren')).toHaveCount(0);
});

test('without the switch the previous overview stays', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/organisation');
  await expect(page.locator('app-org-today')).toBeVisible();
  await expect(page.locator('app-planner-quick-create')).toBeVisible();
  await expect(page.locator('app-org-leaf')).toHaveCount(0);
});

for (const [width, mode] of [[1280, 'light'], [768, 'dark'], [390, 'light'], [320, 'dark']] as const) {
  for (const tab of ['today', 'tasks']) {
    test(`${tab} ${width} px ${mode}: no overflow, reachable targets, no axe findings`, async ({ page }) => {
      await open(page, width, mode, tab);
      const check = async (scope: string) => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
        expect((await new AxeBuilder({ page }).include(scope).withTags(['wcag2a', 'wcag2aa']).analyze()).violations.map((v) => [v.id, v.nodes.map((n) => n.target.join(' '))])).toEqual([]);
      };
      const root = tab === 'today' ? 'app-org-leaf' : 'app-org-tasks';
      await check(root);
      if (tab === 'tasks') return;
      const small = await page.locator(root).evaluate((p) => [...p.querySelectorAll('button')].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && (r.height < 43.5 || r.width < 43.5);
      }).map((b) => b.getAttribute('aria-label') || b.textContent?.trim()));
      expect(small).toEqual([]);
      await day(page).getByRole('button', { name: 'Termin hinzufügen' }).click();
      await page.getByRole('dialog').getByRole('button', { name: /Ort, Kategorie/ }).click();
      await check('[role=dialog]');
    });
  }
}
