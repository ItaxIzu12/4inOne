import { expect, test } from '@playwright/test';

/**
 * Offline-Kopie einer Reise gegen das echte Backend (Reisen V2 Stufe 7): Reise mit Buchung offline nehmen → ohne Netz
 * auf /offline lesbar, die Buchungsnummer liegt nicht auf dem Gerät → ist die Reise weg, verschwindet die Kopie → beim Abmelden ist
 * die Datenbank auf dem Gerät weg.
 */
const PASSWORT = 'Testlauf-2026!';
const run = Date.now().toString(36);
const API = 'http://localhost:8010/api/v1';

test('Reise offline nehmen, ohne Netz lesen, beim Abmelden vom Gerät löschen', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Sophie');
  await page.getByLabel('E-Mail-Adresse').fill(`sophie-offline-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  const registered = page.waitForResponse((r) => r.url().endsWith('/auth/register/') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  const { access } = await (await registered).json();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  const auth = { Authorization: `Bearer ${access}` };

  const start = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  const end = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  const trip = await page.request.post(`${API}/reisen/trips/`, { headers: auth, data: { title: 'Lissabon', destination: 'Lissabon', start_date: start, end_date: end } });
  expect(trip.status(), await trip.text()).toBe(201);
  const tripId = (await trip.json()).id;
  const booking = await page.request.post(`${API}/reisen/bookings/`, {
    headers: auth,
    data: { trip: tripId, kind: 'STAY', title: 'Casa do Rio', address: 'Rua das Flores 12, Lisboa', start_date: start, end_date: end, status: 'BOOKED', reference: 'LX7Q2Z' },
  });
  expect(booking.status(), await booking.text()).toBe(201);

  await page.goto(`/reisen?trip=${tripId}`);
  if (/onboarding/.test(page.url())) await page.goto(`/reisen?trip=${tripId}`);
  const card = page.getByRole('region', { name: 'Offline auf diesem Gerät' });
  await card.getByRole('button', { name: 'Offline verfügbar machen' }).click();
  await expect(card.getByRole('status')).toContainText('Offline-Stand von heute');
  // Auf dem Gerät: Reise und Unterkunft, aber keine Buchungsnummer
  const stored = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const req = indexedDB.open('lumiknot-reisen-offline');
        req.onsuccess = () => {
          const all = req.result.transaction('trips').objectStore('trips').getAll();
          all.onsuccess = () => resolve(JSON.stringify(all.result));
        };
      }),
  );
  expect(stored).toContain('Casa do Rio');
  expect(stored).not.toContain('LX7Q2Z');

  // Server nicht erreichbar (ohne Service Worker lädt der Browser die Seite selbst offline nicht): /offline liest nur
  // noch aus dem Gerät
  await page.route('**/api/v1/**', (r) => r.abort());
  await page.goto('/offline');
  await expect(page.getByRole('region', { name: 'Lissabon' })).toContainText('Rua das Flores 12');
  await page.unroute('**/api/v1/**');

  // Reise gibt es nicht mehr (hier anderswo gelöscht; ebenso nach dem Entfernen aus der Reise): Beim nächsten Laden der
  // Reisen verschwindet auch die Kopie vom Gerät (Sicherheitsprüfung 27.12.2026)
  expect((await page.request.delete(`${API}/reisen/trips/${tripId}/`, { headers: auth })).status()).toBe(204);
  await page.goto('/reisen');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const req = indexedDB.open('lumiknot-reisen-offline');
            req.onsuccess = () => {
              const count = req.result.transaction('trips').objectStore('trips').count();
              count.onsuccess = () => {
                req.result.close();
                resolve(count.result);
              };
            };
          }),
      ),
    )
    .toBe(0);

  await page.getByRole('button', { name: 'Kontomenü' }).click();
  await page.getByRole('menuitem', { name: 'Abmelden' }).click();
  await expect
    .poll(() => page.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === 'lumiknot-reisen-offline')))
    .toBe(false);
  await context.close();
});
