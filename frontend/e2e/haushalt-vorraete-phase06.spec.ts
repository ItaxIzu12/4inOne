import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Home Phase 06: Vorräte im Demo-Haushalt – Chargen, Verbrauch nach Haltbarkeit, Warnung beim Verbrauchsdatum,
// Korrektur, Umlagerung, Verlauf mit Rücknahme (dieselben Regeln wie backend haushalt/pantry.py,
// docs/home/HOME_STOCK_MOVEMENT_RULES.md). Persistenz und Rechte gegen die echte Datenbank:
// e2e-fullstack/vorraete-phase06.spec.ts.

async function open(page: Page, width = 1280, dark = false) {
  if (dark) await page.addInitScript(() => localStorage.setItem('4io-darstellung', 'dark'));
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: dark ? 'dark' : 'light' });
  await page.setViewportSize({ width, height: 900 });
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt?tab=vorraete');
  await expect(page.getByRole('heading', { name: 'Im Blick behalten' })).toBeVisible();
}

const axe = async (page: Page, scope: string) =>
  (await new AxeBuilder({ page }).include(scope).withTags(['wcag2a', 'wcag2aa']).analyze()).violations;

const product = (page: Page, name: string) => page.locator('.product', { has: page.locator('.product__name', { hasText: new RegExp(`^${name}$`) }) });

test('overview shows hints, filters by location and view, search finds products', async ({ page }) => {
  await open(page);
  const hints = page.locator('.hints');
  await expect(hints.locator('.hint--danger')).toContainText('Hackfleisch');
  await expect(hints).toContainText('Lumiknot nicht beurteilen');

  await page.getByRole('button', { name: /Läuft ab/ }).click();
  await expect(page.locator('.product__name')).toHaveText(['Hackfleisch', 'Joghurt', 'Milch']);
  await page.getByRole('button', { name: /Wenig da/ }).click();
  await expect(page.locator('.product__name')).toHaveText(['Kaffee', 'Nudeln']);
  await page.getByRole('button', { name: 'Alle', exact: true }).click();

  await page.getByRole('searchbox', { name: 'Vorräte durchsuchen' }).fill('zahn');
  await expect(page.locator('.product__name')).toHaveText(['Zahnpasta']);
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();

  await page.getByRole('combobox', { name: 'Lagerort' }).click();
  await page.getByRole('option', { name: 'Gefrierfach' }).click();
  await expect(page.locator('.product__name')).toHaveText(['Erbsen']);
});

test('quick consume takes one piece by earliest expiry and can be undone', async ({ page }) => {
  await open(page);
  await expect(product(page, 'Eier')).toContainText('10 Stk.');
  await product(page, 'Eier').getByRole('button', { name: 'Eier verbrauchen' }).click();
  await expect(product(page, 'Eier')).toContainText('9 Stk.');
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(product(page, 'Eier')).toContainText('10 Stk.');
});

test('consuming past a use-by date needs confirmation; disposal is traceable in the history', async ({ page }) => {
  await open(page);
  await product(page, 'Hackfleisch').locator('.product__main').click();
  const detail = page.getByRole('dialog', { name: 'Hackfleisch' });
  await expect(detail.getByText('nicht mehr essen', { exact: false }).first()).toBeVisible();
  await detail.getByRole('button', { name: 'Verbrauchen' }).click();

  const dialog = page.getByRole('dialog', { name: 'Hackfleisch verbrauchen' });
  await dialog.getByRole('radio', { name: /400 g · Kühlschrank/ }).check();
  await dialog.locator('#stock-amount').fill('100');
  await dialog.getByRole('button', { name: 'Verbrauchen' }).click();
  // Fehler des Dialogs stehen im globalen Hinweis (aria-owns des Dialogs)
  await expect(page.getByText('Bitte bestätige zuerst', { exact: false })).toBeVisible();

  await dialog.getByRole('radio', { name: 'Entsorgt' }).click();
  await page.getByRole('dialog', { name: 'Hackfleisch entsorgen' }).getByRole('button', { name: 'Alles' }).click();
  await page.getByRole('dialog', { name: 'Hackfleisch entsorgen' }).getByRole('button', { name: 'Entsorgen' }).click();

  const after = page.getByRole('dialog', { name: 'Hackfleisch' });
  await expect(after.locator('.detail__total')).toContainText('0 g');
  await expect(after.locator('.op').first()).toContainText('Entsorgung −400 g');
});

test('add stock to a new batch, correct it and move part of it', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Vorrat hinzufügen' }).first().click();
  await page.getByRole('dialog', { name: 'Vorrat hinzufügen' }).getByRole('button', { name: /^Milch/ }).click();
  const add = page.getByRole('dialog', { name: 'Milch: Bestand hinzufügen' });
  await add.locator('#stock-amount').fill('500');
  await add.getByRole('combobox').first().click();
  await page.getByRole('option', { name: 'Milliliter (ml)' }).click();
  await add.getByRole('radio', { name: 'Unbekannt' }).click();
  await add.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(product(page, 'Milch')).toContainText('3 l');

  await product(page, 'Milch').locator('.product__main').click();
  const detail = page.getByRole('dialog', { name: 'Milch' });
  const unknown = detail.locator('.batch', { hasText: 'Haltbarkeit unbekannt' });
  await unknown.getByRole('button', { name: /Aktionen für/ }).click();
  await page.getByRole('menuitem', { name: 'Menge korrigieren' }).click();
  const correct = page.getByRole('dialog', { name: 'Milch: Bestand korrigieren' });
  await correct.locator('#stock-amount').fill('400');
  await correct.getByRole('button', { name: 'Korrigieren' }).click();
  await expect(page.getByRole('dialog', { name: 'Milch' }).locator('.op').first()).toContainText('Bestandskorrektur −0,1 l');

  await page.getByRole('dialog', { name: 'Milch' }).locator('.batch', { hasText: 'Haltbarkeit unbekannt' }).getByRole('button', { name: /Aktionen für/ }).click();
  await page.getByRole('menuitem', { name: 'Umlagern' }).click();
  const move = page.getByRole('dialog', { name: 'Milch umlagern' });
  await move.locator('#stock-amount').fill('200');
  await move.getByRole('combobox').nth(1).click();
  await page.getByRole('option', { name: /Vorratsschrank/ }).click();
  await move.getByRole('button', { name: 'Umlagern' }).click();
  const moved = page.getByRole('dialog', { name: 'Milch' });
  await expect(moved.locator('.op').first()).toContainText('Umlagerung');
  await expect(moved.locator('.batch', { hasText: 'Vorratsschrank' })).toContainText('200 ml');
});

for (const [width, dark] of [[390, false], [1280, false], [390, true], [1280, true]] as const) {
  test(`no axe violations at ${width}px ${dark ? 'dark' : 'light'}`, async ({ page }) => {
    await open(page, width, dark);
    expect(await axe(page, 'main')).toEqual([]);
    await product(page, 'Milch').locator('.product__main').click();
    await expect(page.getByRole('dialog', { name: 'Milch' }).locator('.op').first()).toBeVisible();
    expect(await axe(page, '[role="dialog"]')).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
