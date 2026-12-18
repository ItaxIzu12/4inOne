import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Notizen › Fotos & PDF (Test 31.10.2026) in der Demo: anhängen, ungültige Typen abweisen, Vorschau auf der Karte,
// wieder entfernen. Typprüfung am Inhalt, Entfernen der Fotodaten und Rechte: backend/organisation/test_notizen_dateien.py.

// Kleinstes gültiges PNG (1 × 1 px)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test.beforeEach(async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
});

for (const width of [390, 1440]) {
  test(`a note takes photos and PDFs, shows a preview and can drop them again (${width}px)`, async ({ page }) => {
    // Planner Phase 07: Anhänge gibt es, sobald die Notiz gespeichert ist; sie werden sofort hochgeladen (Autosave)
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/demo/organisation?tab=notes');
    await page.getByRole('button', { name: /^(Neue Notiz|Notiz erstellen)$/ }).filter({ visible: true }).first().click();
    await expect(page.getByLabel('Titel', { exact: true })).toBeFocused();
    await page.keyboard.type('Waschmaschine');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Typenschild und Anleitung');
    await expect(page.locator('.npane__state')).toHaveText(/Gespeichert \d/);
    await page.getByLabel('Foto oder PDF anhängen').setInputFiles([
      { name: 'typenschild.png', mimeType: 'image/png', buffer: PNG },
      { name: 'anleitung.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') },
      { name: 'notiz.txt', mimeType: 'text/plain', buffer: Buffer.from('x') },
    ]);
    const pane = page.locator('.npane');
    await expect(pane.locator('.na__tile')).toHaveCount(2);
    await expect(pane.getByRole('alert')).toContainText('„notiz.txt“: nur Fotos (JPG, PNG, WebP) und PDF.');
    await page.waitForFunction(() =>
      document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity),
    );
    expect((await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations).toEqual([]);

    if (width < 900) await page.getByRole('button', { name: 'Notizen', exact: true }).click();
    const row = page.locator('.nrow', { hasText: 'Waschmaschine' });
    await expect(row).toContainText('2 Anhänge');

    // Entfernen wirkt sofort und bleibt
    await row.locator('.nrow__main').click();
    await pane.getByRole('button', { name: 'anleitung.pdf entfernen' }).click();
    await expect(pane.locator('.na__tile')).toHaveCount(1);
    if (width < 900) await page.getByRole('button', { name: 'Notizen', exact: true }).click();
    await expect(row).toContainText('1 Anhang');
  });
}
