import AxeBuilder from '@axe-core/playwright';
import { test } from '@playwright/test';
import { writeFileSync } from 'node:fs';

/**
 * Visueller Audit Finanzen (docs/audits/FINANZEN_V1_UX_AUDIT_2026-11-29.md): fünf Unterseiten × sieben Breiten ×
 * hell/dunkel — ganzseitige Screenshots, seitliches Überlaufen, zu kleine Klickflächen, abgeschnittene Texte und axe
 * als JSON nach test-results/finance-audit. Läuft nur auf Wunsch (dauert ~2 min):
 *   FINANCE_AUDIT=1 npx playwright test e2e/finance-visual-audit.spec.ts --project=chromium --workers=4
 */
test.skip(!process.env['FINANCE_AUDIT'], 'nur mit FINANCE_AUDIT=1');

const TABS = ['overview', 'transactions', 'contracts', 'budgets', 'goals'];
// Standard: die sieben Prüfbreiten; FINANCE_AUDIT_SIZES="393x852,820x1180" prüft Geräte (Breite x Höhe)
const SIZES: [number, number][] = process.env['FINANCE_AUDIT_SIZES']
  ? process.env['FINANCE_AUDIT_SIZES'].split(',').map((s) => s.split('x').map(Number) as [number, number])
  : [320, 375, 390, 768, 1024, 1440, 1920].map((w) => [w, w < 768 ? 844 : 1000]);
const OUT = 'test-results/finance-audit';

for (const mode of ['light', 'dark'] as const) {
  for (const [width, height] of SIZES) {
    test(`audit ${mode} ${width}x${height}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.addInitScript((m) => localStorage.setItem('4io-darstellung', m), mode);
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: mode });
      await page.route('http://localhost:8000/api/**', (r) => r.abort());
      await page.setViewportSize({ width, height });
      const report: Record<string, unknown> = {};
      for (const tab of TABS) {
        await page.goto(`/demo/finanzen?tab=${tab}`);
        await page.waitForTimeout(900);
        const metrics = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const overflow = document.documentElement.scrollWidth - vw;
          const offenders: string[] = [];
          const small: string[] = [];
          const clipped: string[] = [];
          const label = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${[...el.classList].slice(0, 2).join('.')} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}"`;
          for (const el of document.querySelectorAll('main *')) {
            const r = el.getBoundingClientRect();
            if (r.width && r.right > vw + 1 && getComputedStyle(el).position !== 'fixed') {
              let p = el.parentElement, scroller = false;
              while (p) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') { scroller = true; break; } p = p.parentElement; }
              if (!scroller) offenders.push(label(el));
            }
          }
          for (const el of document.querySelectorAll('main button, main a[href], main input, main select, main [role=radio], main [role=tab]')) {
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            if ((el as HTMLInputElement).type === 'checkbox' || (el as HTMLInputElement).type === 'radio') continue;
            if (r.height < 44 || r.width < 24) small.push(`${Math.round(r.width)}x${Math.round(r.height)} ${label(el)}`);
          }
          for (const el of document.querySelectorAll('main h1, main h2, main h3, main .num, main b, main strong, main span, main p')) {
            const s = getComputedStyle(el);
            if ((s.overflow === 'hidden' || s.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1) clipped.push(label(el));
          }
          return { overflow, offenders: offenders.slice(0, 8), small: [...new Set(small)].slice(0, 15), clipped: clipped.slice(0, 10) };
        });
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        report[tab] = { ...metrics, axe: axe.violations.map((v) => ({ id: v.id, n: v.nodes.length, t: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) })) };
        await page.screenshot({ path: `${OUT}/${tab}-${width}-${mode}.png`, fullPage: true });
      }
      writeFileSync(`${OUT}/report-${mode}-${width}.json`, JSON.stringify(report, null, 1));
    });
  }
}
