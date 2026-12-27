import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * Travel E3 gegen das echte Backend: Reise über Christi Himmelfahrt 2030 → ohne Bundesland zählt jeder Werktag, der Link
 * führt ins Profil, dort „Nordrhein-Westfalen“ speichern → die Reise zieht den Feiertag ab und nennt ihn, auch nach
 * Neuladen. axe an beiden Stellen, hell und dunkel, 390 px und Desktop.
 */
const PASSWORT = 'Testlauf-2026!';
const API = 'http://localhost:8010/api/v1';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test('Urlaubstage ohne die Feiertage des eigenen Bundeslands', async ({ page }) => {
  test.setTimeout(120_000); // acht axe-Läufe mit Neuladen
  let auth = '';
  page.on('request', (r) => {
    const header = r.headers()['authorization'];
    if (header?.startsWith('Bearer ') && r.url().startsWith(API)) auth = header;
  });
  type View = readonly [390 | 1280, 'light' | 'dark'];
  const look = async (selector: string, ...views: View[]) => {
    for (const [width, theme] of views) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate((t) => localStorage.setItem('4io-darstellung', t), theme);
      await page.reload();
      await expect(page.locator(selector).first()).toBeVisible();
      expect((await new AxeBuilder({ page }).include(selector).withTags(TAGS).analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    }
  };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Sophie');
  await page.getByLabel('E-Mail-Adresse').fill(`sophie-feiertage-${Date.now().toString(36)}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  await page.goto('/reisen');
  if (/onboarding/.test(page.url())) await page.goto('/reisen');
  await expect(page.locator('main')).toBeVisible();
  const res = await page.request.post(`${API}/reisen/trips/`, { headers: { Authorization: auth }, data: { title: 'Lissabon', destination: 'Lissabon', start_date: '2030-05-27', end_date: '2030-06-02', currency: 'EUR' } });
  expect(res.ok(), await res.text()).toBe(true);
  const trip = await res.json();

  const row = page.locator('.details .facts > div', { hasText: 'Urlaubstage' });
  await page.goto(`/reisen?trip=${trip.id}`);
  await expect(row).toContainText('5 Werktage (Mo–Fr, Feiertage nicht abgezogen)');
  await look('.details', [390, 'light'], [390, 'dark'], [1280, 'dark'], [1280, 'light']);

  await row.getByRole('link', { name: 'Bundesland wählen' }).click();
  const select = page.getByRole('combobox', { name: 'Bundesland' });
  await expect(select).toHaveText(/Nicht angegeben/);
  await look('.profile-field:has(#profile-federal-state)', [390, 'dark'], [1280, 'light']);
  await select.click();
  await page.getByRole('option', { name: 'Nordrhein-Westfalen' }).click();
  await page.getByRole('button', { name: /speichern/i }).first().click();
  await expect(page.getByText(/gespeichert/i).first()).toBeVisible();

  await page.goto(`/reisen?trip=${trip.id}`);
  await expect(row).toContainText('4 Werktage (ohne Christi Himmelfahrt · Nordrhein-Westfalen)');
  await expect(row.getByRole('link')).toHaveCount(0);
  await look('.details', [390, 'light'], [1280, 'dark']);
});
