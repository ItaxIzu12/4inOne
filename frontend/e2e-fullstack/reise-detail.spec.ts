import { expect, test } from '@playwright/test';

/**
 * Reise-Detail gegen das echte Backend (docs/travel/TRAVEL_TRIP_DETAIL.md): „Meine Notiz“ in der Übersicht speichern,
 * nach dem Neuladen wiedersehen, über die API nur für sich lesen; „Noch zu klären“ zeigt eine geplante Buchung kurz vor
 * der Abreise. Dass andere die Notiz nie sehen, prüfen die Backend-Tests (reisen/test_my_trips.py).
 */
const PASSWORT = 'Testlauf-2026!';
const run = Date.now().toString(36);
const API = 'http://localhost:8010/api/v1';
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test('Meine Notiz speichern und Noch zu klären', async ({ page }) => {
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Lena');
  await page.getByLabel('E-Mail-Adresse').fill(`lena-reise-detail-${run}@example.test`);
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

  const trip = await post('trips/', { title: 'Wien', destination: 'Wien', start_date: day(6), end_date: day(9) });
  await post('bookings/', { trip: trip.id, kind: 'ACTIVITY', title: 'Staatsoper', start_date: day(7), status: 'PLANNED' });

  await page.goto(`/reisen?trip=${trip.id}`);
  if (/onboarding/.test(page.url())) await page.goto(`/reisen?trip=${trip.id}`);
  const overview = page.locator('app-trip-overview');
  await expect(overview.locator('section.open-points')).toContainText('Staatsoper noch nicht gebucht');

  const note = overview.locator('app-trip-private-note');
  await note.getByRole('button', { name: 'Notiz schreiben' }).click();
  await note.getByRole('textbox', { name: 'Meine Notiz' }).fill('Karten für Mama mitbringen');
  const saved = page.waitForResponse((r) => r.url().endsWith('/my-note/') && r.request().method() === 'PUT');
  await note.getByRole('button', { name: 'Speichern' }).click();
  expect((await saved).status()).toBe(200);
  await expect(note.getByRole('status')).toHaveText('Gespeichert');

  await page.reload();
  await expect(page.locator('app-trip-private-note')).toContainText('Karten für Mama mitbringen');
  const mine = await (await page.request.get(`${API}/reisen/trips/${trip.id}/my-note/`, { headers: auth })).json();
  expect(mine.text).toBe('Karten für Mama mitbringen');
  // Die Reise selbst verrät die private Notiz nicht
  const detail = await (await page.request.get(`${API}/reisen/trips/${trip.id}/`, { headers: auth })).json();
  expect(JSON.stringify(detail)).not.toContain('Karten für Mama');
});
