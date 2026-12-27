import { expect, Page, test } from '@playwright/test';

/**
 * Reise-Szenarien 5, 6, 7, 9 und 10 aus docs/travel/TRAVEL_TEST_STRATEGY.md § 5 gegen das echte Backend: Ausgabe in die
 * eigenen Finanzen, Vorbereitung und Packliste, eigene Erinnerung, Reise beenden mit Rückblick, zweites Konto ohne Zugriff.
 * Die übrigen Szenarien stehen in entdecken, fluege, buchungen, planung, bordkarte und reise-absage. Nur erfundene Daten.
 */
const PASSWORT = 'Testlauf-2026!';
const API = 'http://localhost:8010/api/v1';
// Kalendertag des Backends (Europe/Berlin): in UTC wäre „heute“ zwischen 0 und 1 bzw. 2 Uhr noch gestern
const day = (offset: number) => new Date(Date.now() + offset * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

type Api = (path: string, method?: string, data?: unknown) => Promise<{ status: number; body: any }>;
async function register(page: Page, name: string): Promise<Api> {
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill(name);
  await page.getByLabel('E-Mail-Adresse').fill(`${name.toLowerCase()}-szenarien-${Date.now().toString(36)}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  const registered = page.waitForResponse((r) => r.url().endsWith('/auth/register/') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  const { access } = await (await registered).json();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  return async (path, method = 'GET', data) => {
    const res = await page.request.fetch(`${API}${path}`, { method, data, headers: { Authorization: `Bearer ${access}` } });
    const text = await res.text();
    return { status: res.status(), body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text };
  };
}
async function open(page: Page, url: string) {
  await page.goto(url);
  if (/onboarding/.test(page.url())) await page.goto(url);
  await expect(page.locator('main h1')).toBeVisible();
}
const newTrip = async (api: Api, title: string, from: number, to: number) => {
  const res = await api('/reisen/trips/', 'POST', { title, destination: title, start_date: day(from), end_date: day(to), currency: 'EUR', budget_amount: '500.00' });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body;
};

test('5 · Reiseausgabe in Finanzen übernehmen: einmal gebucht, rückgängig ohne Rest', async ({ page }) => {
  const api = await register(page, 'Sophie');
  const trip = await newTrip(api, 'Lissabon', 10, 14);
  const me = trip.participants[0].user;
  expect((await api('/reisen/expenses/', 'POST', { trip: trip.id, title: 'Hotelanzahlung', amount: '200.00', currency: 'EUR', date: day(0), category: 'UNTERKUNFT', paid_by: me })).status).toBe(201);
  const states = async () => (await api(`/connections/reisen/${trip.id}/finanzen/`)).body.expenses;
  expect(Object.values(await states()).every((s: any) => s.booking === null)).toBe(true); // ohne Klick keine Buchung

  await open(page, `/reisen?trip=${trip.id}&tab=budget`);
  const card = page.locator('app-trip-expense-finance');
  await card.getByRole('button', { name: 'Hotelanzahlung in Finanzen übernehmen' }).click();
  await expect(page.locator('#tef-amount')).toHaveValue('200.00');
  await page.getByRole('dialog').locator('button[type=submit]').click();
  await expect(card.getByRole('button', { name: 'Übernahme von Hotelanzahlung rückgängig machen' })).toBeVisible();
  const [state] = Object.values(await states()) as any[];
  expect([state.booking.transaction.amount, state.booking.transaction.category]).toEqual(['200.00', 'Reisen']);

  await page.reload();
  await card.getByRole('button', { name: 'Übernahme von Hotelanzahlung rückgängig machen' }).click();
  await expect(card.getByRole('button', { name: 'Hotelanzahlung in Finanzen übernehmen' })).toBeVisible();
  expect((Object.values(await states()) as any[])[0].booking).toBeNull();
});

test('6 + 7 · Packliste und eigene Erinnerung bleiben nach dem Neuladen', async ({ page }) => {
  const api = await register(page, 'Lena');
  const trip = await newTrip(api, 'Kopenhagen', 12, 15);
  await open(page, `/reisen?trip=${trip.id}&tab=packliste`);
  // Erster Artikel über den Dialog des Leerzustands, danach die Schnelleingabe
  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Zahnbürste');
  await page.getByRole('dialog').locator('button[type=submit]').click();
  for (const item of ['Reisepass', 'Ladekabel']) {
    await page.locator('#packing-quick').fill(item);
    await page.keyboard.press('Enter');
    await expect(page.locator('app-trip-packing .item', { hasText: item })).toBeVisible();
  }
  // Das Häkchen erscheint sofort, gespeichert ist es erst mit der Antwort – vorher nicht weiterblättern
  const packed = page.waitForResponse((r) => /\/packing-items\/\d+\/$/.test(r.url()) && r.request().method() === 'PATCH');
  await page.locator('app-trip-packing .item', { hasText: 'Reisepass' }).getByRole('checkbox').check();
  expect((await packed).ok()).toBe(true);
  await expect(page.locator('app-trip-packing')).toContainText('1 von 3 gepackt');

  await open(page, `/reisen?trip=${trip.id}&tab=planung`);
  await page.getByRole('button', { name: 'Erinnerung hinzufügen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Erinnerung hinzufügen' });
  await dialog.getByLabel('Woran?').fill('Online einchecken');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('app-trip-reminders').getByRole('status')).toHaveText('Erinnerung angelegt.');

  await page.reload();
  await expect(page.locator('app-trip-reminders')).toContainText('Online einchecken');
  const saved = (await api(`/reisen/trips/${trip.id}/`)).body;
  expect([saved.packing_packed, saved.packing_total]).toEqual([1, 3]);
  expect((await api(`/reisen/trip-reminders/?trip=${trip.id}`)).body.map((r: any) => r.title)).toEqual(['Online einchecken']);
});

test('9 · Reise beenden: Rückblick zeigt die tatsächlichen Ausgaben, Budget rechnet mit Erstattung', async ({ page }) => {
  const api = await register(page, 'Jonas');
  const trip = await newTrip(api, 'Hamburg', 0, 2);
  const hotel = await api('/reisen/expenses/', 'POST', { trip: trip.id, title: 'Hotel', amount: '180.00', currency: 'EUR', date: day(0), category: 'UNTERKUNFT' });
  await api('/reisen/expenses/', 'POST', { trip: trip.id, title: 'Nacht zurück', amount: '60.50', currency: 'EUR', date: day(0), kind: 'REFUND', refund_of: hotel.body.id });
  await open(page, `/reisen?trip=${trip.id}`);
  const overview = page.locator('app-trip-overview');
  await overview.getByRole('button', { name: 'Reise beenden' }).click();
  await expect(overview.getByRole('heading', { name: 'Rückblick' })).toBeVisible();
  await expect(overview).toContainText('119,50');
  const done = (await api(`/reisen/trips/${trip.id}/`)).body;
  expect([done.status, done.budget_spent]).toEqual(['DONE', '119.50']);
  await page.reload();
  await expect(overview.getByRole('heading', { name: 'Rückblick' })).toBeVisible();
});

test('10 · Zweites Konto erreicht nichts: Reise, Inhalte, Dokument, Bordkarte und Original', async ({ page, browser }) => {
  const sophie = await register(page, 'Sophie');
  const trip = await newTrip(sophie, 'Rom', 20, 24);
  const make = async (path: string, data: object) => {
    const res = await sophie(path, 'POST', { trip: trip.id, ...data });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return `${path}${res.body.id}/`;
  };
  const julian = String(Math.floor((Date.parse(day(20)) - Date.UTC(+day(20).slice(0, 4), 0, 1)) / 864e5) + 1).padStart(3, '0');
  const pass = await make('/reisen/boarding-passes/', { format: 'QR', message: `M1${'MUSTER/SOPHIE'.padEnd(20)}EK7X2PQ DUSFCOXY 1234 ${julian}Y014C00067100` });
  const paths = [
    `/reisen/trips/${trip.id}/`,
    await make('/reisen/bookings/', { kind: 'STAY', title: 'Hotel Beispiel', start_date: day(20), end_date: day(24) }),
    await make('/reisen/packing-items/', { title: 'Reisepass' }),
    await make('/reisen/expenses/', { title: 'Hotel', amount: '10.00', currency: 'EUR', date: day(0) }),
    await make('/reisen/trip-reminders/', { title: 'Privat', date: day(19), time: '10:00', timezone: 'Europe/Berlin' }),
    await make('/reisen/documents/', { title: 'Reisepass', category: 'ID' }),
    pass,
  ];
  for (const path of paths) expect((await sophie(path)).status, path).toBeLessThan(500);

  const other = await (await browser.newContext()).newPage();
  const max = await register(other, 'Max');
  for (const path of [...paths, `${pass}original/`]) {
    expect((await max(path)).status, `GET ${path}`).toBeGreaterThanOrEqual(404);
    expect((await max(path, 'DELETE')).status, `DELETE ${path}`).toBeGreaterThanOrEqual(404);
  }
  for (const list of ['trips', 'bookings', 'packing-items', 'expenses', 'documents', 'trip-reminders', 'flights'])
    expect((await max(`/reisen/${list}/?trip=${trip.id}`)).body, list).toEqual([]);
  expect((await max(`/reisen/boarding-passes/?trip=${trip.id}`)).status).toBe(404); // eigene Regel: Reise muss sichtbar sein
  await open(other, `/reisen?trip=${trip.id}`);
  await expect(other.getByRole('heading', { name: 'Reise nicht gefunden' })).toBeVisible();
  await expect(other.locator('main')).not.toContainText('Rom');
  // Sophies Daten sind unverändert da
  expect((await sophie(`/reisen/trips/${trip.id}/`)).body.title).toBe('Rom');
  expect((await sophie(`/reisen/boarding-passes/?trip=${trip.id}`)).body).toHaveLength(1);
});
