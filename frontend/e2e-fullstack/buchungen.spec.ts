import { expect, test } from '@playwright/test';

/**
 * Buchungen gegen das echte Backend (Reisen V2 Stufe 2): Flug mit zwei Zeitzonen, die Ortszeiten kommen richtig zurück,
 * die Buchungsnummer ist nur gekürzt sichtbar und ganz nur auf Tippen; die bisherige Unterkunft wird zur Buchung (E4).
 */
const PASSWORT = 'Testlauf-2026!';
const run = Date.now().toString(36);
const API = 'http://localhost:8010/api/v1';

test('Flug FRA → HND mit Ortszeiten, Buchungsnummer verschlüsselt, Unterkunft umwandeln', async ({ page }) => {
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Sophie');
  await page.getByLabel('E-Mail-Adresse').fill(`sophie-buchung-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  const registered = page.waitForResponse((r) => r.url().endsWith('/auth/register/') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  const { access } = await (await registered).json();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  const auth = { Authorization: `Bearer ${access}` };

  const start = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
  const next = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);
  const end = new Date(Date.now() + 29 * 86_400_000).toISOString().slice(0, 10);
  const trip = await page.request.post(`${API}/reisen/trips/`, {
    headers: auth,
    data: { title: 'Japan', destination: 'Tokio, Japan', start_date: start, end_date: end, timezone: 'Asia/Tokyo', accommodation: 'Hotel Gracery', accommodation_area: 'Shinjuku' },
  });
  expect(trip.status(), await trip.text()).toBe(201);
  const tripId = (await trip.json()).id;
  const booking = await page.request.post(`${API}/reisen/bookings/`, {
    headers: auth,
    data: { trip: tripId, kind: 'FLIGHT', from_place: 'FRA', to_place: 'HND', start_date: start, start_time: '13:25', start_tz: 'Europe/Berlin',
      end_date: next, end_time: '08:10', end_tz: 'Asia/Tokyo', status: 'BOOKED', reference: 'K7X2PQ', visibility: 'PRIVATE' },
  });
  expect(booking.status(), await booking.text()).toBe(201);
  const saved = await booking.json();
  expect(saved.reference_hint).toBe('K7••••');
  expect(saved.reference).toBeUndefined();

  await page.goto(`/reisen?trip=${tripId}&tab=buchungen`);
  const list = page.locator('app-trip-bookings');
  await expect(list.locator('.bk__title')).toHaveText(['FRA → HND']);
  await expect(list.locator('.bk__span').first()).toContainText(/13:25 .* 08:10 .*\+1/);
  await expect(list.locator('.bk__code')).toHaveText('K7••••');
  await list.getByRole('button', { name: /Buchungsnummer anzeigen/ }).click();
  await expect(list.locator('.bk__code')).toHaveText('K7X2PQ');

  await list.getByRole('button', { name: 'In Buchung umwandeln' }).click();
  await expect(list.locator('.bk__title')).toContainText(['Hotel Gracery', 'FRA → HND']);
  const refreshed = await (await page.request.get(`${API}/reisen/trips/${tripId}/`, { headers: auth })).json();
  expect(refreshed.accommodation).toBe('');

  await page.goto(`/reisen?trip=${tripId}&tab=ablauf`);
  await expect(page.locator('.event', { hasText: 'FRA → HND' })).toContainText('13:25');
  await expect(page.locator('.event', { hasText: 'Check-in Hotel Gracery' })).toBeVisible();
});
