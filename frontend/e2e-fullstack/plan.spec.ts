import { Page, expect, test } from '@playwright/test';

/** „Plan“ (D42, Stufe 3) gegen das echte Backend: Abhaken wirkt im Haushalt, Rückgängig ebenso, nichts wird kopiert. */
const PASSWORT = 'Testlauf-2026!';
const EMAIL = `plan-${Date.now().toString(36)}@example.test`;
const tick = (page: Page) => page.getByRole('button', { name: 'Bad putzen als erledigt markieren' });
const answer = (page: Page, part: string) => page.waitForResponse((r) => r.url().includes(part));

test('Haushaltsaufgabe in Plan abhaken und zurücknehmen', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v3'));
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Lena');
  await page.getByLabel('E-Mail-Adresse').fill(EMAIL);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });

  await page.goto('/haushalt?tab=aufgaben');
  if (/onboarding/.test(page.url())) await page.goto('/haushalt?tab=aufgaben');
  await page.getByRole('button', { name: 'Aufgabe hinzufügen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Was ist zu tun?').fill('Bad putzen');
  const created = page.waitForResponse((r) => r.url().endsWith('/api/v1/haushalt/aufgaben/') && r.request().method() === 'POST');
  await dialog.getByRole('button', { name: /Speichern|Anlegen/ }).click();
  expect((await created).status()).toBe(201);

  await page.goto('/plan?ansicht=aufgaben');
  const done = answer(page, '/erledigt/');
  await tick(page).click();
  expect((await (await done).json()).is_done).toBe(true);
  const undone = answer(page, '/rueckgaengig/');
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  expect((await (await undone).json()).is_done).toBe(false);

  await page.reload();
  const again = answer(page, '/erledigt/');
  await tick(page).click();
  await again;
  await page.reload();
  await expect(page.getByText('Keine offenen Aufgaben')).toBeVisible();
});
