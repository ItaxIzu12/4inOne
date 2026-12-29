import AxeBuilder from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';

// „Heute“ in der neuen Navigation (D42, docs/LUMIKNOT_V3_PLAN.md Stufe 2): der Tag, höchstens zwei Hinweise, Morgen.
// Wer was sehen darf, prüft das Backend (backend/connections/tests/test_today.py).
const NOW = new Date(2026, 9, 14, 8, 0);
const at = (h: number) => new Date(2026, 9, 14, h).toISOString();
const finance = { month: '2026-10', currency: 'EUR', budget: '2000.00', total: '2000.00', available: '1360.00', expenses: '640.00', income: '0.00', saved: '0.00', saved_planned: '0.00', plan_alert: null, categories: [], recent: [], has_data: true, savings_target: '0.00', savings_current: '0.00' };
const trip = { id: 9, title: 'Wien im Herbst', destination: 'Wien, Österreich', status: 'PLANNED', start_date: '2026-10-20', end_date: '2026-10-23', budget_amount: null, packing_total: 4, packing_packed: 2, tasks_total: 2, tasks_open: 1 };
const today = {
  date: '2026-10-14', timezone: 'Europe/Berlin',
  organisation: { date: '2026-10-14', timezone: 'Europe/Berlin', event_count: 1, open_task_count: 0, overdue_count: 0, items: [{ kind: 'event', id: 1, title: 'Zahnarzt', at: at(14), overdue: false, location: 'Praxis Dr. Berg' }] },
  haushalt: { task_count: 1, shopping_open: 4, tasks: [{ id: 7, title: 'Müll rausbringen', due_date: '2026-10-13', due_time: null, overdue: true, mine: true }], deadlines: [{ entry_id: 3, art: 'kuendigung', title: 'Kündigen bis: Stromvertrag', date: '2026-10-19', days: 5 }] },
  reisen: { current: null, upcoming: null, events: [] },
  finanzen: null, suggestions: [], failed: [] as string[],
  tomorrow: { date: '2026-10-15', count: 10, items: [
    { domain: 'organisation', kind: 'event', id: 2, title: 'Teammeeting', context: 'Raum 3', time: '09:30' },
    { domain: 'haushalt', kind: 'task', id: 8, title: 'Blumen gießen', context: '', time: null },
  ] },
};
type Reply = { json: unknown } | { status: number; json: unknown };

async function account(page: Page, over: { today?: Reply; finance?: Reply; trips?: Reply } = {}) {
  const calls: string[] = [];
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v3'));
  await page.route('**/api/v1/**', (r) => {
    const url = new URL(r.request().url());
    calls.push(url.pathname + url.search);
    return r.fulfill({ json: [] });
  });
  const reply = (glob: string, answer: () => Reply) => page.route(glob, (r) => {
    const url = new URL(r.request().url());
    calls.push(url.pathname + url.search);
    return r.fulfill(answer());
  });
  await reply('**/api/v1/auth/csrf/', () => ({ json: { csrfToken: 't' } }));
  await reply('**/api/v1/auth/refresh/', () => ({ json: { access: 't', user: { name: 'Mira', email: 'mira@example.com' } } }));
  await reply('**/api/v1/onboarding/profile/', () => ({ json: { needs_onboarding: false, completed: true, domains: [] } }));
  await reply('**/api/v1/today/**', () => over.today ?? { json: today });
  await reply('**/api/v1/finanzen/private/summary/**', () => over.finance ?? { json: finance });
  await reply('**/api/v1/reisen/trips/**', () => over.trips ?? { json: [trip] });
  return calls;
}
const titles = (page: Page, section: string) => page.locator(`section.${section} .item-copy strong`);

test('day first, then at most two hints, then tomorrow – nothing else', async ({ page }) => {
  const calls = await account(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('main h2')).toHaveText(['Heute', 'Im Blick', 'Morgen']);
  await expect(titles(page, 'today')).toHaveText(['Müll rausbringen', 'Zahnarzt']);
  // Budget und Reise belegen beide Plätze, die Frist in fünf Tagen wartet
  await expect(titles(page, 'hints')).toHaveText([/1\.360,00\s€ übrig/, 'Wien']);
  await expect(page.locator('section.hints')).toContainText('in 6 Tagen · 1 Aufgabe offen');
  await expect(titles(page, 'tomorrow')).toHaveText(['Teammeeting', 'Blumen gießen']);
  await expect(page.getByText('und 8 weitere')).toBeVisible();
  // Weniger Abrufe: weder Haushalt-Übersicht noch Transaktionen noch Termine einzeln
  expect(calls.filter((c) => /haushalt\/uebersicht|private\/transactions|organisation\/events/.test(c))).toEqual([]);
  expect(calls.filter((c) => c.includes('/today/') && c.includes('tomorrow=1'))).toHaveLength(1);

  const chore = page.getByRole('link', { name: /Blumen gießen/ });
  await expect(chore).toHaveAttribute('href', '/haushalt?tab=aufgaben&task=8');
  await chore.click();
  await expect(page).toHaveURL(/\/haushalt\?tab=aufgaben/); // die Seite räumt task= nach dem Öffnen auf
});

test('without a near trip the next deadline moves up', async ({ page }) => {
  await account(page, { trips: { json: [{ ...trip, start_date: '2026-12-01', end_date: '2026-12-04' }] } });
  await page.goto('/');
  await expect(titles(page, 'hints')).toHaveText([/übrig/, 'Kündigen bis: Stromvertrag']);
  await expect(page.locator('section.hints a').last()).toHaveAttribute('href', /bereich=vertraege/);
});

test('empty day and tomorrow say so, and there is no empty hint box', async ({ page }) => {
  await account(page, {
    today: { json: { ...today, organisation: { ...today.organisation, items: [] }, haushalt: null, tomorrow: { date: '2026-10-15', count: 0, items: [] } } },
    finance: { json: { ...finance, budget: null, total: null, available: null, expenses: '0.00', has_data: false } },
    trips: { json: [] },
  });
  await page.goto('/');
  await expect(page.getByText('Morgen steht noch nichts an.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Im Blick' })).toHaveCount(0);
  await page.locator('.state').getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

const down: Reply = { status: 500, json: {} };
test('finance down: the day, the trip and tomorrow stay', async ({ page }) => {
  await account(page, { finance: down });
  await page.goto('/');
  await expect(titles(page, 'today')).toHaveCount(2);
  await expect(titles(page, 'hints')).toHaveText(['Wien', 'Kündigen bis: Stromvertrag']);
  await expect(titles(page, 'tomorrow')).toHaveCount(2);
  await expect(page.locator('.partial-error')).toBeVisible();
});
test('trips down: budget and deadline stay', async ({ page }) => {
  await account(page, { trips: down });
  await page.goto('/');
  await expect(titles(page, 'hints')).toHaveText([/übrig/, 'Kündigen bis: Stromvertrag']);
  await expect(page.locator('.partial-error')).toBeVisible();
});
test('today down: hints stay, the day offers a retry', async ({ page }) => {
  await account(page, { today: down });
  await page.goto('/');
  await expect(titles(page, 'hints')).toHaveText([/übrig/, 'Wien']);
  await expect(page.locator('section.today').getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Morgen' })).toHaveCount(0);
});
test('one area missing in the answer: the rest is shown, retry loads again', async ({ page }) => {
  const calls = await account(page, { today: { json: { ...today, haushalt: null, reisen: null, failed: ['haushalt', 'reisen'] } } });
  await page.goto('/');
  await expect(titles(page, 'today')).toHaveText(['Zahnarzt']);
  const before = calls.filter((c) => c.includes('/today/')).length;
  await page.locator('.partial-error').getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect.poll(() => calls.filter((c) => c.includes('/today/')).length).toBe(before + 1);
});

test('organisation missing: the page says so instead of calling the day free', async ({ page }) => {
  const empty = { ...today.organisation, items: [], event_count: 0 };
  await account(page, { today: { json: { ...today, organisation: empty, haushalt: null, failed: ['organisation'], tomorrow: { date: '2026-10-15', count: 0, items: [] } } } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('section.today')).toContainText('Dein Tag ist gerade nicht vollständig');
  await expect(page.locator('section.today')).not.toContainText('nichts Dringendes');
  await expect(page.locator('section.tomorrow')).toContainText('Morgen ließ sich nicht vollständig laden.');
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(1);
});
test('trip abroad and a subscribed calendar: local time is named, each row opens its place', async ({ page }) => {
  const event = { id: 5, trip_id: 9, trip_title: 'Tokio', title: 'Tempel', at: at(13), time: '20:00', local: true, location: 'Asakusa' };
  await account(page, { today: { json: { ...today,
    reisen: { current: null, upcoming: null, events: [event] },
    subscribed: [{ id: 1, title: 'Herbstferien', context: 'Schule', at: at(0), time: null }],
    tomorrow: { date: '2026-10-15', count: 1, items: [{ domain: 'organisation', kind: 'subscribed', id: 2, title: 'Elternabend', context: 'Schule', time: '19:30' }] },
  } } });
  await page.goto('/');
  // 20:00 in Tokio liegt vor dem Zahnarzt um 14:00 hier
  await expect(titles(page, 'today')).toHaveText(['Müll rausbringen', 'Tempel', 'Zahnarzt', 'Herbstferien']);
  await expect(page.locator('.today-row--lead')).toContainText('20:00');
  await expect(page.locator('.today-row--lead')).toContainText('Reisen · Ortszeit · Tokio · Asakusa');
  await expect(page.locator('.today-row--lead')).toContainText('in 5 Std.');
  await expect(page.locator('section.tomorrow a')).toHaveAttribute('href', /organisation\?tab=calendar/);
  await page.locator('.today-row', { hasText: 'Herbstferien' }).click();
  await expect(page).toHaveURL(/organisation\?tab=calendar/);
});

test('demo has the same three parts', async ({ page }) => {
  await page.clock.setFixedTime(NOW); // vor einem Feiertag stünde er aus dem Beispiel-Abo mit unter „Morgen“
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v3'));
  await page.goto('/demo');
  await expect(page.locator('main h2')).toHaveText(['Heute', 'Im Blick', 'Morgen']);
  await expect(titles(page, 'hints')).toHaveText([/übrig/, 'Berlin']);
  // „Wäsche waschen“ ist Max zugeteilt und erscheint deshalb nicht
  await expect(titles(page, 'tomorrow')).toHaveText(['Mittagessen mit Lena', 'Küche sauber halten', 'Müll rausbringen']);
  const bin = page.getByRole('link', { name: /Müll rausbringen/ });
  await expect(bin).toHaveAttribute('href', /task=demo-task-3/);
});

for (const theme of ['light', 'dark'])
  test(`${theme}: axe and no sideways scrolling from 320 to 1680`, async ({ page }) => {
    await account(page);
    await page.addInitScript((t) => localStorage.setItem('4io-darstellung', t), theme);
    for (const width of [320, 390, 820, 1280, 1680]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await expect(titles(page, 'tomorrow')).toHaveCount(2);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0);
      // Restbudget und Tagessatz sind nie abgeschnitten
      expect(await page.locator('section.hints small').first().evaluate((el) => el.scrollWidth - el.clientWidth), `${width}px`).toBeLessThanOrEqual(0);
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(result.violations, `${width}px`).toEqual([]);
    }
  });
