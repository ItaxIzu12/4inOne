import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Finanzen in der neuen Navigation (D42, docs/LUMIKNOT_V3_PLAN.md): Übersicht mit fünf Karten, einer Säule je Tag, Budgetbalken.
// Die Verteilung auf Tage rechnet remaining-days.spec.ts nach, die Monatszahlen prüft das Backend (FCS § 6).
async function open(page: Page, tab = 'overview', mode: 'light' | 'dark' = 'dark') {
  await page.addInitScript((m) => {
    localStorage.setItem('lumiknot-navigation', 'v3');
    localStorage.setItem('4io-darstellung', m);
  }, mode);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: mode });
  await page.clock.setFixedTime(new Date('2026-12-15T12:00:00'));
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(`/demo/finanzen?tab=${tab}`);
  await expect(page.locator('app-private-finance.finance-v3 #fin-panel')).toBeVisible();
}
const board = (page: Page) => page.locator('app-finance-overview-v3');
const chart = (page: Page) => page.getByRole('slider', { name: /Im Budget übrig je Tag/ });
const cents = (text: string | null) => {
  const n = Number(/−?[\d.]+(,\d+)?(?=\s?€)/.exec(text ?? '')![0].replace(/\./g, '').replace(',', '.').replace('−', '-'));
  return Math.round(n * 100);
};
const left = async (page: Page) => cents(await page.locator('.hero__value').textContent());

test('the overview answers four questions and its breakdown adds up', async ({ page }) => {
  await open(page);
  await expect(board(page).locator('h2')).toHaveText(['Im Budget übrig', 'Kommt noch', 'Budgets', 'Letzte Transaktionen', 'Sparziele']);
  const facts = await page.locator('.facts dd').allTextContents();
  expect(facts).toHaveLength(4);
  const [budget, spent, planned, saved] = facts.map(cents);
  expect(await left(page)).toBe(budget - spent - planned - saved);
  await expect(page.locator('main')).not.toContainText(/Kontostand|Guthaben|Gesamtvermögen/);
});

test('the day chart ends at the server figure and works with the keyboard', async ({ page }) => {
  await open(page);
  await expect(chart(page)).toHaveAttribute('aria-valuenow', '15');
  await expect(chart(page)).toHaveAttribute('aria-valuetext', /^Heute/);
  await chart(page).focus();
  await page.keyboard.press('End');
  await expect(chart(page)).toHaveAttribute('aria-valuetext', /^31\. Dez.*Voraussichtlich/);
  expect(cents(await chart(page).getAttribute('aria-valuetext'))).toBe(await left(page));
  await page.keyboard.press('Home');
  await expect(chart(page)).toHaveAttribute('aria-valuenow', '1');
  await page.keyboard.press('ArrowRight');
  await expect(chart(page)).toHaveAttribute('aria-valuenow', '2');
});

test('today is written once; a picked day replaces the key without moving the chart', async ({ page }) => {
  await open(page);
  const hero = page.locator('.hero');
  await expect(hero.getByText('Bisher übrig')).toBeVisible();
  await expect(hero.locator('.tip')).toHaveCount(0);
  await expect(hero.locator('.day')).toHaveCount(31);
  // Abstand zur Karte, denn beim Fokussieren darf die Seite scrollen
  const place = () => chart(page).evaluate((c) => c.getBoundingClientRect().top - c.closest('.hero')!.getBoundingClientRect().top);
  const before = await place();
  await chart(page).focus();
  await page.keyboard.press('Home');
  await expect(hero.locator('.tip')).toContainText('1. Dez.');
  await expect(hero.getByText('Bisher übrig')).toBeHidden();
  expect(await place()).toBeCloseTo(before, 0);
});

test('wide screens: the month sits beside the tabs and covers neither them nor a warning', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await open(page);
  await page.getByRole('button', { name: 'Vorheriger Monat' }).click(); // breitester Fall: mit „Aktueller Monat“
  const box = async (s: string) => (await page.locator(s).boundingBox())!;
  const tab = await box('#fin-tab-goals');
  const jump = await box('.to-today');
  expect(jump.y).toBeLessThan(tab.y + tab.height);
  expect(jump.x).toBeGreaterThanOrEqual(tab.x + tab.width);
  for (const name of ['Beträge ausblenden', 'Anderer Zeitraum']) await expect(page.getByRole('button', { name })).toHaveAttribute('title', name);
  // Steht ein Hinweis über der Übersicht, bekommt die Zeile wieder ihren eigenen Platz
  await page.locator('#fin-panel').evaluate((p) => p.insertAdjacentHTML('afterbegin', '<p class="alert-note">Hinweis</p>'));
  const note = await box('.alert-note');
  await expect.poll(async () => (await box('app-finance-period')).y).toBeGreaterThanOrEqual(note.y + note.height);
  await page.locator('.alert-note').evaluate((n) => n.remove());
  await page.getByRole('button', { name: 'Anderer Zeitraum' }).click();
  await expect(page.getByRole('group', { name: 'Zeitraum der Übersicht' })).toBeVisible();
  await expect.poll(async () => (await box('app-finance-period')).y).toBeGreaterThanOrEqual(tab.y + tab.height);
});

test('a new expense lowers the amount, the chart and appears in the list', async ({ page }) => {
  await open(page);
  const before = await left(page);
  await page.getByRole('button', { name: /^Transaktion( erfassen)?$/ }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Betrag in EUR').fill('25,00');
  await dialog.getByRole('button', { name: /Speichern/ }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => left(page)).toBe(before - 2500);
  await chart(page).focus();
  await page.keyboard.press('End');
  expect(cents(await chart(page).getAttribute('aria-valuetext'))).toBe(before - 2500);
  await expect(board(page).locator('.rows')).toContainText('−25,00');
});

test('budgets: tightest first, warned in words, paid and planned written out', async ({ page }) => {
  await open(page);
  const rows = board(page).locator('section', { has: page.locator('#budget-status-h') }).locator('.line');
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText('Fast ausgeschöpft');
  await expect(rows.first().locator('.line__parts')).toHaveText(/von \d+\s€/);
  await expect(rows.nth(1).locator('.line__parts')).toHaveText(/€ von .*€ ausgegeben/);
  await expect(rows.first().getByRole('progressbar')).toHaveAttribute('aria-valuetext', /ausgegeben.*geplant.*von/);
});

test('hidden amounts leave no figure and no drawing', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Beträge ausblenden' }).click();
  await expect(chart(page)).toHaveCount(0);
  await expect(page.locator('main [data-finance-chart]:visible')).toHaveCount(0);
  await page.getByText('Mehr zu diesem Monat').click();
  expect((await page.locator('main').innerText()).match(/\d[\d.]*(,\d{1,2})?\s?€/g) ?? []).toEqual([]);
});

test('everything the old overview showed is still there', async ({ page }) => {
  await open(page);
  await page.getByText('Mehr zu diesem Monat').click();
  for (const name of ['Vergleich mit dem Vormonat', 'Monat in Zahlen', 'Einnahmen und Ausgaben']) await expect(page.getByRole('heading', { name })).toBeVisible();
  await board(page).getByRole('button', { name: 'Alle geplanten' }).click();
  await expect(page.locator('#all-rows-h')).toContainText('Geplante Ausgaben');
});

test('contracts start with the total', async ({ page }) => {
  await open(page, 'contracts');
  const total = await page.getByText('Laufende Fixkosten pro Monat').boundingBox();
  const list = await page.getByRole('heading', { name: 'Verträge im Haushalt' }).boundingBox();
  expect(total!.y).toBeLessThan(list!.y);
});

test('the current navigation keeps its overview', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/finanzen');
  await expect(page.locator('.ov-hero')).toBeVisible();
  await expect(board(page)).toHaveCount(0);
  await expect(page.locator('.finance-v3')).toHaveCount(0);
});

for (const mode of ['light', 'dark'] as const) {
  for (const width of [320, 1440]) {
    test(`all pages ${mode} ${width}px: no WCAG violations, no sideways scrolling`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height: 900 });
      await open(page, 'overview', mode);
      for (const tab of ['overview', 'transactions', 'budgets', 'goals', 'contracts']) {
        if (tab !== 'overview') await page.goto(`/demo/finanzen?tab=${tab}`);
        else await page.getByText('Mehr zu diesem Monat').click();
        await expect(page.locator('#fin-panel h2').first()).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), tab).toBeLessThanOrEqual(0);
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        expect(violations.map((v) => `${tab} ${v.id}: ${v.nodes.slice(0, 4).map((n) => n.target.join(' ') + ' ' + (n.any[0]?.message ?? '')).join(' | ')}`)).toEqual([]);
      }
    });
  }
}
