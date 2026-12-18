import { expect, test } from '@playwright/test';
test('detail', async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  for (const path of ['/demo/reisen', '/demo/reisen/meine-reisen', '/demo/reisen?trip=1&tab=packliste', '/demo/reisen/fluege', '/demo/reisen/entdecken']) {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.locator('main h1').click({ position: { x: 1, y: 1 } });
    const seen = new Set<string>();
    for (let i = 0; i < 70; i++) {
      await page.keyboard.press('Tab');
      await page.waitForTimeout(60);
      const f = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        if (!el || el === document.body) return null;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1) || cs.boxShadow !== 'none';
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const covered = top && !(el === top || el.contains(top) || top.contains(el));
        const name = (el.getAttribute('aria-label') || el.textContent || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 30);
        const parentRing = el.parentElement ? getComputedStyle(el.parentElement).outlineStyle + '/' + getComputedStyle(el.parentElement).boxShadow.slice(0, 30) : '';
        return { name, key: name + Math.round(r.top + scrollY), ring, html: el.outerHTML.slice(0, 110), parentRing, coveredBy: covered ? (top as HTMLElement).closest('[class]')?.className.toString().slice(0, 50) + ' @' + Math.round(r.top) : null };
      });
      if (!f) continue;
      if (seen.has(f.key)) break;
      seen.add(f.key);
      if (!f.ring || f.coveredBy) console.log('D', path, JSON.stringify(f));
    }
  }
});
