import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** Finanzen › Budgets › Budgets mit eigenem Zeitraum in der Demo (D28): anlegen, Fortschritt, Verlauf, bearbeiten, löschen; axe. */
const URL = '/demo/finanzen?tab=budgets';

async function setup(page: Page, mode: 'light' | 'dark' = 'light') {
  await page.addInitScript((m) => localStorage.setItem('4io-darstellung', m), mode);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: mode });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(URL);
  await expect(page.getByRole('heading', { name: 'Budgets mit eigenem Zeitraum' })).toBeVisible();
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

async function create(page: Page, title: string, amount: string) {
  await page.getByRole('button', { name: 'Budget mit Zeitraum' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(title);
  await dialog.getByLabel('Betrag').fill(amount);
  await dialog.getByRole('button', { name: 'Lebensmittel' }).click();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
}

test('anlegen, Fortschritt in Worten, Verlauf, bearbeiten und löschen', async ({ page }) => {
  await setup(page);
  await create(page, 'Lebensmittel-Woche', '150');
  const item = page.locator('app-finance-period-budgets li').filter({ hasText: 'Lebensmittel-Woche' });
  await expect(item.getByRole('progressbar', { name: 'Budget Lebensmittel-Woche' })).toBeVisible();
  await expect(item).toContainText(/übrig|darüber/);
  await expect(item.locator('app-status-label')).toHaveText(/Im Rahmen|Bald erreicht|Mit Geplantem darüber|Überschritten/);
  await item.getByRole('button', { name: 'Verlauf' }).click();
  await expect(item.getByRole('img')).toHaveAttribute('aria-label', /verbraucht/);
  await item.getByRole('button', { name: 'Lebensmittel-Woche bearbeiten' }).click();
  await page.getByRole('dialog').getByLabel('Betrag').fill('10');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(item.locator('app-status-label')).toHaveText(/Überschritten|Mit Geplantem darüber|Bald erreicht/);
  await item.getByRole('button', { name: 'Lebensmittel-Woche bearbeiten' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByText('Noch kein Budget mit Zeitraum')).toBeVisible();
});

test('Pflichtfelder werden im Dialog erklärt', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: 'Budget mit Zeitraum' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('dialog')).toContainText('Gib dem Budget einen Namen.');
  await expect(page.getByRole('dialog')).toContainText('Bitte einen Betrag über 0 eingeben.');
});

for (const mode of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`Budgets ${mode} ${width}px ohne WCAG-Verstöße, mit Budget und Dialog`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await setup(page, mode);
      await create(page, 'Urlaub', '400');
      await page.locator('app-finance-period-budgets').getByRole('button', { name: 'Verlauf' }).click();
      await axe(page);
      await page.getByRole('button', { name: 'Budget mit Zeitraum' }).click();
      const dialog = page.getByRole('dialog');
      const assignment = dialog.getByRole('radiogroup', { name: 'Zuordnung' });
      await expect(assignment.getByRole('radio', { name: 'Ohne', checked: true }).locator('.seg__check')).toBeVisible();
      await assignment.getByRole('radio', { name: 'Reise' }).click();
      await expect(assignment.getByRole('radio', { name: 'Reise', checked: true }).locator('.seg__check')).toBeVisible();
      await expect(dialog.getByText('Reise wählen')).toBeVisible();
      await assignment.getByRole('radio', { name: 'Haushalt' }).click();
      await expect(assignment.getByRole('radio', { name: 'Haushalt', checked: true }).locator('.seg__check')).toBeVisible();
      await expect(dialog.getByLabel('Name')).toHaveAttribute('placeholder', 'z. B. Umzug');
      await expect(dialog.getByText('Reise wählen')).toHaveCount(0);
      await axe(page);
    });
  }
}

test('kein Querscrollen bei 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await setup(page);
  await create(page, 'Urlaub', '400');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
