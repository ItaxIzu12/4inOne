import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Haushalt › Inventar › Dokumente (Home Phase 07, vorher Fotos & PDF im Geräteformular seit 31.10.2026, Demo). Rechte (wer löschen darf),
// Typprüfung und das Entfernen der Fotodaten prüft das Backend: backend/haushalt/test_ordner_anhaenge.py.

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test.beforeEach(async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
});

for (const width of [390, 1440]) {
  test(`an item gets documents with a type in its detail (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/demo/haushalt?tab=inventar');
    // Home Phase 07: Gegenstand anlegen, danach öffnet das Detail; Dokumente mit Art im Bereich „Dokumente“
    await page.getByRole('button', { name: /Gegenstand hinzufügen/ }).first().click();
    const form = page.getByRole('dialog', { name: 'Neuer Gegenstand' });
    await form.getByLabel('Name', { exact: true }).fill('Trockner');
    await expect(form).toContainText('Sehen alle Erwachsenen im Haushalt');
    await form.getByRole('button', { name: 'Anlegen' }).click();
    const detail = page.getByRole('dialog', { name: 'Trockner' });
    await detail.getByRole('tab', { name: /Dokumente/ }).click();
    await expect(detail).toContainText('Noch keine Dokumente');
    await detail.locator('input[type=file]').setInputFiles([{ name: 'typenschild.png', mimeType: 'image/png', buffer: PNG }]);
    await expect(detail.locator('.inv__rowtitle', { hasText: 'typenschild.png' })).toBeVisible();
    await detail.locator('input[type=file]').setInputFiles([{ name: 'rechnung.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') }]);
    await expect(detail.locator('.inv__rowtitle')).toHaveText(['typenschild.png', 'rechnung.pdf']);
    // Falsche Art wird vor dem Hochladen abgewiesen
    await detail.locator('input[type=file]').setInputFiles([{ name: 'liste.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }]);
    await expect(detail.getByRole('alert')).toHaveText('Nur Fotos (JPG, PNG, WebP) und PDF.');
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations).toEqual([]);
    // Löschen über das Zeilenmenü
    await detail.getByRole('button', { name: 'Aktionen für rechnung.pdf' }).click();
    await page.getByRole('menuitem', { name: 'Löschen' }).click();
    await expect(detail.locator('.inv__rowtitle')).toHaveText(['typenschild.png']);
  });
}
