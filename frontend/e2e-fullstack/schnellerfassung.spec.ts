import { Page, expect, test } from '@playwright/test';

/** Schnellerfassung (D42, Stufe 4) gegen das echte Backend: jede Art kommt an und lässt sich zurücknehmen. */
const PASSWORT = 'Testlauf-2026!';
const EMAIL = `satz-${Date.now().toString(36)}@example.test`;

async function capture(page: Page, text: string, path: string, status = 201) {
  await page.getByRole('button', { name: 'Neu hinzufügen' }).click();
  await page.getByRole('dialog', { name: 'Was kommt dazu?' }).getByRole('button', { name: 'In einem Satz' }).click();
  const dialog = page.getByRole('dialog', { name: 'In einem Satz' });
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

async function register(page: Page, email: string) {
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v3'));
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Lena');
  await page.getByLabel('E-Mail-Adresse').fill(email);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  await page.goto('/plan');
  if (/onboarding/.test(page.url())) await page.goto('/plan');
}

test('Ausgabe, Termin, Aufgabe, Notiz und Einkauf erfassen und zurücknehmen', async ({ page }) => {
  await register(page, EMAIL);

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

test('jede Handlung mit ihrem kurzen Formular, die Reise im Formular von Reisen', async ({ page }) => {
  await register(page, `formular-${Date.now().toString(36)}@example.test`);
  const dialog = page.getByRole('dialog');
  const open = async (name: string) => {
    await page.getByRole('button', { name: 'Neu hinzufügen' }).click();
    await dialog.getByRole('button', { name }).click();
    await expect(page.getByRole('dialog', { name })).toBeVisible();
  };
  const save = async (path: string) => {
    const answer = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith(path) && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'Eintragen', exact: true }).click();
    const saved = await answer;
    expect(saved.status(), await saved.text()).toBe(201);
    await expect(dialog).toHaveCount(0);
    return saved.json();
  };

  await open('Ausgabe erfassen');
  await dialog.getByLabel('Betrag in Euro').fill('12,30');
  await dialog.getByLabel(/^Wofür/).fill('Kino');
  const setup = dialog.getByRole('button', { name: 'Übliche Kategorien anlegen' });
  await setup.or(dialog.getByText('Kategorie', { exact: true })).first().waitFor();
  if (await setup.isVisible()) await setup.click();
  await expect(dialog.getByText('Kategorie', { exact: true })).toBeVisible();
  const expense = await save('/finanzen/private/transactions/');
  expect(expense).toMatchObject({ amount: '12.30', note: 'Kino', type: 'EXPENSE' });
  await undo(page, `/finanzen/private/transactions/${expense.id}/`);

  await open('Termin erstellen');
  await dialog.getByLabel('Titel').fill('Konzert');
  await dialog.getByRole('button', { name: /^Datum/ }).click();
  await dialog.locator('[aria-current="date"]').click();
  expect(await save('/organisation/events/')).toMatchObject({ title: 'Konzert', all_day: true });

  await open('Aufgabe erstellen');
  await dialog.getByLabel('Was ist zu tun?').fill('Balkon fegen');
  expect(await save('/organisation/tasks/')).toMatchObject({ title: 'Balkon fegen', due_date: null });

  await open('Einkaufsartikel hinzufügen');
  await dialog.getByLabel('Artikel', { exact: true }).fill('Brot');
  await dialog.getByLabel(/^Menge/).fill('2');
  await expect(dialog.getByText('Kommt auf „').or(dialog.getByRole('combobox', { name: 'Einkaufsliste' }))).toBeVisible();
  expect(await save('/haushalt/einkauf/eintraege/')).toMatchObject({ name: 'Brot' });

  // Ohne Titel, mit Sonderzeichen: Der Server nimmt den Text an, wie er da steht
  await open('Notiz erstellen');
  await dialog.getByLabel('Notiz', { exact: true }).fill('WLAN *Gast*\nzweite Zeile');
  const note = await save('/organisation/notes/');
  expect(note).toMatchObject({ title: '' });
  await page.goto(`/organisation?tab=notes&kind=note&id=${note.id}`);
  await expect(page.getByRole('textbox', { name: 'Notizinhalt' })).toContainText('WLAN *Gast*');
  await expect(page.getByRole('textbox', { name: 'Notizinhalt' })).toContainText('zweite Zeile');

  await page.goto('/plan');
  await page.getByRole('button', { name: 'Neu hinzufügen' }).click();
  await dialog.getByRole('link', { name: 'Reise anlegen' }).click();
  await expect(page).toHaveURL(/\/reisen/);
  await expect(dialog.getByLabel(/^(Titel|Name)/).first()).toBeVisible();
});
