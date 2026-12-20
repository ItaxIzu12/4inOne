import { randomUUID } from 'node:crypto';
import { expect, Page, test } from '@playwright/test';

/**
 * Home Phase 06 gegen das echte Backend (Definition of Done: Vorräte vollständig verwalten, serverseitig konsistent):
 * Produkt anlegen → Bestand mit Lagerort erfassen → schnell verbrauchen → Stand und Verlauf bleiben nach Neuladen →
 * dieselbe Anfrage zweimal bucht einmal → mehr als vorhanden wird abgelehnt → Rücknahme nur einmal →
 * ein anderes Konto sieht und ändert nichts davon. Gleichzeitige Entnahmen prüft backend test_vorraete_phase06.py.
 */
const PASSWORT = 'Testlauf-2026!';
const API = 'http://localhost:8010/api/v1';
const run = Date.now().toString(36);

async function register(page: Page, name: string) {
  trackToken(page);
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill(name);
  await page.getByLabel('E-Mail-Adresse').fill(`${name.toLowerCase()}-vorrat-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  await page.goto('/haushalt?tab=vorraete');
  if (/onboarding/.test(page.url())) await page.goto('/haushalt?tab=vorraete');
  await expect(page.locator('app-vorraete-tab')).toContainText('Noch keine Vorräte');
}

const tokens = new WeakMap<Page, string>();
function trackToken(page: Page) {
  page.on('request', (r) => {
    const auth = r.headers()['authorization'];
    if (auth?.startsWith('Bearer ') && r.url().startsWith(API)) tokens.set(page, auth);
  });
}

/** API-Aufruf mit dem Access-Token, das die App gerade selbst sendet (kein eigener Refresh, siehe einkauf-phase05). */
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

const product = (page: Page, name: string) => page.locator('.product', { has: page.locator('.product__name', { hasText: new RegExp(`^${name}$`) }) });

test('Vorräte: anlegen, erfassen, verbrauchen, gespeichert, einmal gebucht, nicht negativ, getrennt je Haushalt', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await register(page, 'Sophie');

  // Produkt anlegen und direkt Bestand erfassen
  await page.getByRole('button', { name: 'Vorrat hinzufügen' }).first().click();
  await page.getByRole('button', { name: 'Neues Produkt anlegen' }).click();
  await page.locator('#product-name').fill('Joghurt');
  const created = page.waitForResponse((r) => r.url().endsWith('/haushalt/vorraete/produkte/') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Anlegen' }).click();
  expect((await created).status()).toBe(201);

  const add = page.getByRole('dialog', { name: 'Joghurt: Bestand hinzufügen' });
  await add.locator('#stock-amount').fill('4');
  await add.getByRole('radio', { name: 'Unbekannt' }).click();
  await add.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(product(page, 'Joghurt')).toContainText('4 Stk.');

  // Schnell verbrauchen → 3, bleibt nach Neuladen
  const taken = page.waitForResponse((r) => r.url().includes('/entnehmen/') && r.request().method() === 'POST');
  await product(page, 'Joghurt').getByRole('button', { name: 'Joghurt verbrauchen' }).click();
  expect((await taken).status()).toBe(201);
  await page.reload();
  await expect(product(page, 'Joghurt')).toContainText('3 Stk.');

  const overview = await api(page, '/haushalt/vorraete/');
  const id = overview.json.products.find((p: { name: string }) => p.name === 'Joghurt').id;

  // Dieselbe Anfrage zweimal: einmal gebucht
  const body = { kind: 'verbrauch', amount: '1', unit: 'stueck', request_id: randomUUID() };
  const first = await api(page, `/haushalt/vorraete/produkte/${id}/entnehmen/`, 'POST', body);
  const again = await api(page, `/haushalt/vorraete/produkte/${id}/entnehmen/`, 'POST', body);
  expect([first.status, again.status]).toEqual([201, 200]);
  expect(again.json.replayed).toBe(true);
  expect(again.json.product.total_text).toBe('2 Stk.');

  // Mehr als vorhanden: abgelehnt, nichts gebucht
  const tooMuch = await api(page, `/haushalt/vorraete/produkte/${id}/entnehmen/`, 'POST', { kind: 'verbrauch', amount: '5', unit: 'stueck', request_id: randomUUID() });
  expect(tooMuch.status).toBe(400);
  expect(tooMuch.json.code).toBe('insufficient');

  // Rücknahme genau einmal
  const undo = await api(page, `/haushalt/vorraete/vorgaenge/${first.json.operation.id}/zuruecknehmen/`, 'POST', { request_id: randomUUID() });
  expect(undo.status).toBe(201);
  expect(undo.json.product.total_text).toBe('3 Stk.');
  const twice = await api(page, `/haushalt/vorraete/vorgaenge/${first.json.operation.id}/zuruecknehmen/`, 'POST', { request_id: randomUUID() });
  expect(twice.status).toBe(409);

  // Verlauf im Detail: Rücknahme, Verbrauch, Zugang
  await page.reload();
  await product(page, 'Joghurt').locator('.product__main').click();
  const detail = page.getByRole('dialog', { name: 'Joghurt' });
  await expect(detail.locator('.op').first()).toContainText('Zurückgenommen');
  await expect(detail.locator('.op').last()).toContainText('Zugang +4 Stk.');

  // Anderes Konto: sieht nichts, ändert nichts
  const other = await (await browser.newContext()).newPage();
  await register(other, 'Max');
  expect((await api(other, `/haushalt/vorraete/produkte/${id}/`)).status).toBe(404);
  const foreign = await api(other, `/haushalt/vorraete/produkte/${id}/entnehmen/`, 'POST', { kind: 'verbrauch', amount: '1', unit: 'stueck', request_id: randomUUID() });
  expect(foreign.status).toBe(404);
  expect((await api(page, `/haushalt/vorraete/produkte/${id}/`)).json.total_text).toBe('3 Stk.');
});
