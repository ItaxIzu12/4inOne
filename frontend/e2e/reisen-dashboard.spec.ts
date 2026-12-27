import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Reisen › Übersicht als Travel Hub (08.12.2026, docs/travel/TRAVEL_DASHBOARD.md): Auswahl bei mehreren Reisen, Wahl in
// der Adresse, Reihenfolge nach Zustand, 390 px ohne waagerechtes Scrollen, axe hell und dunkel. Demo-Daten:
// Berlin (in 12 Tagen, „bald“), Skifahren Schweiz, Italien (später).

async function go(page: Page, width = 1440, url = '/demo/reisen') {
  await page.setViewportSize({ width, height: 900 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(url);
}
const hub = (page: Page) => page.locator('app-travel-home');
const choose = (page: Page) => hub(page).getByRole('navigation', { name: 'Reise für die Übersicht wählen' });

for (const width of [390, 1440]) {
  test(`mehrere Reisen: Auswahl nach Regel, Wahl in der Adresse, Bausteine folgen der Reise (${width} px)`, async ({ page }) => {
    await go(page, width);
    const chips = choose(page).getByRole('button');
    await expect(chips).toHaveCount(3);
    await expect(chips.first()).toHaveAccessibleName(/^Berlin Wochenende ?, in 12 Tagen$/);
    await expect(chips.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(choose(page)).toContainText('Ohne Auswahl steht die laufende Reise vorn, sonst die nächste.');
    await expect(hub(page).locator('.pass__kicker')).toContainText('Als Nächstes');

    await choose(page).getByRole('button', { name: /^Italien Sommerurlaub/ }).click();
    await expect(page).toHaveURL(/fokus=2/);
    await expect(hub(page).locator('.pass__kicker')).toContainText('Ausgewählt · Italien Sommerurlaub');
    await expect(hub(page).getByRole('heading', { name: 'Anstehende Buchungen' })).toBeVisible();
    await expect(hub(page).getByText('Mietwagen').first()).toBeVisible();
    // Berlin steht jetzt unter den weiteren Reisen
    await expect(hub(page).getByRole('heading', { name: 'Offen bei weiteren Reisen' })).toBeVisible();

    // Neu laden: dieselbe Wahl; die automatische Reise entfernt den Parameter wieder
    await page.reload();
    await expect(hub(page).locator('.pass__kicker')).toContainText('Italien Sommerurlaub');
    await choose(page).getByRole('button', { name: /^Berlin Wochenende/ }).click();
    await expect(page).not.toHaveURL(/fokus=/);
    await expect(hub(page).locator('.pass__kicker')).toContainText('Als Nächstes · Berlin Wochenende');

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      expect((await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()).violations, scheme).toEqual([]);
    }
  });
}

test('eine nicht mehr wählbare Reise in der Adresse fällt auf die Regel zurück', async ({ page }) => {
  await go(page, 1440, '/demo/reisen?fokus=999');
  await expect(hub(page).locator('.pass__kicker')).toContainText('Als Nächstes · Berlin Wochenende');
  await expect(choose(page).getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');
});
