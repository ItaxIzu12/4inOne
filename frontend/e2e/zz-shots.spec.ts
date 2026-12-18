import { test } from '@playwright/test';
const out = '/private/tmp/claude-501/-Users-richard-4inOne/83b67659-34c1-449e-8af2-a7f40d778d09/scratchpad/resp/doc';
const shot = async (page: any, url: string, w: number, h: number, name: string, scheme: 'light' | 'dark' = 'light') => {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  await page.setViewportSize({ width: w, height: h });
  await page.goto(url);
  await page.locator('h1').first().waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: out + '/' + name + '.png' });
};
test('dialog 320', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/demo/reisen?trip=2&tab=buchungen');
  await page.getByRole('button', { name: 'DUS → VRN bearbeiten' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.waitFor();
  await dlg.locator('input:not([type=hidden])').first().focus();
  await page.waitForTimeout(400);
  console.log('DLG', JSON.stringify(await page.evaluate(() => { const d = document.querySelector('[role=dialog]') as HTMLElement; const r = d.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: innerHeight, sw: document.documentElement.scrollWidth - innerWidth, scroll: d.scrollHeight > d.clientHeight }; })));
  await page.screenshot({ path: out + '/07-dialog-320.png' });
});
test('pages', async ({ page }) => {
  await shot(page, '/demo/reisen', 390, 844, '01-uebersicht-390');
  await shot(page, '/demo/reisen/meine-reisen', 320, 640, '02-meine-reisen-320');
  await shot(page, '/demo/reisen?trip=2&tab=ablauf', 390, 844, '03-ablauf-390-dunkel', 'dark');
  await shot(page, '/demo/reisen/fluege', 390, 844, '04-fluege-390');
  await shot(page, '/demo/reisen?trip=2', 844, 390, '05-quer-844x390');
  await page.locator('.sidebar').evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.screenshot({ path: out + '/06-quer-844x390-leiste-gescrollt.png' });
  await shot(page, '/demo/reisen?trip=2', 1440, 900, '08-reise-1440');
  await shot(page, '/demo/reisen/dokumente', 1920, 1080, '09-dokumente-1920-dunkel', 'dark');
});
