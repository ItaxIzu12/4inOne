import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Home Phase 05: Einkaufslisten, Einkaufsmodus, Abschluss, Historie, Vorlagen im Demo-Haushalt (gleiches Verhalten wie
// das Backend, docs/home/HOME_SHOPPING_WORKFLOW.md). Persistenz, Offline-Abgleich und Doppelabschluss gegen die echte
// Datenbank: e2e-fullstack/einkauf-phase05.spec.ts.

async function open(page: Page, width = 1280, mode = false) {
  await page.addInitScript((m) => localStorage.setItem('kompass.einkaufsmodus', m ? '1' : '0'), mode);
  await page.setViewportSize({ width, height: 900 });
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt?tab=einkaufen');
  await expect(page.getByRole('heading', { name: 'Wocheneinkauf', level: 2 })).toBeVisible();
}

const axe = async (page: Page, scope: string) =>
  (await new AxeBuilder({ page }).include(scope).withTags(['wcag2a', 'wcag2aa']).analyze()).violations;

test('quick entry with amount, edit with unit and note', async ({ page }) => {
  await open(page);
  await page.locator('#new-item-name').fill('Hafermilch 2 l');
  await page.locator('#new-item-name').press('Enter');
  await expect(page.getByRole('button', { name: 'Hafermilch, 2 l abhaken' })).toBeVisible();

  await page.getByRole('button', { name: 'Hafermilch, 2 l: Aktionen' }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  await page.locator('#edit-item-amount').fill('1,5');
  await page.locator('#edit-item-notes').fill('die ohne Zucker');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('button', { name: 'Hafermilch, 1,5 l abhaken' })).toBeVisible();
  await expect(page.locator('.item__notes', { hasText: 'die ohne Zucker' })).toBeVisible();

  // Ungültige Menge wird im Formular erklärt, nichts wird gespeichert
  await page.getByRole('button', { name: 'Hafermilch, 1,5 l: Aktionen' }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  await page.locator('#edit-item-amount').fill('-2');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('größer als 0', { exact: false })).toBeVisible();
});

test('ticking books nothing; partial checkout keeps the rest, history keeps the snapshot', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Milch, 2 l abhaken' }).click();
  await expect(page.locator('.checkout-bar__hint')).toHaveText('noch nichts gebucht');

  await page.getByRole('button', { name: 'Einkauf abschließen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Einkauf abschließen' })).toBeVisible();
  await dialog.getByRole('button', { name: /Tomaten: gekauft/ }).click();
  await expect(dialog.getByText('1 bleibt auf der Liste')).toBeVisible();
  await dialog.getByLabel('Gekaufte Menge Milch').fill('3 l');
  await dialog.getByRole('button', { name: 'Supermarkt am Platz' }).click();
  await dialog.getByRole('button', { name: 'Ohne Betrag abschließen' }).click();
  await expect(page.getByText('Einkauf abgeschlossen · 2 Artikel in der Historie.')).toBeVisible();

  // Tomaten bleiben offen auf der Liste, Milch und Äpfel sind weg
  await expect(page.getByRole('button', { name: /^Tomaten.* abhaken$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Milch, 2 l abhaken' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Aktionen für Wocheneinkauf' }).click();
  await page.getByRole('menuitem', { name: 'Einkaufshistorie' }).click();
  const history = page.getByRole('dialog');
  await expect(history.locator('.trip').first()).toContainText('Supermarkt am Platz');
  await expect(history.locator('.trip__items').first()).toContainText('geplant: 2 l');
  await history.getByRole('button', { name: 'Alle Listen' }).click();
  await expect(history.locator('.trip', { hasText: 'Drogerie' }).first()).toBeVisible();
});

test('templates: save the list, apply only what is missing, rename and delete', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Aktionen für Wocheneinkauf' }).click();
  await page.getByRole('menuitem', { name: 'Vorlagen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Vorlage Grillabend auf die Liste setzen' }).click();
  await expect(page.getByText('3 Artikel aus „Grillabend“ hinzugefügt.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Grillwürstchen, 12 Stk. abhaken' })).toBeVisible();

  await page.getByRole('button', { name: 'Aktionen für Wocheneinkauf' }).click();
  await page.getByRole('menuitem', { name: 'Vorlagen' }).click();
  await dialog.getByRole('button', { name: 'Vorlage Grillabend auf die Liste setzen' }).click();
  await expect(page.getByText('Alles aus „Grillabend“ steht schon auf der Liste.')).toBeVisible();

  await page.getByRole('button', { name: 'Aktionen für Wocheneinkauf' }).click();
  await page.getByRole('menuitem', { name: 'Vorlagen' }).click();
  await dialog.locator('#template-name').fill('Samstag');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog.locator('.tpl', { hasText: 'Samstag' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Aktionen für Vorlage Samstag' }).click();
  await page.getByRole('menuitem', { name: 'Vorlage löschen' }).click();
  await dialog.getByRole('button', { name: 'Löschen' }).click();
  await expect(dialog.locator('.tpl', { hasText: 'Samstag' })).toHaveCount(0);
});

test('duplicate a list copies only open items', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Aktionen für Wocheneinkauf' }).click();
  await page.getByRole('menuitem', { name: 'Liste duplizieren' }).click();
  await expect(page.getByText('Liste „Wocheneinkauf (Kopie)“ angelegt.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Wocheneinkauf (Kopie)', level: 2 })).toBeVisible();
  await expect(page.locator('.current__count')).toContainText('0 von 9');
});

test('suggestions from own history add with one tap', async ({ page }) => {
  await open(page);
  const due = page.getByRole('button', { name: /^Kaffee, wieder fällig/ });
  await expect(due).toBeVisible();
  await due.click();
  await expect(page.getByRole('button', { name: /^Kaffee.* abhaken$/ })).toBeVisible();
  await expect(due).toHaveCount(0);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`shopping mode at 390px: progress, undo, thumb add, checkout dialog accessible (${scheme})`, async ({ page }) => {
    await page.addInitScript((s) => localStorage.setItem('4io-darstellung', s), scheme);
    await open(page, 390, true);
    await expect(page.locator('.mode-hint__count')).toHaveText(/Noch 9\s*von 11/);
    await page.getByRole('button', { name: 'Bananen, 1 kg abhaken' }).click();
    await expect(page.locator('.mode-hint__count')).toHaveText(/Noch 8\s*von 11/);
    const undo = page.locator('.mode-undo').getByRole('button', { name: 'Rückgängig' });
    await expect(undo).toBeVisible();
    await undo.click();
    await expect(page.locator('.mode-hint__count')).toHaveText(/Noch 9\s*von 11/);

    await page.locator('#mode-item-name').fill('Brot');
    await page.locator('#mode-item-name').press('Enter');
    await expect(page.getByRole('button', { name: 'Brot abhaken' })).toBeVisible();
    await expect(page.locator('#mode-item-name')).toHaveValue('');

    // Große Haken (≥ 44 px), keine Querbewegung, „Nach oben“ verdeckt die Leiste nicht
    const check = await page.getByRole('button', { name: 'Paprika (rot), 3 Stück abhaken' }).boundingBox();
    expect(check!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.locator('app-back-to-top .back-to-top')).toBeHidden();
    expect(await axe(page, 'app-einkauf-tab')).toEqual([]);
    await page.screenshot({ path: `test-results/einkauf-phase05-modus-390-${scheme}.png` });

    await page.locator('.mode-dock').getByRole('button', { name: 'Einkauf abschließen' }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Einkauf abschließen' })).toBeVisible();
    expect(await axe(page, 'app-shopping-checkout')).toEqual([]);
    await page.screenshot({ path: `test-results/einkauf-phase05-abschluss-390-${scheme}.png` });
  });

  test(`history and templates are accessible at 1280px (${scheme})`, async ({ page }) => {
    await page.addInitScript((s) => localStorage.setItem('4io-darstellung', s), scheme);
    await open(page);
    await page.getByRole('button', { name: 'Einkaufshistorie' }).click();
    await expect(page.getByRole('dialog').locator('.trip').first()).toBeVisible();
    expect(await axe(page, 'app-shopping-history')).toEqual([]);
    await page.getByRole('button', { name: 'Einkaufshistorie schließen' }).click();
    await page.locator('.side-card__links').getByRole('button', { name: 'Vorlagen' }).click();
    await expect(page.getByRole('dialog').locator('.tpl').first()).toBeVisible();
    expect(await axe(page, 'app-shopping-templates')).toEqual([]);
    await page.screenshot({ path: `test-results/einkauf-phase05-vorlagen-1280-${scheme}.png` });
  });
}
