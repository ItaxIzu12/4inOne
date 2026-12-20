import { Locator, Page, expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Haushalt › Inventar (Home Phase 07, Demo): Gegenstände mit Kaufdaten, Garantie/Gewährleistung, Wartungsplänen mit
// Historie und Dokumenten. Rechte, Dateiprüfung und Aufräumen prüft das Backend: backend/haushalt/test_inventar_phase07.py.

test.describe.configure({ timeout: 60_000 });

test.beforeEach(async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
});

function iso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Datum im eigenen Kalender wählen: öffnen, monatsweise blättern, Tag antippen. */
async function pickDate(page: Page, scope: Locator, inputId: string, day: string): Promise<void> {
  await scope.locator(`#${inputId}`).click();
  await expect(page.locator('.dp__title')).toBeVisible();
  const cell = page.locator(`.dp__cell[data-iso="${day}"]:not([disabled])`);
  // Tage des Nachbarmonats am Rand sind gesperrt: blättern, bis der Tag wählbar ist
  for (let i = 0; i < 30 && !(await cell.isVisible()); i++) {
    const title = await page.locator('.dp__title').innerText();
    await page.getByRole('button', { name: day < iso(0) ? 'Vorheriger Monat' : 'Nächster Monat' }).click();
    await expect(page.locator('.dp__title')).not.toHaveText(title);
  }
  // Das Raster wird beim Bewegen der Maus neu gezeichnet: Klick im Seitenkontext auslösen, sobald der Tag da ist
  await page.waitForFunction((day) => {
    const el = document.querySelector<HTMLButtonElement>(`.dp__cell[data-iso="${day}"]:not([disabled])`);
    el?.click();
    return !!el;
  }, day);
  await expect(page.locator('.dp__title')).toHaveCount(0);
}

async function open(page: Page, width = 1280) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/demo/haushalt?tab=inventar');
  await expect(page.locator('app-inventar-tab')).toContainText('Im Blick behalten');
}

const names = (page: Page) => page.locator('app-inventar-tab .item .product__name');

test('views, search and filters narrow the inventory', async ({ page }) => {
  await open(page);
  // Was Aufmerksamkeit braucht zuerst
  await expect(names(page).first()).toHaveText('Geschirrspüler');
  await page.getByRole('button', { name: /Wartung fällig/ }).click();
  await expect(names(page)).toHaveText(['Geschirrspüler']);
  await page.getByRole('button', { name: /Garantie läuft ab/ }).click();
  await expect(names(page)).toHaveText(['Kaffeemaschine']);
  await page.getByRole('button', { name: 'Archiv', exact: true }).click();
  await expect(names(page)).toHaveText(['Alter Trockner']);
  await page.getByRole('button', { name: 'Alle', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Inventar durchsuchen' }).fill('bosch');
  await expect(names(page)).toHaveText(['Waschmaschine']);
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await page.getByRole('combobox', { name: 'Raum' }).click();
  await page.getByRole('option', { name: 'Flur' }).click();
  await expect(names(page)).toHaveText(['Heizung', 'Staubsauger']);
});

test('a new item gets a warranty, a maintenance plan, a completion with cost and an undo', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /Gegenstand hinzufügen/ }).first().click();
  const form = page.getByRole('dialog', { name: 'Neuer Gegenstand' });
  await form.getByLabel('Name', { exact: true }).fill('Sofa');
  await form.getByRole('combobox', { name: 'Art' }).click();
  await page.getByRole('option', { name: 'Möbel' }).click();
  await form.getByLabel('Hersteller (optional)').fill('Beispiel Möbel');
  await form.getByLabel('Kaufpreis (optional)').fill('-5');
  await form.getByRole('button', { name: 'Anlegen' }).click();
  await expect(form.getByText('Bitte einen Betrag ab 0 mit höchstens zwei Nachkommastellen angeben.')).toBeVisible();
  await form.getByLabel('Kaufpreis (optional)').fill('1.299,00');
  await form.getByRole('button', { name: 'Anlegen' }).click();

  const detail = page.getByRole('dialog', { name: 'Sofa' });
  await expect(detail).toContainText('Möbel');
  await expect(detail).toContainText('1.299,00 €');

  // Garantie: Ende vor Beginn wird abgewiesen, dann eingetragen
  await detail.getByRole('tab', { name: /Garantie/ }).click();
  await expect(detail).toContainText('rechnet keine gesetzlichen Fristen aus');
  await detail.getByRole('button', { name: 'Garantie oder Frist eintragen' }).click();
  const coverage = page.getByRole('dialog', { name: 'Garantie oder Frist eintragen' });
  await pickDate(page, coverage, 'coverage-start', iso(5));
  await pickDate(page, coverage, 'coverage-end', iso(1));
  await coverage.getByRole('button', { name: 'Eintragen' }).click();
  await expect(coverage.getByText('Das Ende darf nicht vor dem Beginn liegen.')).toBeVisible();
  await pickDate(page, coverage, 'coverage-start', iso(0));
  await pickDate(page, coverage, 'coverage-end', iso(40));
  await coverage.getByRole('button', { name: 'Eintragen' }).click();
  await expect(detail.locator('.inv__rowtitle')).toHaveText(['Herstellergarantie']);
  await expect(detail.locator('.inv__row').first()).toContainText('Endet in');

  // Wartung: alle 2 Wochen nach Erledigung, Termin in 3 Tagen
  await detail.getByRole('tab', { name: /Wartung/ }).click();
  await detail.getByRole('button', { name: 'Wartung planen' }).click();
  const plan = page.getByRole('dialog', { name: 'Wartung planen' });
  await plan.getByLabel('Was ist zu tun?').fill('Polster absaugen');
  await plan.getByLabel('Alle').fill('2');
  await plan.getByRole('combobox', { name: 'Einheit' }).click();
  await page.getByRole('option', { name: 'Wochen' }).click();
  await pickDate(page, plan, 'plan-due', iso(3));
  await expect(plan).toContainText('Nächste Termine:');
  await plan.getByRole('button', { name: 'Planen' }).click();
  await expect(detail.locator('.inv__row').first()).toContainText('alle 2 Wochen');
  await expect(detail.locator('.inv__row').first()).toContainText('Fällig in 3 Tagen');

  // Erledigt mit Kosten → Verlauf; Rückgängig stellt den Termin wieder her
  await detail.getByRole('button', { name: 'Polster absaugen erledigt' }).click();
  const done = page.getByRole('dialog', { name: 'Polster absaugen erledigt' });
  await expect(done).toContainText('Nächster Termin dann:');
  await done.getByLabel('Kosten (optional)').fill('12,50');
  await done.getByLabel('Durchgeführt von (optional)').fill('Max');
  await done.getByRole('button', { name: 'Erledigt', exact: true }).click();
  await expect(detail).toContainText('12,50 €');
  await expect(detail).toContainText('Max');
  await expect(detail.locator('.inv__row').first()).toContainText('Fällig in 2 Wochen');
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(detail.locator('.inv__row').first()).toContainText('Fällig in 3 Tagen');
  await expect(detail).toContainText('Noch keine Wartung erledigt.');

  // In der Liste: Wartung bald fällig, Garantie endet
  await page.keyboard.press('Escape');
  const row = page.locator('app-inventar-tab .item', { hasText: 'Sofa' });
  await expect(row).toContainText('Polster absaugen: Fällig in 3 Tagen');
  await expect(row).toContainText('Herstellergarantie endet am');
});

test('archiving moves an item to the archive and back', async ({ page }) => {
  await open(page);
  await page.locator('.item__main', { hasText: 'Staubsauger' }).click();
  await page.getByRole('dialog', { name: 'Staubsauger' }).getByRole('button', { name: 'Archivieren' }).click();
  await expect(page.getByText('„Staubsauger“ archiviert')).toBeVisible();
  await expect(names(page)).not.toContainText(['Staubsauger']);
  await page.getByRole('button', { name: 'Archiv', exact: true }).click();
  await page.locator('.item__main', { hasText: 'Staubsauger' }).click();
  await page.getByRole('dialog', { name: 'Staubsauger' }).getByRole('button', { name: 'Aus dem Archiv holen' }).click();
  await expect(names(page)).toHaveText(['Alter Trockner']);
});

test('maintenance proof is attached to a history entry', async ({ page }) => {
  await open(page);
  await page.locator('.item__main', { hasText: 'Heizung' }).click();
  const detail = page.getByRole('dialog', { name: 'Heizung' });
  await detail.getByRole('tab', { name: /Wartung/ }).click();
  await expect(detail).toContainText('Beispiel GmbH');
  await expect(detail.getByRole('button', { name: 'Wartungsprotokoll.pdf' })).toBeVisible();
  await detail.getByRole('button', { name: /^Aktionen für Heizungswartung vom/ }).click();
  await page.getByRole('menuitem', { name: 'Nachweis anhängen' }).click();
  await detail.locator('input[type=file]').setInputFiles([{ name: 'rechnung-wartung.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') }]);
  await expect(detail.getByRole('button', { name: 'rechnung-wartung.pdf' })).toBeVisible();
  await detail.getByRole('tab', { name: /Dokumente/ }).click();
  await expect(detail.locator('.inv__rowtitle')).toHaveText(['Wartungsprotokoll.pdf', 'rechnung-wartung.pdf']);
});

for (const width of [390, 1280]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`inventory list and detail are accessible and fit at ${width}px (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect((await new AxeBuilder({ page }).include('app-inventar-tab').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations).toEqual([]);
      await page.locator('.item__main', { hasText: 'Waschmaschine' }).click();
      const detail = page.getByRole('dialog', { name: 'Waschmaschine' });
      for (const tab of ['Überblick', 'Garantie', 'Wartung', 'Dokumente']) {
        await detail.getByRole('tab', { name: new RegExp(tab) }).click();
        // endlose Ladeanimationen (Skelett) zählen nicht
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
        expect((await new AxeBuilder({ page }).include('app-inventory-detail').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations).toEqual([]);
      }
      const overflow = await detail.evaluate((d) => d.scrollWidth > d.clientWidth + 1);
      expect(overflow).toBe(false);
    });
  }
}
