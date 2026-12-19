import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

/**
 * Home Phase 10 – Responsive- und Barrierefreiheits-Audit (docs/home/HOME_RESPONSIVE_AUDIT.md,
 * docs/home/HOME_ACCESSIBILITY_AUDIT.md). Ein reproduzierbarer Lauf über alle fünf Unterseiten, Detailansichten,
 * Dialoge und den Einkaufsmodus auf acht Breiten:
 *   - kein waagerechtes Scrollen, nichts rechts abgeschnitten,
 *   - axe WCAG 2.0–2.2 A/AA (u. a. Kontrast, Namen, Zielgröße 2.5.8),
 *   - Bedienflächen mindestens 24 × 24 px (2.5.8), am Handy Eingabefelder mit ≥ 16 px Schrift (kein Zoom unter iOS),
 *   - in Dialogen bleibt die Hauptaktion erreichbar (im Bild oder per Scrollen im Dialog).
 * Mit `AUDIT_SHOTS=1` entstehen Bildschirmfotos unter `test-results/home-audit/` (Name: Ansicht-Breite.png).
 */
const WIDTHS = [320, 375, 390, 430, 768, 1024, 1440, 1920] as const;
const SHOTS = !!process.env['AUDIT_SHOTS'];

type View = { name: string; url: string; open?: (page: Page) => Promise<void>; ready: (page: Page) => Promise<void>; scope?: string };

const dialog = (p: Page) => expect(p.getByRole('dialog').last()).toBeVisible();
/** Hauptknopf der Seite: am Rechner im Seitenkopf, am Handy unten fest (shared/ui/mobile-action). */
const mainAction = (p: Page) => p.locator('.page-head__action:visible, .mobile-action__btn:visible').first().click();
const VIEWS: View[] = [
  { name: 'uebersicht', url: '/demo/haushalt', ready: (p) => expect(p.locator('.hero')).toBeVisible() },
  { name: 'aufgaben', url: '/demo/haushalt?tab=aufgaben', ready: (p) => expect(p.locator('app-aufgaben-tab .task').first()).toBeVisible() },
  { name: 'routinen', url: '/demo/haushalt?tab=aufgaben&ansicht=wiederkehrend', ready: (p) => expect(p.locator('app-routinen-tab')).toBeVisible() },
  { name: 'einkauf', url: '/demo/haushalt?tab=einkaufen', ready: (p) => expect(p.getByRole('region', { name: 'Wocheneinkauf' })).toBeVisible() },
  { name: 'vorraete', url: '/demo/haushalt?tab=vorraete', ready: (p) => expect(p.locator('app-vorraete-tab .product').first()).toBeVisible() },
  { name: 'inventar', url: '/demo/haushalt?tab=inventar', ready: (p) => expect(p.locator('app-inventar-tab .item').first()).toBeVisible() },
  { name: 'vertraege', url: '/demo/haushalt?bereich=vertraege', ready: (p) => expect(p.locator('app-ordner-tab')).toBeVisible() },
  {
    name: 'aufgabe-formular', url: '/demo/haushalt?tab=aufgaben', ready: dialog,
    open: mainAction,
  },
  {
    name: 'einkaufsmodus', url: '/demo/haushalt?tab=einkaufen', ready: (p) => expect(p.getByRole('button', { name: 'Beenden', exact: true })).toBeVisible(),
    open: async (p) => {
      await p.getByRole('button', { name: 'Aktionen für Wocheneinkauf', exact: true }).click();
      await p.getByRole('menuitem', { name: 'Einkaufsmodus starten' }).click();
    },
  },
  {
    name: 'einkauf-abschliessen', url: '/demo/haushalt?tab=einkaufen', ready: dialog,
    open: (p) => p.getByRole('button', { name: 'Einkauf abschließen' }).first().click(),
  },
  {
    name: 'vorrat-detail', url: '/demo/haushalt?tab=vorraete', ready: dialog,
    open: (p) => p.locator('app-vorraete-tab .product__main').first().click(),
  },
  {
    name: 'vorrat-verbrauchen', url: '/demo/haushalt', ready: dialog,
    open: (p) => p.getByRole('button', { name: 'Verbrauchen: Milch' }).click(),
  },
  {
    name: 'vorrat-formular', url: '/demo/haushalt?tab=vorraete', ready: dialog,
    open: mainAction,
  },
  {
    name: 'gegenstand-detail', url: '/demo/haushalt?tab=inventar', ready: dialog,
    open: (p) => p.locator('.item__main', { hasText: 'Geschirrspüler' }).click(),
  },
  {
    name: 'gegenstand-wartung', url: '/demo/haushalt?tab=inventar', ready: (p) => expect(p.locator('#inv-tab-wartung')).toHaveAttribute('aria-selected', 'true'),
    open: async (p) => {
      await p.locator('.item__main', { hasText: 'Geschirrspüler' }).click();
      await p.locator('#inv-tab-wartung').click();
    },
  },
  {
    name: 'gegenstand-dokumente', url: '/demo/haushalt?tab=inventar', ready: (p) => expect(p.locator('#inv-tab-dokumente')).toHaveAttribute('aria-selected', 'true'),
    open: async (p) => {
      await p.locator('.item__main', { hasText: 'Geschirrspüler' }).click();
      await p.locator('#inv-tab-dokumente').click();
    },
  },
  {
    name: 'gegenstand-formular', url: '/demo/haushalt?tab=inventar', ready: dialog,
    open: mainAction,
  },
  {
    name: 'schnell-einkaufsartikel', url: '/demo/haushalt', ready: dialog,
    open: (p) => p.getByRole('navigation', { name: 'Schnellaktionen' }).getByRole('button', { name: 'Einkaufsartikel' }).click(),
  },
];

/** Messungen im Browser: Überlauf, abgeschnittene Elemente, zu kleine Bedienflächen, kleine Eingabeschrift, Dialogaktion. */
async function measure(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[aria-hidden="true"], .sr-only, [inert]');
    };
    const label = (el: Element) =>
      `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''} "${(el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '').trim().slice(0, 40)}"`;
    // Elemente, die rechts aus dem Bild ragen, ohne in einem eigenen Scrollbereich zu liegen
    const clipped: string[] = [];
    for (const el of Array.from(document.querySelectorAll('main *, [role="dialog"] *'))) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right <= vw + 1 || r.left >= vw) continue;
      let p: Element | null = el.parentElement, scrolls = false;
      while (p && p !== document.body) {
        const o = getComputedStyle(p).overflowX;
        if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') { scrolls = true; break; }
        p = p.parentElement;
      }
      if (!scrolls) clipped.push(label(el));
    }
    const interactive = Array.from(document.querySelectorAll('main a[href], main button, main input, main select, main textarea, main [role="button"], main [role="tab"], main [role="switch"], main [role="checkbox"], [role="dialog"] button, [role="dialog"] input, [role="dialog"] select, [role="dialog"] textarea, [role="dialog"] a[href], [role="dialog"] [role="tab"]'))
      .filter(visible)
      .filter((el) => !(el instanceof HTMLInputElement && (el.type === 'hidden' || el.type === 'file')));
    const tiny: string[] = [];
    const smallTouch: string[] = [];
    for (const el of interactive) {
      // Kästchen in einem <label>: die ganze Zeile ist die Bedienfläche
      const wrap = el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') ? el.closest('label') : null;
      const r = (wrap ?? el).getBoundingClientRect();
      // Inline-Links im Fließtext sind von 2.5.8 ausgenommen
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') continue;
      if (r.width < 24 || r.height < 24) tiny.push(`${label(el)} ${Math.round(r.width)}×${Math.round(r.height)}`);
      else if (r.width < 40 || r.height < 40) smallTouch.push(`${label(el)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    const smallInputs = Array.from(document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=range]), select, textarea'))
      .filter(visible)
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${label(el)} ${getComputedStyle(el).fontSize}`);
    const smallText = Array.from(document.querySelectorAll('main *, [role="dialog"] *'))
      .filter((el) => visible(el) && Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim()))
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 12)
      .map((el) => `${label(el)} ${getComputedStyle(el).fontSize}`);
    // Text, der aus seinem eigenen Kasten läuft (überlagert dann Nachbarn, z. B. ein langes Wort neben einer Zahl)
    const spill = Array.from(document.querySelectorAll('main h1, main h2, main h3, main h4, main b, main strong, main span, main p, main small, main label, [role="dialog"] h2, [role="dialog"] h3, [role="dialog"] label, [role="dialog"] span, [role="dialog"] p'))
      .filter((el) => visible(el) && getComputedStyle(el).overflowX === 'visible' && getComputedStyle(el).display !== 'inline')
      .filter((el) => Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim()))
      .filter((el) => el.scrollWidth > el.clientWidth + 2)
      .map((el) => `${label(el)} ${el.scrollWidth}>${el.clientWidth}`);
    // Dialog: die letzte Schaltfläche im Fußbereich muss erreichbar sein (im Bild oder im scrollbaren Dialog)
    let dialogAction: string | null = null;
    const dlg = Array.from(document.querySelectorAll('[role="dialog"]')).filter(visible).pop();
    if (dlg) {
      const buttons = Array.from(dlg.querySelectorAll('button[type="submit"], .modal__actions button, .form-actions button, footer button')).filter(visible);
      const main = buttons.pop();
      if (main) {
        const r = main.getBoundingClientRect();
        const inView = r.top >= 0 && r.bottom <= innerHeight;
        let scrollable = false;
        let p: Element | null = main.parentElement;
        while (p) {
          const s = getComputedStyle(p);
          if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && p.scrollHeight > p.clientHeight) { scrollable = true; break; }
          p = p.parentElement;
        }
        if (!inView && !scrollable && document.documentElement.scrollHeight <= innerHeight) dialogAction = `${label(main)} außerhalb (${Math.round(r.top)}–${Math.round(r.bottom)} bei Höhe ${innerHeight})`;
      }
    }
    return {
      overflow: document.documentElement.scrollWidth > vw + 1 ? document.documentElement.scrollWidth - vw : 0,
      clipped: [...new Set(clipped)].slice(0, 8),
      tiny: [...new Set(tiny)].slice(0, 12),
      smallTouch: [...new Set(smallTouch)],
      smallInputs: [...new Set(smallInputs)].slice(0, 8),
      smallText: [...new Set(smallText)].slice(0, 8),
      spill: [...new Set(spill)].slice(0, 8),
      dialogAction,
    };
  });
}

const report: Record<string, unknown> = {};

test.describe.configure({ mode: 'parallel' });

for (const width of WIDTHS) {
  for (const view of VIEWS) {
    test(`${view.name} at ${width}px`, async ({ page }) => {
      test.setTimeout(60_000);
      const height = width <= 430 ? 740 : width === 768 ? 1024 : 900;
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.route('http://localhost:8000/api/**', (r) => r.abort());
      await page.goto(view.url);
      if (view.open) {
        await page.waitForLoadState('networkidle');
        await view.open(page);
      }
      await view.ready(page);
      await page.waitForTimeout(150);
      const m = await measure(page);
      const axe = await new AxeBuilder({ page }).include(view.scope ?? 'body').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      // Zielgröße: Knöpfe, die gerade unter einer festen Leiste (Einkauf abschließen, Einkaufsmodus) liegen, zählt axe als
      // überlappend – beim Scrollen bzw. Fokussieren rücken sie darüber (scroll-padding-bottom, styles.css). Nur diese
      // Fälle werden herausgerechnet; jede andere Überlappung bleibt ein Befund.
      const coveredByBar = async (selector: string) =>
        page.evaluate((sel) => {
          const el = document.querySelector(sel);
          const bar = document.querySelector('.checkout-bar, .mode-dock, .mobile-action');
          if (!el || !bar) return false;
          const r = el.getBoundingClientRect(), b = bar.getBoundingClientRect();
          return r.bottom > b.top && r.top < b.bottom;
        }, selector);
      const relevant = [];
      for (const v of axe.violations) {
        if (v.id !== 'target-size') { relevant.push(v); continue; }
        const nodes = [];
        for (const n of v.nodes) if (!(await coveredByBar(String(n.target[0])))) nodes.push(n);
        if (nodes.length) relevant.push({ ...v, nodes });
      }
      const violations = relevant.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
      const key = `${view.name}@${width}`;
      report[key] = { ...m, axe: violations };
      if (SHOTS) {
        mkdirSync('test-results/home-audit', { recursive: true });
        await page.screenshot({ path: `test-results/home-audit/${view.name}-${width}.png`, fullPage: !view.open });
      }
      if (process.env['AUDIT_REPORT']) {
        mkdirSync('test-results/home-audit', { recursive: true });
        writeFileSync(`test-results/home-audit/${key}.json`, JSON.stringify(report[key], null, 2));
      }
      expect.soft(m.overflow, `${key}: waagerechter Überlauf`).toBe(0);
      expect.soft(m.clipped, `${key}: abgeschnitten`).toEqual([]);
      expect.soft(m.tiny, `${key}: Bedienfläche < 24 px`).toEqual([]);
      expect.soft(m.spill, `${key}: Text läuft aus seinem Kasten`).toEqual([]);
      if (width <= 430) expect.soft(m.smallInputs, `${key}: Eingabeschrift < 16 px`).toEqual([]);
      expect.soft(m.dialogAction, `${key}: Dialogaktion nicht erreichbar`).toBeNull();
      expect.soft(violations, `${key}: axe`).toEqual([]);
    });
  }
}

// ---------- Querformat und niedrige Fenster (Bildschirmtastatur offen ≈ halbe Höhe) ----------
const SHORT: [number, number][] = [[740, 360], [390, 420], [1024, 600]];
for (const [width, height] of SHORT) {
  for (const view of VIEWS.filter((v) => v.ready === dialog)) {
    test(`${view.name} at ${width}×${height} (Querformat/Tastatur)`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.route('http://localhost:8000/api/**', (r) => r.abort());
      await page.goto(view.url);
      await page.waitForLoadState('networkidle');
      await view.open!(page);
      await view.ready(page);
      const m = await measure(page);
      expect.soft(m.overflow, 'waagerechter Überlauf').toBe(0);
      expect.soft(m.dialogAction, 'Dialogaktion nicht erreichbar').toBeNull();
      // Die Hauptaktion lässt sich ins Bild holen und antippen (nicht von Leisten verdeckt)
      const action = page.getByRole('dialog').last().locator('button[type="submit"], .modal-form__footer .mf-btn--primary, footer .btn-primary').last();
      if (await action.count()) {
        await action.scrollIntoViewIfNeeded();
        await expect(action).toBeInViewport();
      }
    });
  }
}

// ---------- Tastatur: sichtbarer Fokus auf jeder Unterseite ----------
for (const view of VIEWS.filter((v) => !v.open)) {
  test(`${view.name}: every focus stop is visible`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('http://localhost:8000/api/**', (r) => r.abort());
    await page.goto(view.url);
    await view.ready(page);
    await page.locator('#hh-tab-uebersicht').focus();
    const invisible: string[] = [];
    for (let i = 0; i < 45; i++) {
      await page.keyboard.press('Tab');
      const result = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || !el.closest('main')) return null;
        const own = (e: Element) => {
          const s = getComputedStyle(e);
          return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
        };
        // Fokusring am Element selbst, an einem Pseudo-Element oder an der umgebenden Komponente
        const pseudo = ['::before', '::after'].some((p) => {
          const s = getComputedStyle(el, p);
          return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
        });
        // …oder eine Zeile drumherum zeigt den Ring per :focus-within (Eingabezeile „Artikel hinzufügen“)
        let up: Element | null = el.parentElement, ancestor = false;
        for (let i = 0; up && i < 4; i++, up = up.parentElement) if (own(up)) { ancestor = true; break; }
        const ok = own(el) || pseudo || ancestor;
        return ok ? 'ok' : `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} "${(el.getAttribute('aria-label') ?? el.innerText ?? '').trim().slice(0, 30)}"`;
      });
      if (result && result !== 'ok') invisible.push(result);
    }
    expect([...new Set(invisible)]).toEqual([]);
  });
}

// ---------- Dialoge: Fokus hinein, bleibt drin, Escape schließt, Fokus zurück ----------
const KEYBOARD_DIALOGS: { name: string; url: string; opener: (p: Page) => ReturnType<Page['locator']> }[] = [
  { name: 'Aufgabe anlegen', url: '/demo/haushalt?tab=aufgaben', opener: (p) => p.locator('.page-head__action') },
  { name: 'Einkaufsartikel (Übersicht)', url: '/demo/haushalt', opener: (p) => p.getByRole('navigation', { name: 'Schnellaktionen' }).getByRole('button', { name: 'Einkaufsartikel' }) },
  { name: 'Vorrat verbrauchen', url: '/demo/haushalt', opener: (p) => p.getByRole('button', { name: 'Verbrauchen: Milch' }) },
  { name: 'Gegenstand', url: '/demo/haushalt?tab=inventar', opener: (p) => p.locator('.item__main', { hasText: 'Geschirrspüler' }) },
  { name: 'Vorratsdetail', url: '/demo/haushalt?tab=vorraete', opener: (p) => p.locator('app-vorraete-tab .product__main').first() },
  { name: 'Einkauf abschließen', url: '/demo/haushalt?tab=einkaufen', opener: (p) => p.getByRole('button', { name: 'Einkauf abschließen' }).first() },
];
for (const d of KEYBOARD_DIALOGS) {
  test(`${d.name}: focus stays in the dialog and returns`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('http://localhost:8000/api/**', (r) => r.abort());
    await page.goto(d.url);
    await page.waitForLoadState('networkidle');
    const opener = d.opener(page);
    await opener.focus();
    await page.keyboard.press('Enter');
    const dlg = page.getByRole('dialog').last();
    await expect(dlg).toBeVisible();
    await expect.poll(() => dlg.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      expect(await dlg.evaluate((el) => el.contains(document.activeElement)), `Tab ${i + 1} verlässt den Dialog`).toBe(true);
    }
    await page.keyboard.press('Escape');
    // Ungespeicherte Eingaben fragen nach – hier wurde nichts eingegeben
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
}

// ---------- Dunkel: Kontraste und Namen (axe) am Handy und am Rechner ----------
for (const width of [390, 1440]) {
  for (const view of VIEWS) {
    test(`${view.name} dark at ${width}px`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(() => localStorage.setItem('4io-darstellung', 'dark'));
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
      await page.route('http://localhost:8000/api/**', (r) => r.abort());
      await page.goto(view.url);
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      if (view.open) {
        await page.waitForLoadState('networkidle');
        await view.open(page);
      }
      await view.ready(page);
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).disableRules(['target-size']).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    });
  }
}

// ---------- Ablauf „Routine verschieben“ am Handy: direkt im Zeilenmenü, ohne Formular ----------
test('a routine can be moved from its row menu on the phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/haushalt?tab=aufgaben&ansicht=wiederkehrend');
  const menu = page.getByRole('button', { name: 'Aktionen für Bad putzen' });
  await menu.click();
  await page.getByRole('menuitem', { name: 'Auf morgen verschieben' }).click();
  await expect(page.getByText('„Bad putzen“ verschoben auf morgen.')).toBeVisible();
  // Pausierte Routinen bieten kein Verschieben an
  await page.getByRole('button', { name: 'Aktionen für Rasen mähen' }).click();
  await expect(page.getByRole('menuitem', { name: 'Fortsetzen' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Auf morgen verschieben' })).toHaveCount(0);
});

// ---------- Gegenstand: gewählter Reiter rückt am Handy ins Bild ----------
test('the chosen item tab scrolls into view on the phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/haushalt?tab=inventar');
  await page.locator('.item__main', { hasText: 'Geschirrspüler' }).click();
  const docs = page.getByRole('tab', { name: 'Dokumente' });
  await docs.click();
  await expect(docs).toHaveAttribute('aria-selected', 'true');
  await expect(docs).toBeInViewport({ ratio: 1 });
});
