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
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Was kommt dazu?' });
const sentence = (page: Page) => dialog(page).getByLabel('In einem Satz');
const kind = (page: Page, name: string) => dialog(page).getByRole('group', { name: 'Eintragen als' }).getByRole('button', { name, exact: true });
const preview = (page: Page) => dialog(page).locator('.result');
const save = (page: Page) => dialog(page).getByRole('button', { name: 'Eintragen', exact: true });
async function write(page: Page, text: string) {
  await plus(page).click();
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
  await expect(sentence(page)).toHaveValue('');
  await expect(dialog(page).getByRole('link')).toHaveCount(6);
  expect(writes(calls)).toEqual([]);
});

test('typed and cleared again: the forms open without a question', async ({ page }) => {
  await account(page);
  await write(page, 'Bäcker');
  await sentence(page).fill('');
  await dialog(page).getByRole('link', { name: 'Notiz' }).click();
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
