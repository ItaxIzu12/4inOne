import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { pickDate } from './helpers';

// Travel TC2 (18.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): „Vorschläge zur Reise“ in Reise › Übersicht.
// Gebuchter Flug mit Preis, noch keine Ausgabe → erklären, die Person entscheidet. Demo-Daten (DUS → VRN Italien, 189 €).

async function go(page: Page, width = 1280) {
  await page.setViewportSize({ width, height: 900 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/reisen?trip=2');
}
const card = (page: Page) => page.locator('app-trip-suggestions-card');
async function axe(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
}

test('gebuchter Flug ohne Ausgabe: erklärt, mit einem Klick erfasst, danach im Budget', async ({ page }) => {
  await go(page);
  await expect(card(page).getByRole('heading', { name: 'Vorschläge zur Reise' })).toBeVisible();
  const item = card(page).locator('li', { hasText: '„DUS → VRN“ als Ausgabe erfassen' });
  await expect(item).toContainText('Der Flug ist gebucht und kostet 189,00 EUR');

  await item.getByRole('button', { name: 'Ich habe bezahlt – erfassen' }).click();
  await expect(card(page).getByRole('status')).toContainText('„DUS → VRN“ ist als Reiseausgabe erfasst.');
  await expect(card(page).locator('li', { hasText: '„DUS → VRN“ als Ausgabe erfassen' })).toHaveCount(0);

  await page.getByRole('tab', { name: 'Budget' }).click();
  const budget = page.locator('app-trip-budget');
  await expect(budget.locator('.exp li', { hasText: 'DUS → VRN' })).toContainText('aus Buchung');
  await expect(budget.getByTestId('budget-open')).not.toContainText('DUS → VRN');
});

test('„Im Budget ansehen“ öffnet nur den Reiter, „Ausblenden“ entfernt den Vorschlag', async ({ page }) => {
  await go(page);
  const item = card(page).locator('li', { hasText: 'DUS → VRN' });
  await item.getByRole('button', { name: 'Im Budget ansehen' }).click();
  await expect(page).toHaveURL(/tab=budget/);
  await expect(page.locator('app-trip-budget').getByTestId('budget-open')).toContainText('DUS → VRN');

  await page.getByRole('tab', { name: 'Übersicht' }).click();
  await card(page).getByRole('button', { name: '„DUS → VRN“ als Ausgabe erfassen ausblenden' }).click();
  await expect(card(page).locator('li', { hasText: 'als Ausgabe erfassen' })).toHaveCount(0);
  await expect(card(page).getByRole('status')).toContainText('ausgeblendet');
});

test('Check-in des Rückflugs als Reiseaufgabe vormerken (TC3)', async ({ page }) => {
  await go(page);
  const item = card(page).locator('li', { hasText: 'Check-in für „VRN → MUC“ vormerken' });
  await expect(item).toContainText('um 17:05 Uhr (Ortszeit Abflug)');
  await item.getByRole('button', { name: 'Als Aufgabe anlegen' }).click();
  await expect(card(page).getByRole('status')).toContainText('„Online-Check-in: VRN → MUC“ steht jetzt in der Vorbereitung');
  await expect(card(page).locator('li', { hasText: 'Check-in für' })).toHaveCount(0);

  await page.getByRole('tab', { name: 'Vorbereitung' }).click();
  await expect(page.getByText('Online-Check-in: VRN → MUC').first()).toBeVisible();
});

function iso(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

test('Zuhause vorbereiten sieben Tage vorher: selbst auswählen oder die empfohlenen anlegen (TC6)', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  // Reise in drei Tagen, drei Tage lang: aus einem Entwurf
  await page.goto('/demo/reisen/meine-reisen');
  await page.locator('app-trip-drafts li', { hasText: 'Japan zur Kirschblüte' }).getByRole('button', { name: 'Zeitraum festlegen' }).click();
  await pickDate(page, page.getByLabel('Erster Tag', { exact: true }), iso(3));
  await pickDate(page, page.getByLabel('Letzter Tag', { exact: true }), iso(5));
  await page.locator('app-modal-form form').evaluate((f: HTMLFormElement) => f.requestSubmit());
  await page.getByRole('button', { name: 'Ohne Vorschläge starten' }).click();

  const item = card(page).locator('li', { hasText: 'Zuhause vor der Abreise vorbereiten' });
  await expect(item).toContainText('„Japan zur Kirschblüte“ beginnt in 3 Tagen');
  await expect(item).toContainText('Empfohlen für 3 Tage: Müll entsorgen');
  await axe(page);
  await item.scrollIntoViewIfNeeded();
  await page.setViewportSize({ width: 390, height: 844 });
  await item.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // „Selbst auswählen“ öffnet die Auswahl der Karte „Zuhause vorbereiten“, gespeichert wird nichts
  await item.getByRole('button', { name: 'Selbst auswählen' }).click();
  const prep = page.locator('app-trip-home-prep');
  await expect(prep.getByRole('heading', { name: 'Zuhause vorbereiten' })).toBeFocused();
  await expect(prep.getByRole('checkbox', { name: /Müll entsorgen/ })).toBeChecked();
  await prep.getByRole('button', { name: 'Abbrechen' }).click();

  await item.getByRole('button', { name: '5 empfohlene anlegen' }).click();
  await expect(card(page).getByRole('status')).toContainText('5 Aufgaben für deinen Haushalt angelegt');
  await expect(card(page).locator('li', { hasText: 'Zuhause vor der Abreise' })).toHaveCount(0);
  await expect(prep).toContainText('Fenster schließen');
  await expect(prep.getByRole('button', { name: 'Aufgaben auswählen' })).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 1280]) {
    test(`Vorschläge barrierearm und ohne Querscrollen (${theme}, ${width}px)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await go(page, width);
      await card(page).scrollIntoViewIfNeeded();
      await expect(card(page).getByRole('heading', { name: 'Vorschläge zur Reise' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await axe(page);
    });
  }
}
