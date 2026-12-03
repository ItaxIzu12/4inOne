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

test('Vertrag anlegen, suchen, im Haushalt öffnen, bearbeiten und löschen', async ({ page }) => {
  await setup(page);
  const add = page.getByRole('button', { name: 'Vertrag hinzufügen', exact: true });
  await add.click();
  const dialog = page.getByRole('dialog');
  const name = dialog.getByLabel('Name', { exact: true });
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expect(dialog.getByText('Gib dem Vertrag einen Namen.')).toBeVisible();
  await name.fill('Zeitschrift Lumi');
  await dialog.getByLabel('Betrag (optional)').fill('13,99');
  await save.click();
  await expect(dialog).toBeHidden();

  const item = page.locator('.ct-item').filter({ hasText: 'Zeitschrift Lumi' });
  await page.getByRole('searchbox', { name: 'Verträge durchsuchen' }).fill('zeitschrift lumi');
  await expect(page.locator('.ct-item')).toHaveCount(1);
  await page.getByRole('radio', { name: 'Beendet' }).click();
  await expect(page.getByText('Kein Vertrag passt')).toBeVisible();
  await page.getByRole('radio', { name: 'Alle', exact: true }).click();
  await item.getByRole('link', { name: /im Haushaltsordner/ }).click();
  await expect(page.locator('app-ordner-tab .rows [aria-current="true"]')).toContainText('Zeitschrift Lumi');
  await page.goBack();

  const edit = item.getByRole('button', { name: 'Zeitschrift Lumi bearbeiten' });
  await edit.click();
  await name.fill('Ungeänderter Entwurf');
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(item).toBeVisible();

  await edit.click();
  await name.fill('Lumi Magazin');
  await save.click();
  const edited = page.locator('.ct-item').filter({ hasText: 'Lumi Magazin' });
  await expect(dialog).toBeHidden();
  await expect(edited).toBeVisible();

  await edited.getByRole('button', { name: 'Lumi Magazin bearbeiten' }).click();
  await dialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(edited).toHaveCount(0);
});

for (const mode of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`Verträge & Abos ${mode} ${width}px ohne WCAG-Verstöße, auch im Dialog`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await setup(page, mode);
      await axe(page);
      const add = page.getByRole('button', { name: 'Vertrag hinzufügen', exact: true });
      await expect(add).toHaveCount(1);
      await add.click();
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

for (const width of [390, 1440]) {
  test('Haushaltslink markiert genau den Vertrag bei ' + width + ' px', async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await setup(page);
    const contract = page.locator('.ct-item').filter({ has: page.getByRole('heading', { name: 'Handyvertrag Sophie' }) });
    await contract.getByRole('link', { name: /im Haushaltsordner/ }).click();
    await expect(page).toHaveURL(/\/demo\/haushalt/);

    const selected = page.locator('app-ordner-tab .rows [aria-current="true"]');
    await expect(selected).toHaveCount(1);
    await expect(selected).toContainText('Handyvertrag Sophie');
    await expect(selected).toBeInViewport();
  });
}

test('Fehlender Vertragslink zeigt einen Hinweis und markiert keinen anderen Vertrag', async ({ page }) => {
  await page.goto('/demo/haushalt?tab=zuhause&bereich=vertraege&vertrag=999999999');
  await expect(page.getByRole('status').filter({ hasText: 'Dieser Vertrag existiert nicht.' })).toBeVisible();
  await expect(page.locator('app-ordner-tab .rows [aria-current="true"]')).toHaveCount(0);
});
