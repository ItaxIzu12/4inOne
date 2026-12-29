import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Finanzen › Übersicht V1 in der Demo (FCS § 6.2): Monat in Zahlen, Entwicklung, anstehende Zahlungen, Warnungen,
 * „Beträge ausblenden“ und Aktualisierung nach einer neuen Ausgabe; axe hell/dunkel, 320 px ohne Querscrollen.
 */
const URL = '/demo/finanzen';

async function setup(page: Page, mode: 'light' | 'dark' = 'light') {
  await page.addInitScript((m) => localStorage.setItem('4io-darstellung', m), mode);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: mode });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(URL);
  await expect(page.getByRole('heading', { name: 'Monat in Zahlen' })).toBeVisible();
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

const euro = (text: string | null) => Number((text ?? '').replace(/[^\d,−-]/g, '').replace('−', '-').replace(',', '.'));
const figure = (page: Page, label: string) => page.locator('app-finance-month-figures app-metric').filter({ hasText: label }).locator('.metric__value');

test('Finanzen startet dunkel und respektiert die gewählte Systemdarstellung', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(URL);
  await expect(page.getByRole('heading', { name: 'Monat in Zahlen' })).toBeVisible();
  const root = page.locator('html');
  const budgetCard = page.locator('.ov-hero .fin-hero__top');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  // Dunkel ohne Verlauf und Schatten (Unslop 18.12.2026): nur eine Flächenstufe.
  await expect(budgetCard).toHaveCSS('background-image', 'none');
  await expect(budgetCard).toHaveCSS('box-shadow', 'none');
  const darkBg = await budgetCard.evaluate((el) => getComputedStyle(el).backgroundColor);

  await page.evaluate(() => localStorage.setItem('4io-darstellung', 'system'));
  await page.reload();
  await expect(root).not.toHaveAttribute('data-theme', /.+/);
  await expect(budgetCard).not.toHaveCSS('background-color', darkBg);
});

test('zeigt Überschuss, Sparquote, Reserviertes, Rest vom Einkommen, Entwicklung und Anstehendes ohne Kontostand', async ({ page }) => {
  await setup(page);
  for (const label of ['Überschuss', 'Sparquote', 'Für Sparziele reserviert', 'Vom Einkommen nach Planung übrig']) await expect(figure(page, label)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Einnahmen und Ausgaben' })).toBeVisible();
  await expect(page.locator('app-finance-trend table tbody tr')).toHaveCount(6);
  await expect(page.getByRole('heading', { name: 'Anstehende Zahlungen' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/Kontostand|Gesamtvermögen|Guthaben/);
});

test('öffnet die geplanten Ausgaben im Monat der nächsten Zahlung', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-29T12:00:00'));
  await setup(page);
  const upcoming = page.locator('app-finance-upcoming');
  const title = await upcoming.locator('.up__title').first().innerText();
  await upcoming.getByRole('button', { name: 'Alle geplanten' }).click();
  await expect(page.locator('#all-rows-h')).toContainText('Geplante Ausgaben im Dezember 2026');
  await expect(page.locator('#all-rows .transaction').filter({ hasText: title }).first()).toBeVisible();
});

test('Überschuss aktualisiert sich nach einer neuen Ausgabe', async ({ page }) => {
  await setup(page);
  const before = euro(await figure(page, 'Überschuss').textContent());
  await page.getByRole('button', { name: /^Transaktion( erfassen)?$/ }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Betrag in EUR').fill('25,00');
  await dialog.getByRole('button', { name: /Speichern/ }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => euro(await figure(page, 'Überschuss').textContent())).toBeCloseTo(before - 25, 2);
});

test('Beträge, Kurven und Balken lassen sich reiterübergreifend aus- und einblenden', async ({ page }) => {
  await setup(page);
  const toggle = page.getByRole('button', { name: 'Beträge ausblenden' });
  const chart = page.locator('main app-spend-curve');
  const trend = page.locator('main app-finance-trend');
  const visibleCharts = page.locator('main [data-finance-chart]:visible');
  const leaks = async () => (await page.locator('main').innerText()).match(/\d[\d.]*(,\d{1,2})?\s?€/g) ?? [];

  await expect(chart).toBeVisible();
  await expect(trend).toBeVisible();
  await expect(visibleCharts.first()).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(chart).toHaveCount(0);
  await expect(trend).toHaveCount(0);
  await expect(visibleCharts).toHaveCount(0);
  expect(await leaks()).toEqual([]);

  await page.reload();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(chart).toHaveCount(0);
  expect(await leaks()).toEqual([]);

  await page.getByRole('tab', { name: 'Transaktionen' }).click();
  await page.locator('.tx-switch').getByRole('button', { name: 'Ausgaben', exact: true }).click();
  await expect(page.locator('main .donut-wrap')).toBeAttached();
  await expect(visibleCharts).toHaveCount(0);
  expect(await leaks()).toEqual([]);

  await page.getByRole('tab', { name: 'Budgets' }).click();
  await expect(page.getByRole('button', { name: 'Budgets je Monat' })).toBeVisible();
  await expect(visibleCharts).toHaveCount(0);
  expect(await leaks()).toEqual([]);

  await page.getByRole('tab', { name: 'Sparziele' }).click();
  await expect(page.locator('app-finance-goal-ledger')).toBeVisible();
  await expect(visibleCharts).toHaveCount(0);

  await page.getByRole('tab', { name: 'Übersicht' }).click();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(chart).toBeVisible();
  await expect(trend).toBeVisible();
  await expect(visibleCharts.first()).toBeVisible();
  await expect.poll(async () => (await leaks()).length).toBeGreaterThan(0);
});

for (const mode of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`Übersicht ${mode} ${width}px ohne WCAG-Verstöße`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await setup(page, mode);
      await axe(page);

      const hint = page.getByRole('button', { name: /Was bedeutet „Vom Einkommen nach Planung übrig“/ });
      await hint.evaluate((button) => button.scrollIntoView({ block: 'center' }));
      if (width === 1440) {
        await hint.hover();
        await expect(hint).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      }
      await hint.click();
      await expect(hint).toHaveAttribute('aria-expanded', 'true');
      const explanation = page.locator('app-finance-month-figures app-term-hint .bubble__text');
      await expect(explanation).toContainText('Einnahmen minus tatsächliche Ausgaben');
      await expect(explanation).toBeInViewport();
      await axe(page);
      await page.keyboard.press('Escape');
      await expect(explanation).toHaveCount(0);
    });
  }
}

test('bei 320 px kein Querscrollen und alle Finanzreiter sichtbar', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await setup(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const tabs = page.getByRole('tablist', { name: 'Finanzansichten' }).getByRole('tab');
  await expect(tabs).toHaveCount(5);
  // Seit Planner Phase 03 (app-area-tabs, docs/planner/03-design-system.md): unter 390 px ist die Reiterleiste wischbar –
  // der gewählte Reiter steht im Bild, jeder andere lässt sich hineinschieben, die Seite selbst scrollt nicht quer.
  await expect(page.getByRole('tablist', { name: 'Finanzansichten' }).locator('[aria-selected="true"]')).toBeInViewport({ ratio: 1 });
  for (const tab of await tabs.all()) {
    await tab.scrollIntoViewIfNeeded();
    await expect(tab).toBeInViewport({ ratio: 0.98 }); // Reiterbreiten sind gebrochene Pixel – ganz am Ende bleibt < 1 px Rest
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('Übersicht priorisiert Budget, Zahlungen und Buchungen an beiden Bildschirmgrößen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await setup(page);
  const box = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
  // Nacheinander gemessen: solange Inhalte nachladen, verschiebt sich die Aufteilung zwischen zwei Messungen (CI 29.12.2026)
  await expect(async () => {
    const hero = await box('.ov-hero');
    const upcoming = await box('.ov-upcoming');
    const tx = await box('.ov-tx');
    expect(upcoming.x).toBeGreaterThan(hero.x + hero.width - 1);
    expect(upcoming.y).toBeCloseTo(hero.y);
    expect(tx.y).toBeLessThan((await box('.ov-figures')).y);
  }).toPass({ timeout: 10_000 });
  await page.setViewportSize({ width: 390, height: 900 });
  const order = await page.evaluate(() => ['.ov-hero', '.ov-upcoming', '.ov-tx', '.ov-figures', '.ov-trend']
    .map((s) => document.querySelector(s)!.getBoundingClientRect().top));
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Anderer Zeitraum' }).click(); // Umschalter erst auf Wunsch
  await page.getByRole('group', { name: 'Zeitraum der Übersicht' }).getByRole('button', { name: 'Woche' }).click();
  await expect(page.getByRole('heading', { name: 'Zeitraum in Zahlen' })).toBeVisible();
  await expect(page.locator('app-finance-range-figures')).toContainText('Überschuss');
  // Reserviertes und Unverplantes hängen am Monatsbudget – Hinweis auf die Monatsansicht (seit 2814812f)
  await expect(page.locator('app-finance-range-figures')).toContainText('stehen in der Monatsansicht');
});
