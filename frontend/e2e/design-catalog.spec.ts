import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Finanz-Bausteine (docs/DESIGN_SYSTEM.md › Daten-Bausteine) im Katalog `/designsystem/finanzen` (nur Entwicklung/E2E):
 * WCAG 2.2 AA hell und dunkel, am Handy (390 px, auch 320 px ohne Querscrollen) und am Rechner, inkl. Bottom Sheet;
 * Bedienung von Reitern, Filter, Suche und Liste per Tastatur.
 */
const URL = '/designsystem/finanzen';

async function theme(page: Page, mode: 'light' | 'dark') {
  await page.addInitScript((m) => localStorage.setItem('4io-darstellung', m), mode);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: mode });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')} – ${n.failureSummary?.split('\n')[1]?.trim()}`) }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

for (const mode of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`Bausteine ${mode} ${width}px ohne WCAG-Verstöße, auch im Bottom Sheet`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await theme(page, mode);
      await page.goto(URL);
      await expect(page.getByRole('heading', { level: 1, name: 'Finanzen · Bausteine' })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
      await axe(page);
      await page.getByRole('button', { name: 'Transaktion erfassen' }).last().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await axe(page);
    });
  }
}

test('kein Querscrollen bei 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await theme(page, 'light');
  await page.goto(URL);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('Reiter, Filter, Suche und Liste sind mit Tastatur bedienbar', async ({ page }) => {
  await theme(page, 'light');
  await page.goto(URL);
  const overview = page.getByRole('tab', { name: 'Übersicht' });
  await overview.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Transaktionen' })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Transaktionen' })).toHaveAttribute('aria-selected', 'true');

  const filter = page.getByRole('radiogroup', { name: 'Transaktionen filtern' });
  await filter.getByRole('radio', { name: 'Alle' }).focus();
  await page.keyboard.press('End');
  await expect(filter.getByRole('radio', { name: 'Geplant' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Miete')).toBeVisible();
  await expect(page.getByText('Wocheneinkauf')).toHaveCount(0);

  await filter.getByRole('radio', { name: 'Alle' }).click();
  await page.getByRole('searchbox', { name: 'Transaktionen durchsuchen' }).fill('zzz');
  await expect(page.getByText('Keine Transaktion passt')).toBeVisible();
  await page.getByRole('button', { name: 'Suche leeren' }).click();
  await page.getByRole('button', { name: /Gehalt/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Geöffnet: Transaktion 2' })).toBeVisible();
});
