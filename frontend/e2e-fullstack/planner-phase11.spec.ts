import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Planner Phase 11 (18.12.2026): Abschlussprüfung über Frontend, echte API und frische Testdatenbank
 * (playwright.fullstack.config.ts). Aufgaben deckt kernablauf.spec.ts ab; hier Notiz mit Autosave und Termin:
 * anlegen → Server speichert → nach dem Neuladen aus der Datenbank → eine zweite Person sieht nichts davon.
 * Testkonten entstehen nur in der Testdatenbank; das Passwort ist ein reiner Testwert.
 */
const PASSWORT = 'Testlauf-2026!';
const run = Date.now().toString(36);

async function registrieren(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill(name);
  await page.getByLabel('E-Mail-Adresse').fill(`${name.toLowerCase()}-p11-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  return page;
}

async function reiter(page: Page, name: string) {
  await page.goto('/organisation');
  if (/onboarding/.test(page.url())) await page.goto('/organisation');
  await page.getByRole('tab', { name, exact: true }).click();
}

test('Notiz mit Autosave und Termin bleiben nach dem Neuladen und sind privat', async ({ browser }) => {
  // Zwei Registrierungen und sechs Seitenaufrufe gegen den Entwicklungsserver: auf einem vollen Rechner reicht 1 Minute nicht
  test.setTimeout(150_000);
  const lena = await registrieren(browser, 'Lena');

  // Notiz: Titel und Text tippen, Autosave schreibt an den Server
  await reiter(lena, 'Notizen');
  const notizTitel = `Packliste ${run}`;
  const angelegt = lena.waitForResponse((r) => r.url().includes('/api/v1/organisation/notes/') && r.request().method() === 'POST');
  await lena.getByRole('button', { name: /^(Neue Notiz|Notiz erstellen)$/ }).filter({ visible: true }).first().click();
  await expect(lena.getByLabel('Titel', { exact: true })).toBeFocused(); // Editor lädt beim ersten Mal nach
  await lena.keyboard.type(notizTitel);
  await lena.keyboard.press('Enter');
  await lena.keyboard.type('Reisepass und Ladekabel');
  expect((await angelegt).status()).toBe(201);
  await expect(lena.locator('.npane__state')).toHaveText(/Gespeichert/, { timeout: 15_000 });

  // Termin über das Formular
  await reiter(lena, 'Kalender');
  await lena.getByRole('button', { name: 'Termin hinzufügen' }).first().click();
  const dialog = lena.getByRole('dialog');
  const terminTitel = `Zahnarzt ${run}`;
  await dialog.locator('#entry-title').fill(terminTitel);
  const termin = lena.waitForResponse((r) => r.url().includes('/api/v1/organisation/events/') && r.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  expect((await termin).status()).toBe(201);
  await expect(dialog).toHaveCount(0);

  // Neuladen: beides kommt aus der Datenbank
  await lena.reload(); // seit R1 (Gnadenfrist) darf der nächste Seitenaufruf auch mitten im Refresh kommen
  await reiter(lena, 'Notizen');
  await expect(lena.locator('.nrow .note__title', { hasText: notizTitel })).toBeVisible();
  await lena.locator('.nrow .note__title', { hasText: notizTitel }).click();
  await expect(lena.locator('.ne-prose')).toContainText('Reisepass und Ladekabel');
  await reiter(lena, 'Kalender');
  await expect(lena.getByText(terminTitel).first()).toBeVisible();

  // Zweite Person sieht weder Notiz noch Termin
  const jonas = await registrieren(browser, 'Jonas');
  await reiter(jonas, 'Notizen');
  await expect(jonas.getByText(notizTitel)).toHaveCount(0);
  await reiter(jonas, 'Kalender');
  await expect(jonas.getByText(terminTitel)).toHaveCount(0);
});
