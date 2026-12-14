import { expect, Page, test } from '@playwright/test';

/**
 * Home Phase 05 gegen das echte Backend (Definition of Done: der ganze Ablauf bleibt gespeichert):
 * Einträge mit Menge → ohne Netz hinzufügen, ändern, abhaken, entfernen → mit Netz genau einmal übertragen →
 * teilweise abschließen mit Geschäft und Betrag → Historie und Liste stimmen nach Neuladen → dieselbe Anfrage
 * ein zweites Mal schließt nichts doppelt ab → Einträge eines anderen Kontos bleiben unerreichbar.
 */
const PASSWORT = 'Testlauf-2026!';
const API = 'http://localhost:8010/api/v1';
const run = Date.now().toString(36);

async function register(page: Page, name: string) {
  trackToken(page);
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill(name);
  await page.getByLabel('E-Mail-Adresse').fill(`${name.toLowerCase()}-einkauf-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  await page.goto('/haushalt?tab=einkaufen');
  if (/onboarding/.test(page.url())) await page.goto('/haushalt?tab=einkaufen');
  await expect(page.locator('#new-item-name')).toBeVisible();
}

/** Zuletzt von der App selbst gesendeter Zugang je Seite. */
const tokens = new WeakMap<Page, string>();
function trackToken(page: Page) {
  page.on('request', (r) => {
    const auth = r.headers()['authorization'];
    if (auth?.startsWith('Bearer ') && r.url().startsWith(API)) tokens.set(page, auth);
  });
}

/**
 * API-Aufruf mit dem Zugang der angemeldeten Person. Nutzt das Access-Token, das die App gerade selbst sendet –
 * ein eigener Aufruf von /auth/refresh/ würde das Refresh-Cookie drehen und könnte sich mit dem Refresh der App
 * (z. B. direkt nach page.reload()) überschneiden: dann gilt eines der beiden als gesperrt und die App meldet ab.
 */
function api(page: Page, path: string, method = 'GET', body?: unknown) {
  const auth = tokens.get(page);
  if (!auth) throw new Error('Noch kein Zugang von der App gesehen');
  return page.evaluate(
    async ({ base, path, method, body, auth }) => {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, json: res.status === 204 ? null : await res.json() };
    },
    { base: API, path, method, body, auth },
  );
}

async function add(page: Page, text: string) {
  const created = page.waitForResponse((r) => r.url().endsWith('/haushalt/einkauf/eintraege/') && r.request().method() === 'POST');
  await page.locator('#new-item-name').fill(text);
  await page.locator('#new-item-name').press('Enter');
  expect((await created).status()).toBeLessThan(300);
}

test('Einkauf: offline bearbeiten, einmal übertragen, teilweise abschließen, Historie bleibt, kein Doppelabschluss', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await register(page, 'Sophie');

  await add(page, '2 l Milch');
  await add(page, 'Brot');
  await add(page, 'Tomaten 500 g');
  await expect(page.getByRole('button', { name: 'Milch, 2 l abhaken' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('4io-offline-einkauf')?.includes('Tomaten') ?? false)).toBe(true);

  // ---------- ohne Netz: hinzufügen, abhaken, ändern, entfernen ----------
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Milch, 2 l abhaken' }).click();
  await expect(page.getByText('Du bist offline.')).toBeVisible();
  await page.locator('#new-item-name').fill('Kaffee 500 g');
  await page.locator('#new-item-name').press('Enter');
  await expect(page.getByRole('button', { name: 'Kaffee, 500 g abhaken' })).toBeVisible();
  await page.getByRole('button', { name: 'Kaffee, 500 g abhaken' }).click();
  await page.getByRole('button', { name: 'Brot: Aktionen' }).click();
  await page.getByRole('menuitem', { name: 'Von der Liste entfernen' }).click();
  await expect(page.getByText('4 Änderungen warten')).toBeVisible();
  // Abschließen geht offline nicht – mit klarer Erklärung, ohne Datenverlust
  await page.getByRole('button', { name: 'Einkauf abschließen' }).click();
  await expect(page.locator('.action-error')).toContainText('Einkauf abschließen geht nur mit Netz.');

  // ---------- wieder Netz: genau einmal übertragen ----------
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText(/Änderungen von unterwegs übertragen\./)).toBeVisible();
  await expect(page.getByText('Du bist offline.')).toHaveCount(0);
  // Ein zweites „online“ (z. B. Netz wackelt) sendet nichts doppelt
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Milch, 2 l zurück auf die Liste' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kaffee, 500 g zurück auf die Liste' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Brot.*(abhaken|zurück auf die Liste)$/ })).toHaveCount(0);
  const items = (await api(page, '/haushalt/einkauf/eintraege/')).json as { name: string }[];
  expect(items.filter((i) => i.name === 'Kaffee')).toHaveLength(1);

  // ---------- teilweise abschließen: Kaffee gab es nicht ----------
  await page.getByRole('button', { name: 'Einkauf abschließen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /Kaffee: gekauft/ }).click();
  // Erst weiter, wenn der neue Vorschlag (1 statt 2 Artikel) gerendert ist – sonst kann das verspätete Rendern unter
  // CI-Last den gleich getippten Betrag mit 3,50 überschreiben (Rendern ohne Zone.js geschieht zeitversetzt)
  await expect(dialog.locator('#exact-amount')).toHaveValue('3,50');
  await dialog.getByLabel('Gekaufte Menge Milch').fill('3 l');
  await dialog.locator('#checkout-store').fill('Markt am Eck');
  await dialog.locator('#exact-amount').fill('4,80');
  await dialog.locator('#exact-amount').blur();
  await expect(dialog.locator('#exact-amount')).toHaveValue('4,80');
  const done = page.waitForResponse((r) => r.url().endsWith('/abschliessen/'));
  await dialog.getByRole('button', { name: '4,80 € als Ausgabe buchen' }).click();
  const response = await done;
  expect(response.status()).toBe(201);
  const result = await response.json();
  await expect(page.getByText('Einkauf abgeschlossen · 4,80 € in Finanzen gebucht.')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Kaffee, 500 g abhaken' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Milch.*(abhaken|zurück auf die Liste)$/ })).toHaveCount(0);

  // Historie: Momentaufnahme bleibt, auch wenn die Liste später umbenannt wird
  const lists = (await api(page, '/haushalt/einkauf/listen/')).json as { id: number }[];
  await api(page, `/haushalt/einkauf/listen/${lists[0].id}/`, 'PATCH', { name: 'Umbenannt' });
  const trips = (await api(page, '/haushalt/einkauf/einkaeufe/')).json as { uid: string; list_name: string; store: string; amount: string; items: { name: string; quantity: string; planned_quantity: string }[] }[];
  expect(trips).toHaveLength(1);
  expect(trips[0].list_name).not.toBe('Umbenannt');
  expect(trips[0].store).toBe('Markt am Eck');
  expect(trips[0].amount).toBe('4.80');
  // Nur Gekauftes: Kaffee fehlte (bleibt auf der Liste), Tomaten waren nie im Wagen
  expect(trips[0].items.map((i) => [i.name, i.quantity, i.planned_quantity])).toEqual([['Milch', '3 l', '2 l']]);

  // ---------- dieselbe Anfrage noch einmal: derselbe Einkauf, keine zweite Buchung ----------
  // Genau dieselbe Anfrage (wie ein Doppeltipp oder ein Wiederholen nach Verbindungsabbruch)
  const replay = await api(page, '/haushalt/einkauf/eintraege/abschliessen/', 'POST', response.request().postDataJSON());
  expect(replay.status).toBe(200);
  expect(replay.json.replayed).toBe(true);
  expect(((await api(page, '/haushalt/einkauf/einkaeufe/')).json as unknown[]).length).toBe(1);
  const tx = (await api(page, '/finanzen/private/transactions/')).json as { results?: { amount: string }[] } | { amount: string }[];
  const rows = Array.isArray(tx) ? tx : (tx.results ?? []);
  expect(rows.filter((t) => t.amount === '4.80')).toHaveLength(1);

  // ---------- fremdes Konto: kein Zugriff auf Einträge, Historie, Vorlagen ----------
  const other = await browser.newContext();
  const max = await other.newPage();
  await register(max, 'Max');
  expect(((await api(max, '/haushalt/einkauf/einkaeufe/')).json as unknown[]).length).toBe(0);
  expect((await api(max, `/haushalt/einkauf/einkaeufe/${result.trip.id}/`)).status).toBe(404);
  const kaffee = (await api(page, '/haushalt/einkauf/eintraege/')).json as { id: number; name: string }[];
  expect((await api(max, `/haushalt/einkauf/eintraege/${kaffee[0].id}/`, 'PATCH', { is_checked: true })).status).toBe(404);
  await other.close();
  await context.close();
});
