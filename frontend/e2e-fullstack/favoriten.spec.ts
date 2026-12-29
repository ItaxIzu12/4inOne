import { Page, expect, test } from '@playwright/test';

/** Neue Navigation (D42): Favoriten, ihre Reihenfolge und die Startansicht liegen im Konto, also auch auf dem zweiten Gerät. */
const PASSWORT = 'Testlauf-2026!';
const EMAIL = `favoriten-${Date.now().toString(36)}@example.test`;
const DESKTOP = { width: 1680, height: 900 };

const favorites = (page: Page) => page.locator('.favorites a');
const useV3 = () => localStorage.setItem('lumiknot-navigation', 'v3');

test('Favoriten und Startansicht bleiben im Konto', async ({ browser }) => {
  const first = await browser.newContext({ viewport: DESKTOP });
  await first.addInitScript(useV3);
  const page = await first.newPage();
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Lena');
  await page.getByLabel('E-Mail-Adresse').fill(EMAIL);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  // Einrichtung abschließen, sonst führt die nächste Anmeldung zuerst dorthin statt zur Startansicht
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Überspringen' }).click();
  await expect(page).not.toHaveURL(/onboarding/);

  await page.goto('/alles');
  await expect(favorites(page)).toHaveText(['Einkauf', 'Kalender', 'Ausgaben', 'Reisen', 'Sparziele']);
  await page.getByRole('button', { name: 'Favoriten ändern' }).click();
  // Zwei schnelle Klicks: am Ende muss der letzte Stand gespeichert sein
  const saved = page.waitForResponse((r) => r.url().endsWith('/auth/me/') && r.request().method() === 'PATCH' && r.request().postData()!.includes('notes') && !r.request().postData()!.includes('transactions'));
  await page.getByRole('button', { name: 'Transaktionen', pressed: true }).click();
  await page.getByRole('button', { name: 'Notizen', pressed: false }).click();
  expect((await saved).status()).toBe(200);
  const moved = page.waitForResponse((r) => r.url().endsWith('/auth/me/') && r.request().method() === 'PATCH' && r.status() === 200);
  await page.getByRole('button', { name: 'Notizen nach vorn' }).click();
  await moved;
  await page.getByRole('button', { name: 'Fertig' }).click();
  const expected = ['Einkauf', 'Kalender', 'Reisen', 'Notizen', 'Sparziele'];
  await expect(favorites(page)).toHaveText(expected);
  await page.reload();
  await expect(favorites(page)).toHaveText(expected);

  // „Geteilte Bereiche“ gibt es nur mit Konto
  await page.locator('.groups').getByRole('link', { name: 'Geteilte Bereiche' }).click();
  await expect(page.getByRole('heading', { name: 'Wer sieht was' }).first()).toBeVisible();

  await page.goto('/einstellungen');
  const stored = page.waitForResponse((r) => r.url().endsWith('/auth/me/') && r.request().method() === 'PATCH');
  await page.locator('#startansicht').getByRole('radio', { name: 'Plan' }).click();
  expect((await stored).status()).toBe(200);

  const second = await browser.newContext({ viewport: DESKTOP });
  await second.addInitScript(useV3);
  const other = await second.newPage();
  await other.goto('/login');
  await other.getByLabel('E-Mail-Adresse').fill(EMAIL);
  await other.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await other.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(other).toHaveURL(/\/plan$/, { timeout: 15_000 });
  // „Heute“ bleibt erreichbar, auch nach dem Neuladen
  await other.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Heute' }).click();
  await expect(other).toHaveURL(/:\d+\/$/);
  await other.reload();
  await expect(other.getByRole('navigation', { name: 'Hauptnavigation' }).locator('[aria-current="page"]')).toHaveText('Heute');
  await other.goto('/alles');
  await expect(favorites(other)).toHaveText(expected);
  await first.close();
  await second.close();
});
