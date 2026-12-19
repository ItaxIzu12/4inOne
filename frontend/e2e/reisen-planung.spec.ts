import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { choose, pickTime } from './helpers';

// Reisen › Planung, Unterkünfte, Transport (05.12.2026, docs/travel/TRAVEL_PLANNING_SYSTEM.md und Geschwister):
// Ablauf mit Punkten ohne Uhrzeit, Reihenfolge, Kosten/Reservierung und Überschneidungs-Hinweis; Buchungen mit
// Unterkunftsart, Nächten, Kontakt, Fähre mit Dauer und zugeordneten Dokumenten – Demo-Daten, Rechner und Handy.

async function go(page: Page, path: string, width = 1440, height = 900) {
  await page.setViewportSize({ width, height });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(path);
}
const itinerary = (page: Page) => page.locator('app-trip-itinerary');
const titles = (day: ReturnType<Page['locator']>) => day.locator('.event__text b');

test('Ablauf: ohne Uhrzeit oben, Reihenfolge, Kosten, Reservierung, Überschneidung als Hinweis', async ({ page }) => {
  await go(page, '/demo/reisen?trip=1&tab=ablauf');
  const days = itinerary(page).locator('.day');
  const day2 = days.nth(1);
  await expect(titles(day2)).toHaveText(['East Side Gallery', 'Flohmarkt Mauerpark', 'Reichstagskuppel']);
  await expect(day2.locator('.event').first().locator('.event__time')).toHaveText('Ohne Uhrzeit');

  // Reihenfolge der Punkte ohne Uhrzeit
  await day2.getByRole('button', { name: 'East Side Gallery nach unten' }).click();
  await expect(titles(day2)).toHaveText(['Flohmarkt Mauerpark', 'East Side Gallery', 'Reichstagskuppel']);
  await expect(day2.getByRole('button', { name: 'Flohmarkt Mauerpark nach oben' })).toBeDisabled();
  await expect(day2.getByRole('button', { name: 'East Side Gallery nach unten' })).toBeDisabled(); // darunter kommt Uhrzeit

  // Neuer Punkt mit Uhrzeit, Dauer, Adresse, Reservierung und Kosten – überschneidet die Zugfahrt (nur Hinweis)
  await itinerary(page).getByRole('button', { name: 'Programm', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#event-title').fill('Kaffee am Bahnhof');
  await pickTime(page, dialog.getByLabel('Beginn', { exact: true }), '12:00');
  await pickTime(page, dialog.getByLabel('Ende (optional)', { exact: true }), '13:00');
  await expect(dialog).toContainText('Dauer 1 Std.');
  await dialog.locator('#event-address').fill('Bahnhofsvorplatz 1');
  await choose(page, 'Reservierung (optional)', 'Reserviert');
  await dialog.locator('#event-cost').fill('4,20');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  const day1 = days.nth(0);
  const byTitle = (t: string) => day1.locator('.event').filter({ has: page.locator('.event__text b', { hasText: new RegExp(`^${t}$`) }) });
  const coffee = byTitle('Kaffee am Bahnhof');
  await expect(coffee).toContainText('Bahnhofsvorplatz 1 · 1 Std. · Reserviert · 4,20 €');
  await expect(coffee.locator('.event__clash')).toHaveText('Überschneidet sich mit ICE nach Berlin');
  await expect(byTitle('ICE nach Berlin').locator('.event__clash')).toContainText('Kaffee am Bahnhof');

  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    expect((await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()).violations, scheme).toEqual([]);
  }

  // Umplanen: ohne feste Uhrzeit → steht oben, kein Hinweis mehr
  await coffee.getByRole('button', { name: 'Kaffee am Bahnhof bearbeiten' }).click();
  await dialog.getByText('Ohne feste Uhrzeit').click();
  await expect(dialog.getByLabel('Beginn', { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  await expect(titles(day1).first()).toHaveText('Kaffee am Bahnhof');
  await expect(day1.locator('.event__clash')).toHaveCount(0);
});

test('Buchungen: Unterkunft mit Art, Nächten und Kontakt, Fähre mit Dauer, Dokument zur Buchung', async ({ page }) => {
  await go(page, '/demo/reisen?trip=2&tab=buchungen');
  const bookings = page.locator('app-trip-bookings');
  const ferry = bookings.locator('.bk', { hasText: 'Malcesine → Limone' });
  // Zonenkürzel („MESZ“) erscheint nur, wenn die Gerätezone abweicht (CI läuft in UTC)
  await expect(ferry).toContainText(/10:15(?: \S+)? – 10:45/);
  await expect(ferry).toContainText('30 Min.');
  await expect(ferry.getByRole('link', { name: 'Anrufen: +39 000 000000' })).toHaveAttribute('href', 'tel:+39000000000');
  await expect(ferry.getByRole('button', { name: /Fährticket Malcesine – Limone/ })).toBeVisible();

  // Neue Unterkunft: Art, Kontakt mit Prüfung der E-Mail
  await bookings.getByRole('button', { name: 'Buchung', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#booking-title').fill('Hotel Lido');
  await choose(page, 'Art der Unterkunft (optional)', 'Hotel');
  await dialog.locator('#booking-phone').fill('+39 0365 000000');
  await dialog.locator('#booking-email').fill('keine-adresse');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toContainText('Bitte gib eine gültige E-Mail-Adresse ein.');
  await dialog.locator('#booking-email').fill('info@lido.example');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  const lido = bookings.locator('.bk', { hasText: 'Hotel Lido' });
  await expect(lido.locator('.bk__type')).toHaveText('Hotel');
  await expect(lido.locator('.bk__nights')).toContainText('14 Nächte');
  await expect(lido.getByRole('link', { name: 'info@lido.example' })).toHaveAttribute('href', 'mailto:info@lido.example');

  // Dokument direkt zur Buchung – die Buchung ist vorausgewählt
  await lido.getByRole('button', { name: 'Dokument zu Hotel Lido hinzufügen' }).click();
  await expect(dialog.getByLabel('Gehört zur Buchung (optional)', { exact: true })).toContainText('Hotel Lido');
  await dialog.locator('#doc-title').fill('Bestätigung Lido');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  await expect(lido.getByRole('button', { name: /Bestätigung Lido/ })).toBeVisible();

  // Im gemeinsamen Ablauf: Check-in und Check-out der Unterkunft, die Fähre mit Dauer – je einmal
  await page.getByRole('tab', { name: 'Ablauf' }).click();
  await expect(itinerary(page).getByText('Check-in Hotel Lido')).toHaveCount(1);
  await expect(itinerary(page).getByText('Check-out Hotel Lido')).toHaveCount(1);
  await expect(itinerary(page).locator('.event', { hasText: 'Malcesine → Limone' })).toContainText('30 Min.');
});

test('Handy 390: Ablauf ohne Überbreite, Reihenfolge-Knöpfe 44 px', async ({ page }) => {
  await go(page, '/demo/reisen?trip=1&tab=ablauf', 390, 844);
  const day2 = itinerary(page).locator('.day').nth(1);
  const down = day2.getByRole('button', { name: 'East Side Gallery nach unten' });
  await expect(down).toBeVisible();
  expect((await down.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/demo/reisen?trip=2&tab=buchungen');
  await expect(page.locator('app-trip-bookings .bk', { hasText: 'Malcesine' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
