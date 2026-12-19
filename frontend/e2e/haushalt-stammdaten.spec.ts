import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Haushalt V2 – „Räume & Einstellungen“ (docs/home/HOME_API_CONTRACT.md). Läuft gegen die Demo (keine Backend-Aufrufe).

async function open(page: Page, theme: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript((value) => localStorage.setItem('4io-darstellung', value), theme);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt/einrichten');
  await expect(page.getByRole('heading', { name: 'Räume & Einstellungen' })).toBeVisible();
  await expect(page.locator('.md-row').first()).toBeVisible();
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`Räume & Einstellungen: zugänglich und ohne Überlauf (${theme}, ${width}px)`, async ({ page }) => {
      await open(page, theme, width);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      for (const section of ['Räume', 'Lagerorte', 'Kategorien', 'Einheiten', 'Einstellungen']) {
        await page.getByRole('radio', { name: section }).click();
        await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await axe(page);
      }
    });
  }
}

test('Raum anlegen, umbenennen, archivieren, wiederherstellen und löschen', async ({ page }) => {
  await open(page, 'light', 1280);
  const form = page.locator('form.md-add');
  await form.getByRole('textbox', { name: 'Name' }).fill('Hobbykeller');
  await form.getByRole('button', { name: 'Anlegen' }).click();
  const row = page.locator('.md-row', { hasText: 'Hobbykeller' });
  await expect(row).toContainText('nicht verwendet');

  // doppelter Name wird am Feld erklärt
  await form.getByRole('textbox', { name: 'Name' }).fill('küche');
  await form.getByRole('button', { name: 'Anlegen' }).click();
  await expect(form.locator('.field__error')).toContainText('gibt es schon');

  await page.getByRole('button', { name: 'Hobbykeller umbenennen' }).click();
  await page.getByRole('textbox', { name: 'Neuer Name für Hobbykeller' }).fill('Werkstatt');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('.md-row', { hasText: 'Werkstatt' })).toBeVisible();

  await page.getByRole('button', { name: 'Werkstatt archivieren' }).click();
  await expect(page.locator('.md-row', { hasText: 'Werkstatt' })).toHaveCount(0);
  await page.getByLabel(/Archivierte zeigen/).check();
  await expect(page.locator('.md-row', { hasText: 'Werkstatt' })).toContainText('archiviert');
  await page.getByRole('button', { name: 'Werkstatt wiederherstellen' }).click();
  await expect(page.locator('.md-row', { hasText: 'Werkstatt' })).not.toContainText('archiviert');

  await page.getByRole('button', { name: 'Werkstatt löschen' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click();
  await expect(page.locator('.md-row', { hasText: 'Werkstatt' })).toHaveCount(0);
});

test('ein verwendeter Raum lässt sich nicht löschen — die Seite sagt, wo er verwendet wird', async ({ page }) => {
  await open(page, 'light', 1280);
  await expect(page.locator('.md-row', { hasText: 'Küche' }).first()).toContainText('Aufgaben');
  await page.getByRole('button', { name: 'Küche löschen', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByText(/„Küche“ wird noch verwendet/).first()).toBeVisible();
  await expect(page.locator('.md-row', { hasText: 'Küche' }).first()).toBeVisible();
});

test('umbenannter Raum erscheint sofort in der Aufgabe; archivierter wird nicht mehr angeboten', async ({ page }) => {
  await open(page, 'light', 1280);
  await page.getByRole('button', { name: 'Badezimmer umbenennen' }).click();
  await page.getByRole('textbox', { name: 'Neuer Name für Badezimmer' }).fill('Bad oben');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Flur archivieren' }).click();

  await page.getByRole('link', { name: 'Zurück zum Haushalt' }).click();
  await page.getByRole('tab', { name: 'Aufgaben & Routinen' }).click();
  await page.getByText('Bad putzen').first().click();
  const dialog = page.getByRole('dialog');
  const room = dialog.getByRole('combobox', { name: 'Raum' });
  await expect(room).toContainText('Bad oben');
  await room.click();
  await expect(page.getByRole('option', { name: 'Bad oben' })).toBeVisible();
  await expect(page.getByRole('option', { name: /^Flur/ })).toHaveCount(0);
});
