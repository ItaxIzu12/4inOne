import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Travel TC2 (18.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): „Vorschläge zur Reise“ in Reise › Übersicht.
// Gebuchter Flug mit Preis, noch keine Ausgabe → erklären, die Person entscheidet. Demo-Daten (DUS → VRN Italien, 189 €).

async function go(page: Page, width = 1280) {
  await page.setViewportSize({ width, height: 900 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/reisen?trip=2');
}
const card = (page: Page) => page.locator('app-trip-suggestions-card');
async function axe(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
}

test('gebuchter Flug ohne Ausgabe: erklärt, mit einem Klick erfasst, danach im Budget', async ({ page }) => {
  await go(page);
  await expect(card(page).getByRole('heading', { name: 'Vorschläge zur Reise' })).toBeVisible();
  const item = card(page).locator('li', { hasText: '„DUS → VRN“ als Ausgabe erfassen' });
  await expect(item).toContainText('Der Flug ist gebucht und kostet 189,00 EUR');

  await item.getByRole('button', { name: 'Ich habe bezahlt – erfassen' }).click();
  await expect(card(page).getByRole('status')).toContainText('„DUS → VRN“ ist als Reiseausgabe erfasst.');
  await expect(card(page).locator('li', { hasText: '„DUS → VRN“ als Ausgabe erfassen' })).toHaveCount(0);

  await page.getByRole('tab', { name: 'Budget' }).click();
  const budget = page.locator('app-trip-budget');
  await expect(budget.locator('.exp li', { hasText: 'DUS → VRN' })).toContainText('aus Buchung');
  await expect(budget.getByTestId('budget-open')).not.toContainText('DUS → VRN');
});

test('„Im Budget ansehen“ öffnet nur den Reiter, „Ausblenden“ entfernt den Vorschlag', async ({ page }) => {
  await go(page);
  const item = card(page).locator('li', { hasText: 'DUS → VRN' });
  await item.getByRole('button', { name: 'Im Budget ansehen' }).click();
  await expect(page).toHaveURL(/tab=budget/);
  await expect(page.locator('app-trip-budget').getByTestId('budget-open')).toContainText('DUS → VRN');

  await page.getByRole('tab', { name: 'Übersicht' }).click();
  await card(page).getByRole('button', { name: '„DUS → VRN“ als Ausgabe erfassen ausblenden' }).click();
  await expect(card(page).locator('li', { hasText: 'als Ausgabe erfassen' })).toHaveCount(0);
  await expect(card(page).getByRole('status')).toContainText('ausgeblendet');
});

test('Check-in des Rückflugs als Reiseaufgabe vormerken (TC3)', async ({ page }) => {
  await go(page);
  const item = card(page).locator('li', { hasText: 'Check-in für „VRN → MUC“ vormerken' });
  await expect(item).toContainText('um 17:05 Uhr (Ortszeit Abflug)');
  await item.getByRole('button', { name: 'Als Aufgabe anlegen' }).click();
  await expect(card(page).getByRole('status')).toContainText('„Online-Check-in: VRN → MUC“ steht jetzt in der Vorbereitung');
  await expect(card(page).locator('li', { hasText: 'Check-in für' })).toHaveCount(0);

  await page.getByRole('tab', { name: 'Vorbereitung' }).click();
  await expect(page.getByText('Online-Check-in: VRN → MUC').first()).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 1280]) {
    test(`Vorschläge barrierearm und ohne Querscrollen (${theme}, ${width}px)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await go(page, width);
      await card(page).scrollIntoViewIfNeeded();
      await expect(card(page).getByRole('heading', { name: 'Vorschläge zur Reise' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await axe(page);
    });
  }
}
