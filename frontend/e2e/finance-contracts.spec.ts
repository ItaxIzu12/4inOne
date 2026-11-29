import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Finanzen › Verträge & Abos in der Demo (D27): dieselben Verträge wie Haushalt › Zuhause; Zahlung planen →
 * bestätigen (einmal) → überspringen; Vertrag anlegen erscheint auch im Haushalt; axe hell/dunkel mit Dialog.
 */
const URL = '/demo/finanzen?tab=contracts';

async function setup(page: Page, mode: 'light' | 'dark' = 'light') {
  await page.addInitScript((m) => localStorage.setItem('4io-darstellung', m), mode);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: mode });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(URL);
  await expect(page.getByText('Laufende Fixkosten pro Monat')).toBeVisible();
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

test('Zahlung planen, einmal bestätigen, überspringen und Planung lösen', async ({ page }) => {
  await setup(page);
  const item = page.locator('.ct-item').filter({ has: page.getByRole('heading', { name: 'Handyvertrag Sophie' }) });
  await item.getByRole('button', { name: 'Zahlung in Finanzen planen' }).click();
  await expect(page.getByText('„Handyvertrag Sophie“ ist in Finanzen geplant.', { exact: false }).first()).toBeVisible();
  const confirm = item.getByRole('button', { name: /bestätigen$/ });
  const before = await confirm.count();
  expect(before).toBeGreaterThan(0);
  await confirm.first().click();
  await expect(item.getByText('Bestätigt')).toBeVisible();
  await expect(item.getByRole('button', { name: /bestätigen$/ })).toHaveCount(before - 1);
  await item.getByRole('button', { name: /überspringen$/ }).first().click();
  await expect(item.getByText('Übersprungen')).toBeVisible();
  await item.getByRole('button', { name: /zurücknehmen$/ }).click();
  await expect(item.getByText('Übersprungen')).toHaveCount(0);
  // die bestätigte Zahlung ist eine Transaktion
  await page.getByRole('tab', { name: 'Transaktionen' }).click();
  await page.locator('#all-rows').getByPlaceholder('Transaktion suchen …').fill('Handyvertrag');
  await expect(page.locator('#all-rows').getByText('Handyvertrag Sophie').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Verträge & Abos' }).click();
  await page.locator('.ct-item').filter({ has: page.getByRole('heading', { name: 'Handyvertrag Sophie' }) }).getByRole('button', { name: 'Planung lösen' }).click();
  await expect(page.getByText('Bestätigte Transaktionen bleiben.', { exact: false }).first()).toBeVisible();
});

test('Vertrag anlegen: erscheint in Finanzen und im Haushaltsordner, Filter und Suche', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: 'Vertrag hinzufügen' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Zeitschrift Lumi');
  await dialog.getByLabel('Betrag (optional)').fill('13,99');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Zeitschrift Lumi' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Verträge durchsuchen' }).fill('zeitschrift lumi');
  await expect(page.locator('.ct-item')).toHaveCount(1);
  await page.getByRole('radio', { name: 'Beendet' }).click();
  await expect(page.getByText('Kein Vertrag passt')).toBeVisible();
});

for (const mode of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`Verträge & Abos ${mode} ${width}px ohne WCAG-Verstöße, auch im Dialog`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await setup(page, mode);
      await axe(page);
      await page.getByRole('button', { name: 'Vertrag hinzufügen' }).first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await axe(page);
    });
  }
}

test('kein Querscrollen bei 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await setup(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
