import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Home Phase 09: Haushaltsübersicht als handlungsorientiertes Dashboard in der Demo (gleiche Regeln wie backend
// haushalt/dashboard.py, docs/home/HOME_DASHBOARD.md). Persistenz, Rechte, Isolation und API-Fehler gegen die echte
// Datenbank: e2e-fullstack/haushalt-dashboard-phase09.spec.ts.

async function open(page: Page, width = 1280, dark = false) {
  if (dark) await page.addInitScript(() => localStorage.setItem('4io-darstellung', 'dark'));
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: dark ? 'dark' : 'light' });
  await page.setViewportSize({ width, height: 900 });
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt');
  await expect(page.locator('.hero')).toBeVisible();
}

const axe = async (page: Page, scope: string) =>
  (await new AxeBuilder({ page }).include(scope).withTags(['wcag2a', 'wcag2aa']).analyze()).violations;

const card = (page: Page, heading: string) => page.locator('section', { has: page.getByRole('heading', { name: new RegExp(`^${heading}`) }) });

test('the overview answers today, shopping, pantry and inventory with real demo data', async ({ page }) => {
  await open(page);
  await expect(page.locator('#hero-h')).toContainText('3 Aufgaben offen');
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
  await expect(page.locator('#progress-h')).toHaveText('2 von 5 erledigt');
  await expect(page.getByRole('navigation', { name: 'Schnellaktionen' }).getByRole('button')).toHaveText(['Aufgabe', 'Einkaufsartikel', 'Vorrat erfassen', 'Gegenstand']);
  await expect(card(page, 'Heute').locator('.task__name')).toHaveText(['Pflanzen gießen', 'Bad putzen', 'Winterreifen-Termin vereinbaren']);
  await expect(card(page, 'Anstehende Routinen')).toContainText('Müll rausbringen');
  await expect(card(page, 'Einkaufslisten')).toContainText('Zuletzt verwendet');
  const pantry = card(page, 'Vorräte');
  await expect(pantry).toContainText('Verbrauchsdatum');
  await expect(pantry).toContainText('Aufgebraucht');
  await expect(card(page, 'Inventar & Wartung')).toContainText('Sieb und Filter reinigen');
  expect(await axe(page, 'app-uebersicht-tab')).toEqual([]);
});

test('completing a task updates list and progress after the answer', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Bad putzen als erledigt markieren' }).click();
  await expect(page.locator('#progress-h')).toHaveText('3 von 5 erledigt');
  await expect(card(page, 'Heute').locator('.task__name')).not.toContainText(['Bad putzen']);
});

test('quick actions open the existing forms and the overview refreshes', async ({ page }) => {
  await open(page);
  await page.getByRole('navigation', { name: 'Schnellaktionen' }).getByRole('button', { name: 'Aufgabe' }).click();
  const taskForm = page.getByRole('dialog', { name: 'Neue Aufgabe' });
  await taskForm.getByLabel('Was ist zu tun?').fill('Blumen umtopfen');
  await taskForm.getByRole('button', { name: 'Speichern' }).click();
  await expect(card(page, 'Heute').locator('.task__name')).toContainText(['Blumen umtopfen']);
  await expect(page.locator('#progress-h')).toHaveText('2 von 6 erledigt');

  await page.getByRole('navigation', { name: 'Schnellaktionen' }).getByRole('button', { name: 'Einkaufsartikel' }).click();
  const itemForm = page.getByRole('dialog', { name: 'Einkaufsartikel hinzufügen' });
  await itemForm.getByLabel('Artikel').fill('Haferflocken');
  await itemForm.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(page.locator('.dash-preview')).toContainText('Haferflocken');

  await page.getByRole('navigation', { name: 'Schnellaktionen' }).getByRole('button', { name: 'Gegenstand' }).click();
  await expect(page.getByRole('dialog', { name: 'Neuer Gegenstand' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('navigation', { name: 'Schnellaktionen' }).getByRole('button', { name: 'Vorrat erfassen' }).click();
  await expect(page.getByRole('tab', { name: /Vorräte/, selected: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('pantry actions: put on the list once, consume in the stock dialog', async ({ page }) => {
  await open(page);
  const pantry = card(page, 'Vorräte');
  await pantry.getByRole('button', { name: 'Auf die Liste: Kaffee' }).click();
  await expect(page.getByText('„Kaffee“ steht auf „Wocheneinkauf“.')).toBeVisible();
  await expect(pantry.getByRole('button', { name: 'Auf die Liste: Kaffee' })).toHaveCount(0);
  await pantry.getByRole('button', { name: 'Verbrauchen: Milch' }).click();
  const dialog = page.getByRole('dialog', { name: 'Milch verbrauchen' });
  await expect(dialog).toBeVisible();
  expect(await axe(page, 'app-modal-form')).toEqual([]);
  await dialog.getByRole('button', { name: 'Alles', exact: true }).click();
  await dialog.getByRole('button', { name: 'Verbrauchen' }).click();
  await expect(page.getByText(/^Milch: Verbrauch/)).toBeVisible();
});

test('cards lead to the linked records: item detail, shopping mode, room', async ({ page }) => {
  await open(page);
  await card(page, 'Inventar & Wartung').getByRole('button', { name: /Sieb und Filter reinigen/ }).click();
  await expect(page.getByRole('dialog', { name: 'Geschirrspüler' })).toBeVisible();
  await expect(page).toHaveURL(/tab=inventar.*gegenstand=/);
  await page.keyboard.press('Escape');

  await page.getByRole('tab', { name: /Übersicht/ }).click();
  await page.getByRole('button', { name: /Einkaufsmodus starten/ }).click();
  await expect(page.getByRole('tab', { name: /Einkauf/, selected: true })).toBeVisible();
  const list = page.getByRole('region', { name: 'Wocheneinkauf' });
  const leave = list.getByRole('button', { name: 'Beenden', exact: true }); // gibt es nur im Einkaufsmodus
  await expect(leave).toBeVisible();
  await leave.click();

  await page.getByRole('tab', { name: /Übersicht/ }).click();
  await page.locator('.room', { hasText: 'Wohnzimmer' }).click();
  await expect(page.getByRole('tab', { name: /Aufgaben/, selected: true })).toBeVisible();
});

test('narrow and dark: no horizontal scrolling, accessible at 390 px', async ({ page }) => {
  await open(page, 390, true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(await axe(page, 'app-uebersicht-tab')).toEqual([]);
});
