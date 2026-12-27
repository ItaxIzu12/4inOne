import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Home Phase 08: Verbindungen aus Lumiknot Home in der Demo – Einkauf → Vorräte und Finanzen, Wird knapp →
// Einkaufsliste, Anschaffung → Finanzen, Wartung → Kalender, Reise → Zuhause vorbereiten (dieselben Regeln wie
// backend connections/home_*.py, docs/home/HOME_CONNECTION_ENGINE.md). Persistenz und Rechte gegen die echte
// Datenbank: e2e-fullstack/home-verbindungen-phase08.spec.ts.

async function open(page: Page, path: string, width = 1280, dark = false) {
  if (dark) await page.addInitScript(() => localStorage.setItem('4io-darstellung', 'dark'));
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: dark ? 'dark' : 'light' });
  await page.setViewportSize({ width, height: 900 });
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto(path);
}

const axe = async (page: Page, scope: string) =>
  (await new AxeBuilder({ page }).include(scope).withTags(['wcag2a', 'wcag2aa']).analyze()).violations;

async function openHistory(page: Page) {
  await open(page, '/demo/haushalt?tab=einkauf');
  await page.getByRole('button', { name: 'Aktionen für Wocheneinkauf' }).click();
  await page.getByRole('menuitem', { name: 'Einkaufshistorie' }).click();
  await expect(page.getByRole('heading', { name: 'Einkaufshistorie' })).toBeVisible();
}

test('a purchase goes into the pantry line by line, never twice, and can be undone', async ({ page }) => {
  await openHistory(page);
  const pantry = page.locator('app-purchase-pantry').first();
  await expect(pantry).toContainText('4 Artikel sind noch nicht im Vorrat. Nichts wird automatisch übernommen.');
  await pantry.getByRole('button', { name: 'In Vorräte übernehmen' }).click();
  await expect(pantry.getByLabel('Menge').first()).toHaveValue('2');
  await pantry.getByRole('button', { name: '4 Artikel übernehmen' }).click();
  await expect(pantry.getByRole('status')).toHaveText('4 übernommen.');
  await expect(pantry).toContainText('Alles aus diesem Einkauf steht im Vorrat.');
  await expect(pantry.getByRole('button', { name: 'In Vorräte übernehmen' })).toHaveCount(0);
  await pantry.getByRole('button', { name: 'Übernahme von Milch zurücknehmen' }).click();
  await expect(pantry).toContainText('1 Artikel ist noch nicht im Vorrat.');
  expect(await axe(page, 'app-modal')).toEqual([]);
});

test('a purchase is booked once into the own finances, with success only after the answer', async ({ page }) => {
  await openHistory(page);
  const finance = page.locator('app-home-finance-link').first();
  await expect(finance).toContainText('Noch nicht in deinen Finanzen. Nur du siehst die Buchung.');
  await finance.getByRole('button', { name: 'Als Ausgabe buchen' }).click();
  await expect(finance.getByLabel('Betrag in Euro')).toHaveValue('38,60');
  await expect(finance).toContainText('keine Konten');
  await finance.getByRole('button', { name: 'Buchen' }).click();
  await expect(finance).toContainText('38,60 €');
  await expect(finance).toContainText('Hier gebucht');
  await expect(finance.getByRole('button', { name: 'Als Ausgabe buchen' })).toHaveCount(0);
  await finance.getByRole('button', { name: 'Buchung zurücknehmen' }).click();
  await expect(finance).toContainText('Noch nicht in deinen Finanzen.');
});

test('low stock goes onto a chosen list once; the automation is off by default', async ({ page }) => {
  await open(page, '/demo/haushalt?tab=vorraete');
  const card = page.locator('app-low-stock-card');
  await expect(card.getByRole('heading', { name: 'Wird knapp' })).toBeVisible();
  await expect(card).toContainText('Automatik aus: Nichts kommt von selbst auf eine Liste.');
  await expect(card).toContainText('Schon auf der Liste: Nudeln');
  await card.getByRole('button', { name: '1 Produkt eintragen' }).click();
  await expect(page.getByText('1 auf „Wocheneinkauf“ gesetzt.')).toBeVisible();
  await expect(card).toContainText('Alles Knappe steht schon auf einer Einkaufsliste.');
  await card.getByRole('button', { name: 'Automatik ändern' }).click();
  await card.getByRole('combobox', { name: 'Von selbst auf' }).click();
  await page.getByRole('option', { name: 'Drogerie' }).click();
  await card.getByRole('button', { name: 'Speichern' }).click();
  await expect(card).toContainText('Automatik an');
  expect(await axe(page, 'app-low-stock-card')).toEqual([]);
});

test('an acquisition is booked, the maintenance goes into the own calendar', async ({ page }) => {
  await open(page, '/demo/haushalt?tab=inventar');
  await page.getByRole('button', { name: /Geschirrspüler/ }).first().click();
  const finance = page.locator('app-home-finance-link');
  await finance.getByRole('button', { name: 'Als Ausgabe buchen' }).click();
  await expect(finance.getByLabel('Betrag in Euro')).toHaveValue('529,00');
  await finance.getByRole('button', { name: 'Buchen' }).click();
  await expect(finance).toContainText('529,00 €');
  await expect(finance).toContainText('Hier gebucht');

  await page.getByRole('tab', { name: /Wartung/ }).click();
  const planner = page.locator('app-maintenance-planner');
  await expect(planner).toContainText('Nicht im Kalender');
  await planner.getByRole('button', { name: /in meinen Kalender eintragen/ }).click();
  await expect(planner).toContainText('steht im Kalender.');
  await expect(planner.getByRole('button', { name: /in meinen Kalender eintragen/ })).toHaveCount(0);
  await planner.getByRole('button', { name: /Kalender-Verknüpfung .* lösen/ }).click();
  await expect(planner.getByRole('button', { name: 'Nur lösen, Termin behalten' })).toBeVisible();
  expect(await axe(page, 'app-modal')).toEqual([]);
});

test('a trip prepares the home from fixed templates, once', async ({ page }) => {
  await open(page, '/demo/reisen/meine-reisen?trip=1');
  const card = page.locator('app-trip-home-prep');
  await expect(card.getByRole('heading', { name: 'Zuhause vorbereiten' })).toBeVisible();
  await card.getByRole('button', { name: 'Aufgaben auswählen' }).click();
  await card.getByRole('checkbox', { name: /Fenster schließen/ }).uncheck();
  await card.getByRole('button', { name: '4 Aufgaben anlegen' }).click();
  await expect(card.getByRole('status')).toHaveText('4 Aufgaben im Haushalt angelegt.');
  await expect(card).toContainText('Müll entsorgen');
  // Nur die noch freie Vorlage wird angeboten – eine zweite „Müll entsorgen“-Aufgabe ist gar nicht wählbar
  await card.getByRole('button', { name: 'Aufgaben auswählen' }).click();
  await expect(card.getByRole('checkbox')).toHaveCount(1);
  await expect(card.getByRole('checkbox', { name: /Fenster schließen/ })).toBeVisible();
  expect(await axe(page, 'app-trip-home-prep')).toEqual([]);
});

test('narrow and dark: the take-over form stays usable at 390 px', async ({ page }) => {
  await open(page, '/demo/haushalt?tab=einkauf', 390, true);
  await page.getByRole('button', { name: 'Aktionen für Wocheneinkauf' }).click();
  await page.getByRole('menuitem', { name: 'Einkaufshistorie' }).click();
  const pantry = page.locator('app-purchase-pantry').first();
  await pantry.getByRole('button', { name: 'In Vorräte übernehmen' }).click();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  expect(await axe(page, 'app-modal')).toEqual([]);
});
