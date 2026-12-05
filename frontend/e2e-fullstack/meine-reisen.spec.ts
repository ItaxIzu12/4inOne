import { expect, test } from '@playwright/test';
import { deflateSync } from 'node:zlib';
import { pickDate } from '../e2e/helpers';

/**
 * Meine Reisen gegen das echte Backend (docs/travel/TRAVEL_MY_TRIPS.md): Reise mit Buchung und Ausgabe duplizieren →
 * die Kopie hat die Packliste ungepackt, aber keine Buchung und keine Ausgabe; erledigte Reise archivieren und
 * zurückholen; eigenes Titelbild hochladen, auf der Karte sehen, entfernen; löschen mit Rückfrage.
 */
const PASSWORT = 'Testlauf-2026!';
const run = Date.now().toString(36);
const API = 'http://localhost:8010/api/v1';
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** Kleines, gültiges PNG (8 × 8, eine Farbe) – ein eigenes Testbild, kein fremdes Foto. */
function png(): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(8, 0);
  header.writeUInt32BE(8, 4);
  header[8] = 8;
  header[9] = 2;
  const rows = Buffer.concat(Array.from({ length: 8 }, () => Buffer.from([0, ...Array.from({ length: 8 }, () => [20, 90, 120]).flat()])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

test('Duplizieren ohne Buchungen und Ausgaben, Archiv, Titelbild, Löschen', async ({ page }) => {
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Sophie');
  await page.getByLabel('E-Mail-Adresse').fill(`sophie-meine-reisen-${run}@example.test`);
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

  const lisbon = await post('trips/', { title: 'Lissabon', destination: 'Lissabon', start_date: day(10), end_date: day(14), places: ['Porto'] });
  await post('packing-items/', { trip: lisbon.id, title: 'Reisepass', is_packed: true });
  await post('bookings/', { trip: lisbon.id, kind: 'STAY', title: 'Casa do Rio', start_date: day(10), end_date: day(14), status: 'BOOKED', reference: 'LX7Q2Z' });
  await post('expenses/', { trip: lisbon.id, title: 'Fado', amount: '40.00', currency: 'EUR', date: day(10), category: 'SONSTIGES' });
  const done = await post('trips/', { title: 'Harz', destination: 'Wernigerode', start_date: day(20), end_date: day(22) });
  const finished = await page.request.patch(`${API}/reisen/trips/${done.id}/`, { headers: auth, data: { status: 'CANCELLED' } });
  expect(finished.status(), await finished.text()).toBe(200);

  await page.goto('/reisen/meine-reisen');
  if (/onboarding/.test(page.url())) await page.goto('/reisen/meine-reisen');
  const list = page.locator('app-trip-list');
  await expect(list.locator('.toolbar')).toBeVisible();

  // Duplizieren über das Menü
  await list.getByRole('radio', { name: 'Liste' }).click();
  await list.getByRole('button', { name: 'Aktionen für Lissabon' }).click();
  await page.getByRole('menuitem', { name: 'Duplizieren' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#duplicate-title').fill('Lissabon 2027');
  await pickDate(page, dialog.getByLabel('Erster Tag', { exact: true }), day(40));
  const duplicated = page.waitForResponse((r) => r.url().endsWith('/duplicate/') && r.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'Kopie anlegen' }).click();
  const copy = await (await duplicated).json();
  expect(copy.status).toBe('PLANNED');
  expect(copy.places).toEqual(['Porto']);
  await expect(page.locator('main h1')).toHaveText('Lissabon 2027');
  const bookings = await (await page.request.get(`${API}/reisen/bookings/?trip=${copy.id}`, { headers: auth })).json();
  const expenses = await (await page.request.get(`${API}/reisen/expenses/?trip=${copy.id}`, { headers: auth })).json();
  const packing = await (await page.request.get(`${API}/reisen/packing-items/?trip=${copy.id}`, { headers: auth })).json();
  expect(bookings).toEqual([]);
  expect(expenses).toEqual([]);
  expect(packing.map((p: { title: string; is_packed: boolean }) => [p.title, p.is_packed])).toEqual([['Reisepass', false]]);

  // Abgesagte Reise archivieren und zurückholen
  await page.goto('/reisen/meine-reisen');
  await list.getByRole('button', { name: 'Aktionen für Harz' }).click();
  await page.getByRole('menuitem', { name: 'Archivieren' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'liegt jetzt im Archiv' })).toBeVisible();
  await page.reload();
  await list.getByRole('radiogroup', { name: 'Status' }).getByRole('radio', { name: /^Archiv/ }).click();
  await expect(list.locator('.rows > li')).toHaveCount(1);
  await list.getByRole('button', { name: 'Aktionen für Harz' }).click();
  await page.getByRole('menuitem', { name: 'Aus dem Archiv holen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'wieder in Meine Reisen' })).toBeVisible();

  // Eigenes Titelbild: im Editor wählen, auf der Karte sehen, entfernen
  await list.getByRole('radiogroup', { name: 'Status' }).getByRole('radio', { name: 'Alle' }).click();
  await list.getByRole('radio', { name: 'Karten' }).click();
  await list.getByRole('searchbox', { name: 'Reisen durchsuchen' }).fill('porto');
  await list.getByRole('button', { name: 'Aktionen für Lissabon 2027' }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  const uploaded = page.waitForResponse((r) => r.url().endsWith('/cover/') && r.request().method() === 'POST');
  await dialog.locator('input[type=file]').setInputFiles({ name: 'titelbild.png', mimeType: 'image/png', buffer: png() });
  expect((await uploaded).status()).toBe(200);
  await expect(dialog.locator('app-trip-cover-image img')).toBeVisible();
  // Das Foto ist schon gespeichert: Abbrechen schließt ohne Rückfrage
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toBeHidden();
  await expect(list.locator('.card-item', { hasText: 'Lissabon 2027' }).locator('app-trip-cover-image img')).toBeVisible();
  await list.getByRole('button', { name: 'Aktionen für Lissabon 2027' }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  await dialog.getByRole('button', { name: 'Titelbild entfernen' }).click();
  await expect(dialog.locator('app-trip-cover-image img')).toHaveCount(0);
  expect((await page.request.get(`${API}/reisen/trips/${copy.id}/cover/`, { headers: auth })).status()).toBe(404);
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();

  // Löschen mit Rückfrage
  await list.getByRole('button', { name: 'Aktionen für Lissabon 2027' }).click();
  await page.getByRole('menuitem', { name: 'Löschen' }).click();
  await dialog.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'wurde gelöscht' })).toBeVisible();
  expect((await page.request.get(`${API}/reisen/trips/${copy.id}/`, { headers: auth })).status()).toBe(404);
});
