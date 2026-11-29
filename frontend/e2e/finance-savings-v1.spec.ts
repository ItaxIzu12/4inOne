import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** Finanzen › Sparziele › Sparbuch in der Demo (D25): Sparbeitrag, Entnahme, Korrektur, Verlauf, Archiv; axe hell/dunkel. */
const URL = '/demo/finanzen?tab=goals';

async function setup(page: Page, mode: 'light' | 'dark' = 'light') {
  await page.addInitScript((m) => localStorage.setItem('4io-darstellung', m), mode);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: mode });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(URL);
  await expect(page.getByRole('heading', { name: 'Sparbuch' })).toBeVisible();
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

const ledger = (page: Page) => page.locator('app-finance-goal-ledger');
const euro = (text: string | null) => Number((text ?? '').replace(/[^\d,]/g, '').replace(',', '.'));

async function book(page: Page, button: string, amount: string) {
  await ledger(page).getByRole('button', { name: button }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Betrag').fill(amount);
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
}

test('Sparbeitrag, Entnahme und Korrektur ändern den Stand und erscheinen im Verlauf', async ({ page }) => {
  await setup(page);
  const value = ledger(page).locator('.metric__value').first();
  const start = euro(await value.textContent());
  await book(page, 'Sparbeitrag erfassen', '50');
  await expect(value).toHaveText(new RegExp((start + 50).toLocaleString('de-DE', { minimumFractionDigits: 2 }).replace('.', '\\.')));
  await book(page, 'Entnahme', '20');
  await expect(ledger(page).locator('.gl__row').first()).toContainText('Entnahme');
  await ledger(page).getByRole('button', { name: 'Stand korrigieren' }).click();
  const dialog = page.getByRole('dialog');
  const balance = dialog.getByLabel('Neuer Sparstand in EUR');
  await expect(balance).toHaveValue((start + 30).toLocaleString('de-DE', { minimumFractionDigits: 2 }));
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog.getByText('Der Sparstand ist unverändert.')).toBeVisible();
  await balance.fill((start + 25).toFixed(2));
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(ledger(page).locator('.gl__row').first()).toContainText('Korrektur');
  expect(euro(await value.textContent())).toBeCloseTo(start + 25, 2);
  // Sparen ist keine Ausgabe: die Ausgaben im Reiter Transaktionen bleiben gleich
});

test('Monatsrate lässt sich aus dem Sparbuch bearbeiten', async ({ page }) => {
  await setup(page);
  await ledger(page).getByRole('button', { name: 'Sparrate bearbeiten' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Sparrate pro Monat')).toBeVisible();
  await expect(dialog.getByLabel('Titel', { exact: true })).not.toHaveValue('');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toBeHidden();
});

test('zu hohe Entnahme wird erklärt, Archivieren und Zurückholen', async ({ page }) => {
  await setup(page);
  await ledger(page).getByRole('button', { name: 'Entnahme' }).click();
  await page.getByRole('dialog').getByLabel('Betrag').fill('999999');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('dialog')).toContainText('Es sind nur');
  await page.getByRole('dialog').getByRole('button', { name: 'Abbrechen' }).click();
  await ledger(page).getByRole('button', { name: 'Archivieren' }).click();
  await expect(ledger(page).getByText('Archiv (1)')).toBeVisible();
  await expect(ledger(page).getByRole('button', { name: 'Aus dem Archiv holen' })).toBeVisible();
  await ledger(page).getByRole('button', { name: 'Aus dem Archiv holen' }).click();
  await expect(ledger(page).getByRole('button', { name: 'Sparbeitrag erfassen' })).toBeVisible();
});

for (const mode of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`Sparziele ${mode} ${width}px ohne WCAG-Verstöße, auch im Buchungs-Dialog`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await setup(page, mode);
      await axe(page);
      await ledger(page).getByRole('button', { name: 'Sparbeitrag erfassen' }).click();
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
