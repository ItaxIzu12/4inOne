import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, Page, test } from '@playwright/test';

/**
 * Haushalt in der neuen Navigation gegen das echte Backend: zwei Konten, Einladung in den Haushalt, Aufgabe für die andere
 * Person, Einkauf ohne Netz auf der Übersicht, Buchung nur in den Finanzen der Person, die abschließt, Kind-Konto.
 */
const PASSWORT = 'Testlauf-2026!';
const API = 'http://localhost:8010/api/v1';
const run = Date.now().toString(36);
const mail = (name: string) => `${name.toLowerCase()}-v3-${run}@example.test`;

/** Nur die frische Testdatenbank aus playwright.fullstack.config.ts (Einladungslink steht sonst nur in der E-Mail). */
function db(sql: string, ...args: string[]): string {
  const code = 'import sqlite3,sys;c=sqlite3.connect(sys.argv[1],timeout=10);r=c.execute(sys.argv[2],sys.argv[3:]).fetchone();c.commit();print(r[0] if r else "")';
  return execFileSync('python3', ['-c', code, join(tmpdir(), 'lumiknot-fullstack-tests.sqlite3'), sql, ...args]).toString().trim();
}

const tokens = new WeakMap<Page, string>();

async function register(page: Page, name: string) {
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v3'));
  page.on('request', (r) => {
    const auth = r.headers()['authorization'];
    if (auth?.startsWith('Bearer ') && r.url().startsWith(API)) tokens.set(page, auth);
  });
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill(name);
  await page.getByLabel('E-Mail-Adresse').fill(mail(name));
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  await home(page);
}

async function home(page: Page) {
  await page.goto('/haushalt');
  if (/onboarding/.test(page.url())) await page.goto('/haushalt');
  await expect(page.locator('#hh-panel')).toBeVisible();
}

async function api(page: Page, path: string, method = 'GET', body?: unknown) {
  await expect.poll(() => tokens.has(page)).toBe(true);
  return page.evaluate(
    async ({ url, method, body, auth }) => {
      const res = await fetch(url, { method, headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, json: res.status === 204 ? null : await res.json().catch(() => null) };
    },
    { url: `${API}${path}`, method, body, auth: tokens.get(page)! },
  );
}

test('Zwei Personen: einladen, Aufgabe zuweisen, ohne Netz einkaufen, privat buchen, Kind-Konto', async ({ browser }) => {
  test.setTimeout(120_000);
  const sophieContext = await browser.newContext();
  const maxContext = await browser.newContext();
  const sophie = await sophieContext.newPage();
  const max = await maxContext.newPage();
  await register(sophie, 'Sophie');
  await register(max, 'Max');

  // ---------- Einladung: vorher sieht Max nichts, danach denselben Haushalt ----------
  const today = await sophie.evaluate(() => new Date().toLocaleDateString('sv-SE'));
  const list = (await api(sophie, '/haushalt/einkauf/listen/', 'POST', { name: 'Wocheneinkauf' })).json;
  for (const [name, quantity] of [['Milch', '2 l'], ['Brot', ''], ['Käse', '250 g']]) {
    expect((await api(sophie, '/haushalt/einkauf/eintraege/', 'POST', { shopping_list: list.id, name, quantity })).status).toBeLessThan(300);
  }
  expect((await api(max, `/haushalt/einkauf/listen/${list.id}/`)).status).toBe(404);

  expect((await api(sophie, '/contacts/invites/', 'POST', { email: mail('Max') })).status).toBe(201);
  const token = db('SELECT token FROM core_contactinvite WHERE email = ?', mail('Max'));
  expect((await api(max, '/contacts/invites/accept/', 'POST', { token })).status).toBe(201);
  const contact = Number(db('SELECT c.id FROM core_contact c JOIN auth_user o ON o.id = c.owner_id WHERE o.email = ?', mail('Sophie')));
  const household = Number(db('SELECT m.household_id FROM core_householdmembership m JOIN auth_user u ON u.id = m.user_id WHERE u.email = ?', mail('Sophie')));
  const invitation = await api(sophie, '/invitations/', 'POST', { contact_id: contact, scope_type: 'HOUSEHOLD', scope_id: household });
  expect(invitation.status).toBe(201);
  expect((await api(max, `/invitations/${invitation.json.id}/accept/`, 'POST')).status).toBe(200);

  // ---------- Zuständigkeit: Aufgabe für Max, sichtbar bei beiden ----------
  const maxId = Number(db('SELECT id FROM auth_user WHERE email = ?', mail('Max')));
  expect((await api(sophie, '/haushalt/aufgaben/', 'POST', { title: 'Bad putzen', due_date: today, assigned_to: maxId })).status).toBe(201);
  await home(sophie);
  await home(max);
  for (const page of [sophie, max]) {
    await expect(page.locator('app-fold-tasks .row', { hasText: 'Bad putzen' })).toContainText('Zuständig: Max');
    await expect(page.locator('app-fold-shopping .sub')).toHaveText('3 Artikel fehlen');
  }
  await max.getByRole('button', { name: 'Bad putzen als erledigt markieren' }).click();
  await expect(max.locator('app-fold-tasks .sub')).toHaveText('Für heute ist alles erledigt');

  // ---------- Ohne Netz auf der Übersicht: abhaken und hinzufügen, danach genau einmal übertragen ----------
  const shop = max.locator('app-fold-shopping');
  await maxContext.setOffline(true);
  await shop.getByRole('button', { name: 'Milch, 2 l abhaken' }).click();
  await expect(shop.locator('.offline')).toContainText('Ohne Netz.');
  await shop.getByLabel('Artikel hinzufügen').fill('Kaffee');
  await shop.getByLabel('Artikel hinzufügen').press('Enter');
  await expect(shop.locator('.row', { hasText: 'Kaffee' })).toBeVisible();
  await expect(shop.locator('.offline')).toContainText('2 Änderungen');
  await maxContext.setOffline(false);
  await max.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(shop.locator('.offline')).toHaveCount(0);
  await max.evaluate(() => window.dispatchEvent(new Event('online')));
  await home(sophie);
  await expect(sophie.locator('app-fold-shopping .sub')).toHaveText('3 Artikel fehlen, 1 ist schon im Wagen');
  await expect(sophie.locator('app-fold-shopping .row', { hasText: 'Kaffee' })).toHaveCount(1);

  // ---------- Abschluss: Ausgabe nur bei Max, Sophie sieht den Betrag nicht in ihren Finanzen ----------
  await shop.getByRole('button', { name: 'Einkaufsmodus starten' }).click();
  await expect(max.getByRole('heading', { level: 1, name: 'Noch 3 Artikel' })).toBeVisible();
  await max.getByRole('button', { name: 'Einkauf abschließen' }).click();
  const dialog = max.getByRole('dialog');
  await dialog.locator('#exact-amount').fill('4,80');
  await dialog.locator('#exact-amount').blur();
  await dialog.getByRole('button', { name: /4,80.€ als Ausgabe buchen/ }).click();
  await expect(max.getByText(/4,80.€ in Finanzen gebucht/)).toBeVisible();
  const booked = (name: string) => db("SELECT COUNT(*) FROM finanzen_transaction t JOIN auth_user u ON u.id = t.owner_id WHERE u.email = ? AND t.amount = 4.8", mail(name));
  expect([booked('Max'), booked('Sophie')]).toEqual(['1', '0']);

  // ---------- Kind-Konto: Einkauf und Aufgaben ja, Verträge und Inventar nein ----------
  db("UPDATE core_householdmembership SET role = 'CHILD_ACCOUNT' WHERE household_id = ? AND user_id = (SELECT id FROM auth_user WHERE email = ?)", String(household), mail('Max'));
  await home(max);
  await expect(max.locator('app-fold-shopping .sub')).toHaveText('3 Artikel fehlen');
  const dashboard = (await api(max, '/haushalt/dashboard/')).json;
  expect([dashboard.contracts, dashboard.inventory]).toEqual([{ status: 'hidden' }, { status: 'hidden' }]);
  await max.getByRole('button', { name: /Mehr aus dem Haushalt/ }).click();
  await expect(max.locator('#hh-more').getByRole('heading', { name: 'Verträge' })).toHaveCount(0);
  await expect(max.locator('#hh-more').getByRole('button', { name: 'Gegenstand' })).toHaveCount(0);

  // ---------- Entfernt: Max verliert den Zugriff ----------
  const { members } = (await api(sophie, '/household/members/')).json as { members: { id: number; name: string }[] };
  const entry = members.find((m) => m.name.startsWith('Max'))!;
  expect((await api(sophie, `/household/members/${entry.id}/`, 'DELETE')).status).toBe(204);
  expect((await api(max, `/haushalt/einkauf/listen/${list.id}/`)).status).toBe(404);
});
