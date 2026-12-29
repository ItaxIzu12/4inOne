import { Page, expect, test } from '@playwright/test';

/** Neue Navigation (D42): Favoriten liegen im Konto – nach dem Neuladen und auf einem zweiten Gerät sind sie da. */
const PASSWORT = 'Testlauf-2026!';
const EMAIL = `favoriten-${Date.now().toString(36)}@example.test`;
const DESKTOP = { width: 1680, height: 900 };

const favorites = (page: Page) => page.locator('.favorites a');
const useV3 = () => localStorage.setItem('lumiknot-navigation', 'v3');

test('Favoriten bleiben im Konto', async ({ browser }) => {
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
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });

  await page.goto('/alles');
  await expect(favorites(page)).toHaveText(['Einkaufslisten', 'Kalender', 'Transaktionen', 'Reisen', 'Sparziele']);
  await page.getByRole('button', { name: 'Favoriten ändern' }).click();
  // Zwei schnelle Klicks: am Ende muss der letzte Stand gespeichert sein
  const saved = page.waitForResponse((r) => r.url().endsWith('/auth/me/') && r.request().method() === 'PATCH' && r.request().postData()!.includes('notes') && !r.request().postData()!.includes('transactions'));
  await page.getByRole('button', { name: 'Transaktionen', pressed: true }).click();
  await page.getByRole('button', { name: 'Notizen', pressed: false }).click();
  expect((await saved).status()).toBe(200);
  const expected = ['Einkaufslisten', 'Kalender', 'Reisen', 'Sparziele', 'Notizen'];
  await expect(favorites(page)).toHaveText(expected);
  await page.reload();
  await expect(favorites(page)).toHaveText(expected);

  const second = await browser.newContext({ viewport: DESKTOP });
  await second.addInitScript(useV3);
  const other = await second.newPage();
  await other.goto('/login');
  await other.getByLabel('E-Mail-Adresse').fill(EMAIL);
  await other.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await other.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(other).not.toHaveURL(/login/, { timeout: 15_000 });
  await other.goto('/alles');
  await expect(favorites(other)).toHaveText(expected);
  await first.close();
  await second.close();
});
