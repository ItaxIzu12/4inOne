import { expect, test } from '@playwright/test';
test('menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/reisen/meine-reisen');
  await expect(page.locator('main h1')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => {
    (window as any).log = [];
    document.addEventListener('scroll', (e) => (window as any).log.push('scroll ' + ((e.target as HTMLElement).className || (e.target as any).nodeName) + ' ' + Math.round(performance.now())), true);
    document.addEventListener('focusin', (e) => (window as any).log.push('focusin ' + (e.target as HTMLElement).className + ' ' + Math.round(performance.now())), true);
    document.addEventListener('click', (e) => (window as any).log.push('click ' + (e.target as HTMLElement).className + ' ' + Math.round(performance.now())), true);
  });
  const t = page.getByRole('button', { name: 'Aktionen für Lissabon' });
  await t.focus(); await page.waitForTimeout(1200);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const info = () => page.evaluate(() => ({ a: document.activeElement?.outerHTML.slice(0, 120), menus: [...document.querySelectorAll('[role=menu]')].map((m) => `${(m as HTMLElement).hidden}/${m.getAttribute('aria-label')}/${getComputedStyle(m).display}`) }));
  console.log('AFTER ENTER', JSON.stringify(await info()), JSON.stringify(await page.evaluate(() => (window as any).log)));
  await t.click(); await page.waitForTimeout(500); console.log('AFTER CLICK', JSON.stringify(await info()));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  console.log('AFTER ESC', JSON.stringify(await info()));
});
