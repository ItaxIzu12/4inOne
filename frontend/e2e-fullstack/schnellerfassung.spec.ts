import { Page, expect, test } from '@playwright/test';

/** Schnellerfassung (D42, Stufe 4) gegen das echte Backend: jede Art kommt an und lässt sich zurücknehmen. */
const PASSWORT = 'Testlauf-2026!';
const EMAIL = `satz-${Date.now().toString(36)}@example.test`;

async function capture(page: Page, text: string, path: string, status = 201) {
  await page.getByRole('navigation').getByRole('button', { name: /hinzufügen/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Was kommt dazu?' });
  await dialog.getByLabel('In einem Satz').fill(text);
  const create = dialog.getByRole('button', { name: 'Übliche Kategorien anlegen' });
  if (path.includes('transactions')) await create.or(dialog.getByText('Kategorie', { exact: true })).first().waitFor();
  if (await create.isVisible()) {
    await create.click();
    await expect(create).toHaveCount(0);
  }
  if (path.includes('einkauf')) await expect(dialog.getByText(/auf „/)).toBeVisible();
  const answer = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith(path) && r.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'Eintragen', exact: true }).click();
  const saved = await answer;
  expect(saved.status(), await saved.text()).toBe(status);
  await expect(dialog).toHaveCount(0);
  return saved.json();
}
async function undo(page: Page, path: string) {
  const answer = page.waitForResponse((r) => r.url().includes(path) && r.request().method() === 'DELETE');
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  expect((await answer).status()).toBe(204);
  await expect(page.getByText('Zurückgenommen.')).toBeVisible();
}

test('Ausgabe, Termin, Aufgabe, Notiz und Einkauf erfassen und zurücknehmen', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v3'));
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Lena');
  await page.getByLabel('E-Mail-Adresse').fill(EMAIL);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  await page.goto('/plan');
  if (/onboarding/.test(page.url())) await page.goto('/plan');

  for (const [text, path, body] of [
    ['Bäcker 4,50', '/finanzen/private/transactions/', { amount: '4.50', note: 'Bäcker' }],
    ['Zahnarzt morgen 10 Uhr', '/organisation/events/', { title: 'Zahnarzt', all_day: false }],
    ['Zahnarzt anrufen', '/organisation/tasks/', { title: 'Zahnarzt anrufen' }],
    ['Notiz: WLAN der Ferienwohnung', '/organisation/notes/', { title: 'WLAN der Ferienwohnung' }],
    ['2 l Milch', '/haushalt/einkauf/eintraege/', { name: 'Milch', quantity: '2 l' }],
  ] as const) {
    const saved = await capture(page, text, path);
    expect(saved).toMatchObject(body);
    await undo(page, `${path}${saved.id}/`);
  }

  // Steht der Artikel schon auf der Liste, bringt Rückgängig nur die alte Menge zurück
  const items = '/haushalt/einkauf/eintraege/';
  const first = await capture(page, '1,5 l Hafermilch', items);
  expect((await capture(page, '2 l Hafermilch', items)).id).toBe(first.id);
  const restored = page.waitForResponse((r) => r.url().endsWith(`${items}${first.id}/`) && r.request().method() === 'PATCH');
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  expect(await (await restored).json()).toMatchObject({ quantity: first.quantity, amount: first.amount, unit: first.unit });

  // Bleibt die Aufgabe stehen, steht sie nach dem Neuladen genau einmal im Plan
  await capture(page, 'Aufgabe: Balkon fegen', '/organisation/tasks/');
  await page.goto('/plan?ansicht=aufgaben');
  await expect(page.getByRole('main').getByText('Balkon fegen')).toHaveCount(1);
});
