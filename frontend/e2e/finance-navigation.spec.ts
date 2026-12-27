import { test, expect } from '@playwright/test';

/** Finanzen: Übersicht · Transaktionen · Verträge & Abos · Budgets · Sparziele. Ausgaben und Einnahmen sind Ansichten unter
 * „Transaktionen“ — dieselben Daten wie vorher, nur anders gruppiert. */
test.beforeEach(async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
});

test('five main tabs; Ausgaben and Einnahmen live under Transaktionen', async ({ page }) => {
  await page.goto('/demo/finanzen');
  await expect(page.locator('.area-tabs__list[role="tablist"] [role="tab"]')).toHaveText(['Übersicht', 'Transaktionen', 'Verträge & Abos', 'Budgets', 'Sparziele'], { useInnerText: true });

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
  await expect(page.locator('.area-tabs__list [aria-selected="true"]')).toHaveText('Transaktionen');
  await expect(page.locator('.tx-switch [aria-pressed="true"]')).toHaveText('Einnahmen');

  await page.goto('/demo/finanzen?tab=transactions&art=expenses');
  await expect(page.locator('.tx-switch [aria-pressed="true"]')).toHaveText('Ausgaben');

  // „Alle anzeigen“ unter „Letzte Transaktionen“ (Einnahmen und Ausgaben) führt zu Transaktionen › Alle
  await page.goto('/demo/finanzen');
  await page.locator('#tx-h').locator('..').getByRole('button', { name: /Alle anzeigen/ }).click();
  await expect(page.locator('.tx-switch [aria-pressed="true"]')).toHaveText('Alle');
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
    await page.getByRole('button', { name: 'Vertrag hinzufügen', exact: true }).click();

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

for (const width of [390, 1440]) {
  test(`Finanzen priorisiert Listen und führt direkt zu Budgets und Sparbüchern bei ${width} px`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-29T12:00:00'));
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/demo/finanzen?tab=transactions');
    const top = async (selector: string) => (await page.locator(selector).boundingBox())!.y;
    await expect(page.getByRole('searchbox', { name: /Transaktion/ })).toBeVisible();
    expect(await top('#all-rows')).toBeLessThan(await top('#tx-figure'));

    await page.getByRole('tab', { name: /Verträge/ }).click();
    await expect(page.getByRole('heading', { name: 'Verträge im Haushalt' })).toBeVisible();
    expect(await top('.ct-list')).toBeLessThan(await top('.ct-head'));
    await expect(page.locator('.ct-item').first()).toContainText('Nächste Zahlung');

    await page.getByRole('tab', { name: 'Budgets', exact: true }).click();
    const budgetUrl = page.url();
    const jumps = page.getByRole('navigation', { name: 'Abschnitte in Budgets' });
    await jumps.getByRole('link', { name: 'Budgets mit eigenem Zeitraum' }).click();
    await expect(page.locator('#period-budgets')).toBeFocused();
    await jumps.getByRole('link', { name: 'Kategorie-Budgets' }).click();
    await expect(page.locator('#catbudget-h')).toBeFocused();
    await expect(page).toHaveURL(budgetUrl);

    await page.getByRole('tab', { name: 'Sparziele', exact: true }).click();
    const ledgerLinks = page.getByRole('button', { name: /Sparbuch öffnen:/ });
    await expect(ledgerLinks.nth(1)).toBeVisible();
    for (const link of [ledgerLinks.nth(1), ledgerLinks.first()]) {
      const title = (await link.getAttribute('aria-label'))!.slice('Sparbuch öffnen: '.length);
      await link.click();
      // Fokus springt ans Sparbuch; genau ein Bereich heißt „Sparbuch“
      await expect(page.locator('.goal-ledger')).toBeFocused();
      const ledger = page.getByRole('region', { name: 'Sparbuch', exact: true });
      await expect(ledger).toHaveCount(1);
      await expect(ledger.locator('.gl__pick')).toContainText(title);
    }
  });
}
