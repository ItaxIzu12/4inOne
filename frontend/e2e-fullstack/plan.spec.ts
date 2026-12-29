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

  // Neue Aufgabe direkt in Plan, Ziel Haushalt: Sie entsteht dort und nur einmal
  await page.getByRole('button', { name: 'Aufgabe hinzufügen' }).click();
  const capture = page.getByRole('dialog', { name: 'Was kommt dazu?' });
  await capture.getByLabel('In einem Satz').fill('Fenster putzen morgen');
  await capture.getByRole('radio', { name: 'Haushalt' }).click();
  await expect(capture.getByText('Alle in deinem Haushalt sehen sie.')).toBeVisible();
  const shared = page.waitForResponse((r) => r.url().endsWith('/api/v1/haushalt/aufgaben/') && r.request().method() === 'POST');
  await capture.getByRole('button', { name: 'Eintragen', exact: true }).click();
  expect((await shared).status()).toBe(201);
  await expect(page.locator('.row').filter({ hasText: 'Fenster putzen' })).toHaveCount(1);
  await expect(page.getByRole('link', { name: /Fenster putzen/ })).toContainText('Haushalt');

  await page.getByRole('radio', { name: 'Erledigt' }).click();
  await expect(page.locator('.row strong')).toHaveText(['Bad putzen']);
});
