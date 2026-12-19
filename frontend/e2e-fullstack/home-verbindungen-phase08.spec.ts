import { randomUUID } from 'node:crypto';
import { expect, Page, test } from '@playwright/test';

/**
 * Home Phase 08 gegen das echte Backend: Einkauf abschließen (API) → in der Oberfläche in den Vorrat übernehmen und
 * als Ausgabe buchen → nach Neuladen noch da, zweites Buchen 409 → knappes Produkt auf die Liste → Wartung in den
 * eigenen Kalender (Termin wirklich im Planner) → Reise bereitet den Haushalt vor (Aufgaben wirklich im Haushalt) →
 * ein Konto aus einem anderen Haushalt sieht und ändert nichts davon. Gleichzeitigkeit, Fehler, Zyklen und Kinder
 * prüft backend connections/tests/test_home_integration.py.
 */
const PASSWORT = 'Testlauf-2026!';
const API = 'http://localhost:8010/api/v1';
const run = Date.now().toString(36);
const day = (offset: number) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);

const tokens = new WeakMap<Page, string>();
function trackToken(page: Page) {
  page.on('request', (r) => {
    const auth = r.headers()['authorization'];
    if (auth?.startsWith('Bearer ') && r.url().startsWith(API)) tokens.set(page, auth);
  });
}

async function register(page: Page, name: string) {
  trackToken(page);
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill(name);
  await page.getByLabel('E-Mail-Adresse').fill(`${name.toLowerCase()}-verbindungen-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  await page.goto('/haushalt?tab=einkauf');
  if (/onboarding/.test(page.url())) await page.goto('/haushalt?tab=einkauf');
  await expect(page.locator('main')).toBeVisible();
}

/** API-Aufruf mit dem Access-Token, das die App gerade selbst sendet (wie inventar-phase07). */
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
      return { status: res.status, json: res.status === 204 ? null : await res.json().catch(() => null) };
    },
    { base: API, path, method, body, auth },
  );
}

test('Home-Verbindungen: Einkauf → Vorrat und Finanzen, knapp → Liste, Wartung → Kalender, Reise → Haushalt', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await register(page, 'Sophie');

  // Einkauf mit zwei Artikeln abschließen – ohne Betrag
  const ids: number[] = [];
  for (const name of ['Milch', 'Brot']) {
    const item = await api(page, '/haushalt/einkauf/eintraege/', 'POST', { name });
    expect(item.status).toBe(201);
    ids.push(item.json.id);
  }
  const done = await api(page, '/haushalt/einkauf/eintraege/abschliessen/', 'POST', {
    lines: ids.map((id) => ({ item_id: id, bought: true })), request_id: randomUUID(),
  });
  expect(done.status).toBe(201);
  const trips = await api(page, '/haushalt/einkauf/einkaeufe/');
  const tripId = (trips.json.results ?? trips.json)[0].id;

  // In der Oberfläche: Einkaufshistorie → In Vorräte übernehmen (neue Produkte als Erwachsene)
  await page.goto('/haushalt?tab=einkauf');
  await page.getByRole('button', { name: 'Aktionen für Wocheneinkauf', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Einkaufshistorie' }).click();
  const pantry = page.locator('app-purchase-pantry').first();
  await expect(pantry).toContainText('2 Artikel sind noch nicht im Vorrat.');
  await pantry.getByRole('button', { name: 'In Vorräte übernehmen' }).click();
  await pantry.getByRole('button', { name: '2 Artikel übernehmen' }).click();
  await expect(pantry.getByRole('status')).toHaveText('2 übernommen.');

  // … und als Ausgabe buchen
  const finance = page.locator('app-home-finance-link').first();
  await finance.getByRole('button', { name: 'Als Ausgabe buchen' }).click();
  await finance.getByLabel('Betrag in Euro').fill('12,40');
  await finance.getByRole('button', { name: 'Buchen' }).click();
  await expect(finance).toContainText('12,40 €');
  await expect(finance).toContainText('Hier gebucht');

  // Persistenz und keine zweite Buchung/Übernahme
  const state = await api(page, `/connections/home/einkaeufe/${tripId}/finanzen/`);
  expect(state.json.booking.transaction.amount).toBe('12.40');
  expect((await api(page, `/connections/home/einkaeufe/${tripId}/finanzen/`, 'POST', { amount: '12.40' })).status).toBe(409);
  const taken = await api(page, `/haushalt/einkauf/einkaeufe/${tripId}/vorraete/`);
  expect(taken.json.open).toBe(0);
  const products = await api(page, '/haushalt/vorraete/');
  const milch = products.json.products.find((p: { name: string }) => p.name === 'Milch');
  expect(milch.total).not.toBe('0');

  // Knapp → Liste: Mindestbestand setzen, verbrauchen, Vorschlag eintragen
  expect((await api(page, `/haushalt/vorraete/produkte/${milch.id}/`, 'PATCH', { min_stock: '5', version: milch.version })).status).toBe(200);
  await page.goto('/haushalt?tab=vorraete');
  const low = page.locator('app-low-stock-card');
  await expect(low).toContainText('Milch');
  await low.getByRole('button', { name: /Produkt eintragen/ }).click();
  await expect(low).toContainText('Schon auf der Liste: Milch');
  const again = await api(page, '/haushalt/vorraete/einkaufsvorschlaege/', 'POST', { list: (await api(page, '/haushalt/vorraete/einkaufsvorschlaege/')).json.lists[0].id, products: [milch.id] });
  expect(again.json.results[0].status).toBe('on_list');

  // Wartung → eigener Kalender
  const device = await api(page, '/haushalt/ordner/', 'POST', { kind: 'geraet', name: 'Waschmaschine' });
  const plan = await api(page, '/haushalt/inventar/wartungen/', 'POST', { entry_id: device.json.id, title: 'Flusensieb reinigen', mode: 'erledigung', interval_months: 3, next_due: day(10) });
  expect(plan.status).toBe(201);
  await page.goto('/haushalt?tab=inventar');
  await page.locator('.item__main', { hasText: 'Waschmaschine' }).click();
  const detail = page.getByRole('dialog', { name: 'Waschmaschine' });
  await detail.getByRole('tab', { name: /Wartung/ }).click();
  await detail.getByRole('button', { name: 'Flusensieb reinigen in meinen Kalender eintragen' }).click();
  await expect(detail.locator('app-maintenance-planner')).toContainText('steht im Kalender.');
  const planner = await api(page, `/connections/home/inventar/${device.json.id}/planner/`);
  const eventId = planner.json.plans[0].link.event.id;
  const event = await api(page, `/organisation/events/${eventId}/`);
  expect(event.status).toBe(200);
  expect(event.json.title).toBe('Wartung: Waschmaschine – Flusensieb reinigen');
  await page.keyboard.press('Escape');

  // Reise → Zuhause vorbereiten
  const trip = await api(page, '/reisen/trips/', 'POST', { title: 'Lissabon', destination: 'Lissabon', start_date: day(20), end_date: day(24) });
  expect(trip.status).toBe(201);
  await page.goto(`/reisen/meine-reisen?trip=${trip.json.id}`);
  const prep = page.locator('app-trip-home-prep');
  await prep.getByRole('button', { name: 'Aufgaben auswählen' }).click();
  await prep.getByRole('button', { name: /Aufgaben anlegen/ }).click();
  await expect(prep.getByRole('status')).toContainText('Aufgaben im Haushalt angelegt.');
  const tasks = await api(page, '/haushalt/aufgaben/');
  expect((tasks.json.results ?? tasks.json).map((t: { title: string }) => t.title)).toContain('Müll entsorgen');
  const second = await api(page, `/connections/home/reisen/${trip.json.id}/vorbereitung/`, 'POST', { templates: [{ key: 'muell' }] });
  expect(second.json.results[0].status).toBe('exists');

  // Ein anderer Haushalt sieht und ändert nichts davon
  const other = await (await browser.newContext()).newPage();
  await register(other, 'Lena');
  for (const path of [
    `/connections/home/einkaeufe/${tripId}/finanzen/`,
    `/haushalt/einkauf/einkaeufe/${tripId}/vorraete/`,
    `/connections/home/inventar/${device.json.id}/finanzen/`,
    `/connections/home/inventar/${device.json.id}/planner/`,
    `/connections/home/reisen/${trip.json.id}/vorbereitung/`,
  ]) {
    expect((await api(other, path)).status, path).toBe(404);
  }
  expect((await api(other, `/connections/home/wartungen/${plan.json.id}/planner/`, 'POST', {})).status).toBe(404);
  expect((await api(other, `/connections/home/einkaeufe/${tripId}/finanzen/`, 'DELETE')).status).toBe(404);
});
