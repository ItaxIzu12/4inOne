import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Planner-Bausteine (docs/planner/03-design-system.md) im Katalog `/designsystem/planner` (nur Entwicklung/E2E):
 * WCAG 2.2 AA hell und dunkel, am Handy (390 px, auch 320 px ohne Querscrollen) und am Rechner, inkl. Rückfrage und
 * Bottom Sheet; Bedienung von Schnell anlegen, Filter, Aufgabenzeile, Datumsleiste und Rückfrage per Tastatur.
 */
const URL = '/designsystem/planner';

async function theme(page: Page, mode: 'light' | 'dark') {
  await page.addInitScript((m) => localStorage.setItem('4io-darstellung', m), mode);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: mode });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')} – ${n.failureSummary?.split('\n')[1]?.trim()}`) }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

for (const mode of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`Planner-Bausteine ${mode} ${width}px ohne WCAG-Verstöße, auch Rückfrage und Bottom Sheet`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await theme(page, mode);
      await page.goto(URL);
      await expect(page.getByRole('heading', { level: 1, name: 'Planner · Bausteine' })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
      await axe(page);
      await page.getByRole('button', { name: 'Aufgabe löschen' }).click();
      await expect(page.getByRole('dialog', { name: 'Aufgabe löschen?' })).toBeVisible();
      await axe(page);
      await page.getByRole('button', { name: 'Abbrechen' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.getByRole('button', { name: 'Tag ansehen' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await axe(page);
    });
  }
}

test('kein Querscrollen bei 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await theme(page, 'light');
  await page.goto(URL);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('Touch-Ziele mindestens 44 px am Handy', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await theme(page, 'light');
  await page.goto(URL);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('app-planner-task-row button, app-planner-date-selector button, app-planner-quick-create button, app-planner-agenda-item button')]
      .map((b) => ({ name: b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '', box: b.getBoundingClientRect() }))
      .filter((b) => b.box.width > 0 && (b.box.height < 44 || b.box.width < 40))
      .map((b) => `${b.name}: ${Math.round(b.box.width)}×${Math.round(b.box.height)}`),
  );
  expect(small).toEqual([]);
});

test('Schnell anlegen, Filter, Aufgabenzeile, Datumsleiste und Rückfrage mit Tastatur', async ({ page }) => {
  await theme(page, 'light');
  await page.goto(URL);

  // Schnell anlegen: Enter legt an, Feld wird leer, Fokus bleibt
  const field = page.getByRole('textbox', { name: 'Aufgabe – Titel' });
  await expect(page.getByRole('button', { name: 'Anlegen', exact: true })).toBeDisabled();
  await field.fill('Wohnung ausmessen');
  await field.press('Enter');
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();
  await expect(page.locator('.ptr__main', { hasText: 'Wohnung ausmessen' })).toBeVisible();
  await field.fill('fehler');
  await field.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'nicht geklappt' })).toBeVisible();
  await expect(field).toHaveValue('fehler');
  await field.press('Escape');
  await expect(field).toHaveValue('');

  // Art wechseln mit Pfeiltasten
  await page.getByRole('radio', { name: 'Aufgabe' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Termin' })).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Termin – Titel' })).toBeVisible();

  // Filter: Chip, Ansicht, Zurücksetzen
  await page.getByRole('button', { name: 'Priorität hoch' }).click();
  await expect(page.getByRole('button', { name: 'Priorität hoch' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('app-planner-task-row', { hasText: 'Steuerunterlagen sortieren' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Zurücksetzen' }).click();
  await expect(page.locator('app-planner-task-row', { hasText: 'Steuerunterlagen sortieren' })).toBeVisible();

  // Aufgabe abhaken (eigener Knopf) und öffnen (Zeile)
  await page.getByRole('button', { name: 'Steuerunterlagen sortieren erledigen' }).press('Enter');
  await expect(page.locator('app-planner-task-row', { hasText: 'Steuerunterlagen sortieren' })).toHaveCount(0);
  await page.getByRole('radiogroup', { name: 'Ansicht' }).getByRole('radio', { name: 'Erledigt' }).click();
  await expect(page.getByRole('button', { name: 'Steuerunterlagen sortieren wieder öffnen' })).toBeVisible();
  await page.locator('.ptr__main', { hasText: 'Handwerker anrufen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Geöffnet: Aufgabe Handwerker anrufen' })).toBeVisible();

  // Datumsleiste: Pfeil rechts wählt den nächsten Tag, Bild ab blättert eine Woche
  const strip = page.getByRole('group', { name: 'Tag wählen' });
  const selected = strip.locator('[aria-pressed="true"]');
  const before = await selected.getAttribute('id');
  await selected.focus();
  await page.keyboard.press('ArrowRight');
  await expect(strip.locator('[aria-pressed="true"]')).not.toHaveAttribute('id', before!);
  await expect(strip.locator('[aria-pressed="true"]')).toBeFocused();
  const month = await page.locator('.pds__month').textContent();
  // nach jedem Sprung warten, bis der neue Tag den Fokus hat – sonst landet ein schneller Tastendruck auf der Seite
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('PageDown');
    await expect(strip.locator('[aria-pressed="true"]')).toBeFocused();
  }
  await expect(page.locator('.pds__month')).not.toHaveText(month!);
  await page.getByRole('button', { name: 'Heute' }).click();
  await expect(strip.locator('[aria-current="date"]')).toHaveAttribute('aria-pressed', 'true');

  // Rückfrage: Escape schließt, Fokus kehrt zurück
  const trigger = page.getByRole('button', { name: 'Aufgabe löschen' });
  await trigger.click();
  await expect(page.getByRole('dialog', { name: 'Aufgabe löschen?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Geöffnet: Gelöscht' })).toBeVisible();
});
