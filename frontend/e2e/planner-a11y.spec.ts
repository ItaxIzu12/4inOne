import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Planner Phase 10 (docs/planner/10-quality.md): eine gemeinsame WCAG-Prüfung (axe-core, WCAG 2.0–2.2 A/AA inkl.
 * Farbkontrast) über alle Planner-Reiter, die Kalenderansichten und die wichtigsten Dialoge – hell und dunkel, am Handy
 * (390 px) und am Rechner (1440 px). Die Einzel-Specs prüfen ihre Abläufe; diese Datei hält die Gesamtabdeckung fest.
 */
const TABS = ['overview', 'calendar', 'tasks', 'notes', 'projects'] as const;

/** `ready`: woran man erkennt, dass er offen ist – Standard ist ein Dialog; das Projektdetail ist ein Bereich der Seite. */
const DIALOGS: { name: string; tab: (typeof TABS)[number]; open: (page: Page) => Promise<void>; ready?: (page: Page) => Promise<void> }[] = [
  { name: 'Termin', tab: 'calendar', open: (p) => p.getByRole('button', { name: 'Termin hinzufügen', exact: true }).first().click() },
  { name: 'Aufgabe', tab: 'tasks', open: (p) => p.getByRole('button', { name: 'Aufgabe hinzufügen', exact: true }).first().click() },
  { name: 'Projekt anlegen', tab: 'projects', open: (p) => p.getByRole('button', { name: 'Projekt anlegen' }).first().click() },
  {
    name: 'Projektdetail',
    tab: 'projects',
    open: (p) => p.locator('.ppc__open').first().click(),
    ready: (p) => expect(p.locator('#pd-title')).toBeVisible(),
  },
];

async function prepare(page: Page, mode: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript((m) => localStorage.setItem('4io-darstellung', m), mode);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: mode });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
}

async function axe(page: Page, mode: 'light' | 'dark') {
  await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')} – ${n.failureSummary?.split('\n')[1]?.trim()}`) }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

for (const mode of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test.describe(`Planner ${mode} ${width}px`, () => {
      test.beforeEach(async ({ page }) => {
        test.setTimeout(60_000);
        await prepare(page, mode, width);
      });

      for (const tab of TABS) {
        test(`Reiter ${tab} ohne WCAG-Verstöße`, async ({ page }) => {
          await page.goto(`/demo/organisation?tab=${tab}`);
          await page.waitForLoadState('networkidle');
          await expect(page.getByRole('tab', { name: /./, selected: true })).toBeVisible();
          await axe(page, mode);
        });
      }

      for (const view of ['Monat', 'Woche', 'Tag']) {
        test(`Kalender ${view} ohne WCAG-Verstöße`, async ({ page }) => {
          await page.goto('/demo/organisation?tab=calendar');
          await page.waitForLoadState('networkidle');
          const button = page.getByRole('button', { name: view, exact: true });
          test.skip(!(await button.isVisible()), `Ansicht ${view} ist bei ${width}px nicht wählbar`);
          await button.click();
          await expect(button).toHaveAttribute('aria-pressed', 'true');
          await axe(page, mode);
        });
      }

      for (const d of DIALOGS) {
        test(`${d.name} ohne WCAG-Verstöße`, async ({ page }) => {
          await page.goto(`/demo/organisation?tab=${d.tab}`);
          await page.waitForLoadState('networkidle');
          await d.open(page);
          await (d.ready ? d.ready(page) : expect(page.getByRole('dialog').first()).toBeVisible());
          await axe(page, mode);
        });
      }
    });
  }
}
