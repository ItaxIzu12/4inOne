import { expect, test } from '@playwright/test';
test('buttons', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  for (const path of ['/demo/reisen', '/demo/reisen?trip=1', '/demo/reisen?trip=1&tab=buchungen', '/demo/reisen?trip=1&tab=dokumente', '/demo/reisen/entdecken', '/demo/reisen/dokumente']) {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
    await page.waitForLoadState('networkidle');
    const names = await page.locator('button:visible, a:visible').evaluateAll((els) =>
      els.map((e) => `${e.tagName[0]}:${(e.getAttribute('aria-label') || e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40)}${e.closest('main') ? '' : '(out)'}`));
    console.log('PAGE', path, JSON.stringify([...new Set(names)]));
  }
});
