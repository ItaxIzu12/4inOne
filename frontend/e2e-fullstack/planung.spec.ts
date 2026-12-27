import { expect, test } from '@playwright/test';

/**
 * Planung gegen das echte Backend (docs/travel/TRAVEL_PLANNING_SYSTEM.md): Unterkunft mit Art und Nächten, Fähre über
 * zwei Zeitzonen mit echter Dauer, Punkte ohne Uhrzeit oben im Tag – Reihenfolge ändern und gespeichert wiederfinden.
 */
const PASSWORT = 'Testlauf-2026!';
const run = Date.now().toString(36);
const API = 'http://localhost:8010/api/v1';
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test('Unterkunft, Fähre über Zeitzonen, Reihenfolge ohne Uhrzeit', async ({ page }) => {
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Jonas');
  await page.getByLabel('E-Mail-Adresse').fill(`jonas-planung-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  const registered = page.waitForResponse((r) => r.url().endsWith('/auth/register/') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  const { access } = await (await registered).json();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  const auth = { Authorization: `Bearer ${access}` };
  const post = async (path: string, data: object) => {
    const res = await page.request.post(`${API}/reisen/${path}`, { headers: auth, data });
    expect(res.status(), await res.text()).toBe(201);
    return res.json();
  };

  const trip = await post('trips/', { title: 'Japan und Korea', destination: 'Fukuoka', start_date: day(30), end_date: day(36), timezone: 'Asia/Tokyo' });
  await post('bookings/', { trip: trip.id, kind: 'STAY', title: 'Ryokan am Hafen', stay_type: 'RYOKAN', start_date: day(30), start_time: '15:00',
    end_date: day(33), end_time: '10:00', status: 'BOOKED', contact_email: 'info@ryokan.example' });
  // 12:30 Tokio → 15:35 Seoul (gleiche Verschiebung, eigene Zone): 3 Std. 5 Min.
  await post('bookings/', { trip: trip.id, kind: 'FERRY', from_place: 'Fukuoka', to_place: 'Busan', start_date: day(33), start_time: '12:30',
    start_tz: 'Asia/Tokyo', end_date: day(33), end_time: '15:35', end_tz: 'Asia/Seoul', status: 'BOOKED' });
  const first = await post('events/', { trip: trip.id, title: 'Yatai-Stände', untimed: true, position: 0, timezone: 'Asia/Tokyo', starts_local: `${day(31)}T12:00` });
  const second = await post('events/', { trip: trip.id, title: 'Ohori-Park', untimed: true, position: 1, timezone: 'Asia/Tokyo', starts_local: `${day(31)}T12:00` });

  await page.goto(`/reisen?trip=${trip.id}&tab=buchungen`);
  if (/onboarding/.test(page.url())) await page.goto(`/reisen?trip=${trip.id}&tab=buchungen`);
  const bookings = page.locator('app-trip-bookings');
  const stay = bookings.locator('.bk', { hasText: 'Ryokan am Hafen' });
  await expect(stay.locator('.bk__type')).toHaveText('Ryokan');
  await expect(stay.locator('.bk__nights')).toContainText('3 Nächte');
  await expect(bookings.locator('.bk', { hasText: 'Fukuoka → Busan' })).toContainText('3 Std. 5 Min.');

  await page.getByRole('tab', { name: 'Ablauf' }).click();
  const dayTwo = page.locator('app-trip-itinerary .day').nth(1);
  await expect(dayTwo.locator('.event__text b')).toHaveText(['Yatai-Stände', 'Ohori-Park']);
  const saved = page.waitForResponse((r) => r.url().endsWith(`/events/${first.id}/`) && r.request().method() === 'PATCH');
  await dayTwo.getByRole('button', { name: 'Yatai-Stände nach unten' }).click();
  expect((await saved).status()).toBe(200);
  await expect(dayTwo.locator('.event__text b')).toHaveText(['Ohori-Park', 'Yatai-Stände']);

  await page.reload();
  await expect(page.locator('app-trip-itinerary .day').nth(1).locator('.event__text b')).toHaveText(['Ohori-Park', 'Yatai-Stände']);
  const events = await (await page.request.get(`${API}/reisen/events/?trip=${trip.id}`, { headers: auth })).json();
  const position = (id: number) => events.find((e: { id: number; position: number }) => e.id === id).position;
  expect([position(second.id), position(first.id)]).toEqual([0, 1]);
});
