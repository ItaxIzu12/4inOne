import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const OUT = '/private/tmp/claude-501/-Users-richard-4inOne/83b67659-34c1-449e-8af2-a7f40d778d09/scratchpad/audit-keys.json';
const PAGES = ['/demo/reisen', '/demo/reisen/meine-reisen', '/demo/reisen?trip=1', '/demo/reisen?trip=1&tab=ablauf', '/demo/reisen?trip=1&tab=buchungen',
  '/demo/reisen?trip=1&tab=planung', '/demo/reisen?trip=1&tab=packliste', '/demo/reisen?trip=1&tab=budget', '/demo/reisen?trip=1&tab=dokumente',
  '/demo/reisen?trip=2', '/demo/reisen/fluege', '/demo/reisen/dokumente', '/demo/reisen/entdecken'];

async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('main h1')).toBeVisible();
  await page.waitForLoadState('networkidle');
}

for (const [w, h, theme] of [[390, 844, 'light'], [1440, 900, 'dark']] as const) {
  test(`Tastatur ${w} ${theme}`, async ({ page }) => {
    test.setTimeout(900_000);
    await page.setViewportSize({ width: w, height: h });
    await page.addInitScript((t) => localStorage.setItem('4io-darstellung', t), theme);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('http://localhost:8000/api/**', (r) => r.abort());
    const out: Record<string, unknown> = {};
    for (const path of PAGES) {
      await open(page, path);
      const stats = await page.evaluate(() => {
        const imgs = [...document.querySelectorAll('main img')].filter((i) => !i.hasAttribute('alt')).map((i) => (i as HTMLImageElement).src.slice(-40));
        const anim = [...document.querySelectorAll('main *')].filter((e) => {
          const cs = getComputedStyle(e);
          const d = (v: string) => Math.max(...v.split(',').map((x) => parseFloat(x) * (x.includes('ms') ? 1 : 1000)));
          return (cs.animationName !== 'none' && d(cs.animationDuration) > 10 && cs.animationIterationCount === 'infinite');
        }).map((e) => e.className.toString().slice(0, 40));
        const small = [...document.querySelectorAll('main *')].filter((e) => {
          const t = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim().length > 1);
          return t && (e as HTMLElement).offsetParent !== null && parseFloat(getComputedStyle(e).fontSize) < 12;
        }).map((e) => `${e.className.toString().slice(0, 30)}:${getComputedStyle(e).fontSize}:${e.textContent!.trim().slice(0, 20)}`);
        return { imgsNoAlt: imgs, infiniteAnim: anim, tinyText: [...new Set(small)].slice(0, 12) };
      });
      const issues: string[] = [];
      const seenEls = new Set<string>();
      await page.locator('main h1').click({ position: { x: 1, y: 1 } }).catch(() => undefined);
      for (let i = 0; i < 70; i++) {
        await page.keyboard.press('Tab');
        const f = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1) || (cs.boxShadow !== 'none');
          // überdeckt? Mittelpunkt und Ecken prüfen
          const pts = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 2, r.top + 2], [r.right - 2, r.bottom - 2]];
          const covered = pts.every(([x, y]) => {
            const top = document.elementFromPoint(x, y);
            return !top || !(el === top || el.contains(top) || top.contains(el));
          });
          const name = (el.getAttribute('aria-label') || el.textContent || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 40);
          return { name, key: el.tagName + name + Math.round(r.top + scrollY), ring, covered, inMain: !!el.closest('main'), offscreen: r.bottom < 0 || r.top > innerHeight, zero: r.width < 2 || r.height < 2 };
        });
        if (!f) continue;
        if (seenEls.has(f.key)) break;
        seenEls.add(f.key);
        if (!f.ring) issues.push('kein Ring: ' + f.name);
        if (f.covered || f.offscreen) issues.push('verdeckt: ' + f.name);
        if (f.zero) issues.push('unsichtbar fokussierbar: ' + f.name);
      }
      out[path] = { stops: seenEls.size, issues, ...stats };
    }
    writeFileSync(OUT.replace('.json', `-${w}.json`), JSON.stringify(out, null, 1));
  });
}
