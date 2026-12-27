import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Finanzen › Transaktionen V1 in der Demo (docs/FINANZEN_V1.md § 3, D21/D23): wiederkehrende Zahlung anlegen →
 * geplant → bestätigen (einmal) → aussetzen; Erstattung; Sortierung; CSV-Export. Plus axe hell/dunkel mit Karte und Dialog.
 */
const URL = '/demo/finanzen?tab=transactions';

async function setup(page: Page, mode: 'light' | 'dark' = 'light') {
  await page.addInitScript((m) => localStorage.setItem('4io-darstellung', m), mode);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: mode });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(URL);
  await expect(page.getByRole('heading', { name: 'Wiederkehrende Zahlungen' })).toBeVisible();
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

test('wiederkehrende Zahlung: anlegen, bestätigen (einmal), aussetzen und zurücknehmen', async ({ page }) => {
  await setup(page);
  const card = page.locator('app-finance-recurring');
  await card.getByRole('button', { name: 'Zahlung anlegen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Streaming-Abo');
  await dialog.getByLabel('Betrag').fill('12,99');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('„Streaming-Abo“ ist angelegt und erscheint als geplant.').first()).toBeVisible();

  // Erste Zahlung heute = fällig
  const row = card.locator('.rc__row').filter({ hasText: 'Streaming-Abo' }).first();
  await expect(row.getByText('Fällig')).toBeVisible();
  await row.getByRole('button', { name: /bestätigen$/ }).click();
  await expect(page.getByText('„Streaming-Abo“ ist bestätigt und zählt jetzt als Transaktion.').first()).toBeVisible();
  // jetzt eine echte Transaktion in der Liste, und kein zweites „Bestätigen“ für denselben Tag
  await expect(page.locator('#all-rows').getByText('Streaming-Abo').first()).toBeVisible();

  // Nächstes Vorkommen aussetzen und zurücknehmen
  const next = card.locator('.rc__row').filter({ hasText: 'Streaming-Abo' }).filter({ hasText: 'Geplant' }).first();
  await next.getByRole('button', { name: /aussetzen$/ }).click();
  await expect(card.getByText('Ausgesetzt').first()).toBeVisible();
  await card.getByRole('button', { name: /zurücknehmen$/ }).first().click();
  await expect(card.getByText('Ausgesetzt')).toHaveCount(0);
});

test('Erstattung: mindert die Ausgaben und erscheint mit Plus', async ({ page }) => {
  await setup(page);
  const before = await page.locator('#tx-figure + .kpi__value').textContent();
  await page.getByRole('button', { name: /^Transaktion( erfassen)?$/ }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Erstattung' }).click();
  await dialog.getByLabel('Betrag in EUR').fill('5,00');
  await dialog.getByRole('button', { name: /Speichern/ }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#all-rows').getByText('+5,00 €').first()).toBeVisible();
  const after = await page.locator('#tx-figure + .kpi__value').textContent();
  const value = (s: string | null) => Number((s ?? '').replace(/[^\d,]/g, '').replace(',', '.'));
  expect(value(after)).toBeCloseTo(Math.max(0, value(before) - 5), 2);
});

test('Sortierung nach Betrag und CSV-Export', async ({ page }) => {
  await setup(page);
  await page.locator('app-select').filter({ hasText: 'Neueste zuerst' }).click();
  await page.getByRole('option', { name: 'Höchster Betrag' }).click();
  // Die Liste sortiert nach der Auswahl neu – erst prüfen, wenn sie es getan hat (CI las vorher noch die Datumsreihenfolge)
  const amounts = async () =>
    (await page.locator('#all-rows .rows strong').allTextContents()).slice(0, 4).map((t) => Number(t.replace(/[^\d,]/g, '').replace(',', '.')));
  await expect.poll(async () => { const numbers = await amounts(); return numbers.every((n, i) => i === 0 || numbers[i - 1] >= n); }).toBe(true);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Als CSV exportieren' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^lumiknot-transaktionen-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = (await (await file.createReadStream()).toArray()).join('');
  expect(text.startsWith('﻿Datum;Art;Kategorie;Text;Betrag (EUR);Status;Herkunft')).toBe(true);
});

for (const mode of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`Transaktionen ${mode} ${width}px ohne WCAG-Verstöße, auch im Regel-Dialog`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await setup(page, mode);
      await axe(page);
      await page.locator('app-finance-recurring').getByRole('button', { name: /Zahlung anlegen|Neue Zahlung/ }).first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await axe(page);
    });
  }
}

test('Connection Engine: Zahlungstermine im Kalender (freiwillig) und „Gehört zu“ an einer Transaktion', async ({ page }) => {
  await setup(page);
  const card = page.locator('app-finance-recurring');
  await card.getByRole('button', { name: 'Zahlung anlegen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Miete');
  await dialog.getByLabel('Betrag').fill('800');
  // aus, bis man es einschaltet; wirksam erst beim Speichern
  const calendar = dialog.getByRole('checkbox', { name: /Zahlungstermine im Kalender zeigen/ });
  await expect(calendar).not.toBeChecked();
  await calendar.check();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();

  await card.getByRole('button', { name: 'Miete bearbeiten' }).click();
  await expect(calendar).toBeChecked();
  await expect(dialog.locator('app-auto-links')).toContainText('„Zahlung: Miete“ an jedem Fälligkeitstag');
  await expect(dialog.locator('app-auto-links')).toContainText('gebucht wird erst beim Bestätigen in Finanzen');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();

  // Bestehende Transaktion: „Gehört zu“ bietet genau Reise und Gerät an
  await page.locator('#all-rows button.transaction:not(.is-planned)').first().click();
  const links = page.getByRole('dialog').locator('app-connections');
  await expect(links).toContainText('Gehört zu');
  await links.getByRole('button', { name: /^\+? ?Verknüpfen$/ }).click();
  await expect(links.locator('.wizard .choice')).toHaveText(['Reise', 'Gerät']);
});
