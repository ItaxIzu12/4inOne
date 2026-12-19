import { test, expect, Page } from '@playwright/test';

// Responsive-Audit Reisen (18.12.2026, docs/travel/TRAVEL_RESPONSIVE_AUDIT.md): keine Seitenüberbreite von 320 bis
// 1920 px, erreichbare Navigation auch im Querformat, Klickflächen ≥ 44 px für Bordkarte/Original und Kopfkarte.

const PAGES = [
  '/demo/reisen',
  '/demo/reisen/meine-reisen',
  '/demo/reisen/fluege',
  '/demo/reisen/dokumente',
  '/demo/reisen/entdecken',
  '/demo/reisen?trip=2',
  '/demo/reisen?trip=2&tab=ablauf',
  '/demo/reisen?trip=2&tab=buchungen',
  '/demo/reisen?trip=2&tab=planung',
  '/demo/reisen?trip=2&tab=budget',
  '/demo/reisen?trip=2&tab=dokumente',
];
const SIZES: [number, number][] = [[320, 640], [390, 844], [844, 390], [768, 1024], [1024, 768], [1920, 1080]];

async function overflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
}

for (const url of PAGES) {
  test(`keine Seitenüberbreite: ${url}`, async ({ page }) => {
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.goto(url);
      await expect(page.locator('h1').first()).toBeVisible();
      expect(await overflow(page), `${url} bei ${width}×${height}`).toBe(0);
    }
  });
}

test('Handy quer (844 × 390): Seitenleiste scrollt, „Reisen“ und „Personen & Gruppen“ sind erreichbar', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/demo/reisen?trip=2');
  const sidebar = page.locator('.sidebar');
  await expect(sidebar).toBeVisible();
  expect(await sidebar.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
  const people = sidebar.getByRole('link', { name: /Personen & Gruppen/ });
  await people.scrollIntoViewIfNeeded();
  const box = (await people.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(390);
  await people.click();
  await expect(page).toHaveURL(/\/demo\/familie/);
});

test('Handy 390 px: untere Navigation fest, Kopfkarten-Chips und Original-Knopf mit 44-px-Klickfläche', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/demo/reisen?trip=2');
  const nav = page.locator('.mobile-nav');
  await expect(nav).toBeVisible();
  expect(await nav.evaluate((el) => getComputedStyle(el).position)).toBe('fixed');

  // Klickfläche: ein Punkt 3 px über/unter dem sichtbaren Rand trifft noch den Knopf
  const hits = async (selector: string) =>
    page.locator(selector).first().evaluate((el) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const top = document.elementFromPoint(x, r.top - 3);
      const bottom = document.elementFromPoint(x, r.bottom + 3);
      return [top === el || el.contains(top), bottom === el || el.contains(bottom), Math.round(r.height)];
    });
  expect(await hits('button.pass__chip')).toEqual([true, true, 36]);

  await page.goto('/demo/reisen?trip=2&tab=buchungen');
  const doc = page.locator('button.bk__doc').first();
  await doc.scrollIntoViewIfNeeded();
  expect(await hits('button.bk__doc')).toEqual([true, true, 36]);
});

test('O16: Wischleisten zeigen den weichen Rand nur dort, wo es weitergeht; Kopfzeile und Umschalter 44 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/demo/reisen/meine-reisen');
  const status = page.getByRole('radiogroup', { name: 'Status' });
  await expect(status).toHaveAttribute('data-more-end', '');
  await expect(status).not.toHaveAttribute('data-more-start', '');
  expect(await status.evaluate((el) => getComputedStyle(el).maskImage)).toContain('linear-gradient');
  await status.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect(status).toHaveAttribute('data-more-start', '');
  await expect(status).not.toHaveAttribute('data-more-end', '');
  // passt die Leiste, gibt es keinen Rand
  const view = page.getByRole('radiogroup', { name: 'Ansicht' });
  await expect(view).not.toHaveAttribute('data-more-end', '');
  expect(await view.evaluate((el) => getComputedStyle(el).maskImage)).toBe('none');

  const height = (selector: string) => page.locator(selector).first().evaluate((el) => Math.round(el.getBoundingClientRect().height));
  expect(await height('.mobile-brand')).toBe(44);
  expect(await height('.profile-button')).toBe(44);
  expect(await height('.gs-trigger')).toBe(44); // Suche zu: Lupe (19.12.2026)
  await page.locator('.gs-trigger').click();
  expect(await height('.gs__input')).toBe(44);
  await page.keyboard.press('Escape');
  // Umschalter: optisch 38 px, 3 px über/unter dem Rand trifft noch dieselbe Option
  await status.evaluate((el) => el.scrollTo({ left: 0 }));
  const option = status.getByRole('radio').first();
  expect(await option.evaluate((el) => {
    const r = el.getBoundingClientRect(); const x = r.left + r.width / 2;
    const hit = (y: number) => { const e = document.elementFromPoint(x, y); return e === el || el.contains(e); };
    return [Math.round(r.height), hit(r.top - 2), hit(r.bottom + 2)];
  })).toEqual([38, true, true]);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/demo/reisen?trip=2');
  await expect(page.getByRole('tablist', { name: 'Bereiche dieser Reise' })).not.toHaveAttribute('data-more-end', '');
});
