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
    // Hinflug DUS → VRN (189 €, seit Travel TC2 mit Preis) und Mietwagen am selben Tag, die Fähre später
    await expect(open(page).locator('li')).toHaveCount(3);
    await expect(open(page).locator('li', { hasText: 'Mietwagen' })).toContainText('310,00 €');
    await expect(open(page).locator('li', { hasText: 'DUS → VRN' })).toContainText('189,00 €');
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
    await expect(open(page).locator('li')).toHaveCount(2);
    await expect(outlook).toHaveText(before ?? '');
    await expect(budget(page).locator('.kpis > div').nth(1).locator('dd').first()).not.toHaveText(spentBefore ?? '');
    await expect(budget(page).locator('.exp li', { hasText: 'Mietwagen' })).toContainText('aus Buchung');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await axe(page);
  });
}

// Budget & Finanzen (08.12.2026, docs/travel/TRAVEL_BUDGET_SYSTEM.md): Stornokosten, Erstattungen, eigener Kurs.
test('Storniert mit Stornokosten → nur die Gebühr ist offen und wird einmal übernommen', async ({ page }) => {
  await go(page);
  await page.goto('/demo/reisen?trip=2&tab=buchungen');
  await page.getByRole('button', { name: 'Mietwagen bearbeiten' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('#booking-fee')).toHaveCount(0);
  await dialog.locator('#booking-status').click();
  await page.getByRole('option', { name: 'Storniert' }).click();
  await dialog.locator('#booking-fee').fill('45');
  await axe(page);
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole('tab', { name: 'Budget' }).click();
  await expect(open(page).locator('li', { hasText: 'Stornokosten: Mietwagen' })).toContainText('45,00 €');
  await expect(open(page)).not.toContainText('310,00 €');
  await open(page).getByRole('button', { name: 'Als Ausgabe übernehmen: Stornokosten: Mietwagen' }).click();
  await expect(page.getByRole('dialog').locator('#expense-amount')).toHaveValue('45,00');
  await page.locator('app-modal-form form').evaluate((f: HTMLFormElement) => f.requestSubmit());
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(open(page)).not.toContainText('Stornokosten');
  await expect(budget(page).locator('.exp li', { hasText: 'Stornokosten: Mietwagen' })).toContainText('aus Buchung');
});

for (const width of [390, 1440]) {
  test(`Erstattung zu einer Ausgabe zählt negativ, nie mehr als bezahlt (${width} px)`, async ({ page }) => {
    await go(page, width);
    await budget(page).getByRole('button', { name: 'Ausgabe hinzufügen' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: 'Erstattung' }).click();
    await dialog.locator('app-select[formcontrolname=refund_of] button').click();
    await page.getByRole('option', { name: /Flüge \(Anzahlung\)/ }).click();
    await expect(dialog).toContainText('Kategorie wie die Ausgabe: Transport');
    await dialog.locator('#expense-title').fill('Rückzahlung Airline');
    await dialog.locator('#expense-amount').fill('700');
    await page.locator('app-modal-form form').evaluate((f: HTMLFormElement) => f.requestSubmit());
    await expect(dialog).toContainText('Mehr als bezahlt: höchstens noch 600,00 EUR erstattbar.');
    await dialog.locator('#expense-amount').fill('100');
    await axe(page);
    await page.locator('app-modal-form form').evaluate((f: HTMLFormElement) => f.requestSubmit());
    await expect(dialog).toHaveCount(0);

    await expect(budget(page).getByTestId('budget-refunds')).toContainText('100 € zurückbekommen');
    const refund = budget(page).locator('.exp li', { hasText: 'Rückzahlung Airline' });
    await expect(refund).toContainText('Erstattung zu „Flüge (Anzahlung)“');
    await expect(refund).toContainText('+ 100,00 €');
    await expect(budget(page).locator('.exp li', { hasText: 'Flüge (Anzahlung)' }).last()).toContainText('davon 100,00 € erstattet');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await axe(page);
  });
}

test('Eigener Kurs bei fremder Währung: gespeichert mit Quelle und Datum', async ({ page }) => {
  await go(page);
  await budget(page).getByRole('button', { name: 'Ausgabe hinzufügen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('#expense-rate')).toHaveCount(0);
  await dialog.locator('#expense-title').fill('Wechselstube');
  await dialog.locator('#expense-amount').fill('100');
  await dialog.locator('app-select[formcontrolname=currency] button').click();
  await page.getByRole('option', { name: /^CHF/ }).click();
  await dialog.locator('#expense-rate').fill('0,0');
  await page.locator('app-modal-form form').evaluate((f: HTMLFormElement) => f.requestSubmit());
  await expect(dialog.locator('app-field', { has: page.locator('#expense-rate') })).toContainText('Kurs');
  await dialog.locator('#expense-rate').fill('1,05');
  await axe(page);
  await page.locator('app-modal-form form').evaluate((f: HTMLFormElement) => f.requestSubmit());
  await expect(dialog).toHaveCount(0);
  const row = budget(page).locator('.exp li', { hasText: 'Wechselstube' });
  await expect(row).toContainText(/eigener Kurs vom \d\d\.\d\d\.\d{4}/);
  await expect(row).toContainText('105,00 €');
});
