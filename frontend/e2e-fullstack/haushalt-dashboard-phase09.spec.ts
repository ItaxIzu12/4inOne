import { expect, Page, test } from '@playwright/test';

/**
 * Home Phase 09 gegen das echte Backend: leerer Haushalt zeigt Einstiege (und legt nichts an) → Aufgabe über die
 * Schnellaktion → Fortschritt nach dem Erledigen → leerer Vorrat auf die Liste → Wartung führt zum Gegenstand →
 * API-Fehler zeigt den Fehlerzustand, „Erneut versuchen“ lädt → ein Konto aus einem anderen Haushalt sieht nichts
 * davon. Abfragezahl, Kinder, archivierte Daten und Teilausfälle prüft backend haushalt/test_dashboard_phase09.py.
 */
const PASSWORT = 'Testlauf-2026!';
const API = 'http://localhost:8010/api/v1';
const run = Date.now().toString(36);
const today = () => new Date().toISOString().slice(0, 10);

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
  await page.getByLabel('E-Mail-Adresse').fill(`${name.toLowerCase()}-dashboard-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  await page.goto('/haushalt');
  if (/onboarding/.test(page.url())) await page.goto('/haushalt');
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

test('Haushaltsübersicht: leer → Aufgabe → Fortschritt → Vorrat auf die Liste → Wartung → Fehler → getrennt je Haushalt', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await register(page, 'Sophie');

  // Leerer Haushalt: Einstiege (für neue Konten die Startanleitung) statt leerer Karten; das Dashboard legt keine Liste an
  await expect(page.getByRole('heading', { name: 'So startest du mit Haushalt' })).toBeVisible();
  await expect(page.locator('.hero')).toHaveCount(0);
  const empty = await api(page, '/haushalt/dashboard/');
  expect(empty.status).toBe(200);
  expect(empty.json.shopping.list_count).toBe(0);
  expect(empty.json.tasks.progress).toEqual({ done: 0, total: 0 });

  // Startanleitung ausblenden → Einstiege der Übersicht; Schnellaktion „Aufgabe hinzufügen“ nutzt das bestehende Formular
  await page.getByRole('button', { name: 'So startest du mit Haushalt ausblenden' }).click();
  await expect(page.getByRole('heading', { name: 'Dein Haushalt', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Aufgabe hinzufügen' }).click();
  const form = page.getByRole('dialog', { name: 'Neue Aufgabe' });
  await form.getByLabel('Was ist zu tun?').fill('Fenster putzen');
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('#hero-h')).toContainText('1 Aufgabe offen');
  await expect(page.locator('#progress-h')).toHaveText('0 von 1 erledigt');

  // Erledigen direkt in der Karte „Heute“ → Fortschritt kommt vom Server
  await page.getByRole('button', { name: 'Fenster putzen als erledigt markieren' }).click();
  await expect(page.locator('#progress-h')).toHaveText('1 von 1 erledigt');
  expect((await api(page, '/haushalt/dashboard/')).json.tasks.done_today).toBe(1);

  // Leerer Vorrat mit Mindestbestand → „Auf die Liste“ → steht danach als „Auf der Liste“ da und wirklich auf einer Liste
  expect((await api(page, '/haushalt/vorraete/produkte/', 'POST', { name: 'Kaffee', unit: 'stueck', min_stock: '1' })).status).toBe(201);
  const entry = (await api(page, '/haushalt/ordner/', 'POST', { name: 'Waschmaschine', kind: 'geraet' })).json;
  expect((await api(page, '/haushalt/inventar/wartungen/', 'POST', { entry_id: entry.id, title: 'Flusensieb reinigen', mode: 'erledigung', interval_months: 6, next_due: today() })).status).toBe(201);
  await page.reload();
  const pantry = page.getByRole('region', { name: /^Vorräte/ });
  await pantry.getByRole('button', { name: 'Auf die Liste: Kaffee' }).click();
  await expect(pantry.getByText('Auf der Liste')).toBeVisible();
  const lists = (await api(page, '/haushalt/dashboard/')).json.shopping;
  expect(lists.open_items).toBe(1);
  expect(lists.last_used_preview).toEqual(['Kaffee']);

  // Wartung → öffnet den Gegenstand
  await page.getByRole('region', { name: /^Inventar & Wartung/ }).getByRole('button', { name: /Flusensieb reinigen/ }).click();
  await expect(page.getByRole('dialog', { name: 'Waschmaschine' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`gegenstand=${entry.id}`));

  // API-Fehler: Fehlerzustand, kein falscher Stand; „Erneut versuchen“ lädt wieder
  await page.route('**/api/v1/haushalt/dashboard/', (route) => route.fulfill({ status: 500, body: '{}' }));
  await page.goto('/haushalt');
  await expect(page.getByText('Die Übersicht konnte nicht geladen werden.')).toBeVisible();
  await expect(page.locator('.hero')).toHaveCount(0);
  await page.unroute('**/api/v1/haushalt/dashboard/');
  await page.getByRole('button', { name: /Erneut/ }).click();
  await expect(page.locator('#progress-h')).toHaveText('1 von 1 erledigt');

  // Anderer Haushalt: sieht nichts davon
  const other = await (await browser.newContext()).newPage();
  await register(other, 'Max');
  await expect(other.getByRole('heading', { name: 'So startest du mit Haushalt' })).toBeVisible();
  await expect(other.locator('.hero')).toHaveCount(0);
  const foreign = (await api(other, '/haushalt/dashboard/')).json;
  expect(foreign.tasks.done_today).toBe(0);
  expect(foreign.pantry.products).toBe(0);
  expect(foreign.inventory.items).toBe(0);
});
