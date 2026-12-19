import { randomUUID } from 'node:crypto';
import { expect, Page, test } from '@playwright/test';

/**
 * Home Phase 07 gegen das echte Backend: Gegenstand anlegen → Garantie und Wartungsplan per API → in der Oberfläche
 * erledigen (Kosten, nächster Termin) → Dokument hochladen und geschützt laden → nach Neuladen alles da → dieselbe
 * Erledigung zweimal zählt einmal → falsche Datei abgelehnt → archivieren → ein anderes Konto sieht, lädt und ändert
 * nichts davon. Größen, Aufräumen, Kinder und Push prüft backend test_inventar_phase07.py.
 */
const PASSWORT = 'Testlauf-2026!';
const API = 'http://localhost:8010/api/v1';
const run = Date.now().toString(36);

async function register(page: Page, name: string) {
  trackToken(page);
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill(name);
  await page.getByLabel('E-Mail-Adresse').fill(`${name.toLowerCase()}-inventar-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  await page.goto('/haushalt?tab=inventar');
  if (/onboarding/.test(page.url())) await page.goto('/haushalt?tab=inventar');
  await expect(page.locator('app-inventar-tab')).toContainText('Noch nichts im Inventar');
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


/** Datei mit dem App-Token hochladen bzw. laden. */
function upload(page: Page, entry: number, name: string, type: string, content: string, docType = 'rechnung') {
  const auth = tokens.get(page)!;
  return page.evaluate(
    async ({ base, entry, name, type, content, docType, auth }) => {
      const body = new FormData();
      body.append('file', new File([content], name, { type }));
      body.append('doc_type', docType);
      const res = await fetch(`${base}/haushalt/ordner/${entry}/anhaenge/`, { method: 'POST', headers: { Authorization: auth }, body });
      return { status: res.status, json: await res.json().catch(() => null) };
    },
    { base: API, entry, name, type, content, docType, auth },
  );
}
function download(page: Page, entry: number, file: number) {
  const auth = tokens.get(page)!;
  return page.evaluate(
    async ({ base, entry, file, auth }) => {
      const res = await fetch(`${base}/haushalt/ordner/${entry}/anhaenge/${file}/`, { headers: { Authorization: auth } });
      return { status: res.status, type: res.headers.get('content-type'), text: res.ok ? (await res.text()).slice(0, 8) : '' };
    },
    { base: API, entry, file, auth },
  );
}

test('Inventar: Gegenstand mit Garantie, Wartung, Dokument; erledigen, geschützt laden, archivieren, getrennt je Haushalt', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await register(page, 'Sophie');

  // Anlegen in der Oberfläche
  await page.getByRole('button', { name: 'Gegenstand hinzufügen' }).first().click();
  const form = page.getByRole('dialog', { name: 'Neuer Gegenstand' });
  await form.getByLabel('Name', { exact: true }).fill('Waschmaschine');
  await form.getByLabel('Hersteller (optional)').fill('Bosch');
  await form.getByLabel('Kaufpreis (optional)').fill('649,00');
  await form.getByRole('button', { name: 'Anlegen' }).click();
  const detail = page.getByRole('dialog', { name: 'Waschmaschine' });
  await expect(detail).toContainText('649,00 €');

  const items = await api(page, '/haushalt/ordner/');
  const item = items.json.find((e: { name: string }) => e.name === 'Waschmaschine');
  expect(item.purchase_price).toBe('649.00');
  expect(item.purchase_currency).toBe('EUR');

  // Garantie und Wartungsplan (erledigt-basiert, alle 6 Monate, fällig heute) per API
  const today = new Date().toISOString().slice(0, 10);
  const inYear = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
  expect((await api(page, '/haushalt/inventar/fristen/', 'POST', { entry_id: item.id, kind: 'garantie', start_date: inYear, end_date: today })).status).toBe(400);
  expect((await api(page, '/haushalt/inventar/fristen/', 'POST', { entry_id: item.id, kind: 'garantie', end_date: inYear })).status).toBe(201);
  const plan = await api(page, '/haushalt/inventar/wartungen/', 'POST', { entry_id: item.id, title: 'Flusensieb reinigen', mode: 'erledigung', interval_months: 6, next_due: today });
  expect(plan.status).toBe(201);
  expect((await api(page, '/haushalt/inventar/wartungen/', 'POST', { entry_id: item.id, title: 'x', mode: 'kalender', next_due: today })).status).toBe(400);

  // Dokument: PDF ja, Textdatei nein; Download nur geschützt
  const doc = await upload(page, item.id, 'rechnung.pdf', 'application/pdf', '%PDF-1.4\n%%EOF');
  expect(doc.status).toBe(201);
  expect((await upload(page, item.id, 'liste.txt', 'text/plain', 'hallo')).status).toBe(400);
  expect((await upload(page, item.id, 'tarnung.pdf', 'application/pdf', 'kein pdf')).status).toBe(400);
  const got = await download(page, item.id, doc.json.id);
  expect(got.status).toBe(200);
  expect(got.text).toBe('%PDF-1.4');
  expect(JSON.stringify(doc.json)).not.toContain('/media/');

  // In der Oberfläche erledigen: Kosten bleiben, nächster Termin rückt sechs Monate weiter
  await page.reload();
  await page.locator('.item__main', { hasText: 'Waschmaschine' }).click();
  await detail.getByRole('tab', { name: /Wartung/ }).click();
  await detail.getByRole('button', { name: 'Flusensieb reinigen erledigt' }).click();
  const done = page.getByRole('dialog', { name: 'Flusensieb reinigen erledigt' });
  await done.getByLabel('Kosten (optional)').fill('19,90');
  await done.getByRole('button', { name: 'Erledigt', exact: true }).click();
  await expect(detail).toContainText('19,90 €');
  await page.reload();
  await page.locator('.item__main', { hasText: 'Waschmaschine' }).click();
  await detail.getByRole('tab', { name: /Wartung/ }).click();
  await expect(detail).toContainText('19,90 €');
  await expect(detail.locator('.inv__row').first()).toContainText('alle 6 Monate');
  await detail.getByRole('tab', { name: /Dokumente/ }).click();
  await expect(detail.locator('.inv__rowtitle')).toHaveText(['rechnung.pdf']);
  await page.keyboard.press('Escape');

  // Dieselbe Erledigung zweimal zählt einmal
  const requestId = randomUUID();
  const first = await api(page, `/haushalt/inventar/wartungen/${plan.json.id}/erledigt/`, 'POST', { done_on: today, request_id: requestId });
  const again = await api(page, `/haushalt/inventar/wartungen/${plan.json.id}/erledigt/`, 'POST', { done_on: today, request_id: requestId });
  expect([first.status, again.status]).toEqual([201, 200]);
  expect((await api(page, `/haushalt/inventar/wartungsnachweise/?gegenstand=${item.id}`)).json).toHaveLength(2);

  // Ein anderes Konto: nichts sehen, nichts laden, nichts ändern
  const other = await (await browser.newContext()).newPage();
  await register(other, 'Max');
  expect((await api(other, '/haushalt/ordner/')).json).toEqual([]);
  expect((await api(other, `/haushalt/ordner/${item.id}/`)).status).toBe(404);
  expect((await download(other, item.id, doc.json.id)).status).toBe(404);
  expect((await api(other, `/haushalt/inventar/fristen/?gegenstand=${item.id}`)).status).toBe(404);
  expect((await api(other, '/haushalt/inventar/fristen/')).json).toEqual([]);
  expect((await api(other, `/haushalt/inventar/wartungen/${plan.json.id}/`, 'PATCH', { title: 'x', version: 1 })).status).toBe(404);
  expect((await api(other, `/haushalt/inventar/wartungen/${plan.json.id}/erledigt/`, 'POST', { done_on: today })).status).toBe(404);
  expect((await api(other, '/haushalt/inventar/fristen/', 'POST', { entry_id: item.id, kind: 'garantie', end_date: inYear })).status).toBe(404);

  // Archivieren: aus der Liste, im Archiv zu finden
  expect((await api(page, `/haushalt/ordner/${item.id}/`, 'PATCH', { archived: true })).status).toBe(200);
  await page.reload();
  await expect(page.locator('app-inventar-tab')).toContainText('Noch nichts im Inventar');
  expect((await api(page, '/haushalt/ordner/?archiviert=1')).json.map((e: { name: string }) => e.name)).toEqual(['Waschmaschine']);
});
