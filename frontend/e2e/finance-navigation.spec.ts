import { test, expect } from '@playwright/test';

/** Finanzen: Übersicht · Transaktionen · Verträge & Abos · Budgets · Sparziele. Ausgaben und Einnahmen sind Ansichten unter
 * „Transaktionen“ — dieselben Daten wie vorher, nur anders gruppiert. */
test.beforeEach(async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
});

test('five main tabs; Ausgaben and Einnahmen live under Transaktionen', async ({ page }) => {
  await page.goto('/demo/finanzen');
  await expect(page.locator('.tabs[role="tablist"] [role="tab"]')).toHaveText(['Übersicht', 'Transaktionen', 'Verträge & Abos', 'Budgets', 'Sparziele'], { useInnerText: true });

  await page.getByRole('tab', { name: 'Transaktionen', exact: true }).click();
  const kinds = page.locator('.tx-switch button');
  await expect(kinds).toHaveText(['Alle', 'Ausgaben', 'Einnahmen', 'Geplant']);
  await expect(page.locator('.tx-switch [aria-pressed="true"]')).toHaveText('Alle');
  // Alle: Einnahmen und Ausgaben in einer Liste; Sparbeiträge sind keine Buchungen
  const rows = page.locator('#all-rows .transaction');
  await expect(page.locator('#all-rows-h')).toContainText('Alle Transaktionen');
  await expect(rows.filter({ hasText: '−' }).first()).toBeVisible();
  // die Einnahme „Gehalt“ steht in derselben Liste
  await page.getByPlaceholder('Transaktion suchen …').fill('Gehalt');
  await expect(rows.filter({ hasText: '+' }).first()).toContainText('Gehalt');
  await page.getByPlaceholder('Transaktion suchen …').fill('');
  await expect(page.getByRole('button', { name: 'Transaktion erfassen', exact: true })).toBeVisible();

  await kinds.filter({ hasText: 'Einnahmen' }).click();
  await expect(page.locator('#all-rows-h')).toContainText('Alle Einnahmen');
  await expect(rows.filter({ hasText: '−' })).toHaveCount(0);
  // Eine feste Hauptaktion im ganzen Bereich: „+ Transaktion“ (auf „Einnahmen“ mit vorausgewählter Einnahme).
  await expect(page.getByRole('button', { name: 'Transaktion erfassen', exact: true })).toBeVisible();

  await kinds.filter({ hasText: 'Ausgaben' }).click();
  await expect(page.locator('#all-rows-h')).toContainText('Alle Ausgaben');
  await expect(rows.filter({ hasText: '+' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Transaktion erfassen', exact: true })).toBeVisible();
});

test('old links to the former tabs still land in the right place', async ({ page }) => {
  await page.goto('/demo/finanzen?tab=income');
  await expect(page.locator('.tabs [aria-selected="true"]')).toHaveText('Transaktionen');
  await expect(page.locator('.tx-switch [aria-pressed="true"]')).toHaveText('Einnahmen');

  await page.goto('/demo/finanzen?tab=transactions&art=expenses');
  await expect(page.locator('.tx-switch [aria-pressed="true"]')).toHaveText('Ausgaben');

  // „Alle anzeigen“ in der Übersicht führt zu Transaktionen › Ausgaben
  await page.goto('/demo/finanzen');
  await page.locator('#tx-h').locator('..').getByRole('button', { name: /Alle anzeigen/ }).click();
  await expect(page.locator('.tx-switch [aria-pressed="true"]')).toHaveText('Ausgaben');
});

test('Reiterkopf folgt der Ansicht und Vertragsdialog zeigt Aktionssymbole', async ({ page }) => {
  await page.goto('/demo/finanzen');
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('Finanzen');

  for (const label of ['Transaktionen', 'Budgets', 'Sparziele', 'Verträge & Abos']) {
    await page.getByRole('tab', { name: label, exact: true }).click();
    await expect(title).toHaveText(label);
  }

  await page.locator('.domain-heading').getByRole('button', { name: 'Vertrag hinzufügen' }).click();
  const dialog = page.getByRole('dialog');
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  const cancel = dialog.getByRole('button', { name: 'Abbrechen', exact: true });
  await expect(save.locator('app-icon svg')).toBeVisible();
  await expect(cancel.locator('app-icon svg')).toBeVisible();
  await cancel.click();
  await expect(dialog).toBeHidden();
});

for (const width of [390, 1440]) {
  test('Vertragsdialog behält Titel und Schließen beim Scrollen bei ' + width + ' px', async ({ page }) => {
    await page.setViewportSize({ width, height: 560 });
    await page.goto('/demo/finanzen?tab=contracts');
    await page.getByRole('tabpanel').getByRole('button', { name: 'Vertrag hinzufügen', exact: true }).click();

    const dialog = page.getByRole('dialog', { name: 'Vertrag hinzufügen' });
    const title = dialog.getByRole('heading', { name: 'Vertrag hinzufügen' });
    const close = dialog.getByRole('button', { name: 'Schließen', exact: true });
    await expect(title).toBeInViewport();
    await expect(close).toBeInViewport();

    const scrollArea = dialog.locator('.modal-scroll');
    await scrollArea.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await expect.poll(() => scrollArea.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(title).toBeInViewport();
    await expect(close).toBeInViewport();
    await close.click();
    await expect(dialog).toBeHidden();
  });
}
