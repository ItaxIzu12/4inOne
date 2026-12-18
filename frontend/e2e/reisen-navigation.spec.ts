import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Reisen › Navigation & App Shell (04.12.2026, docs/travel/TRAVEL_NAVIGATION_MAP.md, TRAVEL_ROUTING.md,
// TRAVEL_APP_SHELL.md): fünf Unterseiten, aktive Markierung, Deep Links, Neuladen, Zurück-Taste, Pfad in einer Reise,
// Rückfrage vor verworfenen Eingaben – an Handy, Tablet und Rechner.

const PAGES = [
  { path: '/demo/reisen', label: 'Übersicht', h1: 'Reisen' },
  { path: '/demo/reisen/meine-reisen', label: 'Meine Reisen', h1: 'Meine Reisen' },
  { path: '/demo/reisen/entdecken', label: 'Entdecken', h1: 'Entdecken' },
  { path: '/demo/reisen/fluege', label: 'Flüge & Bordkarten', h1: 'Flüge & Bordkarten' },
  { path: '/demo/reisen/dokumente', label: 'Dokumente & Checklisten', h1: 'Dokumente & Checklisten' },
];
const VIEWPORTS = [
  { name: 'Handy', width: 390, height: 844 },
  { name: 'Tablet', width: 820, height: 1180 },
  { name: 'Rechner', width: 1440, height: 900 }, // schmale Seitenleiste → Reiterleiste unter dem Titel
  { name: 'Großer Bildschirm', width: 1680, height: 950 }, // breite Seitenleiste → Untermenü eingerückt dort
];

async function go(page: Page, path: string) {
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(path);
  await expect(page.locator('main h1')).toBeVisible();
}
/** Das gerade sichtbare Reisen-Untermenü: eingerückt in der breiten Seitenleiste, sonst Reiterleiste unter dem Titel. */
function travelNav(page: Page) {
  return page.locator(':is(nav[aria-label="Reisen"], [role="group"][aria-label="Reisen"]):visible');
}
async function noOverflow(page: Page, label: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label).toBe(true);
}

for (const vp of VIEWPORTS) {
  test(`fünf Unterseiten per direkter Adresse, genau eine aktiv (${vp.name} ${vp.width}px)`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const p of PAGES) {
      await go(page, p.path);
      await expect(page.locator('main h1')).toHaveText(p.h1);
      const nav = travelNav(page);
      await expect(nav).toHaveCount(1);
      await expect(nav.getByRole('link')).toHaveText(PAGES.map((x) => x.label));
      await expect(nav.locator('[aria-current="page"]')).toHaveText(p.label);
      // Globale Navigation: Reisen bleibt aktiv (Seitenleiste bzw. Leiste unten)
      await expect(page.locator('a[data-domain="travel"][aria-current="page"]:visible')).toHaveCount(1);
      await noOverflow(page, `${p.label} @ ${vp.width}`);
      if (vp.width < 1101) {
        for (const box of await nav.getByRole('link').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) {
          expect(box, `Touch-Ziel ${p.label}`).toBeGreaterThanOrEqual(44);
        }
      }
    }
  });
}

test('keine weiteren globalen Reisen-Menüpunkte (Unterkünfte, Budget … gehören in die Reise)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await go(page, '/demo/reisen');
  const sidebar = page.locator('aside.sidebar');
  for (const label of ['Unterkünfte', 'Aktivitäten', 'Transport', 'Notizen', 'Reisebudget', 'Budget']) {
    await expect(sidebar.getByRole('link', { name: label, exact: true })).toHaveCount(0);
  }
  // Unbekannte Unterseite → „Seite nicht gefunden“, keine leere Reisen-Seite
  await page.goto('/demo/reisen/unterkuenfte');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/gibt es nicht|nicht gefunden/i);
});

test('Reise per Deep Link: Meine Reisen aktiv, Pfad, Titel, Neuladen und Zurück-Taste (Rechner)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await go(page, '/demo/reisen');
  await go(page, '/demo/reisen?trip=1&tab=budget');
  const title = (await page.locator('main h1').textContent())!.trim();
  // In einer Reise gibt es keine Reiterleiste (wie am Tablet); die schmale Seitenleiste markiert „Meine Reisen“ im Untermenü
  await expect(page.locator('.flyout[data-domain="travel"] [aria-current="page"]')).toHaveText('Meine Reisen');
  const crumbs = page.getByRole('navigation', { name: 'Pfad' });
  await expect(crumbs.getByRole('link')).toHaveText(['Reisen', 'Meine Reisen']);
  await expect(crumbs.locator('[aria-current="page"]')).toHaveText(title);
  await expect(page).toHaveTitle(new RegExp(`^${title} · Reisen`));
  await expect(page.getByRole('tab', { name: 'Budget' })).toHaveAttribute('aria-selected', 'true');

  // Neuladen behält Reise und Reiter
  await page.reload();
  await expect(page.locator('main h1')).toHaveText(title);
  await expect(page.getByRole('tab', { name: 'Budget' })).toHaveAttribute('aria-selected', 'true');

  // Reiterwechsel steht in der Adresse (Neuladen behält ihn), füllt aber nicht den Verlauf: Zurück verlässt die Reise
  await page.getByRole('tab', { name: 'Ablauf' }).click();
  await expect(page).toHaveURL(/trip=1&tab=ablauf/);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Ablauf' })).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(page).toHaveURL(/\/demo\/reisen$/);
  await expect(page.locator('main h1')).toHaveText('Reisen');
  await page.goForward();
  await expect(page.getByRole('tab', { name: 'Ablauf' })).toHaveAttribute('aria-selected', 'true');

  // Pfad „Reisen“ → Übersicht, Zurück → wieder die Reise
  await crumbs.getByRole('link', { name: 'Reisen', exact: true }).click();
  await expect(page).toHaveURL(/\/demo\/reisen$/);
  await expect(page.locator('main h1')).toHaveText('Reisen');
  await expect(travelNav(page).locator('[aria-current="page"]')).toHaveText('Übersicht');
  await page.goBack();
  await expect(page.locator('main h1')).toHaveText(title);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
});

test('Reise am Handy: Pfad als „‹ Meine Reisen“, keine Überbreite', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await go(page, '/demo/reisen?trip=1');
  const crumbs = page.getByRole('navigation', { name: 'Pfad' });
  await expect(crumbs.getByRole('link', { name: 'Reisen', exact: true })).toBeHidden();
  const back = crumbs.getByRole('link', { name: 'Meine Reisen' });
  await expect(back).toBeVisible();
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await noOverflow(page, 'Reise 390');
  await back.click();
  await expect(page).toHaveURL(/\/demo\/reisen\/meine-reisen$/);
  await expect(page.locator('app-trip-list')).toBeVisible();
});

test('Eingaben gehen nicht unbemerkt verloren: Abbrechen und Zurück-Taste fragen nach', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await go(page, '/demo/reisen');
  await travelNav(page).getByRole('link', { name: 'Entdecken' }).click();
  await expect(page.locator('main h1')).toHaveText('Entdecken');

  // Ohne Eingabe: schließt sofort
  await page.getByRole('button', { name: 'Idee', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toBeHidden();

  // Mit Eingabe: Abbrechen fragt, „Weiter bearbeiten“ behält den Text
  await page.getByRole('button', { name: 'Idee', exact: true }).click();
  await dialog.locator('#idea-title').fill('Museumsinsel');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toContainText('Änderungen verwerfen?');
  await expect(dialog.getByRole('button', { name: 'Weiter bearbeiten' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Weiter bearbeiten' }).click();
  await expect(dialog.locator('#idea-title')).toHaveValue('Museumsinsel');

  // Zurück-Taste: fragt, bleibt auf der Seite, Verlauf bleibt intakt
  await page.goBack();
  await expect(dialog).toContainText('Änderungen verwerfen?');
  await dialog.getByRole('button', { name: 'Weiter bearbeiten' }).click();
  await expect(page).toHaveURL(/\/demo\/reisen\/entdecken$/);
  await expect(dialog.locator('#idea-title')).toHaveValue('Museumsinsel');

  // Zweites Mal verwerfen: Seitenwechsel findet statt
  await page.goBack();
  await dialog.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(page).toHaveURL(/\/demo\/reisen$/);
  await expect(page.locator('main h1')).toHaveText('Reisen');
});

test('Handy: Schnellaktion unten statt im Kopf, Dialog als Blatt von unten', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, label] of [
    ['/demo/reisen/entdecken', 'Idee hinzufügen'],
    ['/demo/reisen/dokumente', 'Dokument hinzufügen'],
  ] as const) {
    await go(page, path);
    await expect(page.locator('.domain-heading .head-actions')).toBeHidden();
    const action = page.locator('app-mobile-action button', { hasText: label });
    await expect(action).toBeVisible();
    await action.click();
    const panel = page.locator('.modal-panel');
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(844 - 2); // unten angedockt
    await noOverflow(page, `${label} Dialog`);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  }
});
