import { expect, test } from '@playwright/test';

/**
 * Planner Phase 11, R1 (18.12.2026): Wer neu lädt, während der Refresh der Sitzung unterwegs ist (zweimal F5), bleibt
 * angemeldet. Vorher verwarf der Browser die Antwort mit dem neuen Refresh-Cookie, der Server hatte das alte schon
 * gesperrt → Anmeldeseite. Jetzt gilt das unmittelbar vorige Token 30 s lang (core/auth_views._graced_refresh).
 * Abmelden bleibt endgültig. Testkonto nur in der frischen Testdatenbank, Passwort ist ein reiner Testwert.
 */
const run = Date.now().toString(36);

test('zweimal schnell neu laden meldet nicht ab, Abmelden bleibt endgültig', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Max');
  await page.getByLabel('E-Mail-Adresse').fill(`max-reload-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill('Testlauf-2026!');
  await page.getByLabel('Passwort wiederholen').fill('Testlauf-2026!');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  await page.goto('/organisation');
  await page.waitForLoadState('networkidle');

  for (let i = 0; i < 3; i++) {
    // neu laden und sofort wieder, sobald der Refresh-Aufruf losgeht
    const sent = page.waitForRequest((r) => r.url().includes('/auth/refresh/'));
    void page.reload().catch(() => undefined);
    await sent;
    await page.goto('/organisation');
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveURL(/\/organisation/);
    await expect(page.getByRole('tab', { name: 'Aufgaben', exact: true })).toBeVisible();
  }

  // Abmelden über das Kontomenü: danach hilft auch kein altes Cookie mehr
  await page.getByRole('button', { name: /Kontomenü/ }).click();
  await page.getByRole('menuitem', { name: /Abmelden/ }).click();
  await expect(page).not.toHaveURL(/\/organisation/);
  await page.goto('/organisation');
  await expect(page).toHaveURL(/\/login/);
});
