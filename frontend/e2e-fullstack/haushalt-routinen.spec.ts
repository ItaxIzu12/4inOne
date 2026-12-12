import { expect, test } from '@playwright/test';

/**
 * Home Phase 04 gegen das echte Backend: Routine „Nach Kalender“ anlegen, abhaken, rückgängig machen, überspringen –
 * und alles steht nach Neuladen und nach Ab- und wieder Anmelden genauso da (Definition of Done).
 */
const PASSWORT = 'Testlauf-2026!';
const run = Date.now().toString(36);
const email = `sophie-routinen-${run}@example.test`;

test('Routine: anlegen, abhaken, rückgängig, überspringen – bleibt nach Neuladen und erneutem Anmelden', async ({ page }) => {
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Sophie');
  await page.getByLabel('E-Mail-Adresse').fill(email);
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
  await dialog.getByRole('combobox', { name: 'Wie oft?' }).first().click();
  await page.getByRole('option', { name: 'Wöchentlich', exact: true }).click();
  const created = page.waitForResponse((r) => r.url().endsWith('/api/v1/haushalt/aufgaben/') && r.request().method() === 'POST');
  await dialog.getByRole('button', { name: /Speichern|Anlegen/ }).click();
  const body = await (await created).json();
  expect(body.recurrence_mode).toBe('kalender');
  const firstDue: string = body.due_date;

  const row = () => page.locator('app-aufgaben-tab .task').filter({ has: page.locator('.task__title', { hasText: 'Bad putzen' }) }).first();
  await row().getByRole('button', { name: 'Bad putzen als erledigt markieren' }).click();
  // Nach dem Zurücknehmen lädt der Reiter neu und die Zeile kann die Gruppe wechseln – erst danach das Menü öffnen,
  // sonst verschwindet es beim Neuzeichnen unter dem Klick.
  const reloaded = page.waitForResponse((r) => r.url().includes('/aufgaben/?') && r.request().method() === 'GET');
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.getByText('„Bad putzen“ zurückgenommen.')).toBeVisible();
  await reloaded;

  await row().getByRole('button', { name: 'Aktionen für Bad putzen' }).click();
  const skipped = page.waitForResponse((r) => r.url().includes('/ueberspringen/'));
  await page.getByRole('menuitem', { name: 'Diesmal überspringen' }).click();
  const afterSkip = await (await skipped).json();
  expect(afterSkip.due_date > firstDue).toBe(true);

  // Neuladen: derselbe Stand aus der Datenbank
  await page.reload();
  await row().getByRole('button', { name: 'Aktionen für Bad putzen' }).click();
  await page.getByRole('menuitem', { name: 'Verlauf' }).click();
  await expect(page.getByRole('region', { name: 'Verlauf von Bad putzen' })).toContainText('Übersprungen am');
  await expect(page.getByRole('region', { name: 'Verlauf von Bad putzen' })).not.toContainText('Erledigt am');

  // Ab- und wieder anmelden
  await page.getByRole('button', { name: 'Kontomenü' }).click();
  await page.getByRole('menuitem', { name: 'Abmelden' }).click();
  await page.goto('/login');
  await page.getByLabel('E-Mail-Adresse').fill(email);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page).not.toHaveURL(/login/, { timeout: 15_000 });
  const listed = page.waitForResponse((r) => r.url().includes('/api/v1/haushalt/aufgaben/?status=open'));
  await page.goto('/haushalt?tab=aufgaben');
  const tasks = await (await listed).json();
  expect(tasks.find((t: { title: string }) => t.title === 'Bad putzen').due_date).toBe(afterSkip.due_date);
  await expect(row()).toContainText('wöchentlich');
});
