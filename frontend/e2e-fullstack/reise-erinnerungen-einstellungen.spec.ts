import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * Travel R4 (18.12.2026): Reise-Erinnerungen im Profil gegen das echte Backend (reisen/reminder_views.py) – je Art ein
 * Haken für Glocke und Push, Standards aus den Regeln (neue Arten: Push aus), Speichern sofort und nach dem Neuladen
 * noch da. Testkonto nur in der frischen Testdatenbank, Passwort ist ein reiner Testwert.
 */
const run = Date.now().toString(36);

test('Reise-Erinnerungen: Standards, Haken speichern, nach Neuladen erhalten, barrierefrei', async ({ page }) => {
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Sophie');
  await page.getByLabel('E-Mail-Adresse').fill(`sophie-r4-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill('Testlauf-2026!');
  await page.getByLabel('Passwort wiederholen').fill('Testlauf-2026!');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });

  await page.goto('/einstellungen/profil');
  const section = page.getByRole('region', { name: 'Reise-Erinnerungen' });
  const table = section.getByRole('table', { name: 'Reise-Erinnerungen' });
  await expect(table.getByRole('row')).toHaveCount(11); // Kopf + zehn Arten (seit R5 mit „Eigene Erinnerungen“)
  await expect(section.getByRole('checkbox', { name: 'Online-Check-in ist offen als Push' })).toBeChecked();
  await expect(section.getByRole('checkbox', { name: 'Check-in in der Unterkunft als Push' })).not.toBeChecked();
  await expect(section.getByRole('checkbox', { name: 'Reisedokumente in der Glocke' })).toBeChecked();

  const saved = (body: string) => page.waitForResponse((r) => r.url().includes('/reisen/reminder-settings/') && r.request().method() === 'PATCH'
    && r.request().postData() === body && r.ok());
  let done = saved('{"stayin":{"push":true}}');
  await section.getByRole('checkbox', { name: 'Check-in in der Unterkunft als Push' }).check();
  await done;
  done = saved('{"tripstart":{"inapp":false}}');
  await section.getByRole('checkbox', { name: 'Morgen geht’s los in der Glocke' }).uncheck();
  await done;

  await page.reload();
  await expect(section.getByRole('checkbox', { name: 'Check-in in der Unterkunft als Push' })).toBeChecked();
  await expect(section.getByRole('checkbox', { name: 'Morgen geht’s los in der Glocke' })).not.toBeChecked();
  await expect(section.getByRole('checkbox', { name: 'Morgen geht’s los als Push' })).toBeChecked();

  // 44-px-Klickfläche je Haken
  const hit = await section.locator('.reminders__hit').first().boundingBox();
  expect(hit!.width).toBeGreaterThanOrEqual(44);
  expect(hit!.height).toBeGreaterThanOrEqual(44);
  expect((await new AxeBuilder({ page }).include('.reminders').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
});
