import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Reisen › Reisebudget (05.12.2026, docs/travel/TRAVEL_BUDGET.md): gebuchte Kosten, die noch keine Ausgabe sind,
// als Ausgabe übernehmen; Prognose „Mit Gebuchtem“ bleibt dabei gleich, nichts zählt doppelt. Demo-Daten.

async function go(page: Page, width = 1440, height = 900) {
  await page.setViewportSize({ width, height });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/reisen?trip=2&tab=budget');
}
async function axe(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
}
const budget = (page: Page) => page.locator('app-trip-budget');
const open = (page: Page) => budget(page).getByTestId('budget-open');

for (const width of [390, 1440]) {
  test(`Gebucht, noch nicht erfasst → als Ausgabe übernehmen (${width} px)`, async ({ page }) => {
    await go(page, width);
    await expect(open(page).locator('li')).toHaveCount(2);
    await expect(open(page).locator('li').first()).toContainText('Mietwagen');
    await expect(open(page).locator('li').first()).toContainText('310,00 €');
    await expect(open(page)).toContainText('Malcesine → Limone');
    await expect(budget(page)).toContainText('pro Reisetag (15 Tage)');
    const outlook = budget(page).getByTestId('budget-outlook');
    const before = await outlook.textContent();
    const spentBefore = await budget(page).locator('.kpis > div').nth(1).locator('dd').first().textContent();

    await open(page).getByRole('button', { name: 'Als Ausgabe übernehmen: Mietwagen' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('expense-source')).toContainText('Aus der Buchung „Mietwagen“');
    await expect(dialog.locator('#expense-title')).toHaveValue('Mietwagen');
    await expect(dialog.locator('#expense-amount')).toHaveValue('310,00');
    await expect(dialog.getByRole('group', { name: 'Kategorie' }).getByRole('button', { name: 'Transport' })).toHaveAttribute('aria-pressed', 'true');
    await axe(page);
    await page.locator('app-modal-form form').evaluate((f: HTMLFormElement) => f.requestSubmit());
    await expect(dialog).toHaveCount(0);

    // Aus „offen“ wird „ausgegeben“: Prognose unverändert, Ausgegeben höher, Zeile mit Herkunft
    await expect(open(page).locator('li')).toHaveCount(1);
    await expect(outlook).toHaveText(before ?? '');
    await expect(budget(page).locator('.kpis > div').nth(1).locator('dd').first()).not.toHaveText(spentBefore ?? '');
    await expect(budget(page).locator('.exp li', { hasText: 'Mietwagen' })).toContainText('aus Buchung');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await axe(page);
  });
}
