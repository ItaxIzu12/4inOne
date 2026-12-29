import AxeBuilder from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';

// „Plan“ (D42, docs/LUMIKNOT_V3_PLAN.md Stufe 3). Wer was sehen darf, prüft das Backend (connections/tests/test_plan.py).
const NOW = new Date(2026, 9, 14, 8, 0); // Mittwoch
const item = (over: object) => ({ domain: 'organisation', kind: 'event', id: 1, title: '', context: '', date: '2026-10-14', end_date: null, time: null, ...over });
const task = (over: object) => ({ domain: 'organisation', id: 1, title: '', context: '', due_date: null, due_time: null, can_complete: true, ...over });
const plan = () => ({
  truncated: false, failed: [] as string[],
  trips: [{ id: 9, title: 'Wien im Herbst', destination: 'Wien', start_date: '2026-10-16', end_date: '2026-10-20' }],
  items: [item({ title: 'Zahnarzt', time: '14:00', context: 'Praxis' }), item({ id: 2, title: 'Messe', date: '2026-10-15', end_date: '2026-10-16' })],
  tasks: [
    task({ id: 5, title: 'Steuer', due_date: '2026-10-01' }),
    task({ id: 7, domain: 'haushalt', title: 'Müll rausbringen', due_date: '2026-10-14', recurrence_days: 7 }),
    task({ id: 8, domain: 'reisen', trip_id: 9, title: 'Tickets kaufen', context: 'Wien im Herbst', due_date: '2026-10-15' }),
    task({ id: 3, domain: 'reisen', trip_id: 9, title: 'Nur Zuschauer', context: 'Wien im Herbst', due_date: '2026-10-15', can_complete: false }),
    task({ id: 6, title: 'Keller sortieren' }),
  ],
});

async function account(page: Page, answers: { json: unknown; status?: number }[] = []) {
  const calls: string[] = [];
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v3'));
  await page.route('**/api/v1/**', (r) => {
    const url = new URL(r.request().url());
    calls.push(`${r.request().method()} ${url.pathname.replace('/api/v1', '')} ${r.request().postData() ?? url.search}`);
    if (url.pathname.endsWith('/auth/csrf/')) return r.fulfill({ json: { csrfToken: 't' } });
    if (url.pathname.endsWith('/auth/refresh/')) return r.fulfill({ json: { access: 't', user: { name: 'Mira', email: 'mira@example.com' } } });
    if (url.pathname.endsWith('/onboarding/profile/')) return r.fulfill({ json: { needs_onboarding: false, completed: true, domains: [] } });
    if (url.pathname.endsWith('/plan/')) return r.fulfill(answers.shift() ?? { json: plan() });
    if (url.pathname.endsWith('/erledigt/')) return r.fulfill({ json: { id: 7, last_entry: { id: 55 } } });
    return r.fulfill({ json: [] });
  });
  return calls;
}
const day = (page: Page, name: string | RegExp) => page.getByRole('region', { name });

test('the week shows events, tasks and trips on their days', async ({ page }) => {
  const calls = await account(page);
  await page.goto('/plan');
  await expect(page.locator('.week h2')).toContainText('12. Okt. – 18. Okt.');
  await expect(page.locator('.day')).toHaveCount(5); // Montag und Dienstag sind vorbei und leer
  await expect(day(page, /^Heute/).locator('strong')).toHaveText(['Zahnarzt', 'Müll rausbringen']);
  await expect(day(page, /^Freitag/)).toContainText('Wien im Herbst');
  await expect(day(page, /^Freitag/)).toContainText('letzter Tag');
  await expect(day(page, 'Überfällig').locator('strong')).toHaveText(['Steuer']);
  expect(calls.filter((c) => c.includes('/plan/'))).toEqual([expect.stringContaining('start=2026-10-12&end=2026-10-18')]);

  await page.getByRole('button', { name: 'Nächste Woche' }).click();
  await expect(page).toHaveURL(/woche=2026-10-19/);
  await expect(page.locator('.week h2')).toContainText('19. Okt. – 25. Okt.');
  await expect(page.locator('.day')).toHaveCount(7);
  await expect(day(page, 'Überfällig')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('.week h2')).toContainText('12. Okt.');
});

test('ticking off goes to the area that owns the task, and back again', async ({ page }) => {
  const calls = await account(page);
  await page.goto('/plan');
  const writes = () => calls.filter((c) => /^(POST|PATCH)/.test(c) && !c.includes('/auth/'));

  await page.getByRole('button', { name: 'Müll rausbringen als erledigt markieren' }).click();
  await expect(page.getByRole('button', { name: 'Müll rausbringen wieder öffnen' })).toBeVisible();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.getByRole('button', { name: 'Müll rausbringen als erledigt markieren' })).toBeVisible();

  await page.getByRole('button', { name: 'Tickets kaufen als erledigt markieren' }).click();
  await expect(page.getByRole('button', { name: 'Tickets kaufen wieder öffnen' })).toBeVisible();
  await page.getByRole('button', { name: 'Steuer als erledigt markieren' }).click();
  await expect(page.getByRole('button', { name: 'Steuer wieder öffnen' })).toBeVisible();
  expect(writes()).toEqual([
    'POST /haushalt/aufgaben/7/erledigt/ {"due_date":"2026-10-14"}',
    'POST /haushalt/aufgaben/7/rueckgaengig/ {"completion_id":55}',
    'PATCH /reisen/tasks/8/ {"status":"DONE"}',
    'POST /organisation/tasks/bulk/ {"action":"complete","ids":[5]}',
  ]);
  await expect(page.getByRole('button', { name: 'Nur Zuschauer als erledigt markieren' })).toBeDisabled();
});

test('a refused tick stays open and says so', async ({ page }) => {
  await account(page);
  await page.route('**/api/v1/organisation/tasks/bulk/', (r) => r.fulfill({ status: 403, json: {} }));
  await page.goto('/plan');
  await page.getByRole('button', { name: 'Steuer als erledigt markieren' }).click();
  await expect(page.getByText('Das hat nicht geklappt.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Steuer als erledigt markieren' })).toBeEnabled();
});

test('all tasks are grouped by urgency and lead to their source', async ({ page }) => {
  await account(page);
  await page.goto('/plan');
  await page.getByRole('tab', { name: 'Alle Aufgaben' }).click();
  await expect(page).toHaveURL(/ansicht=aufgaben/);
  await expect(page.locator('.day h2')).toHaveText(['Überfällig', 'Heute', 'Diese Woche', 'Ohne Datum']);
  await expect(page.getByRole('link', { name: /Müll rausbringen/ })).toHaveAttribute('href', '/haushalt?tab=aufgaben&task=7');
  await expect(page.getByRole('link', { name: /Tickets kaufen/ })).toHaveAttribute('href', '/reisen?trip=9&tab=planung');
  await expect(page.getByRole('link', { name: /Steuer/ })).toHaveAttribute('href', '/organisation?kind=task&id=5');
});

test('errors: nothing loaded, one area missing, nothing to do', async ({ page }) => {
  await account(page, [{ status: 500, json: {} }, { json: { ...plan(), failed: ['haushalt'] } }, { json: { ...plan(), tasks: [], items: [], trips: [] } }]);
  await page.goto('/plan');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByText('Gerade nicht erreichbar: Haushalt.')).toBeVisible();
  await expect(page.getByText('Zahnarzt')).toBeVisible();
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByText('Nichts geplant')).toHaveCount(5);
  await page.getByRole('tab', { name: 'Alle Aufgaben' }).click();
  await expect(page.getByText('Keine offenen Aufgaben')).toBeVisible();
});

test('the demo fills the plan from its areas, and a tick shows up in the area', async ({ page }) => {
  await page.goto('/demo/plan?navigation=v3&ansicht=aufgaben');
  const chore = page.locator('.row[data-area="household"]').filter({ has: page.locator('button:enabled') }).first();
  await expect(chore).toBeVisible();
  await expect(page.locator('.row[data-area="travel"]').first()).toBeVisible();
  await expect(page.locator('.row[data-area="organization"]').first()).toBeVisible();
  await expect(page.getByText('Restaurant reservieren')).toHaveCount(0); // Max zugeteilt
  const title = await chore.locator('strong').innerText();
  await chore.getByRole('button').click();
  await expect(page.getByText(`„${title}“ erledigt.`)).toBeVisible();
});

test('without the switch the page does not exist', async ({ page }) => {
  await page.goto('/demo/plan?navigation=v2');
  await expect(page.getByRole('heading', { name: 'Plan', exact: true })).toHaveCount(0);
});

for (const scheme of ['light', 'dark'] as const)
  for (const width of [390, 1280])
    test(`accessible and without sideways scrolling, ${scheme} at ${width}px`, async ({ page }) => {
      await account(page);
      await page.addInitScript((s) => localStorage.setItem('4io-darstellung', s), scheme);
      await page.setViewportSize({ width, height: 900 });
      for (const url of ['/plan', '/plan?ansicht=aufgaben']) {
        await page.goto(url);
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
        await expect(page.getByText('Steuer')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        if (process.env['SHOTS']) await page.screenshot({ path: `${process.env['SHOTS']}/plan-${url.includes('=') ? 'tasks' : 'week'}-${scheme}-${width}.png`, fullPage: true });
      }
    });
