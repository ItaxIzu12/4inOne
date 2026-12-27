import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { choose } from './helpers';

// Planner Phase 05 (docs/planner/05-calendar.md): Zeitraster, Agenda, Filter, Serien (nur dieser / alle), eigene
// Wiederholung, Ziehen, Handy-Ansicht. Läuft gegen die Demo (Daten im Speicher, relativ zu heute).

async function openCalendar(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 1000 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/organisation?tab=calendar');
}

async function weekView(page: Page) {
  await page.getByRole('button', { name: 'Woche', exact: true }).click();
  await expect(page.locator('app-org-time-grid')).toBeVisible();
}

const titles = (page: Page) => page.locator('.tg__ev b').allInnerTexts();
const block = (page: Page, title: string) => page.locator('.tg__ev').filter({ has: page.locator('b', { hasText: new RegExp(`^${title}$`) }) });

test('Woche am Rechner: Zeitachse, Klick in eine Viertelstunde legt dort einen Termin an', async ({ page }) => {
  await openCalendar(page);
  await weekView(page);
  await expect(page.locator('.tg__axis span').nth(9)).toHaveText('09:00');
  await expect(page.locator('.tg__day')).toHaveCount(7);
  // Nicht der heutige Tag: dort liegt der Demo-Zeitblock 14:00–15:30 (sonst trifft der Klick dienstags den Block)
  const column = page.locator('.tg__col:not(.is-today)').nth(1);
  const slots = column.locator('.tg__slots');
  const box = (await slots.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 15 * 48 + 4); // 15:00
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Termin hinzufügen' })).toBeVisible();
  await expect(dialog.locator('app-time-picker').first()).toContainText('15:00');
  await expect(dialog.locator('app-time-picker').nth(1)).toContainText('16:00');
  await dialog.locator('#entry-title').fill('Rückruf Versicherung');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(column.locator('.tg__ev', { hasText: 'Rückruf Versicherung' })).toBeVisible();
});

test('Ziehen verschiebt einen eigenen Einzeltermin um eine Stunde', async ({ page }) => {
  await openCalendar(page);
  await weekView(page);
  const draggable = page.locator('.tg__ev.is-draggable:has(small)').first();
  const before = await draggable.locator('small').innerText();
  const title = await draggable.locator('b').innerText();
  await draggable.scrollIntoViewIfNeeded();
  const box = (await draggable.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 30, { steps: 4 });
  await page.mouse.move(box.x + box.width / 2, box.y + 56, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByText(`„${title}“ verschoben.`)).toBeVisible();
  const after = await block(page, title).first().locator('small').innerText();
  expect(after).not.toBe(before);
  const hour = (s: string) => Number(s.slice(0, 2));
  expect(hour(after) - hour(before)).toBe(1);
});

test('Serie: nur dieses Vorkommen ändern, dann ein Vorkommen absagen', async ({ page }) => {
  await openCalendar(page);
  await weekView(page);
  // „Teammeeting“ wiederholt sich wöchentlich (Demo)
  await page.locator('.tg__ev', { hasText: 'Teammeeting' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('group', { name: /Wiederholender Termin/ })).toBeVisible();
  await dialog.getByLabel('Nur dieser Termin').check();
  await dialog.locator('#entry-title').fill('Teammeeting (Raum 5)');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await titles(page)).toContain('Teammeeting (Raum 5)');
  await page.getByRole('button', { name: 'Nächste Woche' }).click();
  await expect(block(page, 'Teammeeting')).toHaveCount(1);
  expect(await titles(page)).not.toContain('Teammeeting (Raum 5)');

  // dieses Vorkommen absagen: die Woche danach bleibt
  await page.locator('.tg__ev', { hasText: 'Teammeeting' }).first().click();
  await dialog.getByLabel('Nur dieser Termin').check();
  await dialog.getByRole('button', { name: 'Termin löschen' }).click();
  await dialog.locator('.modal-form__confirm .mf-btn--danger').click();
  await expect(page.locator('.tg__ev', { hasText: 'Teammeeting' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Nächste Woche' }).click();
  await expect(page.locator('.tg__ev', { hasText: 'Teammeeting' })).toHaveCount(1);
});

test('Eigene Wiederholung: alle 2 Wochen, dreimal – auch über den Jahreswechsel', async ({ page }) => {
  await openCalendar(page);
  await weekView(page);
  await page.getByRole('button', { name: 'Termin hinzufügen' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#entry-title').fill('Klavierstunde');
  await choose(page, 'Wiederholung', 'Eigene …');
  await dialog.locator('#rec-interval').fill('2');
  await dialog.getByLabel('Nach').check();
  await dialog.getByLabel('Anzahl der Termine').fill('3');
  await expect(dialog.locator('.rec__summary')).toContainText('alle 2 Wochen');
  await expect(dialog.locator('.rec__summary')).toContainText('3×');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toHaveCount(0);
  const seen: number[] = [];
  for (let week = 0; week < 6; week++) {
    seen.push(await page.locator('.tg__ev', { hasText: 'Klavierstunde' }).count());
    const title = await page.locator('#cal-title').innerText();
    await page.getByRole('button', { name: 'Nächste Woche' }).click();
    await expect(page.locator('#cal-title')).not.toHaveText(title);
  }
  expect(seen).toEqual([1, 0, 1, 0, 1, 0]);
});

test('Agenda, Datumssprung und Filter nach Kategorie und Herkunft', async ({ page }) => {
  await openCalendar(page);
  await page.getByRole('button', { name: 'Agenda', exact: true }).click();
  await expect(page.locator('#agenda-h')).toHaveText('Die nächsten 30 Tage');
  const all = await page.locator('.agenda__row').count();
  expect(all).toBeGreaterThan(3);

  await page.getByRole('button', { name: 'Filter' }).click();
  // Planner Phase 09: Einträge aus Bereichen sind nach Finanzen, Haushalt und Reisen getrennt filterbar
  for (const area of ['Aus Finanzen', 'Aus Haushalt', 'Aus Reisen']) await page.locator('.filters__chip', { hasText: area }).click();
  await page.locator('.filters__chip', { hasText: 'Abos' }).click();
  await expect(page.getByRole('button', { name: /Filter.*4 aktiv/ })).toBeVisible();
  const filtered = await page.locator('.agenda__row').count();
  expect(filtered).toBeLessThan(all);
  await page.getByRole('button', { name: 'Alle wieder zeigen' }).click();
  await expect(page.locator('.agenda__row')).toHaveCount(all);

  await page.getByRole('button', { name: 'Nächste 30 Tage' }).click();
  await expect(page.getByRole('button', { name: 'Ab heute' })).toBeVisible();
  await page.getByRole('button', { name: 'Ab heute' }).click();
  await expect(page.locator('#agenda-h')).toHaveText('Die nächsten 30 Tage');
});

test('Handy: Tagesagenda mit Wochenstreifen, Formular als Blatt von unten', async ({ page }) => {
  await openCalendar(page, 390);
  await expect(page.getByRole('button', { name: 'Tag', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('app-org-time-grid')).toHaveCount(0);
  const strip = page.locator('.strip__day');
  await expect(strip).toHaveCount(7);
  const box = (await strip.first().boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  await strip.nth(5).click();
  await expect(strip.nth(5)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0); // in der Tagesansicht wählt der Streifen nur den Tag
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const width of [390, 1440]) {
  test(`Kalender-Ansichten und Formular sind barrierefrei bei ${width}px`, async ({ page }) => {
    await openCalendar(page, width);
    for (const view of ['Tag', 'Woche', 'Monat', 'Agenda']) {
      await page.getByRole('button', { name: view, exact: true }).click();
      await page.getByRole('button', { name: 'Filter' }).click();
      const result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(result.violations, view).toEqual([]);
      await page.getByRole('button', { name: 'Filter' }).click();
    }
    await page.getByRole('button', { name: 'Termin hinzufügen' }).first().click();
    await choose(page, 'Wiederholung', 'Eigene …');
    const form = await new AxeBuilder({ page }).include('[role=dialog]').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(form.violations).toEqual([]);
  });
}
