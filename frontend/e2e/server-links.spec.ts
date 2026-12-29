import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// Jeder Link, den der Server in Suche, Push und Glocke erzeugt, öffnet den Eintrag – nicht nur den Reiter (V3-Audit § 7).
// Dieselbe Liste prüft backend/connections/tests/test_server_links.py gegen das, was der Server wirklich erzeugt.
const LINKS = JSON.parse(readFileSync(join(__dirname, 'server-links.json'), 'utf8')) as { from: string; url: string }[];

const dialog = (page: Page, title: string) => expect(page.getByRole('dialog', { name: title })).toBeVisible();
/** Formulare zeigen den Titel im Eingabefeld, nicht als Text. */
const form = async (page: Page, title: string) => {
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect.poll(() => page.getByRole('dialog').locator('input, textarea').evaluateAll((all) => all.map((el) => (el as HTMLInputElement).value))).toContain(title);
};
const trip = (tab: string) => async (page: Page) => {
  await expect(page).toHaveTitle(/Berlin Wochenende/);
  await expect(page.getByRole('tab', { selected: true }).filter({ hasText: tab })).toBeVisible();
};

/** Anfang der Adresse → Beispiel aus der Demo: Nummer, Titel für die Suche und woran man den offenen Eintrag erkennt. */
const TARGETS: Record<string, { id: string; title: string; opened: (page: Page) => Promise<unknown> }> = {
  '/organisation?kind=task&id=': { id: '3', title: 'Geschenk kaufen', opened: (p) => form(p, 'Geschenk kaufen') },
  '/organisation?kind=event&id=': { id: '2', title: '', opened: (p) => form(p, 'Zahnarzt') },
  '/organisation?kind=note&id=': { id: '1', title: '', opened: (p) => expect(p.locator('.npane')).toBeVisible() },
  '/haushalt?tab=aufgaben&task=': { id: 'demo-task-2', title: 'Bad putzen', opened: (p) => form(p, 'Bad putzen') },
  '/haushalt?tab=aufgaben&aufgabe=': { id: 'demo-task-2', title: '', opened: (p) => form(p, 'Bad putzen') },
  '/haushalt?tab=inventar&entry=': { id: 'demo-folder-2', title: 'Heizung', opened: (p) => dialog(p, 'Heizung') },
  '/haushalt?tab=inventar&gegenstand=': { id: 'demo-folder-2', title: '', opened: (p) => dialog(p, 'Heizung') },
  '/haushalt?bereich=vertraege&entry=': { id: 'demo-folder-13', title: 'Haftpflichtversicherung', opened: (p) => expect(p.locator('app-ordner-tab li.row.is-selected')).toContainText('Haftpflichtversicherung') },
  '/finanzen?tab=goals&goal=': { id: '2', title: 'Notgroschen', opened: (p) => form(p, 'Notgroschen') },
  '/finanzen?tab=transactions&buchung=': { id: '5', title: 'Netflix', opened: (p) => expect(p.getByRole('dialog', { name: /bearbeiten/ })).toBeVisible() },
  '/reisen?trip=': { id: '1', title: 'Berlin Wochenende', opened: trip('Übersicht') },
  '/reisen/meine-reisen?trip=': { id: '1', title: '', opened: trip('Übersicht') },
  '/reisen/meine-reisen?trip=&tab=buchungen': { id: '1', title: '', opened: trip('Buchungen') },
  '/reisen/meine-reisen?trip=&tab=ablauf': { id: '1', title: '', opened: trip('Ablauf') },
  '/reisen/meine-reisen?trip=&tab=planung': { id: '1', title: '', opened: trip('Vorbereitung') },
  '/reisen/meine-reisen?trip=&tab=dokumente': { id: '1', title: '', opened: trip('Dokumente') },
};

const target = (url: string) => TARGETS[url.replace('{id}', '')];

test.beforeEach(async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.setViewportSize({ width: 1440, height: 900 });
});

for (const { from, url } of LINKS) {
  test(`${from}: ${url} öffnet den Eintrag`, async ({ page }) => {
    const { id, opened } = target(url); // fehlt das Ziel, gehört es oben in TARGETS
    await page.goto(`/demo${url.replace('{id}', id)}`);
    await opened(page);
  });
}

// Dieselbe Seite ist schon offen: dann ändert der Treffer nur die Adresse, geladen wird nichts neu.
const SAME_PAGE: [string, string][] = [
  ['/demo/organisation?tab=tasks', '/organisation?kind=task&id='],
  ['/demo/haushalt?tab=aufgaben', '/haushalt?tab=aufgaben&task='],
  ['/demo/haushalt?tab=inventar', '/haushalt?tab=inventar&entry='],
  ['/demo/haushalt?tab=aufgaben', '/haushalt?tab=inventar&entry='],
  ['/demo/haushalt?bereich=vertraege', '/haushalt?bereich=vertraege&entry='],
  ['/demo/haushalt?tab=aufgaben', '/haushalt?bereich=vertraege&entry='],
  ['/demo/finanzen?tab=goals', '/finanzen?tab=goals&goal='],
  ['/demo/finanzen', '/finanzen?tab=transactions&buchung='],
  ['/demo/reisen', '/reisen?trip='],
];
for (const [start, key] of SAME_PAGE) {
  test(`Suchtreffer auf ${start} öffnet ${key}`, async ({ page }) => {
    const { title, opened } = TARGETS[key];
    await page.goto(start);
    await expect(page.locator('main h1').first()).toBeVisible();
    await page.getByRole('button', { name: 'Demo durchsuchen' }).click();
    await page.getByRole('combobox', { name: 'Demo durchsuchen' }).fill(title);
    await page.getByRole('listbox', { name: /Suchergebnisse/ }).getByRole('option').filter({ hasText: title }).first().click();
    await opened(page);
  });
}

// Die Suche nennt auch Archiviertes; die Listen der Seiten laden es erst auf Nachfrage.
for (const { url, title, list, archived } of [
  { url: '/organisation?kind=task&id=9', title: 'Alte Steuer', list: '/organisation/tasks/', archived: '?archived=1' },
  { url: '/haushalt?tab=aufgaben&task=9', title: 'Alter Filter', list: '/haushalt/aufgaben/', archived: '?status=archived' },
]) {
  test(`archivierte Aufgabe: ${url}`, async ({ page }) => {
    await page.route('**/api/v1/**', (r) => {
      const { pathname, search } = new URL(r.request().url());
      if (pathname.endsWith('/auth/csrf/')) return r.fulfill({ json: { csrfToken: 't' } });
      if (pathname.endsWith('/auth/refresh/')) return r.fulfill({ json: { access: 't', user: { name: 'Mira', email: 'mira@example.com' } } });
      if (pathname.endsWith('/onboarding/profile/')) return r.fulfill({ json: { needs_onboarding: false, completed: true, domains: [] } });
      if (pathname.endsWith('/haushalt/')) return r.fulfill({ json: { id: 1, name: 'Zuhause', role: 'ADMIN', members: [] } });
      if (pathname.endsWith(list) && search === archived)
        return r.fulfill({ json: [{ id: 9, title, description: '', status: 'ARCHIVED', archived_at: '2026-12-01T10:00:00Z', due_date: null, due_time: null, tag_ids: [], shared_with: [],
          rotation_member_ids: [], assigned_to: null, effort: 1, priority: 'mittel' }] });
      return r.fulfill({ json: [] });
    });
    await page.goto(url);
    await form(page, title);
  });
}
