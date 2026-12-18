import { expect, test } from '@playwright/test';
test('rings', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/reisen/fluege');
  await expect(page.locator('main h1')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const item = page.locator('.bp__item').first();
  await item.scrollIntoViewIfNeeded();
  await page.locator('main h1').click();
  for (let i = 0; i < 60; i++) { await page.keyboard.press('Tab'); if (await item.evaluate((e) => e === document.activeElement)) break; }
  console.log('BP', await item.evaluate((e) => { const c = getComputedStyle(e); return [document.activeElement === e, e.matches(':focus-visible'), c.outline, c.boxShadow, e.className].join(' | '); }));
  await item.screenshot({ path: '/private/tmp/claude-501/-Users-richard-4inOne/83b67659-34c1-449e-8af2-a7f40d778d09/scratchpad/bp-focus.png' });
  await page.locator('.gs__input').focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  console.log('GS', await page.evaluate(() => { const e = document.querySelector('.gs') as HTMLElement; const c = getComputedStyle(e); return [document.activeElement?.className, c.outline, c.boxShadow, c.borderColor].join(' | '); }));
  await page.locator('.gs').screenshot({ path: '/private/tmp/claude-501/-Users-richard-4inOne/83b67659-34c1-449e-8af2-a7f40d778d09/scratchpad/gs-focus.png' });
});
