import AxeBuilder from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';

// Schnellerfassung hinter „+“ (D42, docs/LUMIKNOT_V3_PLAN.md Stufe 4). Welche Sätze was werden, prüft
// features/capture/capture-logic.spec.ts; hier: sehen, ändern, nachfragen, speichern, zurücknehmen.
const NOW = new Date(2026, 9, 14, 9, 0); // Mittwoch
const PHONE = { width: 390, height: 844 };
const list = { id: 4, name: 'Wocheneinkauf' };
const milk = { id: 70, name: 'Milch', quantity: '1 l', amount: '1.000', unit: 'l', is_checked: false, client_id: 'alt', shopping_list: 4 };

interface Call { method: string; path: string; body: Record<string, unknown> | null; key: string | undefined }
type Answer = { json?: unknown; status?: number } | 'abort';

async function account(page: Page, special: (call: Call) => Answer | undefined = () => undefined) {
  const calls: Call[] = [];
  await page.clock.setFixedTime(NOW);
  await page.setViewportSize(PHONE);
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v3'));
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const call: Call = { method: request.method(), path, body: request.postDataJSON(), key: request.headers()['idempotency-key'] };
    if (!path.startsWith('/auth/')) calls.push(call);
    const answer = special(call);
    if (answer === 'abort') return route.abort();
    if (answer) return route.fulfill(answer);
    if (path === '/auth/csrf/') return route.fulfill({ json: { csrfToken: 't' } });
    if (path === '/auth/refresh/') return route.fulfill({ json: { access: 't', user: { name: 'Mira', email: 'mira@example.com' } } });
    if (path === '/onboarding/profile/') return route.fulfill({ json: { needs_onboarding: false, completed: true, domains: [] } });
    if (path === '/plan/') return route.fulfill({ json: { truncated: false, failed: [], trips: [], items: [], tasks: [] } });
    if (path.endsWith('/categories/')) return route.fulfill({ json: [{ id: 1, name: 'Sonstiges', color: '#888888' }, { id: 2, name: 'Lebensmittel', color: '#338833' }] });
    if (path.endsWith('/transactions/') && call.method === 'GET')
      return route.fulfill({ json: [{ id: 9, amount: '3.20', type: 'EXPENSE', category: 2, date: '2026-10-01', note: 'Bäcker', recurring: false }] });
    if (path.endsWith('/summary/')) return route.fulfill({ json: { month: '2026-10', available: '100.00', planned_items: [] } });
    if (path === '/haushalt/einkauf/') return route.fulfill({ json: { list, lists: [list], items: [milk], done_items: [], counts: {} } });
    if (call.method === 'POST') return route.fulfill({ status: 201, json: { ...call.body, id: 55 } });
    if (call.method === 'DELETE') return route.fulfill({ status: 204 });
    return route.fulfill({ json: call.method === 'GET' ? [] : { id: 55 } });
  });
  await page.goto('/plan');
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
  return calls;
}
const plus = (page: Page) => page.getByRole('navigation', { name: 'Mobile Navigation' }).getByRole('button', { name: 'Neu hinzufügen' });
const dialog = (page: Page) => page.getByRole('dialog');
const action = (page: Page, name: string) => dialog(page).getByRole('button', { name });
const sentence = (page: Page) => dialog(page).getByLabel('In einem Satz');
const kind = (page: Page, name: string) => dialog(page).getByRole('group', { name: 'Eintragen als' }).getByRole('button', { name, exact: true });
const preview = (page: Page) => dialog(page).locator('.result');
const save = (page: Page) => dialog(page).getByRole('button', { name: 'Eintragen', exact: true });
async function write(page: Page, text: string) {
  await plus(page).click();
  await action(page, 'In einem Satz').click();
  await expect(sentence(page)).toBeFocused();
  await sentence(page).fill(text);
}
const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET');

test('an expense: seen before it is saved, category from earlier, undo deletes it', async ({ page }) => {
  const calls = await account(page);
  await write(page, 'Bäcker 4,50');
  await expect(kind(page, 'Ausgabe')).toHaveAttribute('aria-pressed', 'true');
  await expect(preview(page)).toContainText('Bäcker');
  await expect(preview(page)).toContainText('4,50 € · Heute');
  await expect(dialog(page).getByRole('combobox', { name: /Kategorie/ }).or(dialog(page).getByRole('button', { name: /Lebensmittel/ })).first()).toContainText('Lebensmittel');
  expect(writes(calls)).toEqual([]);
  await sentence(page).press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText('Ausgabe eingetragen: Bäcker, 4,50 €.')).toBeVisible();
  expect(writes(calls)[0]).toMatchObject({ body: { amount: '4.50', type: 'EXPENSE', category: 2, date: '2026-10-14', note: 'Bäcker' }, key: expect.any(String) });
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.getByText('Zurückgenommen.')).toBeVisible();
  expect(writes(calls)[1]).toMatchObject({ method: 'DELETE', path: expect.stringMatching(/transactions\/55\/$/) });
  expect(page.url()).not.toContain('cker'); // Eingaben stehen nie in der Adresse
});

for (const [text, name, path, body] of [
  ['Zahnarzt morgen 10 Uhr', 'Termin', '/organisation/events/', { title: 'Zahnarzt' }],
  ['Steuer bis 31.10.', 'Aufgabe', '/organisation/tasks/', { title: 'Steuer', due_date: '2026-10-31', due_time: null }],
  ['Notiz: WLAN der Ferienwohnung', 'Notiz', '/organisation/notes/', { title: 'WLAN der Ferienwohnung' }],
] as const)
  test(`„${text}“ becomes ${name}; the open page reloads; undo removes it`, async ({ page }) => {
    const calls = await account(page);
    await write(page, text);
    await expect(kind(page, name)).toHaveAttribute('aria-pressed', 'true');
    const loads = () => calls.filter((c) => c.path === '/plan/').length;
    const before = loads();
    await save(page).click();
    await expect(page.getByText(`${name} eingetragen: ${body.title}.`)).toBeVisible();
    expect(writes(calls)[0]).toMatchObject({ path, body, key: expect.any(String) });
    await expect.poll(loads).toBeGreaterThan(before);
    await page.getByRole('button', { name: 'Rückgängig' }).click();
    await expect(page.getByText('Zurückgenommen.')).toBeVisible();
    expect(writes(calls)[1]).toMatchObject({ method: 'DELETE', path: `${path}55/` });
  });

test('one tap changes the kind, and only what is missing is asked for', async ({ page }) => {
  const calls = await account(page);
  await write(page, 'Milch');
  await expect(preview(page)).toContainText('auf „Wocheneinkauf“');
  await kind(page, 'Ausgabe').click();
  await save(page).click();
  await expect(page.getByText('Welcher Betrag?').first()).toBeVisible();
  await dialog(page).getByLabel('Betrag in Euro').fill('1,19');
  await expect(preview(page)).toContainText('1,19 €');
  await kind(page, 'Termin').click();
  await expect(preview(page)).toContainText('Tag fehlt noch');
  await save(page).click();
  await expect(page.getByText('An welchem Tag?').first()).toBeVisible();
  expect(writes(calls)).toEqual([]);
  // Mit dem Tag im Satz ist die Frage erledigt, die gewählte Art bleibt
  await sentence(page).fill('Milch Freitag');
  await expect(preview(page)).toContainText('ganztägig');
  await save(page).click();
  await expect(page.getByText('Termin eingetragen: Milch.')).toBeVisible();
});

test('several things go on the list; undo takes back exactly those', async ({ page }) => {
  let id = 100;
  const calls = await account(page, (c) => (c.method === 'POST' && c.path === '/haushalt/einkauf/eintraege/' ? { status: 201, json: { ...c.body, id: id++ } } : undefined));
  await write(page, '3 Äpfel, Brot und Butter');
  await expect(preview(page)).toContainText('3 Äpfel, Brot, Butter');
  await save(page).click();
  await expect(page.getByText('Auf „Wocheneinkauf“: Äpfel, Brot, Butter.')).toBeVisible();
  expect(writes(calls).map((c) => c.body?.['quantity'])).toEqual(['3', undefined, undefined]);
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.getByText('Zurückgenommen.')).toBeVisible();
  expect(writes(calls).slice(3).map((c) => `${c.method} ${c.path}`)).toEqual([100, 101, 102].map((n) => `DELETE /haushalt/einkauf/eintraege/${n}/`));
});

test('something already on the list is never deleted by undo, its quantity comes back', async ({ page }) => {
  const calls = await account(page, (c) => (c.method === 'POST' && c.path === '/haushalt/einkauf/eintraege/' ? { json: { ...milk, quantity: '2 l', amount: '2.000' } } : undefined));
  await write(page, '2 l Milch');
  await save(page).click();
  await expect(page.getByText('Milch: steht schon auf „Wocheneinkauf“, Menge geändert.')).toBeVisible();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.getByText('Zurückgenommen.')).toBeVisible();
  expect(writes(calls)[1]).toMatchObject({ method: 'PATCH', path: '/haushalt/einkauf/eintraege/70/', body: { quantity: '1 l', amount: '1.000', unit: 'l' } });
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
});

test('without a connection the sentence stays, and the retry uses the same key', async ({ page }) => {
  let attempt = 0;
  const calls = await account(page, (c) => (c.method === 'POST' && c.path === '/organisation/tasks/' && !attempt++ ? 'abort' : undefined));
  await write(page, 'Zahnarzt anrufen');
  await save(page).click();
  await expect(page.getByText(/Noch nicht gespeichert\./).first()).toBeVisible();
  await expect(sentence(page)).toHaveValue('Zahnarzt anrufen');
  await save(page).click();
  await expect(page.getByText('Aufgabe eingetragen: Zahnarzt anrufen.')).toBeVisible();
  const [first, second] = writes(calls);
  expect(second.key).toBe(first.key);
});

test('cancelling asks once, saves nothing and starts empty next time', async ({ page }) => {
  const calls = await account(page);
  await write(page, 'Bäcker 4,50');
  await page.keyboard.press('Escape');
  // Getipptes geht nicht mehr mit einem Tastendruck verloren (V3, 29.12.2026)
  await expect(dialog(page).getByText('Änderungen verwerfen?')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Verwerfen' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(plus(page)).toBeFocused();
  await plus(page).click();
  await expect(action(page, 'Aufgabe erstellen')).toBeFocused();
  await action(page, 'In einem Satz').click();
  await expect(sentence(page)).toHaveValue('');
  expect(writes(calls)).toEqual([]);
});

test('typed and cleared again: the full form opens without a question', async ({ page }) => {
  await account(page);
  await write(page, 'Bäcker');
  await sentence(page).fill('');
  await action(page, 'Etwas anderes').click();
  await action(page, 'Notiz erstellen').click();
  await dialog(page).getByRole('link', { name: 'Alle Angaben' }).click();
  await expect(page).toHaveURL(/\/organisation/);
  await expect(page.getByText('Änderungen verwerfen?')).toHaveCount(0);
});

test('a failed undo says so and can be repeated', async ({ page }) => {
  let attempt = 0;
  await account(page, (c) => (c.method === 'DELETE' && !attempt++ ? { status: 500, json: {} } : undefined));
  await write(page, 'Zahnarzt anrufen');
  await save(page).click();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.getByText(/Das Zurücknehmen hat nicht geklappt/)).toBeVisible();
  await page.getByRole('button', { name: 'Noch einmal' }).click();
  await expect(page.getByText('Zurückgenommen.')).toBeVisible();
});

test('over the monthly budget it asks first', async ({ page }) => {
  const calls = await account(page, (c) => (c.path.endsWith('/summary/') ? { json: { month: '2026-10', available: '3.00', planned_items: [] } } : undefined));
  await write(page, 'Bäcker 4,50');
  await save(page).click();
  await expect(dialog(page).getByRole('alert')).toContainText('1,50 € über deinem Monatsbudget');
  expect(writes(calls)).toEqual([]);
  await dialog(page).getByRole('button', { name: 'Trotzdem eintragen' }).click();
  await expect(page.getByText('Ausgabe eingetragen: Bäcker, 4,50 €.')).toBeVisible();
});

test('without a household shopping explains itself; another kind still works', async ({ page }) => {
  await account(page, (c) => (c.path === '/haushalt/einkauf/' ? { status: 400, json: ['Dieses Konto ist noch keinem Haushalt zugeordnet.'] } : undefined));
  await write(page, 'Milch');
  await expect(dialog(page).getByRole('alert')).toContainText('Für Einkäufe brauchst du einen Haushalt');
  await kind(page, 'Aufgabe').click();
  await expect(dialog(page).getByRole('alert')).toHaveCount(0);
  await save(page).click();
  await expect(page.getByText('Aufgabe eingetragen: Milch.')).toBeVisible();
});

test('an account without categories can set them up in place', async ({ page }) => {
  const calls = await account(page, (c) => {
    if (c.path.endsWith('/categories/') && c.method === 'GET') return { json: [] };
    return c.method === 'POST' && c.path.includes('/categories/') ? { json: [{ id: 3, name: 'Sonstiges', color: '#888888' }] } : undefined;
  });
  await write(page, 'Kino 12 €');
  await dialog(page).getByRole('button', { name: 'Übliche Kategorien anlegen' }).click();
  await expect(dialog(page).getByText('Sonstiges').first()).toBeVisible();
  await save(page).click();
  await expect(page.getByText('Ausgabe eingetragen: Kino, 12,00 €.')).toBeVisible();
  expect(writes(calls).at(-1)?.body).toMatchObject({ category: 3 });
});

test('demo: captured on the shopping list and taken back again', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v3'));
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt?tab=einkaufen');
  const row = page.getByRole('main').getByText('Hafermilch Barista');
  await write(page, 'Einkauf: Hafermilch Barista');
  await save(page).click();
  await expect(row.first()).toBeVisible();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(row).toHaveCount(0);
});

// ---------- Erst die Handlung, dann das kurze Formular ----------
const field = (page: Page, name: string) => dialog(page).getByLabel(name, { exact: true });
const more = (page: Page) => dialog(page).getByRole('link', { name: /^(Alle Angaben|Zur Einkaufsliste)$/ });
async function start(page: Page, name: string) {
  await plus(page).click();
  await action(page, name).click();
  await expect(page.getByRole('dialog', { name })).toBeVisible();
}
async function pickDay(page: Page, label: RegExp, iso: string) {
  await dialog(page).getByRole('button', { name: label }).click();
  await dialog(page).locator(`[data-iso="${iso}"]`).click();
}
async function pickTime(page: Page, label: RegExp, hour: string, minute: string) {
  await dialog(page).getByRole('button', { name: label }).click();
  await dialog(page).locator('[data-group="hour"]').getByText(hour, { exact: true }).click();
  await dialog(page).locator('[data-group="minute"]').getByText(minute).click();
}

test('the choice comes first: six actions in the order of the brief, then one sentence', async ({ page }) => {
  await account(page);
  await plus(page).click();
  const list = dialog(page).getByRole('list', { name: 'Was möchtest du tun?' });
  await expect(list.getByRole('listitem')).toHaveText(['Aufgabe erstellen', 'Termin erstellen', 'Ausgabe erfassen', 'Einkaufsartikel hinzufügen', 'Notiz erstellen', 'Reise anlegen']);
  await expect(action(page, 'Aufgabe erstellen')).toBeFocused();
  await expect(save(page)).toHaveCount(0);
  await action(page, 'Notiz erstellen').click();
  await expect(field(page, 'Notiz')).toBeFocused();
  await action(page, 'Etwas anderes').click();
  await expect(action(page, 'Notiz erstellen')).toBeFocused();
});

test('form expense: amount is enough, today is set, nothing is booked before „Eintragen“', async ({ page }) => {
  const calls = await account(page);
  await start(page, 'Ausgabe erfassen');
  await expect(field(page, 'Betrag in Euro')).toBeFocused();
  await save(page).click();
  await expect(dialog(page).locator('.field__error')).toHaveText('Welcher Betrag? Zum Beispiel 4,50.');
  await expect(field(page, 'Betrag in Euro')).toHaveAttribute('aria-invalid', 'true');
  await field(page, 'Betrag in Euro').fill('vier');
  await expect(dialog(page).locator('.field__error')).toContainText('als Zahl');
  await field(page, 'Betrag in Euro').fill('4,5');
  await dialog(page).getByLabel(/^Wofür/).fill('Bäcker');
  await expect(dialog(page).getByText('Lebensmittel')).toBeVisible(); // aus einer früheren Ausgabe
  expect(writes(calls)).toEqual([]);
  await save(page).click();
  await expect(page.getByText('Ausgabe eingetragen: Bäcker, 4,50 €.')).toBeVisible();
  expect(writes(calls)).toHaveLength(1);
  expect(writes(calls)[0]).toMatchObject({ body: { amount: '4.50', type: 'EXPENSE', category: 2, date: '2026-10-14', note: 'Bäcker', recurring: false }, key: expect.any(String) });
});

test('form expense: over the budget it asks before booking', async ({ page }) => {
  const calls = await account(page, (c) => (c.path.endsWith('/summary/') ? { json: { month: '2026-10', available: '3.00', planned_items: [] } } : undefined));
  await start(page, 'Ausgabe erfassen');
  await field(page, 'Betrag in Euro').fill('4,50');
  await save(page).click();
  await expect(dialog(page).getByRole('alert')).toContainText('über deinem Monatsbudget');
  expect(writes(calls)).toEqual([]);
  await dialog(page).getByRole('button', { name: 'Trotzdem eintragen' }).click();
  await expect(page.getByText('Ausgabe eingetragen: 4,50 €.')).toBeVisible();
});

test('form event: a day is required, times are optional, past midnight is said', async ({ page }) => {
  const calls = await account(page);
  await start(page, 'Termin erstellen');
  await save(page).click();
  await expect(dialog(page).locator('.field__error')).toHaveText(['Wie heißt der Termin?', 'An welchem Tag?']);
  await field(page, 'Titel').fill('Konzert');
  await pickDay(page, /^Datum/, '2026-10-16');
  await expect(dialog(page).getByText('Ohne Beginn gilt er ganztägig.')).toBeVisible();
  await pickTime(page, /^Ende/, '01', '00');
  await save(page).click();
  await expect(dialog(page).locator('.field__error')).toHaveText('Wann beginnt der Termin?');
  await pickTime(page, /^Beginn/, '22', '00');
  await expect(dialog(page).getByText('Endet am nächsten Tag.')).toBeVisible();
  await save(page).click();
  await expect(page.getByText('Termin eingetragen: Konzert.')).toBeVisible();
  const body = writes(calls)[0].body as { starts_at: string; ends_at: string };
  expect(writes(calls)[0]).toMatchObject({ path: '/organisation/events/', body: { title: 'Konzert', all_day: false } });
  expect(Date.parse(body.ends_at) - Date.parse(body.starts_at)).toBe(3 * 3_600_000);
});

test('form shopping: name, amount and the list I choose', async ({ page }) => {
  const other = { id: 5, name: 'Drogerie' };
  const calls = await account(page, (c) => (c.path === '/haushalt/einkauf/listen/' ? { json: [list, other] } : undefined));
  await page.route(/einkauf\/\?.*5/, (r) => r.fulfill({ json: { list: other, lists: [], items: [], done_items: [], counts: {} } }));
  await start(page, 'Einkaufsartikel hinzufügen');
  await save(page).click();
  await expect(dialog(page).locator('.field__error')).toHaveText('Was soll auf die Liste?');
  await field(page, 'Artikel').fill('Seife, flüssig'); // ein Feld, ein Artikel: hier wird nichts zerlegt
  await dialog(page).getByLabel(/^Menge/).fill('2 Stück');
  await dialog(page).getByRole('combobox', { name: 'Einkaufsliste' }).click();
  await page.getByRole('option', { name: 'Drogerie' }).click();
  await save(page).click();
  await expect(page.getByText('Auf „Drogerie“: Seife, flüssig.')).toBeVisible();
  expect(writes(calls)).toHaveLength(1);
  expect(writes(calls)[0].body).toMatchObject({ name: 'Seife, flüssig', quantity: '2 Stück', shopping_list: 5, client_id: expect.any(String) });
});

test('form note: the text is enough and stays plain text', async ({ page }) => {
  const calls = await account(page);
  await start(page, 'Notiz erstellen');
  await save(page).click();
  await expect(dialog(page).locator('.field__error')).toHaveText('Schreib etwas in die Notiz.');
  await field(page, 'Notiz').fill('WLAN: 1234\nzweite Zeile');
  await save(page).click();
  await expect(page.getByText('Notiz eingetragen: WLAN: 1234.')).toBeVisible();
  expect(writes(calls)[0]).toMatchObject({ path: '/organisation/notes/', body: { title: '' } });
  expect(String(writes(calls)[0].body?.['body'])).toContain('zweite Zeile');
});

test('form task: the server decides who may; its answer is shown and the entry stays', async ({ page }) => {
  let attempt = 0;
  const calls = await account(page, (c) => {
    if (c.method !== 'POST' || c.path !== '/haushalt/aufgaben/') return undefined;
    return attempt++ ? { status: 201, json: { id: 8 } } : { status: 403, json: { detail: 'Das darfst du in diesem Haushalt nicht.' } };
  });
  await start(page, 'Aufgabe erstellen');
  await field(page, 'Was ist zu tun?').fill('Fenster putzen');
  await dialog(page).getByRole('radio', { name: 'Haushalt' }).click();
  await expect(more(page)).toHaveCount(0); // das volle Formular in Organisation wäre privat
  await save(page).click();
  await expect(page.getByText(/Noch nicht gespeichert\./).first()).toBeVisible();
  await expect(field(page, 'Was ist zu tun?')).toHaveValue('Fenster putzen');
  await save(page).click();
  await expect(page.getByText('Aufgabe im Haushalt eingetragen: Fenster putzen.')).toBeVisible();
  const [first, second] = writes(calls);
  expect(second.key).toBe(first.key);
});

test('a double click saves once', async ({ page }) => {
  const calls = await account(page);
  await start(page, 'Aufgabe erstellen');
  await field(page, 'Was ist zu tun?').fill('Müll');
  await save(page).dblclick();
  await expect(page.getByText('Aufgabe eingetragen: Müll.')).toBeVisible();
  expect(writes(calls)).toHaveLength(1);
});

test('what I chose without typing is protected too, and changing the action keeps the title', async ({ page }) => {
  await account(page);
  await start(page, 'Aufgabe erstellen');
  await pickDay(page, /^Fällig am/, '2026-10-20');
  await page.keyboard.press('Escape');
  await expect(dialog(page).getByText('Änderungen verwerfen?')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Weiter bearbeiten' }).click();
  await field(page, 'Was ist zu tun?').fill('Zahnarzt');
  await action(page, 'Etwas anderes').click();
  await action(page, 'Termin erstellen').click();
  await expect(field(page, 'Titel')).toHaveValue('Zahnarzt');
  await expect(dialog(page).getByRole('button', { name: /^Datum/ })).toContainText('20');
});

test.describe('„Alle Angaben“ takes along what is already there, and the form there protects it', () => {
  for (const [name, fill, check] of [
    ['Ausgabe erfassen', async (p: Page) => { await field(p, 'Betrag in Euro').fill('12,30'); await dialog(p).getByLabel(/^Wofür/).fill('Kino'); },
      async (p: Page) => { await expect(p.locator('#booking-amount')).toHaveValue('12,30'); await expect(p.locator('#booking-note')).toHaveValue('Kino'); }],
    ['Aufgabe erstellen', async (p: Page) => { await field(p, 'Was ist zu tun?').fill('Steuer'); await pickDay(p, /^Fällig am/, '2026-10-20'); },
      async (p: Page) => { await expect(p.locator('#entry-title')).toHaveValue('Steuer'); await expect(dialog(p).getByRole('button', { name: /^Fällig am/ })).toContainText('20'); }],
    ['Termin erstellen', async (p: Page) => { await field(p, 'Titel').fill('Chor'); await pickDay(p, /^Datum/, '2026-10-20'); },
      async (p: Page) => { await expect(p.locator('#entry-title')).toHaveValue('Chor'); await expect(dialog(p).getByLabel('Ganztägig')).toBeChecked(); }],
  ] as const)
    test(name, async ({ page }) => {
      await page.clock.setFixedTime(NOW);
      await page.setViewportSize(PHONE);
      await page.goto('/demo/plan?navigation=v3');
      await start(page, name);
      await fill(page);
      await more(page).click();
      await expect(page.getByRole('dialog', { name })).toHaveCount(0);
      await check(page);
      expect(decodeURIComponent(page.url())).not.toMatch(/Kino|Steuer|Chor|12,30/);
      await page.keyboard.press('Escape');
      await expect(dialog(page).getByText('Änderungen verwerfen?')).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Verwerfen' }).click();
      await expect(dialog(page)).toHaveCount(0);
      // Beim nächsten Mal beginnt alles leer
      await start(page, name);
      await more(page).click();
      await expect(page.locator(name === 'Ausgabe erfassen' ? '#booking-amount' : '#entry-title')).toHaveValue('');
    });

  test('Notiz, Einkauf und Reise', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/demo/plan?navigation=v3');
    await start(page, 'Einkaufsartikel hinzufügen');
    await field(page, 'Artikel').fill('Hafermilch');
    await dialog(page).getByLabel(/^Menge/).fill('2 l');
    await more(page).click();
    await expect(page.locator('#new-item-name')).toHaveValue('2 l Hafermilch');
    await page.locator('#new-item-name').blur(); // beim Tippen ist die Leiste am Handy ausgeblendet
    await plus(page).click();
    await action(page, 'Aufgabe erstellen').click();
    await field(page, 'Was ist zu tun?').fill('Lissabon');
    await action(page, 'Etwas anderes').click();
    await dialog(page).getByRole('link', { name: 'Reise anlegen' }).click();
    await expect(page).toHaveURL(/reisen/);
    await expect(dialog(page).getByLabel(/Titel|Name/).first()).toHaveValue('Lissabon');
    await page.goto('/demo/plan?navigation=v3');
    await start(page, 'Notiz erstellen');
    await field(page, 'Notiz').fill('Ideen für den Garten');
    await more(page).click();
    await expect(page.getByRole('textbox').filter({ hasText: 'Ideen für den Garten' })).toBeVisible();
  });
});

for (const scheme of ['light', 'dark'] as const)
  test(`every short form fits and stays accessible (${scheme})`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((choice) => localStorage.setItem('4io-darstellung', choice), scheme);
    await account(page, (c) => (c.path === '/haushalt/einkauf/listen/' ? { json: [list, { id: 5, name: 'Drogerie' }] } : undefined));
    await plus(page).click();
    for (const name of ['', 'Aufgabe erstellen', 'Termin erstellen', 'Ausgabe erfassen', 'Einkaufsartikel hinzufügen', 'Notiz erstellen']) {
      if (name) {
        await action(page, name).click();
        await save(page).click(); // mit Fehlern am Feld
      }
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const box = dialog(page).locator('.modal-form__body');
        expect(await box.evaluate((el) => el.scrollWidth <= el.clientWidth), `${name} ${width}px`).toBe(true);
        const small = await box.getByRole('button').or(box.getByRole('link')).evaluateAll((els) => els.filter((el) => el.checkVisibility() && el.getBoundingClientRect().height < 43.5).map((el) => el.textContent));
        expect(small, `${name} ${width}px`).toEqual([]);
      }
      // Die Meldung oben verschwindet von selbst; geprüft wird das Formular
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations, name).toEqual([]);
      if (name) await action(page, 'Etwas anderes').click();
      if (name === 'Aufgabe erstellen') await expect(dialog(page).locator('.field__error')).toHaveCount(0);
    }
  });

for (const scheme of ['light', 'dark'] as const)
  test(`fits and stays accessible on phone and laptop (${scheme})`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((choice) => localStorage.setItem('4io-darstellung', choice), scheme);
    await account(page);
    await write(page, 'Bäcker 4,50');
    for (const [text, name] of [['Bäcker 4,50', 'Ausgabe'], ['Friseurtermin', 'Termin'], ['Milch, Brot', 'Einkauf']] as const) {
      await sentence(page).fill(text);
      await kind(page, name).click();
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const box = dialog(page).locator('.modal-form__body');
        expect(await box.evaluate((el) => el.scrollWidth <= el.clientWidth), `${name} ${width}px`).toBe(true);
      }
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    }
  });
