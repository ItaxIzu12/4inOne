import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Planner Phase 09 (docs/planner/09-time-coordination.md): Fristen aus Projekte & Ziele im Kalender und unter
// „Demnächst“ (berechnet, nie gespeichert – darum keine Duplikate), verknüpfte Reise/Sparziel an Projektkarte und
// Übersicht über die Connection Engine, nachgebauter Server (Zeitraum, Fehler), Handy und Barrierefreiheit.
// Demo-Daten relativ zu „heute“ = 10.12.2026: Meilenstein „Umzugsfirma gebucht“ am 15.12., Zieldatum „Umzug
// vorbereiten“ am 30.12., Sparziel „Wohnung“ mit dem Umzug verknüpft.

async function openDemo(page: Page, path = '/demo/organisation', width = 1440) {
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
  await page.setViewportSize({ width, height: 1000 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.addInitScript(() => {
    localStorage.removeItem('4io-org-projekte-ansicht');
    localStorage.removeItem('4io-org-kalender-filter');
  });
  await page.goto(path);
}
const agendaRow = (page: Page, title: string) => page.locator('.agenda__row', { hasText: title });
const detailTitle = (page: Page) => page.locator('#pd-title');

test('Kalender: Meilenstein und Zieldatum als Frist mit Fahne, eigene Herkunft im Filter, Klick öffnet das Projekt', async ({ page }) => {
  await openDemo(page, '/demo/organisation?tab=calendar');
  await page.getByRole('button', { name: 'Monat', exact: true }).click();
  const cell = page.locator('.cell', { hasText: 'Umzugsfirma gebucht' }).first();
  await expect(cell.locator('.ev.is-deadline .ev__icon')).toBeVisible();
  await expect(page.locator('.ev.is-deadline', { hasText: 'Umzug vorbereiten' })).toBeVisible(); // Zieldatum 30.12.

  const row = agendaRow(page, 'Umzugsfirma gebucht');
  await expect(row).toContainText('Meilenstein · Umzug vorbereiten');
  await expect(row).toContainText('Projekt öffnen');

  // Herkunft „Projekte & Ziele“ aus- und wieder einblenden
  await page.locator('.filter-btn').click();
  await page.locator('.filters__chip', { hasText: 'Projekte & Ziele' }).click();
  await expect(row).toHaveCount(0);
  await page.locator('.filters__chip', { hasText: 'Projekte & Ziele' }).click();
  await expect(row).toBeVisible();

  await row.click();
  await expect(page).toHaveURL(/tab=projects/);
  await expect(detailTitle(page)).toHaveValue('Umzug vorbereiten');
});

test('Fristen folgen dem Projekt: abgehakt verschwindet der Meilenstein aus dem Kalender, das Zieldatum steht genau einmal', async ({ page }) => {
  await openDemo(page, '/demo/organisation?tab=projects');
  await page.locator('.ppc__open', { hasText: 'Umzug vorbereiten' }).click();
  await page.getByRole('checkbox', { name: /Umzugsfirma gebucht/ }).click();
  await expect(page.getByRole('checkbox', { name: /Umzugsfirma gebucht/ })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('tab', { name: 'Kalender' }).click();
  await page.getByRole('button', { name: 'Monat', exact: true }).click();
  await expect(agendaRow(page, 'Ummelden beim Bürgeramt').or(page.locator('.ev', { hasText: 'Umzug vorbereiten' })).first()).toBeVisible();
  await expect(agendaRow(page, 'Umzugsfirma gebucht')).toHaveCount(0);
  await expect(page.locator('.ev', { hasText: 'Umzugsfirma gebucht' })).toHaveCount(0);
  // Zieldatum: genau ein Eintrag (keine Kopie neben einem alten)
  await expect(page.locator('.ev.is-deadline', { hasText: 'Umzug vorbereiten' })).toHaveCount(1);
});

test('Übersicht: Meilenstein unter „Demnächst“ öffnet das Projekt; Projekt-Block zeigt das verknüpfte Sparziel', async ({ page }) => {
  await openDemo(page);
  const soon = page.locator('section', { has: page.locator('#soon-h') });
  const item = soon.locator('.soon__item', { hasText: 'Umzugsfirma gebucht' });
  await expect(item).toContainText('Meilenstein · Umzug vorbereiten');
  await expect(item).toContainText('in 5 Tagen');

  const projects = page.locator('section', { has: page.locator('#proj-h') });
  const umzug = projects.locator('.proj__item', { hasText: 'Umzug vorbereiten' });
  await expect(umzug.locator('app-link-hints')).toContainText('Wohnung');
  await expect(umzug.locator('app-link-hints')).toContainText('verknüpft mit');

  await item.click();
  await expect(detailTitle(page)).toHaveValue('Umzug vorbereiten');
  await expect(page.locator('app-connections')).toContainText('Wohnung');
});

test('Verknüpfen: Reise am Ziel über die Auswahl, nach dem Zurückgehen steht sie auf der Karte', async ({ page }) => {
  await openDemo(page, '/demo/organisation?tab=projects');
  await expect(page.locator('[data-project="1"] app-link-hints')).toContainText('Wohnung');
  await expect(page.locator('[data-project="2"] app-link-hints .hint')).toHaveCount(0);
  await page.locator('.ppc__open', { hasText: 'Halbmarathon laufen' }).click();
  const links = page.locator('app-connections');
  await links.getByRole('button', { name: 'Verknüpfen' }).click();
  await links.getByRole('button', { name: 'Reise' }).click();
  await links.getByRole('searchbox').fill('Berlin');
  await links.getByRole('button', { name: /Berlin Wochenende/ }).click();
  await links.getByRole('button', { name: 'Verknüpfen', exact: true }).click();
  await expect(links).toContainText('Berlin Wochenende');
  await page.getByRole('button', { name: /Projekte & Ziele/ }).first().click();
  await expect(page.locator('[data-project="2"] app-link-hints')).toContainText('Berlin Wochenende');
});

test('nachgebauter Server: Kalender fragt Fristen für den sichtbaren Zeitraum ab und bleibt bei einem Fehler nutzbar', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 'test' } }));
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 'test', user: { name: 'Mira', email: 'mira@example.com' } } }));
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true } }));
  await page.route('**/api/v1/notifications/**', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/connections/**', (r) => r.fulfill({ json: r.request().url().includes('summary') ? {} : [] }));
  const ranges: string[] = [];
  let fail = true;
  await page.route('**/api/v1/organisation/**', (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.endsWith('/deadlines/')) {
      ranges.push(`${url.searchParams.get('start')}..${url.searchParams.get('end')}`);
      if (fail) return r.fulfill({ status: 503, json: {} });
      return r.fulfill({
        json: [{ key: 'm7', kind: 'MILESTONE', date: '2026-12-18', title: 'Beet anlegen', milestone_id: 7, project_id: 1, project_title: 'Garten', project_kind: 'PROJECT', project_color: 'green' }],
      });
    }
    return r.fulfill({ json: [] });
  });
  await page.goto('/organisation?tab=calendar');
  await page.getByRole('button', { name: 'Monat', exact: true }).click();
  await expect(page.locator('.cal')).toBeVisible();
  await expect(page.locator('.inline-error')).toHaveCount(0); // Fristen sind ein Zusatz – kein Fehler für den Kalender
  expect(ranges.some((r) => r.startsWith('2026-11-') || r.startsWith('2026-12-01'))).toBe(true);
  fail = false;
  await page.getByRole('button', { name: 'Nächster Monat' }).click();
  await page.getByRole('button', { name: 'Vorheriger Monat' }).click();
  await expect(agendaRow(page, 'Beet anlegen')).toContainText('Meilenstein · Garten');
});

test('Handy (390 px): Fristen in der Agenda ohne Querscrollen, Übersicht mit Quellen-Marke', async ({ page }) => {
  await openDemo(page, '/demo/organisation?tab=calendar', 390);
  await page.getByRole('button', { name: 'Monat', exact: true }).click();
  await expect(agendaRow(page, 'Umzugsfirma gebucht')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('tab', { name: 'Übersicht' }).click();
  await expect(page.locator('.proj__item', { hasText: 'Umzug vorbereiten' }).locator('app-link-hints')).toContainText('Wohnung');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const width of [390, 1440]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`Fristen und Quellen sind barrierefrei bei ${width}px (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.addInitScript((s) => localStorage.setItem('4io-darstellung', s), scheme);
      await openDemo(page, '/demo/organisation?tab=calendar', width);
      await page.getByRole('button', { name: 'Monat', exact: true }).click();
      await expect(agendaRow(page, 'Umzugsfirma gebucht')).toBeVisible();
      let result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(result.violations).toEqual([]);
      await page.getByRole('tab', { name: 'Übersicht' }).click();
      await expect(page.locator('.soon__item', { hasText: 'Umzugsfirma gebucht' })).toBeVisible();
      result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(result.violations).toEqual([]);
    });
  }
}
