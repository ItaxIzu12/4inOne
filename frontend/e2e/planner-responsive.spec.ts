import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Planner Phase 10 – Responsive & Barrierefreiheit (docs/planner/10-responsive-a11y.md). Ergänzt `planner-a11y.spec.ts`
 * (axe bei 390/1440 px): alle fünf Reiter in sieben Breiten ohne Inhalt, der über den rechten Rand ragt; axe in den
 * übrigen Breiten; Textabstände nach WCAG 1.4.12; Tastatur (Reiter, Dialog mit Fokusrückgabe); reduzierte Bewegung;
 * feste Leisten verschwinden beim Tippen am Touchgerät. Demo, Server abgeschaltet.
 */
const TABS = ['overview', 'calendar', 'tasks', 'notes', 'projects'] as const;
const WIDTHS = [320, 375, 390, 768, 1024, 1440, 1920];

async function open(page: Page, tab: string, width: number, mode: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width, height: width < 768 ? 800 : 900 });
  await page.addInitScript((m) => localStorage.setItem('4io-darstellung', m), mode);
  await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(`/demo/organisation?tab=${tab}`);
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('tab', { name: /./, selected: true })).toBeVisible();
}

/** Elemente, die rechts über den Bildschirm ragen, ohne dass ein Vorfahr sie abschneidet oder wischbar macht. Die
 *  Seite selbst hat `overflow-x: hidden` – `scrollWidth` allein würde ein Überragen verschweigen. */
function outside(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const found: string[] = [];
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.right <= vw + 1) continue;
      if (el.parentElement?.closest('svg')) continue; // Zeichnung im SVG: das SVG selbst zählt
      let clipped = false;
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const o = getComputedStyle(a).overflowX;
        if (o !== 'visible') { clipped = a.getBoundingClientRect().right <= vw + 1; break; }
      }
      const style = getComputedStyle(el);
      if (!clipped && style.visibility !== 'hidden' && style.position !== 'fixed' && !el.closest('.sr-only, [aria-hidden="true"] .sr-only')) {
        found.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} (${Math.round(r.right)} > ${vw})`);
      }
    }
    return [...new Set(found)].slice(0, 10);
  });
}

for (const width of WIDTHS) {
  test(`${width} px: kein Reiter ragt über den Rand`, async ({ page }) => {
    test.setTimeout(90_000);
    for (const tab of TABS) {
      await open(page, tab, width);
      expect(await outside(page), `${tab} bei ${width} px`).toEqual([]);
    }
  });
}

const AXE_CASES: [number, 'light' | 'dark'][] = [[320, 'light'], [768, 'light'], [768, 'dark'], [1024, 'light'], [1920, 'light'], [1920, 'dark']];
for (const [width, mode] of AXE_CASES) {
  test(`${width} px ${mode}: alle Reiter ohne WCAG-Verstöße`, async ({ page }) => {
    test.setTimeout(90_000);
    for (const tab of TABS) {
      await open(page, tab, width, mode);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.map((v) => `${tab}: ${v.id} – ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
    }
  });
}

test('Textabstände nach WCAG 1.4.12 (390 px): nichts ragt heraus', async ({ page }) => {
  test.setTimeout(90_000);
  for (const tab of TABS) {
    await open(page, tab, 390);
    await page.addStyleTag({ content: '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }' });
    expect(await outside(page), tab).toEqual([]);
  }
});

test('lange Titel ohne Leerzeichen brechen um (320 px, Aufgaben und Übersicht)', async ({ page }) => {
  await open(page, 'tasks', 320);
  const long = 'SteuerunterlagenzusammenstellungfürdenhalbjährlichenAbgleichmitderSteuerberatungskanzlei' + ' und noch mehr Text danach';
  const input = page.getByPlaceholder(/Aufgabe hinzufügen/).first();
  await input.fill(long);
  await input.press('Enter');
  await expect(page.getByText(long.slice(0, 40), { exact: false }).first()).toBeVisible();
  expect(await outside(page)).toEqual([]);
  await page.getByRole('tab', { name: /Übersicht/ }).click();
  await expect(page.getByRole('tab', { name: /Übersicht/, selected: true })).toBeVisible();
  expect(await outside(page)).toEqual([]);
});

test('Kopfknopf bleibt bei 768 px einzeilig', async ({ page }) => {
  for (const tab of TABS) {
    await open(page, tab, 768);
    const button = page.locator('.page-heading > .primary');
    const box = await button.boundingBox();
    expect(box!.height, tab).toBeLessThanOrEqual(48);
  }
});

test('Tastatur: Reiter mit Pfeiltasten, Dialog fängt den Fokus und gibt ihn zurück', async ({ page }) => {
  await open(page, 'overview', 1440);
  const selected = page.getByRole('tab', { selected: true });
  await selected.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: /Kalender/, selected: true })).toBeFocused();
  await expect(page).toHaveURL(/tab=calendar/);

  const trigger = page.locator('.page-heading > .primary');
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // Fokus bleibt im Dialog, auch nach vielen Tab-Schritten
  for (let i = 0; i < 25; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  // sichtbarer Fokusrahmen
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
  expect(outline).not.toBe('none');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('reduzierte Bewegung: keine Übergänge und Animationen', async ({ page }) => {
  await open(page, 'calendar', 1440);
  const durations = await page.evaluate(() =>
    [...document.querySelectorAll('button, .ev, [class*="tab"]')].slice(0, 80).map((el) => {
      const s = getComputedStyle(el);
      return Math.max(...s.transitionDuration.split(',').map(parseFloat), ...s.animationDuration.split(',').map(parseFloat));
    }),
  );
  expect(Math.max(...durations)).toBeLessThan(0.02);
});

test.describe('Touchgerät 390 px', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('beim Tippen verschwinden Hauptaktion und untere Navigation, danach sind sie wieder da', async ({ page }) => {
    await open(page, 'tasks', 390);
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    const action = page.locator('app-mobile-action .mobile-action__btn');
    const nav = page.locator('.mobile-nav, .bottom-nav').first();
    await expect(action).toBeVisible();
    await expect(nav).toBeVisible();
    const search = page.getByRole('searchbox').or(page.locator('.search__input')).first();
    await search.focus();
    await expect(action).toBeHidden();
    await expect(nav).toBeHidden();
    await search.blur();
    await expect(action).toBeVisible();
    await expect(nav).toBeVisible();
    // Checkboxen sind kein Tippen
    await page.locator('.hh__toggle').focus();
    await expect(nav).toBeVisible();
  });
});
