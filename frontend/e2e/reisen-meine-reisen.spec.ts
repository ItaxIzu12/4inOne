import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Reisen › Meine Reisen (04.12.2026, docs/travel/TRAVEL_MY_TRIPS.md): Suche, Statusfilter, Sortierung, Karten/Liste,
// Aktionen (Bearbeiten, Duplizieren, Archivieren, Löschen), weitere Orte – mit Demo-Daten, an Rechner und Handy.

async function go(page: Page, width = 1440, height = 900) {
  await page.setViewportSize({ width, height });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/reisen/meine-reisen');
  await expect(page.locator('main h1')).toHaveText('Meine Reisen');
  await expect(page.locator('app-trip-list .toolbar')).toBeVisible();
}
const list = (page: Page) => page.locator('app-trip-list');
const results = (page: Page) => list(page).locator(':is(.later--results, .rows) > li');

test('Suche, Status, Sortierung und Ansicht', async ({ page }) => {
  await go(page);
  const filter = list(page).getByRole('radiogroup', { name: 'Status' });
  // Standard: redaktionelle Gliederung mit Bordkarte
  await expect(list(page).locator('app-trip-pass')).toHaveCount(1);

  // Suche findet auch über das Ziel, Groß/Klein egal
  await list(page).getByRole('searchbox', { name: 'Reisen durchsuchen' }).fill('davos');
  await expect(list(page).getByRole('heading', { name: '1 Reise' })).toBeVisible();
  await expect(results(page)).toHaveCount(1);
  await expect(results(page).first()).toContainText('Skifahren Schweiz');

  // Nichts gefunden → klarer Leerzustand mit Zurücksetzen
  await list(page).getByRole('searchbox', { name: 'Reisen durchsuchen' }).fill('Atlantis');
  await expect(list(page)).toContainText('Keine Reise passt zu deiner Auswahl.');
  await list(page).getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(list(page).locator('app-trip-pass')).toHaveCount(1);

  // Statusfilter
  await filter.getByRole('radio', { name: /^Abgeschlossen/ }).click();
  await expect(results(page)).toHaveCount(1);
  await expect(results(page).first()).toContainText('Lissabon');
  await expect(results(page).first()).toContainText('Abgeschlossen');
  // Entwürfe: nur die Entwurfsliste
  await filter.getByRole('radio', { name: /^Entwürfe/ }).click();
  await expect(results(page)).toHaveCount(0);
  await expect(page.locator('app-trip-drafts')).toContainText('Japan zur Kirschblüte');
  await filter.getByRole('radio', { name: 'Alle' }).click();

  // Liste statt Karten – bleibt nach dem Neuladen
  await list(page).getByRole('radio', { name: 'Liste' }).click();
  await expect(list(page).locator('.rows .row')).toHaveCount(4);
  await page.reload();
  await expect(list(page).getByRole('radio', { name: 'Liste' })).toHaveAttribute('aria-checked', 'true');
  await expect(list(page).locator('.rows .row')).toHaveCount(4);

  // Sortierung nach Name
  await list(page).locator('app-select.toolbar__sort').click();
  await page.getByRole('option', { name: 'Nach Name (A–Z)' }).click();
  await expect(list(page).locator('.rows .row__main b')).toHaveText(['Berlin Wochenende', 'Italien Sommerurlaub', 'Lissabon', 'Skifahren Schweiz']);

  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    expect((await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()).violations, scheme).toEqual([]);
  }
});

test('Archivieren, Zurückholen und Löschen mit Rückfrage', async ({ page }) => {
  await go(page);
  const filter = list(page).getByRole('radiogroup', { name: 'Status' });
  await filter.getByRole('radio', { name: /^Abgeschlossen/ }).click();

  // Eine geplante Reise kann nicht ins Archiv – das Menü bietet es nur für Erledigtes an
  await list(page).getByRole('button', { name: 'Aktionen für Lissabon' }).click();
  await page.getByRole('menuitem', { name: 'Archivieren' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'liegt jetzt im Archiv' })).toBeVisible();
  await expect(list(page)).toContainText('Keine Reise passt');
  await filter.getByRole('radio', { name: /^Archiv/ }).click();
  await expect(results(page)).toHaveCount(1);
  await expect(results(page).first()).toContainText('Archiviert');
  await list(page).getByRole('button', { name: 'Aktionen für Lissabon' }).click();
  await page.getByRole('menuitem', { name: 'Aus dem Archiv holen' }).click();
  await expect(filter.getByRole('radio', { name: /^Archiv/ })).toHaveCount(1); // gewählter Filter bleibt sichtbar
  await filter.getByRole('radio', { name: 'Alle' }).click();
  await expect(filter.getByRole('radio', { name: /^Archiv/ })).toHaveCount(0);

  // Geplante Reise: kein „Archivieren“
  await list(page).getByRole('button', { name: 'Aktionen für Skifahren Schweiz' }).click();
  await expect(page.getByRole('menuitem', { name: 'Archivieren' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Löschen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Reise löschen?');
  await expect(dialog).toContainText('lässt sich nicht rückgängig machen');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toBeHidden();
  await expect(list(page)).toContainText('Skifahren Schweiz');

  await list(page).getByRole('button', { name: 'Aktionen für Skifahren Schweiz' }).click();
  await page.getByRole('menuitem', { name: 'Löschen' }).click();
  await dialog.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'wurde gelöscht' })).toBeVisible();
  await expect(list(page)).not.toContainText('Skifahren Schweiz');
});

test('Duplizieren: neues Datum Pflicht, Kopie öffnet sich mit gleicher Dauer', async ({ page }) => {
  await go(page);
  await list(page).getByRole('button', { name: 'Aktionen für Italien Sommerurlaub' }).click();
  await page.getByRole('menuitem', { name: 'Duplizieren' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Reise duplizieren');
  await expect(dialog).toContainText('Nicht übernommen werden Buchungen, Ausgaben');
  await expect(dialog.locator('#duplicate-title')).toHaveValue('Italien Sommerurlaub (Kopie)');
  await dialog.getByRole('button', { name: 'Kopie anlegen' }).click();
  await expect(dialog).toContainText('Bitte wähle den ersten Tag der neuen Reise.');

  await dialog.locator('#duplicate-title').fill('Italien 2028');
  await dialog.locator('app-date-picker button').first().click();
  // Nächsten Monat, Tag 10
  const day = new Date();
  day.setMonth(day.getMonth() + 1, 10);
  const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-10`;
  await page.getByRole('button', { name: 'Nächster Monat' }).click();
  await page.locator(`.dp__cell[data-iso="${iso}"]`).click();
  await dialog.getByRole('button', { name: 'Kopie anlegen' }).click();
  await expect(page.locator('main h1')).toHaveText('Italien 2028');
  await expect(page).toHaveURL(/trip=\d+/);
  // Die Packliste ist übernommen und wieder ungepackt (Karte in Meine Reisen; Pfad statt Neuladen – Demo im Speicher)
  await page.getByRole('navigation', { name: 'Pfad' }).getByRole('link', { name: 'Meine Reisen' }).click();
  await list(page).getByRole('searchbox', { name: 'Reisen durchsuchen' }).fill('Italien');
  await expect(results(page)).toHaveCount(2);
  await expect(results(page).filter({ hasText: 'Italien 2028' })).toContainText(/Packliste 0 von [1-9]/);
  await expect(results(page).filter({ hasText: 'Italien Sommerurlaub' })).toContainText(/Packliste [1-9]\d* von/);
});

test('Bearbeiten: weitere Orte hinzufügen und entfernen', async ({ page }) => {
  await go(page);
  await list(page).getByRole('button', { name: 'Aktionen für Italien Sommerurlaub' }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  const dialog = page.getByRole('dialog');
  const place = dialog.locator('#trip-place-input');
  await place.fill('Verona');
  await place.press('Enter');
  await place.fill('verona'); // doppelt wird nicht übernommen
  await dialog.getByRole('button', { name: 'Ort hinzufügen' }).click();
  await place.fill('Bergamo');
  await place.press('Enter');
  await expect(dialog.getByRole('list', { name: 'Weitere Orte' }).getByRole('listitem')).toHaveText(['Verona', 'Bergamo']);
  await dialog.getByRole('button', { name: 'Bergamo entfernen' }).click();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  // Bearbeiten aus der Liste bleibt in der Liste; die Demo hält Änderungen nur im Speicher (kein Neuladen)
  await list(page).getByRole('searchbox', { name: 'Reisen durchsuchen' }).fill('verona');
  await expect(results(page)).toHaveCount(1);
  await expect(results(page).first()).toContainText('Gardasee · Verona');
});

test('Handy 390: Werkzeugleiste ohne Überbreite, Menü erreichbar', async ({ page }) => {
  await go(page, 390, 844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await list(page).getByRole('radio', { name: 'Liste' }).click();
  const menu = list(page).getByRole('button', { name: 'Aktionen für Berlin Wochenende' });
  expect((await menu.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await menu.click();
  await expect(page.getByRole('menuitem', { name: 'Duplizieren' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
