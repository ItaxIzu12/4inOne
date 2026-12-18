import { test } from '@playwright/test';
import * as fs from 'node:fs';

const OUT = '/private/tmp/claude-501/-Users-richard-4inOne/83b67659-34c1-449e-8af2-a7f40d778d09/scratchpad/resp';
const PAGES: [string, string][] = [
  ['uebersicht', '/demo/reisen'],
  ['meine-reisen', '/demo/reisen/meine-reisen'],
  ['fluege', '/demo/reisen/fluege'],
  ['dokumente', '/demo/reisen/dokumente'],
  ['entdecken', '/demo/reisen/entdecken'],
  ['reise', '/demo/reisen?trip=2'],
  ['reise-ablauf', '/demo/reisen?trip=2&tab=ablauf'],
  ['reise-buchungen', '/demo/reisen?trip=2&tab=buchungen'],
  ['reise-planung', '/demo/reisen?trip=2&tab=planung'],
  ['reise-packliste', '/demo/reisen?trip=2&tab=packliste'],
  ['reise-budget', '/demo/reisen?trip=2&tab=budget'],
  ['reise-dokumente', '/demo/reisen?trip=2&tab=dokumente'],
];
const SIZES: [number, number][] = [[320, 640], [375, 812], [390, 844], [844, 390], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]];

test.describe.configure({ mode: 'parallel' });
for (const [name, url] of PAGES) {
  test(`audit ${name}`, async ({ page }) => {
    const rows: unknown[] = [];
    for (const [w, h] of SIZES) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(url);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(400);
      const m = await page.evaluate(() => {
        const vw = innerWidth;
        const vis = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
        const wide = [...document.querySelectorAll('body *')].filter((el) => vis(el) && el.getBoundingClientRect().right > vw + 1 && !el.closest('[class*="scroll"],[class*="tabs"],[role="tablist"],.chips,.subnav'))
          .slice(0, 6).map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 2).join('.')} r=${Math.round(el.getBoundingClientRect().right)}`);
        const small = [...document.querySelectorAll('a[href],button,input,select,textarea,[role="tab"],[role="button"]')].filter(vis)
          .map((el) => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ el, r }) => (r.height < 44 || r.width < 24) && !(el as HTMLElement).closest('p,li span') && (el as HTMLInputElement).type !== 'checkbox' && (el as HTMLInputElement).type !== 'radio')
          .slice(0, 8).map(({ el, r }) => `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 2).join('.')}"${(el.textContent || (el as HTMLElement).getAttribute('aria-label') || '').trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
        const main = document.querySelector('main') as HTMLElement | null;
        const content = main?.querySelector(':scope > *:not(router-outlet)') as HTMLElement | null;
        const sidebar = document.querySelector('.sidebar'); const mobileNav = document.querySelector('.mobile-nav');
        return {
          overflow: document.documentElement.scrollWidth - vw,
          wide, small,
          sidebar: !!sidebar && vis(sidebar),
          mobileNav: !!mobileNav && vis(mobileNav),
          mobileNavFixed: mobileNav ? getComputedStyle(mobileNav).position : '',
          mainWidth: main ? Math.round(main.getBoundingClientRect().width) : 0,
          contentWidth: content ? Math.round(content.getBoundingClientRect().width) : 0,
          h1: document.querySelector('h1')?.textContent?.trim().slice(0, 40),
          imgsNoLazy: [...document.querySelectorAll('img')].filter((i) => i.loading !== 'lazy' && i.getBoundingClientRect().top > innerHeight).length,
        };
      });
      // Textvergrößerung 200 % (nur Schriftgröße, wie Browser-Einstellung „Schrift“)
      let zoomOverflow: number | null = null;
      if (w === 390 || w === 1440) {
        zoomOverflow = await page.evaluate(async () => { document.documentElement.style.fontSize = '200%'; await new Promise((r) => setTimeout(r, 200)); const o = document.documentElement.scrollWidth - innerWidth; document.documentElement.style.fontSize = ''; return o; });
      }
      await page.screenshot({ path: `${OUT}/${name}-${w}x${h}.png`, fullPage: w <= 1024 && h > 500 });
      rows.push({ size: `${w}x${h}`, ...m, zoomOverflow });
    }
    fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify(rows, null, 1));
  });
}
