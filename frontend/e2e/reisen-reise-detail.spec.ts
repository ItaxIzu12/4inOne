import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Reisen › Reise-Detail › Übersicht (05.12.2026, docs/travel/TRAVEL_TRIP_DETAIL.md): „Noch zu klären“ kurz vor der
// Abreise, „Meine Notiz“ (privat, direkt bearbeitbar), Reisenotiz gekennzeichnet, Rückblick mit „Ins Archiv“ – Demo-Daten.

async function go(page: Page, trip: number, width = 1440, height = 900) {
  await page.setViewportSize({ width, height });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(`/demo/reisen?trip=${trip}`);
  await expect(page.locator('app-trip-overview')).toBeVisible();
}
const overview = (page: Page) => page.locator('app-trip-overview');

test('Noch zu klären führt in den Reiter, Meine Notiz bearbeiten und leeren', async ({ page }) => {
  await go(page, 1);
  const open = overview(page).locator('section.open-points');
  await expect(open.getByRole('heading', { name: 'Noch zu klären' })).toBeVisible();
  await expect(open).toContainText('Hotel Central kostenlos stornieren');

  // Meine Notiz: privat gekennzeichnet, Beispiel aus der Demo
  const note = overview(page).locator('app-trip-private-note');
  await expect(note.getByRole('heading', { name: 'Meine Notiz' })).toBeVisible();
  await expect(note).toContainText('Nur für dich sichtbar');
  await expect(note).toContainText('Max hat am Samstag Geburtstag');

  // Bearbeiten → Feld hat den Fokus; Abbrechen verwirft
  await note.getByRole('button', { name: 'Bearbeiten' }).click();
  const field = note.getByRole('textbox', { name: 'Meine Notiz' });
  await expect(field).toBeFocused();
  await field.fill('Etwas anderes');
  await note.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(note).toContainText('Max hat am Samstag Geburtstag');

  // Speichern
  await note.getByRole('button', { name: 'Bearbeiten' }).click();
  await field.fill('Fotos fürs Album mitnehmen');
  await note.getByRole('button', { name: 'Speichern' }).click();
  await expect(note.getByRole('status')).toHaveText('Gespeichert');
  await expect(note).toContainText('Fotos fürs Album mitnehmen');

  // Leer speichern entfernt die Notiz
  await note.getByRole('button', { name: 'Bearbeiten' }).click();
  await field.fill('   ');
  await note.getByRole('button', { name: 'Speichern' }).click();
  await expect(note.getByRole('status')).toHaveText('Notiz entfernt');
  await expect(note.getByRole('button', { name: 'Notiz schreiben' })).toBeVisible();

  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    expect((await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()).violations, scheme).toEqual([]);
  }

  // Ein Punkt in „Noch zu klären“ öffnet seinen Reiter
  await open.getByRole('button', { name: /Hotel Central kostenlos stornieren/ }).click();
  await expect(page.getByRole('tab', { selected: true })).not.toHaveText(/Übersicht/);
});

test('Reise ohne nahe Abreise: kein „Noch zu klären“, Reisenotiz und weitere Orte in den Details', async ({ page }) => {
  await go(page, 2);
  await expect(overview(page).getByRole('heading', { name: 'Noch zu klären' })).toHaveCount(0);
  // Weitere Orte über den Editor ergänzen; sie stehen dann in den Reisedetails
  await page.getByRole('button', { name: 'Bearbeiten' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#trip-place-input').fill('Verona');
  await dialog.locator('#trip-place-input').press('Enter');
  await dialog.getByRole('button', { name: /Weitere Angaben/ }).click();
  await dialog.locator('#trip-notes').fill('Fähre ab Malcesine vorher prüfen.');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  const details = overview(page).locator('section.details');
  await expect(details).toContainText('Weitere Orte');
  await expect(details).toContainText('Verona');
  await expect(details).toContainText('Reisenotiz · für alle Mitreisenden');
  await expect(details).toContainText('Fähre ab Malcesine vorher prüfen.');
});

test('Rückblick: ins Archiv und zurück, am Handy ohne Überbreite', async ({ page }) => {
  await go(page, 4, 390, 844);
  const review = overview(page).locator('section.review');
  await expect(review.getByRole('heading', { name: 'Rückblick' })).toBeVisible();
  await review.getByRole('button', { name: 'Ins Archiv' }).click();
  await expect(review).toContainText('Im Archiv seit');
  await review.getByRole('button', { name: 'Aus dem Archiv holen' }).click();
  await expect(review.getByRole('button', { name: 'Ins Archiv' })).toBeVisible();
  // Nur eine Person, also nichts auszugleichen
  await expect(review.getByRole('button', { name: /Ausgleich prüfen/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const archive = review.getByRole('button', { name: 'Ins Archiv' });
  expect((await archive.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
