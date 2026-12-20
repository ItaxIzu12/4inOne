import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Planner Phase 09 – Cross-Domain (docs/planner/09-cross-domain.md): verknüpfte Einträge aus Finanzen, Haushalt und
// Reisen zeigen ihre Herkunft (Bereich mit Symbol und Text), öffnen die Quelle, lassen sich nur im eigenen Kalender
// ausblenden (Quelle bleibt) und wieder zeigen, und sind je Bereich filterbar. Demo, Server abgeschaltet.

async function openAgenda(page: Page, width = 1440) {
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
  await page.setViewportSize({ width, height: 1000 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/organisation?tab=calendar');
  await page.getByRole('button', { name: 'Agenda', exact: true }).click();
  await expect(page.locator('#agenda-h')).toHaveText('Die nächsten 30 Tage');
}
const linkedRows = (page: Page) => page.locator('.agenda__row', { hasText: /Aus Haushalt|Aus Finanzen|Reise/ });

test('Herkunft ansehen, in die Quelle wechseln', async ({ page }) => {
  await openAgenda(page);
  const row = page.locator('.agenda__row', { hasText: 'Wartung: Heizung' }).first();
  await expect(row).toContainText('Herkunft ansehen');
  await expect(row.locator('.agenda__flag.is-area-haushalt')).toBeVisible(); // Symbol in Bereichsfarbe, dazu der Text
  await row.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Wartung: Heizung' })).toBeVisible();
  await expect(dialog).toContainText('Aus Haushalt › Gerät');
  await expect(dialog).toContainText('in Haushalt bleibt alles, wie es ist');
  const axe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
  expect(axe.violations).toEqual([]);
  await dialog.getByRole('button', { name: 'In Haushalt öffnen' }).click();
  await expect(page).toHaveURL(/\/demo\/haushalt\?.*entry=demo-folder-2/);
});

test('Ausblenden betrifft nur den Kalender und lässt sich zurücknehmen', async ({ page }) => {
  await openAgenda(page);
  const all = await linkedRows(page).count();
  expect(all).toBeGreaterThan(0);
  const row = page.locator('.agenda__row', { hasText: 'Wartung: Heizung' }).first();
  await row.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Im Kalender ausblenden' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.agenda__row', { hasText: 'Wartung: Heizung' })).toHaveCount(0);
  await expect(page.getByText('Im Kalender ausgeblendet. Wieder zeigen: Filter › Ausgeblendet.')).toBeVisible();

  await page.locator('.filter-btn').click();
  const hidden = page.getByRole('group', { name: /Ausgeblendet \(1\)/ });
  await expect(hidden).toContainText('Wartung: Heizung');
  await expect(hidden).toContainText('aus Haushalt');
  await hidden.getByRole('button', { name: 'Wartung: Heizung wieder zeigen' }).click();
  await expect(page.locator('.agenda__row', { hasText: 'Wartung: Heizung' }).first()).toBeVisible();
  await expect(page.getByRole('group', { name: /Ausgeblendet/ })).toHaveCount(0);
  // Die Quelle war nie betroffen: derselbe Eintrag (aus der unveränderten Wartung) ist wieder da, alle anderen auch
  await expect(linkedRows(page)).toHaveCount(all);
});

test('Filter je Bereich blendet nur diesen Bereich aus', async ({ page }) => {
  await openAgenda(page);
  const home = page.locator('.agenda__row', { hasText: 'Aus Haushalt' });
  const homeCount = await home.count();
  expect(homeCount).toBeGreaterThan(0);
  const all = await page.locator('.agenda__row').count();
  await page.locator('.filter-btn').click();
  await page.locator('.filters__chip', { hasText: 'Aus Haushalt' }).click();
  await expect(home).toHaveCount(0);
  await expect(page.locator('.agenda__row')).toHaveCount(all - homeCount);
  await page.locator('.filters__chip', { hasText: 'Aus Haushalt' }).click();
  await expect(page.locator('.agenda__row')).toHaveCount(all);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`Handy 390 px (${scheme}): Herkunftsdialog passt und ist barrierefrei`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openAgenda(page, 390);
    await page.locator('.agenda__row', { hasText: 'Wartung: Heizung' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'In Haushalt öffnen' })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const axe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
    expect(axe.violations).toEqual([]);
  });
}
