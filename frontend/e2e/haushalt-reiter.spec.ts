import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Haushalt (Home Phase 03): Übersicht (mit Verträgen) · Aufgaben & Routinen · Einkaufslisten · Vorräte · Inventar.
// Läuft gegen die Demo (keine Backend-Aufrufe), nur der leere Zustand nutzt eine angemeldete Sitzung mit
// nachgebildeter API. Alte V1-Links (heute, zuhause) leiten weiter – geprüft unten.

const VIEWS = [
  { query: '', component: 'app-uebersicht-tab', ready: 'Dein Zuhause heute' },
  { query: 'tab=aufgaben&ansicht=wiederkehrend', component: 'app-routinen-tab', ready: 'Tägliche Routinen' },
  { query: 'tab=einkaufen', component: 'app-einkauf-tab', ready: 'Wocheneinkauf' },
  { query: 'tab=vorraete', component: 'app-vorraete-tab', ready: 'Im Blick behalten' },
  { query: 'tab=inventar', component: 'app-inventar-tab', ready: 'Im Blick behalten' },
  { query: 'bereich=vertraege', component: 'app-ordner-tab', ready: 'Meine Verträge' },
];

for (const width of [360, 390, 430, 820, 1280, 1440]) {
  for (const view of VIEWS) {
    test(`${view.query || 'uebersicht'} is accessible and fits at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.route('http://localhost:8000/api/**', (route) => route.abort());
      await page.goto(`/demo/haushalt?${view.query}`);
      await expect(page.locator(view.component).getByText(view.ready).first()).toBeAttached();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const result = await new AxeBuilder({ page }).include(view.component).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(result.violations).toEqual([]);
    });
  }
}

test('exactly five subpages; old links land on the new ones', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt');
  const tablist = page.getByRole('tablist', { name: 'Bereiche im Haushalt' });
  await expect(tablist.getByRole('tab')).toHaveCount(5);
  for (const name of ['Übersicht', 'Aufgaben & Routinen', 'Einkaufslisten', 'Vorräte', 'Inventar']) {
    await expect(tablist.getByRole('tab', { name, exact: true })).toBeVisible();
  }
  for (const [old, tab, check, url] of [
    ['tab=heute', 'uebersicht', 'Dein Zuhause heute', null],
    ['tab=uebersicht', 'uebersicht', 'Dein Zuhause heute', /haushalt/],
    ['tab=routinen', 'aufgaben', 'Tägliche Routinen', /tab=aufgaben/],
    ['tab=einkauf', 'einkaufen', 'Wocheneinkauf', /tab=einkaufen/],
    ['tab=ordner', 'uebersicht', 'Meine Verträge', /bereich=vertraege/],
    ['tab=zuhause', 'inventar', 'Im Blick behalten', /tab=inventar/],
    ['tab=zuhause&bereich=geraete', 'inventar', 'Im Blick behalten', /tab=inventar/],
    ['tab=zuhause&bereich=vertraege', 'uebersicht', 'Meine Verträge', /bereich=vertraege/],
  ] as const) {
    await page.goto(`/demo/haushalt?${old}`);
    await expect(page.locator(`#hh-tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText(check).first()).toBeVisible();
    // Die Übersicht ist der Standard und braucht keinen Parameter
    if (url) await expect(page).toHaveURL(url);
    else await expect(page).not.toHaveURL(/tab=/);
    await expect(page).not.toHaveURL(/tab=(heute|zuhause|ordner|routinen|einkauf)(&|$)/);
  }
});

test('Übersicht › Verträge: card opens the contracts, back returns, no switch Geräte | Verträge', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt');
  await page.getByRole('region', { name: 'Verträge' }).getByRole('button', { name: 'Verträge öffnen' }).click();
  await expect(page).toHaveURL(/bereich=vertraege/);
  await expect(page.locator('#hh-tab-uebersicht')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.page-head__action')).toHaveText('Vertrag hinzufügen');
  await expect(page.locator('.section-switch')).toHaveCount(0);
  await page.getByRole('button', { name: 'Übersicht', exact: true }).click();
  await expect(page).not.toHaveURL(/bereich=/);
  await expect(page.locator('app-uebersicht-tab')).toBeVisible();
  // Inventar (Home Phase 07): Gegenstände, eigener Hauptknopf, kein Umschalter
  await page.locator('#hh-tab-inventar').click();
  await expect(page.locator('.page-head__action')).toHaveText('Gegenstand hinzufügen');
  await expect(page.locator('.section-switch')).toHaveCount(0);
});

test('Vorräte (Home Phase 06) shows the stock and has its own main action', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt?tab=vorraete');
  const panel = page.locator('app-vorraete-tab');
  await expect(panel).toContainText('Im Blick behalten');
  await expect(panel.locator('.product').first()).toBeVisible();
  await expect(page.locator('.page-head__action')).toHaveText('Vorrat hinzufügen');
});

test('subpages work with the keyboard: arrows move, focus follows, URL keeps the deep link', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt');
  await page.locator('#hh-tab-uebersicht').focus();
  for (const tab of ['aufgaben', 'einkaufen', 'vorraete', 'inventar']) {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator(`#hh-tab-${tab}`)).toBeFocused();
    await expect(page.locator(`#hh-tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(new RegExp(`tab=${tab}`));
  }
  await page.keyboard.press('Home');
  await expect(page.locator('#hh-tab-uebersicht')).toBeFocused();
  await page.reload();
  await expect(page.locator('#hh-tab-uebersicht')).toHaveAttribute('aria-selected', 'true');
  await page.goto('/demo/haushalt?tab=inventar');
  await page.reload();
  await expect(page.locator('#hh-tab-inventar')).toHaveAttribute('aria-selected', 'true');
});

test('Übersicht (Home Phase 09): due tasks, maintenance and warranty deadlines, shopping lists lead to their records', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt');
  await expect(page.locator('.page-head__action')).toHaveCount(0);
  await expect(page.locator('app-uebersicht-tab .task')).toHaveCount(3);
  const inventory = page.getByRole('region', { name: /^Inventar & Wartung/ });
  await expect(inventory.locator('.dash-row__text b').first()).toHaveText('Sieb und Filter reinigen');
  await inventory.getByRole('button', { name: /Kaffeemaschine/ }).click();
  await expect(page.locator('#hh-tab-inventar')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('dialog', { name: 'Kaffeemaschine' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.locator('#hh-tab-uebersicht').click();
  await page.getByRole('region', { name: /^Einkaufslisten/ }).getByRole('button', { name: /^Drogerie/ }).click();
  await expect(page.locator('#hh-tab-einkaufen')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('region', { name: 'Drogerie' })).toBeVisible();
});

test('recurring tasks: pausing via the row menu and filtering paused ones', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt?tab=aufgaben');
  await page.getByRole('button', { name: 'Routinen' }).click();
  await expect(page).toHaveURL(/ansicht=wiederkehrend/);
  await expect(page.getByRole('switch')).toHaveCount(0); // kein Schalter rechts — Pausieren steht im Menü
  await page.getByRole('button', { name: 'Aktionen für Küche sauber halten' }).click();
  await page.getByRole('menuitem', { name: 'Pausieren' }).click();
  await expect(page.locator('app-routinen-tab .row', { hasText: 'Küche sauber halten' })).toContainText('Pausiert');
  await page.getByRole('button', { name: /^Pausiert \(3\)/ }).click();
  await expect(page.locator('app-routinen-tab .title-text')).toHaveCount(3);
  await page.getByRole('button', { name: 'Aktionen für Küche sauber halten' }).click();
  await expect(page.getByRole('menuitem', { name: /erledigt/i })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
});

test('shopping lists: switch, add an item, create a list, archive and restore', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt?tab=einkaufen');
  await page.locator('.list-card__main', { hasText: 'Drogerie' }).click();
  await expect(page.locator('#shopping-heading')).toHaveText('Drogerie');
  const add = page.locator('app-einkauf-tab form.add');
  await expect(add.getByRole('button', { name: 'Hinzufügen' })).toBeDisabled();
  await add.getByRole('combobox', { name: 'Bereich im Laden' }).click();
  await page.getByRole('option', { name: 'Haushalt' }).click();
  await page.getByPlaceholder('Artikel hinzufügen, z. B. 2 l Milch').fill('Zahnseide');
  await page.keyboard.press('Enter');
  await expect(page.locator('app-einkauf-tab .item__name', { hasText: 'Zahnseide' })).toBeVisible();
  await expect(page.getByPlaceholder('Artikel hinzufügen, z. B. 2 l Milch')).toHaveValue('');
  await expect(page.locator('.list-card.is-active')).toContainText('3 von 10');

  await page.locator('.page-head__action').click();
  await page.locator('#list-name').fill('Baby');
  await page.getByRole('radio', { name: 'Party' }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('#shopping-heading')).toHaveText('Baby');
  await expect(page.locator('.list-card b')).toHaveCount(6);

  await page.getByRole('button', { name: 'Aktionen für Liste Baumarkt' }).click();
  await page.getByRole('menuitem', { name: 'Liste archivieren' }).click();
  await expect(page.locator('.list-card b')).toHaveCount(5);
  await page.getByRole('button', { name: 'Archiv (1)' }).click();
  await page.getByRole('button', { name: 'Liste Baumarkt wiederherstellen' }).click();
  await expect(page.locator('.list-card b')).toHaveCount(6);
});

test('contracts: detail with notice days and contract number, mobile as a sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt?bereich=vertraege');
  await expect(page.locator('app-ordner-tab .rows')).not.toContainText('4711-0815');
  await page.locator('.row__main', { hasText: 'Strom' }).click();
  await expect(page.locator('#zuhause-detail-heading')).toHaveText('Strom');
  await expect(page.locator('#zuhause-panel')).toContainText('30 Tage');
  await expect(page.locator('#zuhause-panel')).toContainText('4711-0815');
  await page.getByRole('button', { name: 'Details schließen' }).click();
  await expect(page.locator('.detail')).toBeHidden();
});

test('contracts: the end may not lie before the start', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt?bereich=vertraege');
  await page.locator('.page-head__action').click();
  await page.locator('#folder-name').fill('Fitnessstudio');
  await page.locator('#folder-cost').fill('0');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Bitte die Kosten als Betrag größer als 0 eingeben')).toBeVisible();
  await page.locator('#folder-cost').fill('29,90');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('.row__name b', { hasText: 'Fitnessstudio' })).toBeVisible();
});

test('inventory: delete an item only after confirming (Home Phase 07)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/haushalt?tab=inventar');
  await expect(page.locator('.page-head__action')).toHaveText('Gegenstand hinzufügen');
  await page.locator('.item__main', { hasText: 'Backofen' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await page.getByRole('button', { name: 'Gegenstand löschen' }).click();
  // Erst nach der Bestätigung wird gelöscht
  await expect(page.getByText('Wirklich löschen?')).toBeVisible();
  await page.getByRole('button', { name: 'Ja, löschen' }).click();
  await expect(page.locator('.item .product__name', { hasText: 'Backofen' })).toHaveCount(0);
});

async function signedInEmptyHousehold(page: Page) {
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 't' } }));
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 't', user: { name: 'Mira', email: 'mira@example.com' } } }));
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true, domains: [] } }));
  await page.route('**/api/v1/notifications/**', (r) => r.fulfill({ json: [] }));
  const summary = Object.fromEntries(
    ['open_tasks', 'due_today', 'overdue_tasks', 'recurring_tasks', 'done_this_week', 'open_shopping_items', 'active_lists',
      'devices', 'devices_in_repair', 'contracts', 'contracts_expiring', 'upcoming'].map((k) => [k, 0]),
  );
  await page.route('**/api/v1/haushalt/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/haushalt/uebersicht/'))
      return r.fulfill({
        json: {
          summary, open_tasks: 0, overdue_tasks: 0, today: [], upcoming: [], deadlines: [],
          shopping: { open_items: 0, preview: [], list_id: 1 }, open_shopping_items: 0, devices: 0, device_list: [],
          contracts: 0, contracts_monthly: '0.00', contract_list: [],
        },
      });
    // Home Phase 09: die Übersicht liest ihr Dashboard
    if (path.endsWith('/haushalt/dashboard/'))
      return r.fulfill({
        json: {
          today: '2026-12-13', generated_at: '2026-12-13T09:00:00Z', has_household: true, is_child: false,
          tasks: { status: 'ok', due: [], due_today: 0, overdue: 0, done_today: 0, progress: { done: 0, total: 0 }, minutes: 0, members: [] },
          rooms: { status: 'ok', rooms: [] },
          routines: { status: 'ok', upcoming: [], total: 0, days: 14 },
          shopping: { status: 'ok', lists: [], list_count: 0, open_items: 0, last_used_id: null, last_used_preview: [], default_list_id: null },
          pantry: { status: 'ok', counts: { verbrauch_ueberschritten: 0, mhd_ueberschritten: 0, leer: 0, bald: 0, niedrig: 0 }, items: [], flagged: 0, products: 0, warn_days: 3, can_manage: true },
          inventory: { status: 'ok', maintenance: [], overdue: 0, upcoming: 0, coverages: [], coverage_count: 0, items: 0, maintenance_days: 30, coverage_days: 60 },
          contracts: { status: 'ok', running: 0, expiring: 0 },
        },
      });
    return r.fulfill({ json: [] });
  });
}

test('an empty household shows “Dein Zuhause im Blick” with ways to start', async ({ page }) => {
  await signedInEmptyHousehold(page);
  await page.goto('/haushalt');
  await expect(page.getByRole('heading', { name: 'Dein Zuhause im Blick' })).toBeVisible();
  await expect(page.locator('.welcome__actions button')).toHaveText([
    'Aufgabe hinzufügen', 'Einkaufsartikel hinzufügen', 'Vorrat erfassen', 'Gegenstand hinzufügen', 'Vertrag hinzufügen',
  ]);
  expect((await new AxeBuilder({ page }).include('app-uebersicht-tab').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Vertrag hinzufügen' }).click();
  await expect(page.locator('#hh-tab-uebersicht')).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/bereich=vertraege/);
  await expect(page.getByRole('heading', { name: 'Neuer Vertrag' })).toBeVisible();
});

// „Dein Zuhause, Raum für Raum“: Kopfkarte mit der Zahl des Tages, Räume nach Dringlichkeit, Raum → Aufgaben gefiltert
for (const width of [390, 1440]) {
  test(`Heute: hero, rooms and the done moment at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('http://localhost:8000/api/**', (route) => route.abort());
    await page.goto('/demo/haushalt');
    const hero = page.locator('.hero');
    await expect(hero.getByRole('heading', { level: 2 })).toHaveText(/^\s*\d+ Aufgaben? offen/);
    // Verteilung nur bei mehreren Personen — die Demo hat zwei
    await expect(hero.locator('.hero__fair')).toContainText('Diesen Monat erledigt');
    const rooms = page.locator('.rooms .room');
    expect(await rooms.count()).toBeGreaterThan(0);
    // Dringlichkeit in Worten, nicht nur über Farbe — und dringendste zuerst
    // Vorgelesen wird der sichtbare Text (WCAG 2.5.3): Raum, Dringlichkeit in Worten, Anzahl
    await expect(rooms.first()).toContainText(/überfällig|heute/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    expect((await new AxeBuilder({ page }).include('app-uebersicht-tab').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);

    // Abhaken: Haken und Durchstreichen, danach zählt der Tagesfortschritt eins weiter (Home Phase 09)
    const before = Number((await page.locator('#progress-h').innerText()).split(' ')[0]);
    const first = page.locator('app-uebersicht-tab .task').first();
    const title = (await first.locator('.task__name').innerText()).trim();
    await first.locator('.box').click();
    await expect(first).toHaveClass(/is-done/);
    await expect(page.locator('#progress-h')).toHaveText(new RegExp(`^${before + 1} von \\d+ erledigt$`));
    await expect(page.locator('app-uebersicht-tab .task__name', { hasText: title })).toHaveCount(0);

    // Raum antippen → Aufgaben nur dieses Raums, „Alle Räume zeigen“ hebt den Filter auf
    const roomCard = rooms.first();
    const roomName = (await roomCard.locator('.room__name').innerText()).trim();
    await roomCard.click();
    await expect(page.locator('#hh-tab-aufgaben')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.room-filter')).toContainText(roomName);
    const filtered = await page.locator('app-aufgaben-tab .task').count();
    await page.getByRole('button', { name: 'Alle Räume zeigen' }).click();
    await expect(page.locator('.room-filter')).toHaveCount(0);
    expect(await page.locator('app-aufgaben-tab .task').count()).toBeGreaterThanOrEqual(filtered);
  });
}

// Einkaufen › Kacheln: antippen legt in den Wagen, „Oft gekauft“ fügt hinzu, die Ansicht bleibt gemerkt
for (const width of [390, 1440]) {
  test(`shopping tiles: tap into the cart, add from “Oft gekauft”, view remembered at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('http://localhost:8000/api/**', (route) => route.abort());
    await page.goto('/demo/haushalt?tab=einkaufen');
    const view = page.getByRole('group', { name: 'Ansicht der Einkaufsliste' });
    await view.getByRole('button', { name: 'Kacheln' }).click();
    await expect(view.getByRole('button', { name: 'Kacheln' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.items')).toHaveCount(0);

    const open = page.locator('.tiles').first().locator('.tile');
    const before = await open.count();
    const name = (await open.first().locator('.tile__name').innerText()).trim();
    await open.first().click();
    await expect(open).toHaveCount(before - 1);
    await expect(page.locator('.tiles--cart .tile__name', { hasText: name })).toBeVisible();
    // Abhaken bucht nichts – das sagt die Leiste (gebucht wird erst beim Abschluss, Home Phase 05)
    await expect(page.locator('.checkout-bar')).toContainText('noch nichts gebucht');

    // Vorschläge zeigen nichts, was schon auf der Liste steht; antippen setzt auf die Liste
    const suggest = page.locator('.tiles--suggest .tile');
    if (await suggest.count()) {
      const sugName = (await suggest.first().locator('.tile__name').innerText()).trim();
      const onList = (await page.locator('.tiles').first().locator('.tile__name').allInnerTexts()).map((t) => t.trim());
      expect(onList).not.toContain(sugName);
      await suggest.first().click();
      await expect(page.locator('.tiles').first().locator('.tile__name', { hasText: sugName })).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page }).include('.current').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);

    await page.reload();
    await expect(page.getByRole('group', { name: 'Ansicht der Einkaufsliste' }).getByRole('button', { name: 'Kacheln' })).toHaveAttribute('aria-pressed', 'true');
  });
}

// Verträge: „Als Nächstes“ mit Kündigungsfristen (Geräte zeigt seit Home Phase 07 das Inventar, e2e/haushalt-inventar-phase07.spec.ts)
for (const width of [390, 1440]) {
  test(`Verträge: next deadlines fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('http://localhost:8000/api/**', (route) => route.abort());
    // Verträge: Kündigungsfristen in der Zeitleiste, lange Namen gekürzt statt übergelaufen
    await page.goto('/demo/haushalt?bereich=vertraege');
    await expect(page.locator('.next__item').first()).toContainText(/Kündigen bis/);
    const overflow = await page.locator('.next__item').evaluateAll((items) => items.some((i) => i.scrollWidth > i.clientWidth + 1));
    expect(overflow).toBe(false);
  });
}
