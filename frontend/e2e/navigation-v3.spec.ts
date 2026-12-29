import AxeBuilder from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';

// Neue Navigation Heute · Plan · Alles · + (D42, docs/LUMIKNOT_V3_PLAN.md Stufe 1). Der Schalter steht in der Entwicklung
// je Gerät um (?navigation=v3); ohne ihn prüfen die übrigen Spezifikationen die bisherige Navigation.
const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1280, height: 800 };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v3'));
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
});
const mobile = (page: Page) => page.getByRole('navigation', { name: 'Mobile Navigation' });
const side = (page: Page) => page.getByRole('navigation', { name: 'Hauptnavigation' });
const axe = async (page: Page) =>
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);

test('phone: three targets and +, exactly one is current', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/demo');
  await expect(mobile(page).getByRole('link')).toHaveText(['Heute', 'Plan', 'Alles']);
  await expect(mobile(page).getByRole('button', { name: 'Neu hinzufügen' })).toBeVisible();
  await expect(mobile(page).locator('[aria-current]')).toHaveText(['Heute']);
  await expect(page.locator('.quick')).toHaveCount(0); // kein zweites „+“ im Kopf

  await mobile(page).getByRole('link', { name: 'Plan' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Woche', selected: true })).toBeVisible();
  await expect(mobile(page).locator('[aria-current]')).toHaveText(['Plan']);
  await page.getByRole('link', { name: 'Zum Kalender' }).click();
  await expect(page.getByRole('tab', { name: 'Kalender', selected: true })).toBeVisible();

  await mobile(page).getByRole('link', { name: 'Alles' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Alles' })).toBeVisible();
  await expect(page).toHaveTitle(/^Alles/);
  await page.getByRole('main').getByRole('link', { name: 'Vorräte' }).click();
  await expect(page.getByRole('tab', { name: 'Vorräte', selected: true })).toBeVisible();
  await expect(mobile(page).locator('[aria-current="true"]')).toHaveText(['Alles']);
});

test('every function in the directory opens its page', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(LAPTOP);
  await page.goto('/demo/alles');
  const rows = page.locator('.groups a.row');
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  expect(count).toBe(22);
  for (let i = 0; i < count; i++) {
    const label = (await rows.nth(i).innerText()).trim();
    await rows.nth(i).click();
    await expect(page, label).not.toHaveURL(/\/demo\/alles/);
    await expect(page.getByRole('heading', { level: 1 }).first(), label).toBeVisible();
    await expect(page.getByText('Seite nicht gefunden'), label).toHaveCount(0);
    await page.goBack();
    await expect(rows).toHaveCount(count);
  }
});

// Notiz und Einkauf öffnen keinen Dialog, sondern setzen den Fokus ins Feld auf der Seite
const FORMS: [string, RegExp | string][] = [
  ['Transaktion', /finanzen/], ['Aufgabe', /organisation/], ['Termin', /organisation/], ['Notiz', '#note-title-input'], ['Einkauf', '#new-item-name'], ['Reise', /reisen/],
];
for (const [label, target] of FORMS) {
  test(`+ › ${label} opens the form, also when its page is already open`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/demo/alles');
    for (const round of ['from another page', 'on the same page']) {
      await mobile(page).getByRole('button', { name: 'Neu hinzufügen' }).click();
      const choice = page.getByRole('dialog', { name: 'Was kommt dazu?' });
      await expect(choice.getByLabel('In einem Satz')).toBeFocused();
      await choice.getByRole('link', { name: label, exact: true }).click();
      await expect(choice).toHaveCount(0);
      if (target instanceof RegExp) {
        const form = page.getByRole('dialog');
        await expect(form, round).toBeVisible();
        await expect(page).toHaveURL(target);
        await expect(page).not.toHaveURL(/neu=/);
        await page.keyboard.press('Escape');
        await expect(form, round).toHaveCount(0);
      } else {
        const field = page.locator(target);
        await expect(field, round).toBeFocused();
        await expect(page).not.toHaveURL(/neu=/);
        await field.blur();
        // Der Notiz-Editor füllt am Handy den ganzen Bildschirm; zur Leiste geht es über „Notizen“ zurück
        if (label === 'Notiz') await page.getByRole('button', { name: 'Notizen', exact: true }).click();
      }
    }
  });
}

test('laptop: sidebar with favourites; changing them in „Alles“ takes effect at once', async ({ page }) => {
  await page.setViewportSize({ width: 1680, height: 900 });
  await page.goto('/demo/alles');
  await expect(side(page).getByRole('link')).toHaveText(['Heute', 'Plan', 'Alles', 'Budgets', 'Einkaufslisten', 'Aufgaben', 'Meine Reisen']);
  await page.getByRole('button', { name: 'Favoriten ändern' }).click();
  await page.getByRole('button', { name: 'Budgets', pressed: true }).click();
  await page.getByRole('button', { name: 'Notizen', pressed: false }).click();
  await axe(page);
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(side(page).getByRole('link')).toHaveText(['Heute', 'Plan', 'Alles', 'Einkaufslisten', 'Aufgaben', 'Meine Reisen', 'Notizen']);

  // Auf einer Favoriten-Seite ist der Favorit aktiv, nicht zusätzlich „Alles“
  await side(page).getByRole('link', { name: 'Notizen' }).click();
  await expect(page.getByRole('tab', { name: 'Notizen', selected: true })).toBeVisible();
  await expect(side(page).locator('[aria-current]')).toHaveText(['Notizen']);
});

test('the ninth favourite is refused with a reason', async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await page.goto('/demo/alles');
  await page.getByRole('button', { name: 'Favoriten ändern' }).click();
  const free = page.locator('.groups button[aria-pressed="false"]');
  for (let count = 5; count <= 8; count++) {
    await free.first().click();
    await expect(page.locator('.favorites li')).toHaveCount(count);
  }
  await free.first().click();
  await expect(page.getByRole('status').filter({ hasText: 'Höchstens 8 Favoriten' })).toBeVisible();
  await expect(page.locator('.favorites li')).toHaveCount(8);
});

test('search finds functions, too', async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await page.goto('/demo');
  await page.getByRole('button', { name: 'Demo durchsuchen' }).click();
  await page.getByRole('combobox').fill('Bordk');
  await page.getByRole('option', { name: /Flüge & Bordkarten/ }).click();
  await expect(page).toHaveURL(/\/demo\/reisen\/fluege$/);
});

for (const scheme of ['light', 'dark'] as const)
  test(`fits and stays accessible from 320 px to 1920 px (${scheme})`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((choice) => localStorage.setItem('4io-darstellung', choice), scheme);
    await page.goto('/demo/alles');
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    for (const width of [320, 390, 820, 1280, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(page.getByRole('heading', { level: 1, name: 'Alles' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px`).toBe(true);
      await axe(page);
    }
    await page.setViewportSize(PHONE);
    await mobile(page).getByRole('button', { name: 'Neu hinzufügen' }).click();
    await expect(page.getByRole('dialog', { name: 'Was kommt dazu?' })).toBeVisible();
    await axe(page);
    await page.keyboard.press('Escape');
    await expect(mobile(page).getByRole('button', { name: 'Neu hinzufügen' })).toBeFocused();
  });

test('without the switch there is no „Alles“ page and the areas stay in the navigation', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v2'));
  await page.setViewportSize(PHONE);
  await page.goto('/demo/alles');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('nicht');
  await page.goto('/demo');
  await expect(mobile(page).getByRole('link')).toHaveText(['Start', 'Finanzen', 'Haushalt', 'Organisation', 'Reisen']);
});
