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
  await expect(page.locator('.period h2')).toContainText('12. Okt. – 18. Okt.');
  await expect(page.locator('.day')).toHaveCount(5); // Montag und Dienstag sind vorbei und leer
  await expect(day(page, /^Heute/).locator('strong')).toHaveText(['Zahnarzt', 'Müll rausbringen']);
  await expect(day(page, /^Freitag/)).toContainText('Wien im Herbst');
  await expect(day(page, /^Freitag/)).toContainText('letzter Tag');
  await expect(day(page, 'Überfällig').locator('strong')).toHaveText(['Steuer']);
  expect(calls.filter((c) => c.includes('/plan/'))).toEqual([expect.stringContaining('start=2026-10-12&end=2026-10-18')]);

  await page.getByRole('button', { name: 'Nächste Woche' }).click();
  await expect(page).toHaveURL(/woche=2026-10-19/);
  await expect(page.locator('.period h2')).toContainText('19. Okt. – 25. Okt.');
  await expect(page.locator('.day')).toHaveCount(7);
  await expect(day(page, 'Überfällig')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('.period h2')).toContainText('12. Okt.');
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
  await page.getByRole('tab', { name: 'Aufgaben' }).click();
  await expect(page).toHaveURL(/ansicht=aufgaben/);
  await expect(page.locator('.day h2')).toHaveText(['Überfällig', 'Heute', 'Diese Woche', 'Ohne Datum']);
  await expect(page.getByRole('link', { name: /Müll rausbringen/ })).toHaveAttribute('href', '/haushalt?tab=aufgaben&task=7');
  await expect(page.getByRole('link', { name: /Tickets kaufen/ })).toHaveAttribute('href', '/reisen?trip=9&tab=planung');
  await expect(page.getByRole('link', { name: /Steuer/ })).toHaveAttribute('href', '/organisation?kind=task&id=5');
});

// ---------- Gemeinsame Planung: Tag, Monat, Filter, Erledigt, Aufgabe mit Zuordnung ----------
const mixed = () => ({
  ...plan(),
  trips: [{ ...plan().trips[0], shared: true, shared_label: 'Mitreisende' }],
  items: [item({ title: 'Zahnarzt', time: '14:00', shared: false }), item({ id: 2, title: 'Grillen', time: '18:00', shared: true, shared_label: 'Familie' }), item({ id: 'goal:1', domain: 'finanzen', kind: 'deadline', source_type: 'SAVINGS_GOAL', source_id: 1, title: 'Sparziel: Fahrrad', date: '2026-10-21' })],
  tasks: [task({ id: 5, title: 'Steuer', due_date: '2026-10-01' }), task({ id: 7, domain: 'haushalt', title: 'Bad putzen', due_date: '2026-10-14', shared: true, shared_label: 'Zuhause' }), task({ id: 6, title: 'Keller' })],
});
const choose = async (page: Page, label: string, option: string) => {
  await page.getByRole('group', { name: 'Filter' }).getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option }).click();
};
const planCalls = (calls: string[]) => calls.filter((c) => c.includes('/plan/')).length;

test('day and month: same entries, one step back per period, place kept between views', async ({ page }) => {
  const calls = await account(page, Array.from({ length: 9 }, () => ({ json: mixed() })));
  await page.goto('/plan');
  await page.getByRole('tab', { name: 'Tag' }).click();
  await expect(page.locator('.period h2')).toHaveText('Heute, 14. Okt.');
  await expect(day(page, /^Heute/).locator('strong')).toHaveText(['Zahnarzt', 'Grillen', 'Bad putzen']);
  await expect(day(page, 'Überfällig').locator('strong')).toHaveText(['Steuer']);
  await page.getByRole('group', { name: 'Tage der Woche' }).getByRole('button', { name: 'Freitag, 16. Oktober, 1 Eintrag' }).click();
  await expect(page).toHaveURL(/tag=2026-10-16/);
  await expect(page.getByRole('region', { name: 'Reisen' })).toContainText('Mitreisende');
  expect(planCalls(calls)).toBe(1); // die Woche war schon da

  await page.getByRole('tab', { name: 'Monat' }).click();
  await expect(page.locator('.period h2')).toHaveText('Oktober 2026');
  const month = page.getByRole('group', { name: 'Tage im Monat' });
  await expect(month.getByRole('button')).toHaveCount(42);
  await expect(month.getByRole('button', { pressed: true })).toHaveAccessibleName('Freitag, 16. Oktober, 1 Eintrag');
  expect(calls.at(-1)).toContain('start=2026-09-28&end=2026-11-08');
  await month.getByRole('button', { name: /^Heute/ }).click();
  await expect(day(page, /^Heute/).locator('strong')).toHaveText(['Zahnarzt', 'Grillen', 'Bad putzen']);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(day(page, /^Mittwoch, 21/).locator('strong')).toHaveText(['Sparziel: Fahrrad']);

  await page.getByRole('button', { name: 'Nächster Monat' }).click();
  await expect(page.locator('.period h2')).toHaveText('November 2026');
  await page.goBack();
  await expect(page.locator('.period h2')).toHaveText('Oktober 2026');
  await page.getByRole('tab', { name: 'Woche' }).click();
  await expect(page).toHaveURL(/woche=2026-10-19/);
});

test('filters by area and sharing live in the address and can be undone', async ({ page }) => {
  await account(page, Array.from({ length: 5 }, () => ({ json: mixed() })));
  await page.goto('/plan?ansicht=tag');
  const today = day(page, /^Heute/).locator('strong');
  await expect(page.getByRole('link', { name: /Grillen/ })).toContainText('Geteilt: Familie');
  await expect(page.getByRole('link', { name: /Zahnarzt/ })).not.toContainText('Geteilt');
  await choose(page, 'Persönlich oder geteilt', 'Nur persönliche');
  await expect(today).toHaveText(['Zahnarzt']);
  await choose(page, 'Persönlich oder geteilt', 'Nur geteilte');
  await expect(today).toHaveText(['Grillen', 'Bad putzen']);
  await choose(page, 'Bereich', 'Haushalt');
  await expect(today).toHaveText(['Bad putzen']);
  await expect(page).toHaveURL(/teilen=geteilt/);
  await page.reload();
  await expect(today).toHaveText(['Bad putzen']);
  await page.getByRole('tab', { name: 'Aufgaben' }).click();
  await expect(page.locator('.row strong')).toHaveText(['Bad putzen']);
  await page.getByRole('button', { name: 'Alles zeigen' }).click();
  await expect(page.locator('.row strong')).toHaveText(['Steuer', 'Bad putzen', 'Keller']);
});

test('status: open, overdue and what I finished', async ({ page }) => {
  const calls = await account(page, [{ json: mixed() }, { json: { ...mixed(), done: [{ ...task({ id: 8, domain: 'reisen', trip_id: 9, title: 'Hotel buchen', can_complete: false }), done_on: null }] } }]);
  await page.goto('/plan?ansicht=aufgaben');
  const status = page.getByRole('radiogroup', { name: 'Status' });
  await status.getByRole('radio', { name: 'Überfällig' }).click();
  await expect(page.locator('.row strong')).toHaveText(['Steuer']);
  expect(planCalls(calls)).toBe(1);
  await status.getByRole('radio', { name: 'Erledigt' }).click();
  await expect(page.locator('.row strong')).toHaveText(['Hotel buchen']);
  await expect(page.locator('.row').getByRole('button')).toHaveCount(0);
  expect(calls.at(-1)).toContain('done=1');
});

const trip = (id: number, title: string, my_role: string) => ({ id, title, my_role, participants: [{ id: 1 }, { id: 2 }] });
const openTask = async (page: Page, title: string, due = '') => {
  await page.getByRole('button', { name: 'Aufgabe', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Aufgabe erstellen' });
  await expect(dialog.getByLabel('Was ist zu tun?')).toBeFocused();
  await dialog.getByLabel('Was ist zu tun?').fill(title);
  if (due) {
    await dialog.getByRole('button', { name: /^Fällig am/ }).click();
    await dialog.locator(`[data-iso="${due}"]`).click();
  }
  return dialog;
};

test('a new task goes where I say: only me, the household, or a trip I may edit', async ({ page }) => {
  const calls = await account(page);
  await page.route('**/api/v1/haushalt/einkauf/', (r) => r.fulfill({ json: { list: { id: 4, name: 'Liste' }, lists: [], items: [], done_items: [], counts: {} } }));
  await page.route('**/api/v1/haushalt/aufgaben/', (r) => { calls.push(`POST haushalt ${r.request().postData()}`); return r.fulfill({ status: 201, json: { id: 70 } }); });
  await page.route(/\/api\/v1\/organisation\/tasks\/\?/, (r) => { calls.push(`POST organisation ${r.request().postData()}`); return r.fulfill({ status: 201, json: { id: 71 } }); });
  await page.route('**/api/v1/reisen/tasks/', (r) => { calls.push(`POST reisen ${r.request().postData()}`); return r.fulfill({ status: 201, json: { id: 72 } }); });
  await page.route('**/api/v1/reisen/trips/?*', (r) => r.fulfill({ json: [trip(9, 'Wien', 'OWNER'), trip(10, 'Rom', 'EDITOR'), trip(11, 'Nur Gast', 'VIEWER')] }));
  await page.goto('/plan');
  const posts = () => calls.filter((c) => /^POST (haushalt|organisation|reisen) /.test(c));
  const add = (d: ReturnType<Page['getByRole']>) => d.getByRole('button', { name: 'Eintragen', exact: true }).click();

  let dialog = await openTask(page, 'Steuer', '2026-10-15');
  await expect(dialog.getByRole('radio', { name: 'Nur für mich' })).toBeChecked();
  await expect(dialog.getByText('Nur du siehst sie.')).toBeVisible();
  await add(dialog);
  await expect(page.getByText('Aufgabe eingetragen: Steuer.')).toBeVisible();

  dialog = await openTask(page, 'Bad', '2026-10-15');
  await dialog.getByRole('radio', { name: 'Haushalt' }).click();
  await expect(dialog.getByText('Alle in deinem Haushalt sehen sie.')).toBeVisible();
  const before = planCalls(calls);
  await add(dialog);
  await expect(page.getByText('Aufgabe im Haushalt eingetragen: Bad.')).toBeVisible();
  await expect.poll(() => planCalls(calls)).toBe(before + 1);

  dialog = await openTask(page, 'Koffer', '2026-10-15');
  await dialog.getByRole('radio', { name: 'Reise' }).click();
  await expect(dialog.getByRole('combobox', { name: 'Reise' })).toBeVisible();
  await add(dialog);
  await expect(page.getByText('Für welche Reise?').first()).toBeVisible();
  await dialog.getByRole('combobox', { name: 'Reise' }).click();
  await expect(page.getByRole('option')).toHaveText(['Wien', 'Rom']);
  await page.getByRole('option', { name: 'Rom' }).click();
  await expect(dialog.getByText('Alle Mitreisenden sehen sie.')).toBeVisible();
  await add(dialog);
  await expect(page.getByText('Aufgabe für „Rom“ eingetragen: Koffer.')).toBeVisible();

  expect(posts()).toEqual([
    expect.stringContaining('organisation {"title":"Steuer","due_date":"2026-10-15"'),
    expect.stringMatching(/haushalt .*"title":"Bad".*"assigned_to":null/),
    expect.stringMatching(/reisen .*"title":"Koffer".*"trip":10/),
  ]);
});

test('household: adding right away works while the household still loads', async ({ page }) => {
  const calls = await account(page);
  let release = () => {};
  const loading = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/v1/haushalt/einkauf/', async (r) => { await loading; await r.fulfill({ json: { list: { id: 4, name: 'Liste' }, lists: [], items: [], done_items: [], counts: {} } }).catch(() => {}); });
  await page.route('**/api/v1/haushalt/aufgaben/', (r) => { calls.push('POST haushalt'); return r.fulfill({ status: 201, json: { id: 70 } }); });
  await page.goto('/plan');
  const dialog = await openTask(page, 'Bad', '2026-10-15');
  await dialog.getByRole('radio', { name: 'Haushalt' }).click();
  await dialog.getByRole('button', { name: 'Eintragen', exact: true }).click();
  await expect(page.getByText('Aufgabe im Haushalt eingetragen: Bad.')).toBeVisible();
  release();
  expect(calls.filter((c) => c === 'POST haushalt')).toHaveLength(1);
});

test('narrow phone with wider letters: the header wraps instead of overflowing', async ({ page }) => {
  await account(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/plan');
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
  await page.addStyleTag({ content: '.plan__top { letter-spacing: 1px; }' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('without a household or a trip the dialog says so and keeps the title', async ({ page }) => {
  await account(page);
  await page.route('**/api/v1/haushalt/einkauf/', (r) => r.fulfill({ status: 400, json: ['Kein Haushalt'] }));
  await page.goto('/plan');
  const dialog = await openTask(page, 'Bad putzen');
  for (let i = 0; i < 2; i++) {
    await dialog.getByRole('radio', { name: 'Haushalt' }).click();
    await expect(dialog.getByText('Du hast noch keinen Haushalt.')).toBeVisible();
    await dialog.getByRole('radio', { name: 'Reise' }).click();
    await expect(dialog.getByText('Du hast gerade keine anstehende Reise')).toBeVisible();
    await dialog.getByRole('radio', { name: 'Nur für mich' }).click();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
  }
  await expect(dialog.getByLabel('Was ist zu tun?')).toHaveValue('Bad putzen');
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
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
  await page.getByRole('tab', { name: 'Aufgaben' }).click();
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
  for (const width of [320, 390, 768, 1280, 1920])
    test(`accessible and without sideways scrolling, ${scheme} at ${width}px`, async ({ page }) => {
      await account(page);
      await page.addInitScript((s) => localStorage.setItem('4io-darstellung', s), scheme);
      await page.setViewportSize({ width, height: 900 });
      for (const url of ['/plan', '/plan?ansicht=tag', '/plan?ansicht=monat', '/plan?ansicht=aufgaben']) {
        await page.goto(url);
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
        await expect(url.includes('monat') ? day(page, /^Heute/) : page.getByText('Steuer')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        if (process.env['SHOTS']) await page.screenshot({ path: `${process.env['SHOTS']}/plan-${url.split('=')[1] ?? 'woche'}-${scheme}-${width}.png`, fullPage: true });
      }
    });
