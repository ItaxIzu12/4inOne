import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, Page, test } from '@playwright/test';

/**
 * Organisation in der neuen Navigation gegen das echte Backend: Serie mit Erinnerung anlegen und nur ein Vorkommen ändern,
 * fremde Zeitzone, Aufgabenstatus, gemeinsamer Kalender zum Ansehen, privater Termin bleibt privat, Eintrag aus Reisen.
 */
test.use({ actionTimeout: 10_000 }); // ein fehlender Knopf soll sofort auffallen, nicht erst am Testende
const PASSWORT = 'Testlauf-2026!';
const API = 'http://localhost:8010/api/v1';
const run = Date.now().toString(36);
const mail = (name: string) => `${name.toLowerCase()}-org3-${run}@example.test`;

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
  await page.goto('/organisation');
  if (/onboarding/.test(page.url())) await page.goto('/organisation');
  await expect(page.locator('app-org-leaf .events')).toBeVisible();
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

const leafDay = (page: Page) => page.locator('app-org-leaf section[aria-labelledby="leaf-day"]');
const turn = async (page: Page, days: number) => {
  for (let i = 0; i < days; i++) await page.getByRole('button', { name: 'Nächster Tag' }).click();
};

test('Serie, Zeitzone, Erinnerung, Aufgabenstatus, geteilter Kalender, verknüpfte Reise', async ({ browser }) => {
  test.setTimeout(150_000);
  const sophie = await (await browser.newContext()).newPage();
  const max = await (await browser.newContext()).newPage();
  await register(sophie, 'Sophie');
  await register(max, 'Max');
  const at = (days: number) => sophie.evaluate((n) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('sv-SE'), days);

  // ---------- Serie mit Erinnerung über das Formular: morgen, wöchentlich ----------
  await turn(sophie, 1);
  await leafDay(sophie).getByRole('button', { name: 'Termin hinzufügen' }).click();
  const dialog = sophie.getByRole('dialog');
  await dialog.locator('#entry-title').fill('Chorprobe');
  await dialog.getByLabel('Wiederholen').click();
  await sophie.getByRole('option', { name: 'Wöchentlich', exact: true }).click();
  const created = sophie.waitForResponse((r) => r.url().includes('/organisation/events/') && r.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'Termin speichern' }).click();
  const series = await (await created).json();
  await expect(dialog).toHaveCount(0);
  // Ohne Push-Schlüssel (Testserver) blendet das Formular Erinnerungen aus – die Bedienung prüft e2e/organisation-v3.spec.ts
  expect((await api(sophie, '/organisation/reminders/', 'POST', { event_id: series.id, minutes_before: 60 })).status).toBe(201);

  // ---------- Nur ein Vorkommen ändern: die anderen bleiben ----------
  await turn(sophie, 7);
  await leafDay(sophie).getByRole('button', { name: /Chorprobe/ }).click();
  await expect(dialog.getByRole('radio', { name: /^Nur / })).toBeChecked();
  await dialog.locator('#entry-title').fill('Generalprobe');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(leafDay(sophie)).toContainText('Generalprobe');
  expect((await api(sophie, `/organisation/events/${series.id}/`)).json.title).toBe('Chorprobe');
  const reminders = (await api(sophie, '/organisation/reminders/')).json;
  expect((reminders.results ?? reminders).map((r: { event_id: number; minutes_before: number }) => [r.event_id, r.minutes_before])).toEqual([[series.id, 60]]);
  // zweimal weiterblättern über den geladenen Zeitraum hinaus lädt nach
  await turn(sophie, 14);
  await expect(leafDay(sophie)).toContainText('Chorprobe');

  // ---------- Fremde Zeitzone: gezeigt wird die eigene Uhrzeit ----------
  const tomorrow = await at(1);
  const ny = await api(sophie, '/organisation/events/', 'POST', { title: 'Anruf New York', starts_at: `${tomorrow}T15:00:00Z`, timezone: 'America/New_York' });
  expect(ny.status).toBe(201);
  const local = await sophie.evaluate((iso) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }), `${tomorrow}T15:00:00Z`);

  // ---------- Gemeinsamer Kalender: Max darf ansehen, nicht ändern; Privates sieht er nicht ----------
  expect((await api(sophie, '/contacts/invites/', 'POST', { email: mail('Max') })).status).toBe(201);
  expect((await api(max, '/contacts/invites/accept/', 'POST', { token: db('SELECT token FROM core_contactinvite WHERE email = ?', mail('Max')) })).status).toBe(201);
  const contact = Number(db('SELECT c.id FROM core_contact c JOIN auth_user o ON o.id = c.owner_id WHERE o.email = ?', mail('Sophie')));
  const calendar = (await api(sophie, '/organisation/calendars/', 'POST', { name: 'Familie', color: 'green' })).json;
  const invitation = await api(sophie, '/invitations/', 'POST', { contact_id: contact, scope_type: 'CALENDAR', scope_id: calendar.id, role: 'VIEWER' });
  expect(invitation.status).toBe(201);
  expect((await api(max, `/invitations/${invitation.json.id}/accept/`, 'POST')).status).toBe(200);
  const shared = await api(sophie, '/organisation/events/', 'POST', { title: 'Abendessen bei Oma', starts_at: `${tomorrow}T17:30:00Z`, calendar: calendar.id });
  expect(shared.status).toBe(201);
  expect((await api(max, `/organisation/events/${shared.json.id}/`, 'PATCH', { title: 'Geändert' })).status).toBe(403);
  expect((await api(max, `/organisation/events/${series.id}/`)).status).toBe(404);
  await home(max);
  await turn(max, 1);
  await expect(leafDay(max)).toContainText('Kalender Familie');
  await expect(leafDay(max)).not.toContainText('Chorprobe');
  await leafDay(max).getByRole('button', { name: /Abendessen bei Oma/ }).click();
  await expect(max.getByRole('dialog')).toContainText('In diesem Kalender kannst du Termine nur ansehen.');
  await expect(max.getByRole('dialog').getByRole('button', { name: /speichern/i })).toHaveCount(0);

  // ---------- Aufgabenstatus: hinzufügen, erledigen, nach dem Neuladen erledigt ----------
  await home(sophie);
  await turn(sophie, 1);
  await expect(leafDay(sophie).locator('.event', { hasText: 'Anruf New York' })).toContainText(local);
  const todo = sophie.locator('app-org-leaf section[aria-labelledby="leaf-todo"]');
  await todo.getByRole('button', { name: 'Aufgabe hinzufügen' }).click();
  await todo.getByLabel('Neue Aufgabe für heute').fill('Müll rausbringen');
  await todo.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  const row = todo.locator('app-planner-task-row', { hasText: 'Müll rausbringen' });
  await expect(row).toBeVisible();
  await row.getByRole('button').first().click();
  await expect.poll(async () => (await api(sophie, '/organisation/tasks/')).json.find?.((t: { title: string }) => t.title === 'Müll rausbringen')?.status ?? db('SELECT status FROM organisation_personaltask WHERE title = ? ORDER BY id DESC', 'Müll rausbringen')).toBe('DONE');
  await home(sophie);
  await expect(todo).toContainText('Für heute ist nichts offen');

  // ---------- Verknüpfter Eintrag: bleibt in Reisen zu Hause ----------
  const trip = await api(sophie, '/reisen/trips/', 'POST', { title: 'Lissabon', destination: 'Lissabon', start_date: await at(3), end_date: await at(6) });
  expect(trip.status).toBe(201);
  // Reisen kommen erst in den Kalender, wenn man es für die Reise einschaltet
  expect((await api(sophie, '/connections/auto/', 'POST', { kind: 'TRIP_CALENDAR', source_type: 'TRIP', source_id: trip.json.id })).status).toBeLessThan(300);
  await home(sophie);
  await turn(sophie, 3);
  await leafDay(sophie).getByRole('button', { name: /Lissabon/ }).click();
  await expect(sophie.getByRole('dialog')).toContainText('Reisen');
  await expect(sophie.getByRole('dialog').locator('#entry-title')).toHaveCount(0);
});
