import { expect, Page, test } from '@playwright/test';

/**
 * Travel TC7 gegen das echte Backend: Reise mit Haushaltsaufgabe, Einkauf, Planner-Aufgabe und Sparziel absagen →
 * ohne Klick bleibt alles; jeder Knopf in „Was hängt an dieser Reise?“ erledigt genau seine Folge im Zielbereich.
 * Rechte, veraltete Schlüssel und Buchungen prüft backend connections/tests/test_trip_cancel.py.
 */
const PASSWORT = 'Testlauf-2026!';
const API = 'http://localhost:8010/api/v1';
const day = (offset: number) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);

let auth = '';
async function register(page: Page) {
  page.on('request', (r) => {
    const header = r.headers()['authorization'];
    if (header?.startsWith('Bearer ') && r.url().startsWith(API)) auth = header;
  });
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Sophie');
  await page.getByLabel('E-Mail-Adresse').fill(`sophie-absage-${Date.now().toString(36)}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  await page.goto('/haushalt?tab=einkauf');
  if (/onboarding/.test(page.url())) await page.goto('/haushalt?tab=einkauf');
  await expect(page.locator('main')).toBeVisible();
}

async function api(page: Page, path: string, method = 'GET', data?: unknown) {
  const res = await page.request.fetch(`${API}${path}`, { method, data, headers: { Authorization: auth } });
  expect(res.ok(), `${method} ${path}: ${res.status()} ${await res.text()}`).toBe(true);
  return res.status() === 204 ? null : res.json();
}

test('Abgesagte Reise: Folgen ansehen und einzeln erledigen', async ({ page }) => {
  await register(page);
  const trip = await api(page, '/reisen/trips/', 'POST', { title: 'Lissabon', destination: 'Lissabon', start_date: day(20), end_date: day(23), currency: 'EUR' });
  await api(page, `/connections/home/reisen/${trip.id}/vorbereitung/`, 'POST', { templates: [{ key: 'muell' }] });
  await api(page, '/reisen/packing-items/', 'POST', { trip: trip.id, title: 'Sonnencreme', category: 'HYGIENE', to_buy: true });
  await api(page, `/connections/home/reisen/${trip.id}/einkauf/`, 'POST', {});
  const task = await api(page, '/organisation/tasks/', 'POST', { title: 'Reiseführer besorgen' });
  const goal = await api(page, '/finanzen/private/goals/', 'POST', { title: 'Urlaubskasse', target_amount: '1200.00', current_amount: '300.00' });
  for (const [type, id] of [['TASK', task.id], ['SAVINGS_GOAL', goal.id]])
    await api(page, '/connections/', 'POST', { source_type: 'TRIP', source_id: trip.id, target_type: type, target_id: id });
  await api(page, `/reisen/trips/${trip.id}/`, 'PATCH', { status: 'CANCELLED' });

  const goalStatus = async () => (await api(page, `/finanzen/private/goals/${goal.id}/`)).status;
  const taskStatus = async () => (await api(page, `/organisation/tasks/${task.id}/`)).status;

  await page.goto(`/reisen?trip=${trip.id}`);
  const card = page.getByRole('region', { name: 'Was hängt an dieser Reise?' });
  await expect(card.getByRole('listitem')).toHaveCount(4);
  expect([await goalStatus(), await taskStatus()]).toEqual(['ACTIVE', 'OPEN']);

  await card.getByRole('button', { name: 'Pausieren: Sparziel „Urlaubskasse“' }).click();
  await expect(card.getByRole('status')).toHaveText('Das Sparziel „Urlaubskasse“ ist pausiert.');
  await card.getByRole('button', { name: 'Archivieren: Aufgabe „Reiseführer besorgen“' }).click();
  await expect(card.getByRole('status')).toHaveText('„Reiseführer besorgen“ ist im Planner archiviert.');
  expect([await goalStatus(), await taskStatus()]).toEqual(['PAUSED', 'ARCHIVED']);
  await expect(card.getByRole('listitem')).toHaveCount(2);

  await card.getByRole('button', { name: /^Von der Liste löschen/ }).click();
  await card.getByRole('button', { name: 'Ja, löschen' }).click();
  await expect(card.getByRole('listitem')).toHaveCount(1);
  await card.getByRole('button', { name: /^Archivieren/ }).click();
  await card.getByRole('button', { name: 'Ja, archivieren' }).click();
  await expect(card).toContainText('Hier ist nichts mehr offen.');

  // Nach Neuladen bleibt es erledigt, die Karte ist weg
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Abgesagte Reise' })).toBeVisible();
  await expect(card).toHaveCount(0);
});
