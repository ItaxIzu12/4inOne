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
