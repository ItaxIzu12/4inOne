import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Travel TC5 (20.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): in der Packliste (Demo) markierte Punkte
 * „muss ich kaufen“ auf die Einkaufsliste setzen, im Haushalt abhaken → in der Reise „Gekauft“; im Editor markieren;
 * axe ohne Befunde, hell und dunkel, 390 px und Desktop.
 */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function open(page: Page, width: number, theme: 'light' | 'dark') {
  await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
  await page.addInitScript((t) => localStorage.setItem('4io-darstellung', t), theme);
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/reisen?trip=1&tab=packliste');
  await expect(page.getByRole('heading', { name: '2 Sachen musst du noch kaufen' })).toBeVisible();
}

const tag = (page: Page, title: string) => page.locator('.item', { hasText: title }).locator('.item__buy');

for (const [width, theme] of [[390, 'light'], [1440, 'dark']] as const) {
  test(`Packliste → Einkaufsliste → gekauft (${width} px, ${theme})`, async ({ page }) => {
    await open(page, width, theme);
    await expect(tag(page, 'Sonnencreme')).toHaveText('Kaufen');
    expect((await new AxeBuilder({ page }).include('app-trip-packing').withTags(TAGS).analyze()).violations).toEqual([]);

    await page.getByRole('button', { name: 'Auf Einkaufsliste' }).click();
    await expect(page.locator('.buy').getByRole('status')).toHaveText('2 Sachen auf „Wocheneinkauf“ gesetzt.');
    await expect(tag(page, 'Sonnencreme')).toHaveText('Auf der Einkaufsliste');
    await expect(tag(page, 'Regenschirm')).toHaveText('Auf der Einkaufsliste');
    expect((await new AxeBuilder({ page }).include('app-trip-packing').withTags(TAGS).analyze()).violations).toEqual([]);

    // Im Haushalt abhaken (ohne Neuladen: die Demo lebt im Speicher), zurück zur Reise
    await page.locator('a[href="/demo/haushalt?tab=einkaufen"]').first().evaluate((a: HTMLAnchorElement) => a.click());
    await page.getByRole('button', { name: 'Sonnencreme abhaken' }).click();
    await page.goBack();
    await expect(tag(page, 'Sonnencreme')).toHaveText('Gekauft');
    await expect(tag(page, 'Regenschirm')).toHaveText('Auf der Einkaufsliste');
  });
}

test('Im Editor als „muss ich kaufen“ markieren', async ({ page }) => {
  await open(page, 1440, 'light');
  await page.getByRole('button', { name: 'Kamera bearbeiten' }).click();
  const dialog = page.getByRole('dialog', { name: 'Artikel bearbeiten' });
  await dialog.getByLabel(/Muss ich noch kaufen/).check();
  expect((await new AxeBuilder({ page }).include('[role=dialog]').withTags(TAGS).analyze()).violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: '3 Sachen musst du noch kaufen' })).toBeVisible();
  await expect(tag(page, 'Kamera')).toHaveText('Kaufen');
});
