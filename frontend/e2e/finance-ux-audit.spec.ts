import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * UX-/Accessibility-Audit Finanzen (docs/audits/FINANZEN_V1_UX_AUDIT_2026-11-29.md): echte Nutzeraktionen statt
 * statischer Ansichten — Reiter per Tastatur, Dialoge öffnen/schließen mit Fokus-Rückgabe, Pflichtfelder,
 * „Beträge ausblenden“, axe in allen Dialogen hell und dunkel, Reiter am Handy ohne Überlappung (320–390 px).
 */
const BASE = '/demo/finanzen';

async function setup(page: Page, tab = 'overview', mode: 'light' | 'dark' = 'light') {
  await page.addInitScript((m) => localStorage.setItem('4io-darstellung', m), mode);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: mode });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(`${BASE}?tab=${tab}`);
  await expect(page.getByRole('tablist', { name: 'Finanzansichten' })).toBeVisible();
}

async function axe(page: Page, include?: string) {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
  if (include) builder = builder.include(include);
  const results = await builder.analyze();
  const summary = results.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

test('Reiter: Pfeile, Pos1 und Ende wechseln die Ansicht, der Fokus bleibt sichtbar am Reiter', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page);
  const overview = page.getByRole('tab', { name: 'Übersicht' });
  await overview.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Transaktionen' })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Transaktionen' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'Sparziele' })).toBeFocused();
  await expect(page.getByRole('tabpanel')).toContainText('Deine Sparziele');
  await page.keyboard.press('Home');
  await expect(overview).toBeFocused();
  // sichtbarer Fokus (kein outline: none)
  const outline = await overview.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');
});

for (const width of [320, 375, 390]) {
  test(`Reiter am Handy (${width} px): kein Reiter überlagert den nächsten, der gewählte bleibt sichtbar`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await setup(page, 'goals');
    const boxes = await page.getByRole('tab').evaluateAll((tabs) => tabs.map((t) => {
      const r = t.getBoundingClientRect();
      return { left: r.left, right: r.right, height: r.height, scrollW: t.scrollWidth, clientW: t.clientWidth };
    }));
    for (let i = 1; i < boxes.length; i++) expect(boxes[i].left).toBeGreaterThanOrEqual(boxes[i - 1].right - 0.5);
    for (const b of boxes) {
      expect(b.scrollW).toBeLessThanOrEqual(b.clientW + 1); // Text passt in seinen Reiter
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    const selected = await page.getByRole('tab', { name: 'Sparziele' }).boundingBox();
    expect(selected!.x + selected!.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

test('Transaktion erfassen: Dialog per Tastatur, Pflichtfeld meldet sich am Feld, Escape gibt den Fokus zurück', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page, 'transactions');
  const trigger = page.getByRole('button', { name: /^Transaktion( erfassen)?$/ }).first();
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(':focus')).toHaveCount(1); // Fokus liegt im Dialog
  await dialog.getByRole('button', { name: /Speichern/ }).click();
  const amount = dialog.getByLabel('Betrag in EUR');
  await expect(amount).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('Beträge ausblenden: Schalter meldet seinen Zustand und maskiert Beträge in allen Karten', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page);
  // ein fester Name, der Zustand steckt in aria-pressed (Name und Zustand widersprechen sich nie)
  const toggle = page.getByRole('button', { name: 'Beträge ausblenden' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.fin-hero__value')).not.toContainText(/\d/);
  await toggle.click();
});

const DIALOGS: { tab: string; open: (p: Page) => Promise<void>; name: string }[] = [
  { tab: 'transactions', name: 'Transaktion', open: (p) => p.getByRole('button', { name: /^Transaktion( erfassen)?$/ }).first().click() },
  { tab: 'transactions', name: 'Wiederkehrende Zahlung', open: (p) => p.locator('app-finance-recurring').getByRole('button', { name: /Zahlung anlegen|Neue Zahlung/ }).first().click() },
  { tab: 'contracts', name: 'Vertrag', open: (p) => p.getByRole('button', { name: /^Vertrag( hinzufügen)?$/ }).first().click() },
  { tab: 'budgets', name: 'Budget', open: (p) => p.getByRole('button', { name: /^Budget( ändern| festlegen)?$/ }).first().click() },
  { tab: 'budgets', name: 'Kategorien', open: (p) => p.getByRole('button', { name: 'Kategorien verwalten' }).first().click() },
  { tab: 'goals', name: 'Sparziel', open: (p) => p.getByRole('button', { name: /^Sparziel( erstellen)?$/ }).first().click() },
];

for (const mode of ['light', 'dark'] as const) {
  for (const d of DIALOGS) {
    test(`Dialog „${d.name}“ ${mode} 390 px: ohne WCAG-Verstöße, Escape schließt`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await setup(page, d.tab, mode);
      await d.open(page);
      const dialog = page.getByRole('dialog').last();
      await expect(dialog).toBeVisible();
      await page.waitForTimeout(300);
      await axe(page, '[role="dialog"]');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
  }
}

test('Fehlerzustand: schlägt „Zeitraum in Zahlen“ fehl, steht eine Meldung mit „Erneut versuchen“ da', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 'test' } }));
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 'test', user: { name: 'Mira', email: 'mira@example.com' } } }));
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true } }));
  await page.route('**/api/v1/organisation/today/**', (r) => r.fulfill({ json: { items: [], event_count: 0 } }));
  let failRange = true;
  await page.route('**/api/v1/finanzen/private/**', (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.endsWith('/summary/range/')) {
      if (failRange) return r.fulfill({ status: 500, json: {} });
      return r.fulfill({ json: { from: url.searchParams.get('from'), to: url.searchParams.get('to'), currency: 'EUR', income: '0.00', actual_expenses: '12.00',
        refunds: '0.00', surplus: '-12.00', saved_actual: '0.00', savings_rate: null, planned: '0.00', planned_items: [] } });
    }
    if (url.pathname.endsWith('/summary/')) {
      const month = url.searchParams.get('month');
      return r.fulfill({ json: { month, currency: 'EUR', budget: '1000.00', total: '1000.00', saved: '0.00', available: '988.00', income: '0.00',
        expenses: '12.00', savings_target: '0.00', savings_current: '0.00', has_data: true, categories: [], recent: [] } });
    }
    if (url.pathname.endsWith('/transactions/')) {
      const today = new Date().toLocaleDateString('sv-SE');
      return r.fulfill({ json: [{ id: 1, type: 'EXPENSE', amount: '12.00', currency: 'EUR', date: today, category: null, note: 'Bäcker', recurring: false }] });
    }
    return r.fulfill({ json: [] });
  });
  await page.goto('/finanzen');
  await page.getByRole('button', { name: 'Anderer Zeitraum' }).click();
  await page.getByRole('group', { name: 'Zeitraum der Übersicht' }).getByText('Woche', { exact: true }).click();
  const alert = page.getByRole('alert').filter({ hasText: 'Zeitraum in Zahlen' });
  await expect(alert).toBeVisible();
  failRange = false;
  await alert.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.locator('app-finance-range-figures')).toBeVisible();
});
