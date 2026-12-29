import AxeBuilder from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';

// „Heute“ in der neuen Navigation (D42, docs/LUMIKNOT_V3_PLAN.md Konzept B): Gruß, Favoriten, der Tag mit Morgen, Karten der Bereiche.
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
const money = (page: Page) => page.locator('app-today-money');
const titles = (page: Page, section: string) => page.locator(`section.${section} .item-copy strong`);

test('day and tomorrow first, then one card per area that has something to say', async ({ page }) => {
  const calls = await account(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Guten Morgen, Mira');
  await expect(page.locator('main h2')).toHaveText(['Dein Tag', 'Morgen', 'Budget im Oktober', 'Nächste Reise', 'Im Blick']);
  // Erst das Nächste, dann Überfälliges
  await expect(titles(page, 'today')).toHaveText(['Zahnarzt', 'Müll rausbringen']);
  await expect(money(page)).toContainText(/1\.360,00\s€/);
  await expect(money(page)).toContainText('Noch 18 Tage, etwa 75 € pro Tag');
  await expect(page.locator('app-trip-pass')).toContainText('1 Aufgabe offen');
  // Das Dringendste zuerst, der Einkauf ohne Datum am Ende
  await expect(titles(page, 'hints')).toHaveText(['Kündigen bis: Stromvertrag', 'Einkaufsliste']);
  await expect(page.locator('section.hints')).toContainText('Haushalt · 4 offen');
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

test('a trip further away has no card', async ({ page }) => {
  await account(page, { trips: { json: [{ ...trip, start_date: '2026-12-01', end_date: '2026-12-04' }] } });
  await page.goto('/');
  await expect(titles(page, 'hints')).toHaveCount(2);
  await expect(page.locator('app-trip-pass')).toHaveCount(0);
  await expect(page.locator('section.hints a').first()).toHaveAttribute('href', /bereich=vertraege/);
});
test('the eye hides every amount on the page and stays on after a reload', async ({ page }) => {
  await account(page, { trips: { json: [{ ...trip, budget_amount: '500.00', budget_spent: '100.00' }] } });
  await page.goto('/');
  await expect(page.locator('app-trip-pass')).toContainText('übrig');
  await page.getByRole('button', { name: 'Beträge ausblenden' }).click();
  for (const round of ['clicked', 'reloaded']) {
    await expect(page.getByRole('button', { name: 'Beträge ausblenden', pressed: true }), round).toBeVisible();
    await expect(money(page), round).toContainText('••• €');
    expect(await page.locator('main').innerText(), round).not.toMatch(/\d\s?€/);
    await expect(money(page).locator('.bar'), round).toHaveCount(0);
    await page.reload();
  }
});
test('favourites lead to their page, „Favoriten anpassen“ opens the selection', async ({ page }) => {
  await account(page);
  await page.goto('/');
  const favourites = page.getByRole('navigation', { name: 'Favoriten' });
  await expect(favourites.getByRole('link')).toHaveText(['Einkauf', 'Kalender', 'Ausgaben', 'Reisen', 'Sparziele']);
  await expect(favourites.getByRole('link', { name: 'Ausgaben' })).toHaveAttribute('href', '/finanzen?tab=transactions');
  // Handy: alle fünf in einer Reihe, jede mindestens 44 px breit, kein Name abgeschnitten oder getrennt
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const tiles = await favourites.getByRole('link').evaluateAll((links) => links.map((a) => ({
      top: Math.round(a.getBoundingClientRect().top), width: a.getBoundingClientRect().width,
      lines: Math.round(a.lastElementChild!.getBoundingClientRect().height / parseFloat(getComputedStyle(a).lineHeight)),
    })));
    expect(new Set(tiles.map((t) => t.top)).size, `${width}px`).toBe(1);
    expect(Math.min(...tiles.map((t) => t.width)), `${width}px`).toBeGreaterThanOrEqual(44);
    expect(tiles.map((t) => t.lines), `${width}px`).toEqual([1, 1, 1, 1, 1]);
  }
  await page.getByRole('link', { name: 'Favoriten anpassen' }).click();
  await expect(page.getByRole('button', { name: 'Fertig', pressed: true })).toBeVisible();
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

test('what is coming up: payment, chore and passport, each opens its place; the eye hides the amount', async ({ page }) => {
  const upcoming = [
    { kind: 'TRIP', id: null, source_id: 9, title: 'Wien im Herbst', category: null, amount: '900.00', date: '2026-10-15' },
    { kind: 'RULE', id: null, source_id: 4, title: 'Miete', category: 1, amount: '650.00', date: '2026-10-16' },
  ];
  await account(page, {
    finance: { json: { ...finance, overview: { upcoming, warnings: [], trend: [] } } },
    today: { json: { ...today,
      haushalt: { ...today.haushalt, next_task: { id: 12, title: 'Fenster putzen', due_date: '2026-10-17', due_time: null, mine: false } },
      reisen: { ...today.reisen, documents: [{ id: 3, title: 'Reisepass', valid_until: '2026-10-30', expired: false }] } } },
  });
  await page.goto('/');
  await expect(titles(page, 'hints')).toHaveText(['Miete', 'Fenster putzen', 'Kündigen bis: Stromvertrag', 'Reisepass', 'Einkaufsliste']);
  const rows = page.locator('section.hints a');
  await expect(rows.nth(0)).toContainText(/Finanzen · in 2 Tagen · 650,00\s€/);
  await expect(rows.nth(1)).toContainText('Haushalt · in 3 Tagen · noch niemand zugeteilt');
  await expect(rows.nth(1)).toHaveAttribute('href', '/haushalt?tab=aufgaben&task=12');
  await expect(rows.nth(3)).toHaveAttribute('href', '/reisen/dokumente');
  await page.getByRole('button', { name: 'Beträge ausblenden' }).click();
  await expect(rows.nth(0)).not.toContainText('650');
  await rows.nth(0).click();
  await expect(page).toHaveURL(/finanzen\?tab=overview/);
});
test('many overdue tasks never push out the appointment; if only those are left, the oldest comes next', async ({ page }) => {
  const late = [1, 2, 3, 4, 5, 6].map((id) => ({ kind: 'task', id, title: `Alt ${id}`, at: `2026-10-0${id}T00:00:00+02:00`, overdue: true, all_day: true }));
  const items = [...late, today.organisation.items[0]];
  await page.setViewportSize({ width: 390, height: 844 });
  await account(page, { today: { json: { ...today, haushalt: null, organisation: { ...today.organisation, items } } } });
  await page.goto('/');
  await expect(page.locator('.today-row--lead')).toContainText('Zahnarzt');
  await expect(titles(page, 'today')).toHaveText(['Zahnarzt', 'Alt 1', 'Alt 2']);
  await page.getByRole('button', { name: 'Alle anzeigen (7)' }).click();
  await expect(titles(page, 'today')).toHaveCount(7);

  await page.route('**/api/v1/today/**', (r) => r.fulfill({ json: { ...today, haushalt: null, organisation: { ...today.organisation, items: late } } }));
  await page.reload();
  const lead = page.locator('.today-row--lead');
  await expect(lead).toContainText('Alt 1');
  await expect(lead.getByText('überfällig')).toBeVisible();
  await expect(page.getByText('Für heute ist nichts mehr geplant.')).toHaveCount(0);
  await expect(titles(page, 'today')).toHaveText(['Alt 1', 'Alt 2', 'Alt 3']);
});

const down: Reply = { status: 500, json: {} };
test('finance down: the day, the trip and tomorrow stay', async ({ page }) => {
  await account(page, { finance: down });
  await page.goto('/');
  await expect(titles(page, 'today')).toHaveCount(2);
  await expect(money(page)).toHaveCount(0);
  await expect(page.locator('app-trip-pass')).toContainText('Wien');
  await expect(titles(page, 'hints')).toHaveCount(2);
  await expect(titles(page, 'tomorrow')).toHaveCount(2);
  await expect(page.locator('.partial-error')).toBeVisible();
});
test('trips down: budget and deadline stay', async ({ page }) => {
  await account(page, { trips: down });
  await page.goto('/');
  await expect(money(page)).toContainText('übrig');
  await expect(titles(page, 'hints')).toHaveCount(2);
  await expect(page.locator('.partial-error')).toBeVisible();
});
test('today down: hints stay, the day offers a retry', async ({ page }) => {
  await account(page, { today: down });
  await page.goto('/');
  await expect(money(page)).toContainText('übrig');
  await expect(page.locator('app-trip-pass')).toContainText('Wien');
  await expect(page.locator('section.today').getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Morgen' })).toHaveCount(0);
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
  await page.setViewportSize({ width: 1280, height: 800 }); // am Handy zeigt der Tag nur drei Zeilen
  const event = { id: 5, trip_id: 9, trip_title: 'Tokio', title: 'Tempel', at: at(13), time: '20:00', local: true, location: 'Asakusa' };
  await account(page, { today: { json: { ...today,
    reisen: { current: null, upcoming: null, events: [event] },
    subscribed: [{ id: 1, title: 'Herbstferien', context: 'Schule', at: at(0), time: null }],
    tomorrow: { date: '2026-10-15', count: 1, items: [{ domain: 'organisation', kind: 'subscribed', id: 2, title: 'Elternabend', context: 'Schule', time: '19:30' }] },
  } } });
  await page.goto('/');
  // 20:00 in Tokio liegt vor dem Zahnarzt um 14:00 hier
  await expect(titles(page, 'today')).toHaveText(['Tempel', 'Müll rausbringen', 'Zahnarzt', 'Herbstferien']);
  await expect(page.locator('.today-row--lead')).toContainText('20:00');
  await expect(page.locator('.today-row--lead')).toContainText('Reisen · Ortszeit · Tokio · Asakusa');
  await expect(page.locator('.today-row--lead')).toContainText('in 5 Std.');
  await expect(page.locator('section.tomorrow a')).toHaveAttribute('href', /organisation\?tab=calendar/);
  await page.locator('.today-row', { hasText: 'Herbstferien' }).click();
  await expect(page).toHaveURL(/organisation\?tab=calendar/);
});

test('tasks of all three areas can be ticked and undone; read-only stays locked', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 }); // am Handy zeigt der Tag nur drei Zeilen
  const orgTask = { kind: 'task', id: 21, title: 'Steuer abgeben', at: '2026-10-14T00:00:00+02:00', overdue: false, all_day: true };
  const chore = { ...today.haushalt.tasks[0], can_complete: true, recurrence_days: 7, recurrence_months: null };
  const tripTask = (id: number, title: string, can_complete: boolean) => ({ id, trip_id: 9, trip_title: 'Wien', title, due_date: '2026-10-14', due_time: null, overdue: false, can_complete });
  let done = new Set<string>();
  const open = <T extends { title: string }>(rows: T[]) => rows.filter((r) => !done.has(r.title));
  const answer = () => ({ ...today,
    organisation: { ...today.organisation, items: open([orgTask, today.organisation.items[0]]) },
    haushalt: { ...today.haushalt, tasks: open([chore]) },
    reisen: { current: null, upcoming: null, events: [], tasks: open([tripTask(31, 'Koffer holen', true), tripTask(32, 'Hotel zahlen', false)]) } });
  await account(page);
  await page.route('**/api/v1/today/**', (r) => r.fulfill({ json: answer() }));
  const sent: string[] = [];
  const mark = (title: string, on: boolean) => { done = new Set([...done].filter((t) => t !== title)); if (on) done.add(title); };
  await page.route('**/api/v1/haushalt/aufgaben/7/*/', (r) => {
    const undo = r.request().url().includes('rueckgaengig');
    sent.push(`haushalt ${undo ? 'zurück' : 'fertig'} ${r.request().postData()}`);
    mark('Müll rausbringen', !undo);
    return r.fulfill({ json: { id: 7, title: 'Müll rausbringen', last_entry: { id: 77 } } });
  });
  await page.route('**/api/v1/organisation/tasks/bulk/', (r) => {
    const body = r.request().postDataJSON();
    sent.push(`organisation ${body.action} ${body.ids}`);
    mark('Steuer abgeben', body.action === 'complete');
    return r.fulfill({ json: { updated: 1 } });
  });
  await page.route('**/api/v1/reisen/tasks/31/', (r) => {
    const body = r.request().postDataJSON();
    sent.push(`reisen ${body.status}`);
    mark('Koffer holen', body.status === 'DONE');
    return r.fulfill({ json: { id: 31, status: body.status } });
  });
  await page.goto('/');
  await expect(page.locator('.greeting__day')).toHaveText('4 Punkte heute, 1 überfällig');
  await expect(page.getByRole('button', { name: 'Hotel zahlen als erledigt markieren' })).toBeDisabled();
  await expect(page.locator('.task-row', { hasText: 'Hotel zahlen' })).toContainText('Reisen · nur ansehen · Wien');
  await expect(page.locator('.today-row', { hasText: 'Zahnarzt' }).locator('app-done-toggle')).toHaveCount(0);

  for (const title of ['Müll rausbringen', 'Steuer abgeben', 'Koffer holen']) {
    await page.getByRole('button', { name: `${title} als erledigt markieren` }).click();
    // bleibt durchgestrichen stehen, auch wenn der Server sie nicht mehr nennt
    await expect(page.locator('.task-row.is-done', { hasText: title })).toBeVisible();
    await expect(page.getByRole('button', { name: `${title} wieder öffnen` })).toBeEnabled();
  }
  await expect(page.locator('.greeting__day')).toHaveText('2 Punkte heute');
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.locator('.task-row.is-done')).toHaveCount(2);
  for (const title of ['Müll rausbringen', 'Steuer abgeben']) await page.getByRole('button', { name: `${title} wieder öffnen` }).click();
  await expect(page.locator('.task-row.is-done')).toHaveCount(0);
  await expect(page.locator('.greeting__day')).toHaveText('4 Punkte heute, 1 überfällig');
  await expect(titles(page, 'today')).toHaveCount(5);
  expect(sent).toEqual([
    'haushalt fertig {"due_date":"2026-10-13"}', 'organisation complete 21', 'reisen DONE', 'reisen OPEN',
    'haushalt zurück {"completion_id":77}', 'organisation uncomplete 21',
  ]);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(result.violations).toEqual([]);
});
test('ticking the next task: it stays under the finger, a failed tick changes nothing', async ({ page }) => {
  const task = (id: number, title: string) => ({ kind: 'task', id, title, at: '2026-10-14T00:00:00+02:00', overdue: false, all_day: true });
  const org = (...items: unknown[]) => ({ ...today, haushalt: null, organisation: { ...today.organisation, items } });
  let answer = org(task(1, 'Erste'), task(2, 'Zweite'));
  let ok = false;
  await account(page);
  await page.route('**/api/v1/today/**', (r) => r.fulfill({ json: answer }));
  await page.route('**/api/v1/organisation/tasks/bulk/', (r) => {
    if (!ok) return r.fulfill({ status: 500, json: {} });
    answer = org(task(2, 'Zweite'));
    return r.fulfill({ json: { updated: 1 } });
  });
  await page.goto('/');
  const lead = page.locator('.today-row--lead');
  await page.getByRole('button', { name: 'Erste als erledigt markieren' }).click();
  await expect(page.getByText('Das hat nicht geklappt.')).toBeVisible();
  await expect(page.locator('.task-row.is-done')).toHaveCount(0);
  ok = true;
  await page.getByRole('button', { name: 'Erste als erledigt markieren' }).press('Enter');
  await expect(lead).toContainText('Erste');
  await expect(lead).toHaveClass(/is-done/);
  // Tastatur: Der Fokus bleibt am Haken, auch wenn die Zeile danach Platz macht
  await expect(page.getByRole('button', { name: 'Erste wieder öffnen' })).toBeFocused();
  await page.getByRole('button', { name: 'Meldung schließen' }).click();
  await expect(lead).toContainText('Zweite');
  await expect(page.locator('.task-row.is-done')).toContainText('Erste');
  // Die Zeile selbst führt weiter zum Eintrag
  // Die Seite räumt ihre Adresse gleich danach auf (?tab=tasks): deshalb auf den Wechsel selbst warten, nicht nachfragen
  await Promise.all([page.waitForURL(/organisation\?kind=task&id=2/, { waitUntil: 'commit' }), lead.locator('.task-row__open').click()]);
});
test('preferred start view: opening the app leads there, „Heute“ stays reachable, also after a reload', async ({ page }) => {
  await account(page);
  const user = { name: 'Mira', email: 'mira@example.com', start_view: 'all' };
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 't', user } }));
  await page.goto('/');
  await expect(page).toHaveURL(/\/alles$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Alles' })).toBeVisible();
  await page.getByRole('link', { name: 'Heute', exact: true }).filter({ visible: true }).click();
  await expect(page.locator('section.today')).toBeVisible();
  await page.reload();
  await expect(page.locator('section.today')).toBeVisible();
  await expect(page).toHaveURL(/:\d+\/$/);
});
test('settings: the start view is chosen like the appearance, 320 px wide, too', async ({ page }) => {
  await account(page);
  await page.route('**/api/v1/auth/me/', (r) => r.fulfill({ json: { name: 'Mira', email: 'mira@example.com', ...r.request().postDataJSON() } }));
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/einstellungen');
  const plan = page.locator('#startansicht').getByRole('radio', { name: 'Plan' });
  await expect(page.locator('#startansicht').getByRole('radio', { name: 'Heute' })).toBeChecked();
  const saved = page.waitForRequest((r) => r.method() === 'PATCH');
  await plan.click();
  expect((await saved).postDataJSON()).toEqual({ start_view: 'plan' });
  await expect(plan).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const result = await new AxeBuilder({ page }).include('#startansicht').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(result.violations).toEqual([]);
});
test('demo: tick and undo work without an account', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v3'));
  await page.goto('/demo');
  const first = page.locator('section.today app-done-toggle button').first();
  const name = (await first.getAttribute('aria-label'))!.replace(' als erledigt markieren', '');
  await first.click();
  await expect(page.locator('.task-row.is-done')).toContainText(name);
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.locator('.task-row.is-done')).toHaveCount(0);
  await expect(page.getByRole('button', { name: `${name} als erledigt markieren` })).toBeVisible();
});

test('demo has the same parts', async ({ page }) => {
  await page.clock.setFixedTime(NOW); // vor einem Feiertag stünde er aus dem Beispiel-Abo mit unter „Morgen“
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v3'));
  await page.goto('/demo');
  await expect(page.locator('main h2')).toHaveText(['Dein Tag', 'Morgen', 'Budget im Oktober', 'Nächste Reise', 'Im Blick']);
  await expect(page.locator('app-trip-pass')).toContainText('Berlin');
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
      expect(await money(page).locator('.pace').evaluate((el) => el.scrollWidth - el.clientWidth), `${width}px`).toBeLessThanOrEqual(0);
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(result.violations, `${width}px`).toEqual([]);
    }
  });
