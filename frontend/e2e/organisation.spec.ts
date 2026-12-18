import { test, expect, Page } from '@playwright/test';
import { choose, pickTime } from './helpers';
import AxeBuilder from '@axe-core/playwright';

// Organisation V1 (docs/ORGANISATION_V1.md): Kalender · Aufgaben · Notizen.

/** Angemeldet unter /organisation mit nachgebauter API — leeres Konto, keine Demo-Daten. */
async function mockApi(page: Page) {
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 'test' } }));
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 'test', user: { name: 'Mira', email: 'mira@example.com' } } }));
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true } }));
  await page.route('**/api/v1/notifications/**', (r) => r.fulfill({ json: [] }));
  const data: Record<string, any[]> = { events: [], tasks: [], notes: [] };
  const requests: string[] = [];
  let next = 1;
  await page.route('**/api/v1/organisation/**', async (r) => {
    const url = new URL(r.request().url());
    const method = r.request().method();
    requests.push(`${method} ${url.pathname}${url.search}`);
    const parts = url.pathname.split('/').filter(Boolean);
    const resource = parts[3];
    const list = data[resource] ?? [];
    const id = Number(parts[4]);
    if (method === 'POST' && resource === 'tasks' && parts[4] === 'bulk') {
      // Planner Phase 06: Mehrfachaktionen (complete, reopen, update …) wie der Server, ohne Wiederholungslogik
      const body = r.request().postDataJSON();
      const items: { id: number; changes?: Record<string, unknown> }[] = body.items ?? body.ids.map((i: number) => ({ id: i, changes: body.changes }));
      const status: Record<string, string> = { complete: 'DONE', uncomplete: 'OPEN', reopen: 'REOPENED', start: 'IN_PROGRESS' };
      const tasks = items.map(({ id: taskId, changes }) => {
        const item = list.find((x) => x.id === taskId);
        if (body.action === 'update') Object.assign(item, changes);
        else if (status[body.action]) Object.assign(item, { status: status[body.action], completed_at: body.action === 'complete' ? new Date().toISOString() : null });
        return item;
      });
      return r.fulfill({ json: { tasks, deleted: [] } });
    }
    if (method === 'POST') {
      const stamp = new Date().toISOString();
      const body = r.request().postDataJSON();
      if (resource === 'events' && body.ends_at && body.ends_at < body.starts_at) {
        return r.fulfill({ status: 400, json: { ends_at: ['Das Ende liegt vor dem Beginn.'] } });
      }
      const item = { id: next++, project: '', category: 'sonstiges', pinned: false, all_day: false, recurrence: '', ...(resource === 'tasks' ? { status: 'OPEN', priority: 'MEDIUM', tag_ids: [], archived_at: null } : {}), ...(resource === 'notes' ? { body_format: 'markdown', folder_id: null, tag_ids: [], archived_at: null, version: 1 } : {}), ...body, created_at: stamp, updated_at: stamp };
      list.push(item);
      return r.fulfill({ status: 201, json: item });
    }
    if (method === 'PATCH') {
      const item = list.find((x) => x.id === id);
      const { version: _sent, ...changes } = r.request().postDataJSON();
      Object.assign(item, changes, { updated_at: new Date().toISOString() }, item.version ? { version: item.version + 1 } : {});
      return r.fulfill({ json: item });
    }
    if (method === 'DELETE') {
      list.splice(list.findIndex((x) => x.id === id), 1);
      return r.fulfill({ status: 204 });
    }
    if (id) return r.fulfill({ json: list.find((x) => x.id === id) });
    return r.fulfill({ json: list });
  });
  return { data, requests };
}

test('a new account starts on Übersicht, sees five tabs and clean empty states, no demo data', async ({ page }) => {
  await mockApi(page);
  await page.goto('/organisation');
  await expect(page.getByRole('tablist', { name: 'Organisation Ansichten' }).getByRole('tab')).toHaveText(['Übersicht', 'Kalender', 'Aufgaben', 'Notizen', 'Projekte & Ziele']);
  await expect(page.locator('#org-tab-today')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Heute ist nichts geplant' })).toBeVisible();
  await expect(page.getByText('Für heute ist keine Aufgabe fällig.')).toBeVisible();
  await page.getByRole('tab', { name: 'Kalender', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Noch keine Termine' })).toBeVisible();
  await page.getByRole('tab', { name: 'Aufgaben', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Noch keine Aufgaben' })).toBeVisible();
  await page.getByRole('tab', { name: 'Notizen', exact: true }).click();
  await expect(page.getByText('Noch keine Notizen.')).toBeVisible();
  // Planner Phase 03: Projekte & Ziele – Leerzustand, kein Kopfknopf (Anlegen folgt mit der Unterseite)
  await page.getByRole('tab', { name: 'Projekte & Ziele', exact: true }).click();
  await expect(page.getByText('Noch keine Projekte oder Ziele')).toBeVisible();
  await expect(page).toHaveURL(/tab=projects/);
  // Alte Links (Übersicht, Dateien) landen bei Heute
  await page.goto('/organisation?tab=files');
  await expect(page.locator('#org-tab-today')).toHaveAttribute('aria-selected', 'true');
});

test('the calendar loads only the visible range', async ({ page }) => {
  const { requests } = await mockApi(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/organisation?tab=calendar');
  await expect(page.getByRole('heading', { name: 'Noch keine Termine' })).toBeVisible();
  const eventCalls = requests.filter((r) => r.startsWith('GET /api/v1/organisation/events/'));
  expect(eventCalls.length).toBeGreaterThan(0);
  expect(eventCalls.every((r) => /start=\d{4}-\d{2}-\d{2}&end=\d{4}-\d{2}-\d{2}/.test(r))).toBe(true);
});

for (const width of [360, 1440]) {
  test(`events, tasks and notes end to end at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const { data } = await mockApi(page);
    await page.goto('/organisation?tab=calendar');
    const dialog = page.getByRole('dialog');

    // Termin: Ende vor Beginn → Fehler direkt am Feld, Eingaben bleiben
    await page.getByRole('button', { name: 'Termin hinzufügen', exact: true }).first().click();
    await dialog.getByLabel('Titel', { exact: true }).fill('Teammeeting');
    await pickTime(page, dialog.getByLabel('Beginn (optional)', { exact: true }), '10:00');
    await pickTime(page, dialog.getByLabel('Ende (optional)', { exact: true }), '09:00');
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect(dialog.getByText('Das Ende liegt vor dem Beginn.')).toBeVisible();
    await expect(dialog.getByLabel('Titel', { exact: true })).toHaveValue('Teammeeting');
    expect(data['events']).toHaveLength(0);

    // korrigiert und wöchentlich
    await pickTime(page, dialog.getByLabel('Ende (optional)', { exact: true }), '11:00');
    await choose(page, 'Wiederholung', 'Wöchentlich');
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(data['events'][0]).toMatchObject({ title: 'Teammeeting', recurrence: 'weekly', all_day: false });
    await expect(page.locator('.agenda__row')).toContainText(['Teammeeting']);

    // Aufgabe anlegen, suchen, erledigen, unter „Erledigt“ wieder öffnen (Planner Phase 06: Ansichten links)
    await page.getByRole('tab', { name: 'Aufgaben', exact: true }).click();
    const views = page.getByRole('navigation', { name: 'Aufgaben-Ansichten' });
    await views.getByRole('button', { name: /Alle Aufgaben/ }).click();
    await page.getByRole('button', { name: 'Aufgabe hinzufügen', exact: true }).first().click();
    await dialog.getByLabel('Titel', { exact: true }).fill('Präsentation vorbereiten');
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    const rows = page.locator('app-planner-task-row');
    await expect(rows).toContainText(['Präsentation vorbereiten']);
    await page.getByLabel('Aufgaben durchsuchen').fill('steuer');
    await expect(page.getByText('Keine Aufgabe passt zu Suche und Filter.')).toBeVisible();
    await page.getByLabel('Aufgaben durchsuchen').fill('präsent');
    await expect(rows).toHaveCount(1);
    await page.getByLabel('Aufgaben durchsuchen').fill('');
    await page.getByRole('button', { name: 'Präsentation vorbereiten erledigen' }).click();
    await expect(page.getByText('Keine offenen Aufgaben – alles erledigt.')).toBeVisible();
    await views.getByRole('button', { name: /Erledigt/ }).click();
    await page.getByRole('button', { name: 'Präsentation vorbereiten wieder öffnen' }).click();
    await expect(page.getByText('Noch nichts erledigt.')).toBeVisible();
    await views.getByRole('button', { name: /Alle Aufgaben/ }).click();
    await expect(rows).toHaveCount(1);

    // Notiz (Planner Phase 07): Editor statt Dialog, Inhalt genügt, Autosave; als Favorit markieren
    await page.getByRole('tab', { name: 'Notizen', exact: true }).click();
    await page.getByRole('button', { name: 'Notiz erstellen', exact: true }).first().click();
    const editor = page.getByRole('textbox', { name: 'Notizinhalt' });
    await editor.click();
    await page.keyboard.type('Arztfragen');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Blutwerte besprechen');
    await expect(page.getByRole('status').filter({ hasText: /Gespeichert \d/ })).toBeVisible();
    expect(data['notes'][0]).toMatchObject({ body: 'Arztfragen\n\nBlutwerte besprechen', body_format: 'markdown' });
    await page.getByRole('button', { name: 'Als Favorit markieren', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Aus Favoriten entfernen', exact: true })).toBeVisible();
    await expect.poll(() => data['notes'][0].pinned).toBe(true);
    if (width < 900) await page.getByRole('button', { name: 'Notizen', exact: true }).click();
    await expect(page.locator('.nrow .note__title')).toHaveText(['Arztfragen']);

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);

    // Termin löschen mit Bestätigung, ohne Neuladen der Seite
    await page.getByRole('tab', { name: 'Kalender', exact: true }).click();
    await page.locator('.agenda__row', { hasText: 'Teammeeting' }).click();
    await page.getByRole('button', { name: 'Termin löschen', exact: true }).click();
    await page.getByRole('button', { name: 'Ja, löschen', exact: true }).click();
    await expect(page.locator('.agenda__row')).toHaveCount(0);
  });
}

test.describe('demo preview', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('http://localhost:8000/api/**', (route) => route.abort());
  });

  test('tasks: the views and the head button', async ({ page }) => {
    await page.goto('/demo/organisation?tab=tasks');
    await expect(page.locator('.page-heading .primary')).toHaveText(/Aufgabe hinzufügen/);
    const views = page.getByRole('navigation', { name: 'Aufgaben-Ansichten' }).locator('.tnav__views button');
    await expect(views).toHaveText([/Inbox/, /Heute/, /Anstehend/, /Überfällig/, /Alle Aufgaben/, /Erledigt/, /Archiv/]);
    await views.filter({ hasText: 'Überfällig' }).click();
    await expect(page.locator('app-planner-task-row')).toContainText(['Steuerunterlagen sortieren']);
    await views.filter({ hasText: 'Alle Aufgaben' }).click();
    await page.getByRole('button', { name: 'Wiederkehrend', exact: true }).click();
    await expect(page.locator('app-planner-task-row .ptr__title')).toHaveText(['Wochenplanung']);
    // Erledigen rückt die wiederkehrende Aufgabe weiter, sie bleibt offen
    await page.getByRole('button', { name: 'Wochenplanung erledigen' }).click();
    await expect(page.getByText('„Wochenplanung“ erledigt – nächstes Mal wieder dran.')).toBeVisible();
    await expect(page.locator('app-planner-task-row .ptr__title')).toHaveText(['Wochenplanung']);
  });

  test('calendar: Heute, Woche and Monat on the same events', async ({ page }) => {
    // Feste Zeit Mitte des Monats: das Demo-Teammeeting beginnt am Montag dieser Woche — gegen Monatsende lägen
    // sonst nur noch drei Termine im Monatsraster.
    await page.clock.setFixedTime(new Date('2026-10-07T08:30:00'));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/demo/organisation?tab=calendar');
    await page.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(page.locator('.agenda__row')).toContainText(['Zahnarzt', 'Badminton']);
    await page.getByRole('button', { name: 'Woche', exact: true }).click();
    await expect(page.locator('.week__col')).toHaveCount(7);
    await page.getByRole('button', { name: 'Monat', exact: true }).click();
    await expect(page.locator('.cell')).toHaveCount(42);
    // das wöchentliche Teammeeting erscheint an mehreren Tagen
    expect(await page.locator('.cell .ev', { hasText: 'Teammeeting' }).count()).toBeGreaterThan(3);
    expect((await new AxeBuilder({ page }).include('app-org-calendar').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  });

  for (const width of [360, 390, 430, 820, 1440]) {
    test(`every tab fits and is accessible at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/demo/organisation');
      for (const [tab, key] of [['Übersicht', 'today'], ['Kalender', 'calendar'], ['Aufgaben', 'tasks'], ['Notizen', 'notes'], ['Projekte & Ziele', 'projects']]) {
        await page.getByRole('tab', { name: tab, exact: true }).click();
        await expect(page.locator('#org-tab-' + key)).toHaveAttribute('aria-selected', 'true');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(result.violations, tab).toEqual([]);
      }
    });
  }

  test('the agenda lists the whole period: the day, the week by day, the month by day', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/demo/organisation?tab=calendar');
    const cal = page.locator('app-org-calendar');
    await cal.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(cal.locator('.agenda__date')).toHaveCount(0); // ein Tag, keine Tagesgruppen
    await cal.getByRole('button', { name: 'Woche', exact: true }).click();
    await expect(cal.locator('#agenda-h')).toHaveText('Termine dieser Woche');
    // Teammeeting (Montag) steht in der Woche, auch wenn heute ein anderer Tag ist
    await expect(cal.locator('.agenda__row', { hasText: 'Teammeeting' })).toHaveCount(1);
    expect(await cal.locator('.agenda__date').count()).toBeGreaterThan(1);
    await cal.getByRole('button', { name: 'Monat', exact: true }).click();
    await expect(cal.locator('#agenda-h')).toHaveText(/^Termine im /);
    // Vergangene Tage des laufenden Monats sind eingeklappt: die Liste beginnt heute oder später …
    const today = await page.evaluate(() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    const firstDay = async () => (await cal.locator('.agenda__day').first().getAttribute('id'))!.slice('agenda-'.length);
    expect(await firstDay() >= today).toBe(true);
    // … und „Frühere Termine“ holt sie zurück
    const past = cal.getByRole('button', { name: /Frühere Termine/ });
    if (await past.count()) {
      await past.click();
      await expect(past).toHaveCount(0);
      await expect.poll(async () => (await firstDay()) < today).toBe(true);
    }
    expect((await new AxeBuilder({ page }).include('app-org-calendar').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  });

  test('the jump-back button follows the view: current day, week or month', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/demo/organisation?tab=calendar');
    const cal = page.locator('app-org-calendar');
    const jump = cal.locator('.today-btn');
    for (const [view, step, label] of [
      ['Tag', 'Nächster Tag', 'Aktueller Tag'],
      ['Woche', 'Nächste Woche', 'Aktuelle Woche'],
      ['Monat', 'Nächster Monat', 'Aktueller Monat'],
    ]) {
      await cal.getByRole('button', { name: view, exact: true }).click();
      await expect(jump).toHaveCount(0); // im aktuellen Zeitraum kein Knopf
      await cal.getByRole('button', { name: step }).click();
      await expect(jump).toHaveText(label);
      await jump.click();
      await expect(jump).toHaveCount(0);
    }
  });

  test('day, week and month share one date', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/demo/organisation?tab=calendar');
    const cal = page.locator('app-org-calendar');
    await cal.getByRole('button', { name: 'Monat', exact: true }).click();
    const current = await cal.locator('#cal-title').innerText();
    // Zwei Monate vor: der 1. des nächsten Monats kann noch in der laufenden Woche liegen (z. B. 1. November an einem
    // Sonntag), dann gäbe es zu Recht keinen Knopf „Aktuelle Woche“
    await cal.getByRole('button', { name: 'Nächster Monat' }).click();
    await expect(cal.locator('#cal-title')).not.toHaveText(current);
    const next = await cal.locator('#cal-title').innerText();
    await cal.getByRole('button', { name: 'Nächster Monat' }).click();
    await expect(cal.locator('#cal-title')).not.toHaveText(next);
    const title = await cal.locator('#cal-title').innerText(); // z. B. „Dezember 2026“
    // In die Woche: die Woche des 1. dieses Monats, nicht die aktuelle
    await cal.getByRole('button', { name: 'Woche', exact: true }).click();
    await expect(cal.locator('.today-btn')).toHaveText('Aktuelle Woche');
    await cal.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(cal.locator('#cal-title')).toContainText(title.split(' ')[0]); // derselbe Monat
    await cal.getByRole('button', { name: 'Monat', exact: true }).click();
    await expect(cal.locator('#cal-title')).toHaveText(title);
    // Zurück in den aktuellen Monat → Tag ist heute
    await cal.locator('.today-btn').click();
    await cal.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(cal.locator('.today-btn')).toHaveCount(0);
  });

  test('Heute: the day in the hero, the day line with free time, tasks due today', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/demo/organisation');
    await expect(page.locator('#org-tab-today')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.day-hero__title')).toHaveText(/Termin|Aufgabe|nichts geplant/);
    await expect(page.getByRole('heading', { name: 'Heute', exact: true })).toBeVisible();
    // freie Zeit antippen = an diesem Tag einen Termin eintragen
    const free = page.locator('.line__free').first();
    if (await free.count()) {
      await free.click();
      await expect(page.getByRole('dialog').getByRole('heading', { name: 'Termin hinzufügen' })).toBeVisible();
    }
  });

  test('tasks: view and sort order are remembered', async ({ page }) => {
    await page.goto('/demo/organisation?tab=tasks');
    await page.getByRole('navigation', { name: 'Aufgaben-Ansichten' }).getByRole('button', { name: /Anstehend/ }).click();
    await page.getByLabel('Sortieren nach').selectOption('priority');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Anstehend', level: 2 })).toBeVisible();
    await expect(page.getByLabel('Sortieren nach')).toHaveValue('priority');
  });

  test('notes: quick capture saves a line without opening the editor', async ({ page }) => {
    await page.goto('/demo/organisation?tab=notes');
    await expect(page.getByRole('navigation', { name: 'Notiz-Ansichten' })).toBeVisible();
    await page.getByLabel('Schnell notieren').fill('Paket bei Nachbarn abholen');
    await page.getByLabel('Schnell notieren').press('Enter');
    await expect(page.getByRole('textbox', { name: 'Notizinhalt' })).toHaveCount(0);
    await expect(page.locator('.note__title').filter({ hasText: 'Paket bei Nachbarn abholen' })).toBeVisible();
    await expect(page.getByLabel('Schnell notieren')).toHaveValue('');
  });

  test('mobile: the day agenda is the start view, with a week strip instead of a time grid', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/demo/organisation?tab=calendar');
    // Planner Phase 05: am Handy ist die Tagesagenda die Startansicht, darüber ein kompakter Wochenstreifen
    await expect(page.getByRole('button', { name: 'Tag', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('app-org-time-grid')).toHaveCount(0);
    await expect(page.locator('.strip__day')).toHaveCount(7);
    const strip = (await page.locator('.strip').boundingBox())!;
    const agenda = (await page.locator('.agenda').boundingBox())!;
    expect(strip.y).toBeLessThan(agenda.y);
  });
});

// Monatsansicht: ein Klick auf einen Tag legt direkt einen Termin an diesem Tag an — das Datum steht fest.
test('month view: clicking a day with events opens the day sheet, from there more events can be added', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/organisation?tab=calendar');
  await page.getByRole('button', { name: 'Monat', exact: true }).click();
  const d = new Date();
  d.setDate(d.getDate() + 3);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const label = d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  // Tag aus dem aktuellen Monat (bei Monatsende ggf. der nächste Monat)
  if (d.getMonth() !== new Date().getMonth()) await page.getByRole('button', { name: 'Nächster Monat' }).click();
  // .is-outside sitzt an der Zelle selbst (Tage des Vor-/Folgemonats im Raster) — daher :not() statt hasNot
  await page.locator('.month .cell:not(.is-outside)').filter({ has: page.locator('.cell__num', { hasText: new RegExp(`^${d.getDate()}$`) }) }).first().click();

  // Tagesblatt: in der Demo liegt in 3 Tagen der „Behördentermin“
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Behördentermin');
  // Anzahl je nach Wochentag (montags kommt das wöchentliche „Teammeeting“ dazu)
  await expect(dialog.locator('.ds__count')).toHaveText(/^\d+ Termine?$/);
  const before = parseInt((await dialog.locator('.ds__count').innerText()).trim(), 10);
  await dialog.getByRole('button', { name: 'Termin an diesem Tag' }).click();
  await expect(dialog.getByRole('heading', { name: 'Termin hinzufügen' })).toBeVisible();
  const date = dialog.getByLabel('Datum', { exact: true });
  await expect(date).toBeDisabled();
  await expect(date).toContainText(label);
  await expect(dialog).toContainText('Im Kalender gewählt');
  await expect(dialog.locator('#entry-title')).toBeFocused();

  await dialog.locator('#entry-title').fill('Elternabend');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  // Zurück im Tagesblatt — jetzt mit einem Termin mehr, bereit für den nächsten
  await expect(dialog.locator('.ds__count')).toHaveText(`${before + 1} Termine`);
  await expect(dialog).toContainText('Elternabend');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(`#agenda-${iso}`)).toContainText('Elternabend');

  // Über „Termin hinzufügen“ oben bleibt das Datum frei wählbar.
  await page.getByRole('button', { name: 'Termin hinzufügen' }).first().click();
  await expect(page.getByRole('dialog').getByLabel('Datum', { exact: true })).toBeEnabled();
});

test('week view: an empty day opens "Termin hinzufügen" directly, the free column area adds an event', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/organisation?tab=calendar');
  await page.getByRole('button', { name: 'Woche', exact: true }).click();
  // In der Demo hat nicht jeder Tag Termine — der erste leere Tag öffnet direkt den Termin-Dialog
  await expect(page.locator('.week__ev').first()).toBeVisible();
  const heads = page.locator('.week__head');
  const cols = page.locator('.week__col');
  let empty = -1;
  // Die Demo-Termine hängen am heutigen Datum; ist jeder Tag dieser Woche belegt, in den nächsten Wochen suchen.
  for (let week = 0; week < 4 && empty < 0; week++) {
    if (week) {
      // Erst zählen, wenn die neue Woche dasteht: 7 Spalten gibt es auch schon in der alten Woche
      const before = await page.locator('#cal-title').textContent();
      await page.getByRole('button', { name: 'Nächste Woche' }).click();
      await expect(page.locator('#cal-title')).not.toHaveText(before ?? '');
      await expect(cols).toHaveCount(7);
    }
    // Leer heißt auch ohne ganztägigen Eintrag (Fristen aus Projekte & Ziele, Planner Phase 09)
    const allDay = page.locator('.tg__alldaylist');
    for (let i = 0; i < 7; i++) {
      const allDayCount = (await allDay.count()) ? await allDay.nth(i).locator('li').count() : 0;
      if (!(await cols.nth(i).locator('.week__ev').count()) && !allDayCount) { empty = i; break; }
    }
  }
  expect(empty).toBeGreaterThanOrEqual(0);
  await heads.nth(empty).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Termin hinzufügen' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.week__add').first().click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Termin hinzufügen' })).toBeVisible();
});

test('Kalender: ein mehrtägiger Termin ist ein Balken – ein Klick auf einen mittleren Tag öffnet genau diesen Tag', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/demo/organisation?tab=calendar');
  await page.getByRole('button', { name: 'Monat', exact: true }).click();
  const spans = page.locator('.month .cell:not(.is-outside) .ev--span');
  const mids = page.locator('.month .cell:not(.is-outside) .ev--mid');
  // Die Demo-Reise (Berlin, drei Tage) liegt relativ zu heute (ca. 12 Tage voraus) und kann über den Monatswechsel
  // laufen (z. B. 30.12.–1.1.): der Monat mit dem mittleren Tag zählt, sonst der nächste
  await page.locator('.month').waitFor();
  if ((await mids.count()) === 0) await page.getByRole('button', { name: 'Nächster Monat' }).click();
  await expect(mids.first()).toBeVisible();
  // Balken über mindestens Anfang/Mitte – den Rest kann der Monatswechsel abschneiden
  const days = await spans.evaluateAll((els) => els.map((e) => e.closest('.cell')!.querySelector('.cell__num')!.textContent!.trim()));
  expect(days.length).toBeGreaterThanOrEqual(2);
  const middle = page.locator('.month .cell:not(.is-outside)').filter({ has: page.locator('.ev--mid') }).first();
  const number = (await middle.locator('.cell__num').textContent())!.trim();
  await middle.scrollIntoViewIfNeeded();
  const box = (await middle.locator('.ev--mid').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('#day-sheet-h')).toContainText(`${number}.`);
});

test('Kalender am Handy: die wischbare Filterzeile zeigt mit weichem Rand, dass noch Kalender folgen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/organisation?tab=calendar');
  const row = page.locator('.cal-filter');
  await expect(row).toHaveClass(/fade-end/);
  await expect(row).not.toHaveClass(/fade-start/);
  await row.screenshot({ path: 'test-results/kalender-filter-anfang.png' });
  await row.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect(row).toHaveClass(/fade-start/);
  await expect(row).not.toHaveClass(/fade-end/);
  // alle Filter bleiben per Tastatur erreichbar (echte Knöpfe, nichts versteckt)
  await expect(row.getByRole('button', { name: 'Kalender teilen' })).toBeVisible();
});
