import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * D41: weltweite Ortssuche nur mit ausdrücklicher Zustimmung – gegen das echte Backend. Neues Konto: das Ort-Feld fragt
 * einmal, „Nur meine Orte“ speichert die Ablehnung, danach wird nicht wieder gefragt; im Profil lässt sich die
 * Zustimmung erteilen. Zustimmen selbst löst hier keinen Aufruf nach außen aus (geprüft in backend/core/test_places.py).
 */
const PASSWORT = 'Testlauf-2026!';
const run = Date.now().toString(36);
const API = 'http://localhost:8010/api/v1';

test('Ortssuche: einmal fragen, Ablehnung merken, Zustimmung im Profil', async ({ page }) => {
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Lena');
  await page.getByLabel('E-Mail-Adresse').fill(`lena-orte-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  const registered = page.waitForResponse((r) => r.url().endsWith('/auth/register/') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  const { access, user } = await (await registered).json();
  expect(user.external_places).toBeNull();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  const me = async () => (await (await page.request.get(`${API}/auth/me/`, { headers: { Authorization: `Bearer ${access}` } })).json()).external_places;

  await page.goto('/organisation');
  await page.locator('app-start-guide').getByRole('button', { name: /^Ersten Termin eintragen/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Termin hinzufügen' });
  const ort = dialog.getByRole('combobox', { name: /^Ort/ });
  const searched = page.waitForResponse((r) => r.url().includes('/places/?q=Lissa'));
  await ort.fill('Lissa');
  const answer = await (await searched).json();
  expect(answer.places).toEqual([]); // ohne Zustimmung nichts von außen
  expect(answer.external_places).toBeNull();

  const frage = page.getByRole('group', { name: 'Weltweit suchen?' });
  await expect(frage.getByRole('option')).toHaveText([/Orte weltweit vorschlagen/, /Nur meine Orte/]);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations).toEqual([]);

  // Per Tastatur: zweiter Eintrag = „Nur meine Orte“
  const saved = page.waitForResponse((r) => r.url().endsWith('/auth/me/') && r.request().method() === 'PATCH');
  await ort.press('ArrowDown');
  await ort.press('ArrowDown');
  await ort.press('Enter');
  expect((await saved).request().postDataJSON()).toEqual({ external_places: false });
  expect(await me()).toBe(false);
  await ort.fill('Lissab');
  await page.waitForResponse((r) => r.url().includes('/places/?q=Lissab'));
  await expect(page.getByRole('group', { name: 'Weltweit suchen?' })).toHaveCount(0);
  await expect(ort).toHaveValue('Lissab'); // Freitext bleibt
  await dialog.getByRole('button', { name: 'Abbrechen' }).first().click();

  await page.goto('/einstellungen/profil');
  const box = page.getByRole('checkbox', { name: /Orte weltweit vorschlagen/ });
  await expect(box).not.toBeChecked();
  await box.check();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert.' })).toBeVisible();
  expect(await me()).toBe(true);
});
