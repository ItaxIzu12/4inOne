import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Travel A11y-Audit (19.12.2026, docs/travel/TRAVEL_ACCESSIBILITY_AUDIT.md): Tastatur und Fokus an den Stellen, die das
 * Audit repariert hat – Fokus kehrt nach dem Dialog zum Auslöser zurück (auch zum Hauptknopf am Handy), das Zeilenmenü
 * bleibt per Tastatur offen, die Bordkarte hält den Fokus und hat einen lesbaren Namen, der Fokus verschwindet am Handy
 * nicht unter Kopfleiste oder Navigation, und jeder Fokus hat einen sichtbaren Rahmen.
 */
async function open(page: Page, path: string, width = 390, height = 844) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(path);
  await expect(page.locator('main h1')).toBeVisible();
  await page.waitForLoadState('networkidle');
}

test('Dialog vom Hauptknopf am Handy: Escape schließt, der Fokus steht wieder auf dem Knopf', async ({ page }) => {
  await open(page, '/demo/reisen');
  const fab = page.locator('app-mobile-action').getByRole('button', { name: 'Reise erstellen' });
  await fab.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Reise erstellen' });
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(fab).toBeFocused();
});

test('Zeilenmenü per Tastatur: bleibt offen, Pfeile wandern, Escape gibt den Fokus zurück', async ({ page }) => {
  await open(page, '/demo/reisen/meine-reisen');
  const trigger = page.getByRole('button', { name: /^Aktionen für / }).last();
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const items = menu.getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  await page.waitForTimeout(400); // länger als die Schonfrist beim Scrollen (closeOnOutsideScroll)
  await expect(menu).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('Bordkarte: lesbarer Dialogname, Tab bleibt im Dialog, Fokus mit sichtbarem Rahmen', async ({ page }) => {
  await open(page, '/demo/reisen/fluege');
  await page.getByRole('button', { name: 'Bordkarte' }).first().click();
  const dialog = page.getByRole('dialog', { name: /^Bordkarte .+ nach .+/ });
  await expect(dialog).toBeVisible();
  // Name aus dem Barrierefreiheitsbaum (ohne aria-hidden-Teile): nicht „DUSDüsseldorfVRNVerona…“
  await expect(dialog).toHaveAccessibleName(/^Bordkarte \S+ nach \S+$/);
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const state = await dialog.evaluate((d) => {
      const el = document.activeElement as HTMLElement;
      const cs = getComputedStyle(el);
      return { inside: d.contains(el), ring: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2 };
    });
    expect(state.inside).toBe(true);
    expect(state.ring).toBe(true);
  }
  await page.keyboard.press('Shift+Tab');
  expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
});

test('Fokus am Handy liegt nie unter der Kopfleiste oder der unteren Navigation', async ({ page }) => {
  await open(page, '/demo/reisen?trip=1&tab=packliste');
  const problems: string[] = [];
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    const f = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el?.closest('main')) return null;
      const r = el.getBoundingClientRect();
      const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1);
      const y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1);
      const top = document.elementFromPoint(x, y);
      const visible = !!top && (el === top || el.contains(top) || top.contains(el));
      return { name: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40), visible };
    });
    if (f && !f.visible) problems.push(f.name);
  }
  expect(problems).toEqual([]);
});

test('Buchungskarte: „Adresse kopieren“ legt die Unterkunftsadresse in die Zwischenablage (Usability-Audit U1)', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, '/demo/reisen?trip=1&tab=buchungen');
  await page.getByRole('button', { name: 'In Buchung umwandeln' }).click();
  const copy = page.getByRole('button', { name: 'Adresse kopieren (Hotel Central)' });
  await expect(copy).toBeVisible();
  expect((await copy.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await copy.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Kopiert (Hotel Central)' })).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Adresse von Hotel Central kopiert.' })).toHaveCount(1);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Berlin Mitte');
  const results = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
});
