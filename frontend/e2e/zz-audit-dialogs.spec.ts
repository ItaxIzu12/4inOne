import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const OUT = '/private/tmp/claude-501/-Users-richard-4inOne/83b67659-34c1-449e-8af2-a7f40d778d09/scratchpad/audit-dialogs2.json';
const PAGES = ['/demo/reisen', '/demo/reisen?trip=1', '/demo/reisen?trip=1&tab=buchungen', '/demo/reisen?trip=1&tab=dokumente', '/demo/reisen?trip=1&tab=planung', '/demo/reisen?trip=1&tab=packliste'];
const OPENERS = /erstellen|^Buchung$|^Dokument$|umwandeln|auswählen|verknüpfen|^Bearbeiten$|stornieren|Planung öffnen/i;

async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('main h1')).toBeVisible();
  await page.waitForLoadState('networkidle');
}

test('Dialoge und Menüs', async ({ page }) => {
  test.setTimeout(1_200_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('4io-darstellung', 'light'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  const report: unknown[] = [];
  const seen = new Set<string>();
  for (const path of PAGES) {
    await open(page, path);
    const names = await page.locator('main button:visible, main [role=button]:visible').evaluateAll((els) =>
      els.map((e) => (e.getAttribute('aria-label') || e.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean));
    for (const name of [...new Set(names)].filter((n) => OPENERS.test(n)).slice(0, 25)) {
      const key = path.split('?')[0] + '|' + name.replace(/\d+/g, '#');
      if (seen.has(key)) continue;
      seen.add(key);
      await open(page, path);
      const trigger = page.locator('main').getByRole('button', { name, exact: true }).first();
      if (!(await trigger.isVisible().catch(() => false))) continue;
      const url = page.url();
      await trigger.focus();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(450);
      const dlg = page.locator('[role=dialog]:visible, dialog[open], [role=menu]:visible, [role=listbox]:visible').last();
      if (!(await dlg.count())) { if (page.url() !== url) report.push({ path, name, navigated: page.url() }); continue; }
      const role = await dlg.evaluate((d) => d.getAttribute('role') || d.tagName.toLowerCase());
      const info = await dlg.evaluate((d) => ({
        label: d.getAttribute('aria-label') || (d.getAttribute('aria-labelledby') ? document.getElementById(d.getAttribute('aria-labelledby')!)?.textContent?.trim() : null),
        modal: d.getAttribute('aria-modal') ?? (d.tagName === 'DIALOG' ? 'native' : null),
        focusInside: d.contains(document.activeElement),
        active: (document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent || document.activeElement?.tagName || '').trim().slice(0, 40),
        unlabeled: [...d.querySelectorAll('input:not([type=hidden]),select,textarea')].filter((i) => {
          const el = i as HTMLInputElement;
          return !(el.labels?.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.title);
        }).map((i) => i.outerHTML.slice(0, 100)),
      }));
      const axe = await new AxeBuilder({ page }).include('[role=dialog], dialog[open], [role=menu], [role=listbox]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      // Tab-Falle: 25 × Tab, bleibt der Fokus im Dialog?
      let escaped = false;
      if (role !== 'menu' && role !== 'listbox') {
        for (let i = 0; i < 25; i++) {
          await page.keyboard.press('Tab');
          if (!(await dlg.evaluate((d) => d.contains(document.activeElement)).catch(() => true))) { escaped = true; break; }
        }
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(350);
      const closed = !(await dlg.isVisible().catch(() => false));
      const back = await page.evaluate(() => (document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent || document.activeElement?.tagName || '').replace(/\s+/g, ' ').trim().slice(0, 60));
      report.push({ path, name, role, ...info, axe: axe.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`),
        tabEscapes: escaped, escCloses: closed, focusAfter: back });
    }
  }
  writeFileSync(OUT, JSON.stringify(report, null, 1));
});
