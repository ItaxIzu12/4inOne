import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Home Phase 04: Aufgaben & Routinen im Demo-Haushalt (gleiches Verhalten wie das Backend, siehe
// docs/home/HOME_TASKS_AND_ROUTINES.md). Persistenz nach Neuladen/Anmelden prüft e2e-fullstack/haushalt-routinen.spec.ts.

async function open(page: Page, query = 'tab=aufgaben') {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto(`/demo/haushalt?${query}`);
  await expect(page.getByLabel('Aufgaben durchsuchen')).toBeVisible();
}

function row(page: Page, title: string) {
  return page.locator('app-aufgaben-tab .task').filter({ has: page.locator('.task__title', { hasText: title }) }).first();
}

test('views are Heute, Anstehend, Überfällig, Routinen, Erledigt and old links still work', async ({ page }) => {
  await open(page, 'tab=aufgaben&ansicht=alle');
  await expect(page.getByRole('group', { name: 'Aufgaben anzeigen' }).getByRole('button')).toHaveText([
    /Heute/, /Anstehend/, /Überfällig/, /Routinen/, /Erledigt/,
  ]);
  await expect(page.getByRole('button', { name: 'Anstehend' })).toHaveAttribute('aria-pressed', 'true');
});

test('completing a routine can be undone from the message', async ({ page }) => {
  await open(page);
  const bath = row(page, 'Bad putzen');
  await bath.getByRole('button', { name: 'Bad putzen als erledigt markieren' }).click();
  const undo = page.getByRole('button', { name: 'Rückgängig' });
  await expect(undo).toBeVisible();
  await expect(page.getByText(/„Bad putzen“ erledigt · wieder fällig/)).toBeVisible();
  await undo.click();
  await expect(page.getByText('„Bad putzen“ zurückgenommen.')).toBeVisible();
  await page.getByRole('button', { name: /^Heute/ }).click();
  await expect(row(page, 'Bad putzen')).toBeVisible();
});

test('skip, postpone, archive and restore through the row menu; history lists the steps', async ({ page }) => {
  await open(page);
  const trash = () => row(page, 'Müll rausbringen');
  await trash().getByRole('button', { name: 'Aktionen für Müll rausbringen' }).click();
  await page.getByRole('menuitem', { name: 'Diesmal überspringen' }).click();
  await expect(page.getByText(/„Müll rausbringen“ übersprungen · nächstes Mal/)).toBeVisible();

  await trash().getByRole('button', { name: 'Aktionen für Müll rausbringen' }).click();
  await page.getByRole('menuitem', { name: 'Auf morgen verschieben' }).click();
  await expect(page.getByText('„Müll rausbringen“ verschoben auf morgen.')).toBeVisible();
  await expect(trash()).toContainText('verschoben');

  await trash().getByRole('button', { name: 'Aktionen für Müll rausbringen' }).click();
  await page.getByRole('menuitem', { name: 'Verlauf' }).click();
  await expect(page.getByRole('region', { name: 'Verlauf von Müll rausbringen' })).toContainText('Übersprungen am');

  await trash().getByRole('button', { name: 'Aktionen für Müll rausbringen' }).click();
  await page.getByRole('menuitem', { name: 'Archivieren' }).click();
  await expect(page.getByText('„Müll rausbringen“ archiviert.')).toBeVisible();
  await expect(trash()).toHaveCount(0);
  await page.getByRole('button', { name: /^Erledigt/ }).click();
  const archived = page.locator('app-aufgaben-tab .task.is-archived', { hasText: 'Müll rausbringen' });
  await archived.getByRole('button', { name: 'Aktionen für Müll rausbringen' }).click();
  await page.getByRole('menuitem', { name: 'Wiederherstellen' }).click();
  await page.getByRole('button', { name: /^Anstehend/ }).click();
  await expect(trash()).toBeVisible();
});

test('a routine on chosen weekdays and a completion-based routine can be created', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Aufgabe hinzufügen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Was ist zu tun?').fill('Treppenhaus wischen');
  await dialog.getByRole('combobox', { name: 'Wie oft?' }).first().click();
  await page.getByRole('option', { name: 'An bestimmten Wochentagen' }).click();
  for (const day of ['Montag', 'Donnerstag']) {
    const chip = dialog.getByRole('button', { name: day, exact: true });
    if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click();
  }
  await expect(dialog.getByText(/Nächste Termine:/)).toBeVisible();
  await dialog.getByRole('button', { name: /Speichern|Anlegen/ }).click();
  await expect(page.getByText('Aufgabe angelegt.')).toBeVisible();
  await page.getByRole('button', { name: /^Routinen/ }).click();
  await expect(page.locator('app-routinen-tab')).toContainText('Treppenhaus wischen');

  await page.getByRole('button', { name: /^Anstehend/ }).click();
  await page.getByRole('button', { name: 'Aufgabe hinzufügen' }).click();
  await dialog.getByLabel('Was ist zu tun?').fill('Kaffeemaschine entkalken');
  await dialog.getByRole('combobox', { name: 'Wie oft?' }).first().click();
  await page.getByRole('option', { name: 'Nach dem Erledigen …' }).click();
  await dialog.getByLabel('Wie lange danach?').fill('6');
  await dialog.getByRole('combobox', { name: 'Einheit' }).click();
  await page.getByRole('option', { name: 'Wochen' }).click();
  await expect(dialog.getByText(/6 Wochen nach dem Erledigen/)).toBeVisible();
  await dialog.getByRole('button', { name: /Speichern|Anlegen/ }).click();
  await page.getByLabel('Aufgaben durchsuchen').fill('Kaffeemaschine');
  await expect(row(page, 'Kaffeemaschine entkalken')).toContainText('6 Wochen nach Erledigung');
});

test('room and category filters narrow the list and reset together; sorting by title', async ({ page }) => {
  await open(page);
  await page.getByRole('combobox', { name: 'Kategorie' }).click();
  await page.getByRole('option', { name: 'Reinigung' }).click();
  await expect(page.locator('app-aufgaben-tab .task__title')).toHaveText(['Bad putzen', 'Staubsaugen']);
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await page.getByRole('combobox', { name: 'Sortierung' }).click();
  await page.getByRole('option', { name: 'Nach Titel' }).click();
  await expect(page.locator('app-aufgaben-tab .task__title').first()).toHaveText('Bad putzen');
  await expect(page.locator('app-aufgaben-tab .group-head')).toHaveCount(0); // sortiert = ungruppiert
  const titles = await page.locator('app-aufgaben-tab .task__title').allTextContents();
  expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b, 'de')));
  expect((await new AxeBuilder({ page }).include('app-aufgaben-tab').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`row menu, postpone form and history are accessible at 390px (${scheme})`, async ({ page }) => {
    await page.addInitScript((s) => localStorage.setItem('4io-darstellung', s), scheme);
    await page.setViewportSize({ width: 390, height: 860 });
    await page.route('http://localhost:8000/api/**', (route) => route.abort());
    await page.goto('/demo/haushalt?tab=aufgaben');
    const bath = row(page, 'Bad putzen');
    await bath.getByRole('button', { name: 'Aktionen für Bad putzen' }).click();
    await page.getByRole('menuitem', { name: 'Anderer Tag …' }).click();
    await expect(bath.getByText('Verschieben auf')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page }).include('app-aufgaben-tab').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
    await page.screenshot({ path: `test-results/haushalt-phase04-390-${scheme}.png`, fullPage: true });
  });
}
