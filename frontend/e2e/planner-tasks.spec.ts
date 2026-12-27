import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Planner Phase 06 (docs/planner/06-tasks.md): Ansichten, Schnellerfassung, Status mit Rückgängig, Mehrfachauswahl,
// Archiv, eigene Listen, Unteraufgaben und Zeitblöcke. Läuft gegen die Demo (Daten im Speicher) mit fester Uhrzeit.

async function openTasks(page: Page, width = 1440) {
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
  await page.setViewportSize({ width, height: 1000 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/organisation?tab=tasks');
  await expect(page.locator('app-planner-task-row').first()).toBeVisible();
}
const nav = (page: Page) => page.getByRole('navigation', { name: 'Aufgaben-Ansichten' });
const view = (page: Page, name: RegExp) => nav(page).getByRole('button', { name });
const rows = (page: Page) => page.locator('app-org-tasks app-planner-task-row .ptr__title');
const toast = (page: Page) => page.locator('app-save-feedback');

test('Ansichten zählen richtig; Schnellerfassung erkennt Datum, Priorität, Schlagwort und Dauer', async ({ page }) => {
  await openTasks(page);
  await expect(view(page, /^Heute/)).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.group-h')).toHaveText([/Überfällig\s*1/, /Heute\s*2/]);

  const capture = page.getByLabel('Neue Aufgabe in „Heute“');
  await capture.fill('Zahnarzt anrufen morgen !hoch #telefonieren ~15m');
  await expect(page.locator('.capture__chip')).toHaveText(['morgen', 'Hoch', '#telefonieren', '~15 Min.']);
  await capture.press('Enter');
  await expect(toast(page)).toContainText('„Zahnarzt anrufen“ angelegt.');
  // „morgen“ gewinnt gegen den Standard der Ansicht: die Aufgabe steht unter Anstehend
  await expect(rows(page)).not.toContainText(['Zahnarzt anrufen']);
  await view(page, /Anstehend/).click();
  const row = page.locator('app-planner-task-row', { hasText: 'Zahnarzt anrufen' });
  await expect(row).toContainText('#telefonieren');
  await expect(row).toContainText('~15 Min.');
  await expect(page.locator('.group-h').first()).toHaveText(/Morgen/);
});

test('Erledigen mit Rückgängig; wiederkehrende Aufgabe rückt weiter und bleibt offen', async ({ page }) => {
  await openTasks(page);
  await page.getByRole('button', { name: 'Präsentation vorbereiten erledigen' }).click();
  await expect(toast(page)).toContainText('„Präsentation vorbereiten“ erledigt.');
  await expect(rows(page)).not.toContainText(['Präsentation vorbereiten']);
  await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
  await expect(rows(page)).toContainText(['Präsentation vorbereiten']);

  await page.getByRole('button', { name: 'Wochenplanung erledigen' }).click();
  await expect(toast(page)).toContainText('nächstes Mal wieder dran');
  await view(page, /Anstehend/).click();
  await expect(page.locator('app-planner-task-row', { hasText: 'Wochenplanung' })).toBeVisible();
  // Wiederkehrend: kein Eintrag unter „Erledigt“ (die Erledigung steht im Verlauf); eine einmalige schon
  await view(page, /Überfällig/).click();
  await page.getByRole('button', { name: 'Steuerunterlagen sortieren erledigen' }).click();
  await expect(toast(page)).toContainText('„Steuerunterlagen sortieren“ erledigt.');
  await view(page, /Erledigt/).click();
  await expect(page.locator('.group-h').first()).toHaveText(/Heute erledigt\s*1/);
  await expect(rows(page)).toContainText(['Steuerunterlagen sortieren']);
  await expect(rows(page)).not.toContainText(['Wochenplanung']);
});

test('Menü je Zeile: In Bearbeitung, auf morgen, umbenennen in der Zeile', async ({ page }) => {
  await openTasks(page);
  const menu = (title: string) => page.getByRole('button', { name: `Aktionen für ${title}` });
  await menu('Wochenplanung').click();
  await page.getByRole('menuitem', { name: 'In Bearbeitung' }).click();
  await expect(page.locator('app-planner-task-row', { hasText: 'Wochenplanung' })).toContainText('In Bearbeitung');

  await menu('Wochenplanung').click();
  await page.getByRole('menuitem', { name: 'Umbenennen' }).click();
  const input = page.getByLabel('Neuer Titel');
  await input.fill('Wochenplanung Sonntag');
  await input.press('Enter');
  await expect(rows(page)).toContainText(['Wochenplanung Sonntag']);

  await menu('Wochenplanung Sonntag').click();
  await page.getByRole('menuitem', { name: 'Auf morgen' }).click();
  await expect(rows(page)).not.toContainText(['Wochenplanung Sonntag']);
  await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
  await expect(rows(page)).toContainText(['Wochenplanung Sonntag']);
});

test('Mehrfachauswahl: Fälligkeit für zwei setzen, rückgängig, dann archivieren und aus dem Archiv holen', async ({ page }) => {
  await openTasks(page);
  await page.getByRole('button', { name: 'Auswählen', exact: true }).click();
  await page.getByLabel('Steuerunterlagen sortieren auswählen').check();
  await page.getByLabel('Wochenplanung auswählen').check();
  await expect(page.locator('.bulk__count')).toHaveText('2 ausgewählt');
  await page.getByRole('button', { name: /Fällig.*Fälligkeit setzen/ }).click();
  await page.getByRole('menuitem', { name: 'Morgen' }).click();
  await expect(rows(page)).toHaveText(['Präsentation vorbereiten']);
  await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
  // Rückgängig stellt jede Aufgabe auf ihren eigenen Stand zurück (überfällig bleibt überfällig)
  await expect(page.locator('.group-h')).toHaveText([/Überfällig\s*1/, /Heute\s*2/]);

  await page.getByRole('button', { name: 'Auswählen', exact: true }).click();
  await page.getByLabel('Steuerunterlagen sortieren auswählen').check();
  await page.locator('.bulk').getByRole('button', { name: 'Archivieren' }).click();
  await expect(toast(page)).toContainText('archiviert');
  await view(page, /Archiv/).click();
  await expect(rows(page)).toContainText(['Steuerunterlagen sortieren']);
  await page.getByRole('button', { name: 'Aktionen für Steuerunterlagen sortieren' }).click();
  await page.getByRole('menuitem', { name: 'Wiederherstellen' }).click();
  await expect(rows(page)).not.toContainText(['Steuerunterlagen sortieren']);
  await view(page, /Überfällig/).click();
  await expect(rows(page)).toHaveText(['Steuerunterlagen sortieren']);
});

test('Eigene Liste anlegen, per Menü hineinschieben, Liste löschen lässt die Aufgaben in der Inbox', async ({ page }) => {
  await openTasks(page);
  await nav(page).getByRole('button', { name: 'Neue Liste' }).click();
  await page.getByLabel('Name der neuen Liste').fill('Garten');
  await page.getByLabel('Name der neuen Liste').press('Enter');
  await expect(page.getByRole('heading', { name: 'Garten', level: 2 })).toBeVisible();
  await page.getByLabel('Neue Aufgabe in „Garten“').fill('Rosen schneiden');
  await page.getByLabel('Neue Aufgabe in „Garten“').press('Enter');
  await expect(rows(page)).toHaveText(['Rosen schneiden']);

  await page.getByRole('button', { name: 'Liste Garten bearbeiten' }).click();
  await page.getByRole('menuitem', { name: 'Liste löschen' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Liste löschen' }).click();
  await expect(toast(page)).toContainText('stehen jetzt in der Inbox');
  await expect(view(page, /Inbox/)).toHaveAttribute('aria-current', 'page');
  await expect(rows(page)).toContainText(['Rosen schneiden']);
});

test('Details: Unteraufgabe, zwei Zeitblöcke ohne Kopie der Aufgabe; Block löschen lässt die Aufgabe stehen', async ({ page }) => {
  await openTasks(page);
  await page.locator('app-planner-task-row', { hasText: 'Präsentation vorbereiten' }).locator('.ptr__main').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Aufgabe bearbeiten' })).toBeVisible();

  await dialog.getByLabel('Neue Unteraufgabe').fill('Folien entwerfen');
  await dialog.getByLabel('Neue Unteraufgabe').press('Enter');
  await expect(dialog.locator('.td__check')).toHaveText(['Folien entwerfen']);

  const blocks = dialog.locator('section[aria-labelledby="td-blocks"] .td__row');
  await expect(blocks).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Einplanen' }).click();
  await expect(blocks).toHaveCount(2);
  await blocks.first().getByRole('button', { name: /entfernen/ }).click();
  await expect(blocks).toHaveCount(1);
  await expect(toast(page)).toContainText('die Aufgabe bleibt');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(rows(page)).toContainText(['Präsentation vorbereiten']);

  // Im Kalender: eigener Eintrag „eingeplante Aufgabe“, Klick öffnet die Aufgabe
  await page.getByRole('tab', { name: 'Kalender', exact: true }).click();
  await page.getByRole('button', { name: 'Woche', exact: true }).click();
  const entry = page.locator('.tg__ev.is-block', { hasText: 'Präsentation vorbereiten' });
  await expect(entry).toHaveCount(1);
  await entry.click();
  await expect(dialog.getByRole('heading', { name: 'Aufgabe bearbeiten' })).toBeVisible();
  await expect(dialog.getByLabel('Titel', { exact: true })).toHaveValue('Präsentation vorbereiten');
});

for (const width of [390, 1440]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`Aufgaben passen und sind barrierefrei bei ${width}px (${scheme}), auch mit Auswahl`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.addInitScript((s) => localStorage.setItem('4io-darstellung', s), scheme);
      await openTasks(page, width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.getByRole('button', { name: 'Auswählen', exact: true }).click();
      await page.getByLabel('Wochenplanung auswählen').check();
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
      const result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(result.violations).toEqual([]);
      // Touch-Ziele: Haken und Auswahl mindestens 44 px hoch
      const box = await page.locator('.ptr__select').first().boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    });
  }
}
