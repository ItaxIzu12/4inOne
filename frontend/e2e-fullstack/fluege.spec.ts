import { expect, test } from '@playwright/test';

/**
 * Flight Management gegen das echte Backend (docs/travel/TRAVEL_FLIGHT_SYSTEM.md): Hinflug mit Umstieg, doppelte Ortszeit
 * nur mit Wahl, Dauer aus den Zeitpunkten, Bordkarte nur zum eindeutigen Flug, „Eingecheckt“ – nach dem Neuladen erhalten.
 */
const PASSWORT = 'Testlauf-2026!';
const run = Date.now().toString(36);
const API = 'http://localhost:8010/api/v1';
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test('Flüge mit Umstieg, Zeitumstellung, Bordkarte und Check-in', async ({ page }) => {
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Jonas');
  await page.getByLabel('E-Mail-Adresse').fill(`jonas-fluege-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  const registered = page.waitForResponse((r) => r.url().endsWith('/auth/register/') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  const { access } = await (await registered).json();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  const auth = { Authorization: `Bearer ${access}` };
  const post = async (path: string, data: object, status = 201) => {
    const res = await page.request.post(`${API}/reisen/${path}`, { headers: auth, data });
    expect(res.status(), await res.text()).toBe(status);
    return res.json();
  };

  const start = day(30);
  const trip = await post('trips/', { title: 'Japan im Herbst', destination: 'Tokio', start_date: start, end_date: day(40), timezone: 'Asia/Tokyo' });
  // Hinflug in zwei Segmenten (FRA → DOH → HND), Zonen aus der Flughafenliste
  const first = await post('bookings/', { trip: trip.id, kind: 'FLIGHT', from_place: 'fra', to_place: 'DOH', start_date: start, start_time: '10:00',
    end_date: start, end_time: '17:30', airline: 'Beispiel-Airline', flight_number: 'XY 68', flight_leg: 'OUTBOUND', baggage: '1 × 23 kg', status: 'CONFIRMED' });
  expect([first.start_tz, first.end_tz, first.from_place]).toEqual(['Europe/Berlin', 'Asia/Qatar', 'FRA']);
  const next = new Date(Date.parse(`${start}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const second = await post('bookings/', { trip: trip.id, kind: 'FLIGHT', from_place: 'DOH', to_place: 'HND', start_date: start, start_time: '19:45',
    end_date: next, end_time: '11:15', airline: 'Beispiel-Airline', flight_number: 'XY 806', flight_leg: 'OUTBOUND',
    checkin_opens_local: `${start}T07:45`, checkin_source: 'AIRLINE' });
  expect(second.duration_minutes).toBe(570);
  expect(second.checkin_source).toBe('AIRLINE');

  // Doppelte Ortszeit (Ende der Sommerzeit 2027 in Berlin) nur mit ausdrücklicher Wahl
  const dst = { trip: trip.id, kind: 'FLIGHT', from_place: 'MUC', to_place: 'LIS', start_date: '2027-10-31', start_time: '02:30', flight_number: 'XY 1790' };
  const refused = await post('bookings/', dst, 400);
  expect(refused.start_fold).toEqual(['required']);
  const chosen = await post('bookings/', { ...dst, start_fold: true });
  expect(new Date(chosen.starts_at).toISOString()).toBe('2027-10-31T01:30:00.000Z');

  // Bordkarte mit anderer Flugnummer auf gleicher Strecke wird keinem Flug zugeordnet
  const julian = (iso: string) => String(Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.UTC(+iso.slice(0, 4), 0, 0)) / 86_400_000)).padStart(3, '0');
  const pass = await post('boarding-passes/', { trip: trip.id, format: 'QR', message: `M1MUSTER/JONAS        EK7X2PQ FRADOHXY 0999 ${julian(start)}Y014C0067 100` });
  expect(pass.booking).toBeNull();

  await page.goto('/reisen/fluege');
  if (/onboarding/.test(page.url())) await page.goto('/reisen/fluege');
  await expect(page.locator('.fl-journey__title').first()).toHaveText('Hinflug · FRA → HND · 1 Umstieg');
  await expect(page.locator('.fl-layover').first()).toContainText('Umstieg in DOH · 2 Std. 15 Min.');
  const card = page.locator('app-flight-card', { hasText: 'XY 806' });
  await expect(card.locator('.flight__duration')).toHaveText('9 Std. 30 Min.');
  await expect(card.locator('.flight__shift')).toHaveText('+1 Tag');
  await expect(card.locator('.flight__checkin')).toContainText('laut Airline');
  await card.getByRole('button', { name: 'Als eingecheckt markieren' }).click();
  await expect(card.locator('.flight__checkin')).toHaveAttribute('data-state', 'done');

  await page.reload();
  await expect(page.locator('app-flight-card', { hasText: 'XY 806' }).locator('.flight__checkin')).toHaveAttribute('data-state', 'done');
  await expect(page.locator('app-flight-card', { hasText: 'XY 68 ' }).locator('.flight__facts')).toContainText('1 × 23 kg');
  const rows = await (await page.request.get(`${API}/reisen/flights/`, { headers: auth })).json();
  expect(rows.every((r: { boarding_passes: number[] }) => r.boarding_passes.length === 0)).toBe(true);
});
