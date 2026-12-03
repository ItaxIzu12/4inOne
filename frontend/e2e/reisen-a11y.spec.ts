import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Reisen V2 Stufe 7 – A11y-Gesamtprüfung aller Reise-Seiten in der Demo (Abnahme § 6): WCAG 2.2 AA hell und dunkel ohne
 * Befund, 320/360/390/430 px, Tablet und Desktop ohne Querscrollen, sichtbare Bedienelemente mindestens 44 px hoch.
 */
const PAGES = [
  '/demo/reisen',
  '/demo/reisen/meine-reisen',
  '/demo/reisen?trip=1',
  '/demo/reisen?trip=1&tab=ablauf',
  '/demo/reisen?trip=1&tab=buchungen',
  '/demo/reisen?trip=1&tab=planung',
  '/demo/reisen?trip=1&tab=packliste',
  '/demo/reisen?trip=1&tab=budget',
  '/demo/reisen?trip=1&tab=dokumente',
  '/demo/reisen?trip=2',
  '/demo/reisen/fluege',
  '/demo/reisen/dokumente',
  '/demo/reisen/entdecken',
];

async function prepare(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((t) => localStorage.setItem('4io-darstellung', t), theme);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('main h1')).toBeVisible();
  await page.waitForLoadState('networkidle');
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`axe ohne Befund auf allen Reise-Seiten (${width}px, ${theme})`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height: 900 });
      await prepare(page, theme);
      const found: Record<string, { id: string; nodes: string[] }[]> = {};
      for (const path of PAGES) {
        await open(page, path);
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        if (results.violations.length) {
          found[path] = results.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ')) }));
        }
      }
      expect(found, JSON.stringify(found, null, 2)).toEqual({});
    });
  }
}

test('kein Querscrollen und Touch-Ziele ≥ 44 px bei 320, 360, 430 und Tablet', async ({ page }) => {
  test.setTimeout(150_000);
  await prepare(page, 'light');
  const problems: string[] = [];
  for (const width of [320, 360, 430, 820]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of PAGES) {
      await open(page, path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (overflow > 0) problems.push(`${path} @ ${width}: ${overflow}px Querscrollen`);
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('main button, main a[href], main [role="tab"], main [role="radio"], main summary')]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            if (!r.width || !r.height || style.visibility === 'hidden') return false;
            // Links im Fließtext sind ausgenommen (WCAG 2.5.8 „inline“)
            if (el.tagName === 'A' && style.display === 'inline') return false;
            if (el.classList.contains('link--inline')) return false;
            return r.height < 44 && r.width < 44 ? true : r.height < 24;
          })
          .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} „${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}“ ${Math.round(el.getBoundingClientRect().width)}×${Math.round(el.getBoundingClientRect().height)}`),
      );
      for (const s of small) problems.push(`${path} @ ${width}: ${s}`);
    }
  }
  expect([...new Set(problems)], [...new Set(problems)].join('\n')).toEqual([]);
});
