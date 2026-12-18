import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { pickDate, pickTime } from './helpers';

/**
 * Reisen V2 Erweiterungen (docs/DECISIONS.md D36) in der Demo: Entwurf ohne Termin anlegen und zur Reise machen (E5),
 * im Haushalt geteilte Idee nur lesen und übernehmen (E9), Reiseausgabe in Finanzen übernehmen und rückgängig machen
 * (E11). Push (E8) braucht den Service Worker eines Produktionsbuilds – dafür Backend-Tests und Unit-Spec.
 */
function iso(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
async function axe(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
}
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
async function submit(page: Page) {
  await page.locator('app-modal-form form').evaluate((f: HTMLFormElement) => f.requestSubmit());
}

test('E5: Entwurf ohne Termin anlegen, dann mit Zeitraum zur Reise machen', async ({ page }) => {
  await page.goto('/demo/reisen/meine-reisen');
  const drafts = page.locator('app-trip-drafts');
  await expect(drafts.getByRole('heading', { name: /Entwürfe ohne Termin/ })).toBeVisible();
  await expect(drafts.getByText('Japan zur Kirschblüte')).toBeVisible();

  await drafts.getByRole('button', { name: 'Entwurf anlegen' }).click();
  await page.locator('app-modal-form form input').first().fill('Island im Sommer');
  await submit(page);
  await expect(drafts.getByRole('heading', { name: 'Island im Sommer' })).toBeVisible();

  const card = drafts.locator('li', { hasText: 'Japan zur Kirschblüte' });
  await card.getByRole('button', { name: 'Zeitraum festlegen' }).click();
  await pickDate(page, page.getByLabel('Erster Tag', { exact: true }), iso(40));
  await pickDate(page, page.getByLabel('Letzter Tag', { exact: true }), iso(47));
  await submit(page);
  await expect(page.locator('h1')).toHaveText('Japan zur Kirschblüte');
});

test('E9: geteilte Idee von Max nur lesen, Filter nach Herkunft, „Zu meinen Ideen“ kopiert', async ({ page }) => {
  await page.goto('/demo/reisen/entdecken');
  const max = page.locator('.dc-card', { hasText: 'Gardasee' });
  await expect(max.getByText('Von Max')).toBeVisible();
  await expect(max.getByRole('button', { name: /bearbeiten/ })).toHaveCount(0);

  await page.getByRole('radiogroup', { name: 'Ideen nach Herkunft filtern' }).getByRole('radio', { name: 'Aus dem Haushalt' }).click();
  await expect(page.locator('.dc-card')).toHaveCount(1);
  await max.getByRole('button', { name: 'Zu meinen Ideen' }).click();
  await expect(page.getByRole('status')).toContainText('„Gardasee“ steht jetzt auch in deinen Ideen.');

  await page.getByRole('radiogroup', { name: 'Ideen nach Herkunft filtern' }).getByRole('radio', { name: 'Von mir' }).click();
  const mine = page.locator('.dc-card', { hasText: 'Gardasee' });
  await expect(mine).toHaveCount(1);
  await expect(mine.getByRole('button', { name: 'Gardasee bearbeiten' })).toBeVisible();
});

test('E11: Ausgabe in Finanzen übernehmen und rückgängig machen – nur eigene, nur einmal', async ({ page }) => {
  await page.goto('/demo/reisen?trip=1&tab=budget');
  const card = page.locator('app-trip-expense-finance');
  await expect(card.getByRole('heading', { name: 'In deine Finanzen' })).toBeVisible();
  await expect(card.getByText('Bahntickets')).toHaveCount(0); // hat Max bezahlt
  await card.getByRole('button', { name: 'Hotelanzahlung in Finanzen übernehmen' }).click();
  await expect(page.locator('#tef-amount')).toHaveValue('200.00');
  await submit(page);
  const row = card.locator('li', { hasText: 'Hotelanzahlung' });
  await expect(row).toContainText('200,00');
  await expect(row.getByRole('button', { name: /in Finanzen übernehmen/ })).toHaveCount(0);
  await row.getByRole('button', { name: 'Übernahme von Hotelanzahlung rückgängig machen' }).click();
  await expect(row.getByRole('button', { name: 'Hotelanzahlung in Finanzen übernehmen' })).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 1280]) {
    test(`Erweiterungen barrierearm und ohne Querscrollen (${theme}, ${width}px)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.addInitScript((t) => localStorage.setItem('4io-darstellung', t), theme);
      await page.setViewportSize({ width, height: 900 });
      for (const path of ['/demo/reisen/meine-reisen', '/demo/reisen/entdecken', '/demo/reisen?trip=1&tab=budget']) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        await noOverflow(page);
        await axe(page);
      }
      await page.locator('app-trip-expense-finance').getByRole('button', { name: 'Hotelanzahlung in Finanzen übernehmen' }).click();
      await expect(page.locator('#tef-amount')).toBeVisible();
      await axe(page);
    });
  }
}

test('Dublettenprüfung: gleiche Buchung am selben Tag – Hinweis, „Daten prüfen“ führt zurück, „Trotzdem speichern“ legt an', async ({ page }) => {
  await page.goto('/demo/reisen?trip=2&tab=buchungen');
  const list = page.locator('app-trip-bookings');
  await expect(list.locator('.bk__title')).toHaveText(['DUS → VRN', 'VRN → MUC', 'MUC → DUS', 'Malcesine → Limone', 'Mietwagen']);
  await list.getByRole('button', { name: 'Buchung', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Mietwagen' }).click();
  await dialog.locator('#booking-from').fill('Flughafen Verona');
  await dialog.locator('#booking-title').fill('mietwagen');
  await pickTime(page, dialog.getByLabel('Uhrzeit').first(), '09:30');
  await pickTime(page, dialog.getByLabel('Uhrzeit').nth(1), '18:00');
  await submit(page);

  const alert = dialog.getByRole('alert');
  await expect(alert).toContainText('In dieser Reise gibt es schon „Mietwagen“');
  await expect(dialog.getByRole('button', { name: 'Trotzdem speichern' })).toBeVisible();
  await axe(page);
  await dialog.getByRole('button', { name: 'Daten prüfen' }).click();
  await expect(alert).toHaveCount(0);
  await expect(dialog.locator('#booking-title')).toHaveValue('mietwagen');

  await submit(page);
  await expect(alert).toBeVisible();
  await dialog.getByRole('button', { name: 'Trotzdem speichern' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(list.locator('.bk__title')).toHaveText(['DUS → VRN', 'VRN → MUC', 'MUC → DUS', 'Malcesine → Limone', 'Mietwagen', 'mietwagen']);
  await noOverflow(page);
});

test('Lebenszyklus: unterwegs „Heute“ und „Reise beenden“, danach Rückblick; zurücknehmen und vergangene Reise', async ({ page }) => {
  // Reise, die heute beginnt: aus einem Entwurf mit Zeitraum ab heute
  await page.goto('/demo/reisen/meine-reisen');
  const card = page.locator('app-trip-drafts li', { hasText: 'Japan zur Kirschblüte' });
  await card.getByRole('button', { name: 'Zeitraum festlegen' }).click();
  await pickDate(page, page.getByLabel('Erster Tag', { exact: true }), iso(0));
  await pickDate(page, page.getByLabel('Letzter Tag', { exact: true }), iso(3));
  await submit(page);
  await expect(page.locator('h1')).toHaveText('Japan zur Kirschblüte');
  await page.getByRole('button', { name: 'Ohne Vorschläge starten' }).click();

  const overview = page.locator('app-trip-overview');
  await expect(overview.getByRole('heading', { name: 'Heute unterwegs' })).toBeVisible();
  await expect(overview.locator('button.tile-card', { hasText: 'Packliste' }) /* Kachel; „Vorschläge zur Reise“ darf am Abreisetag noch die Packliste vorschlagen (TC2) */).toHaveCount(0);
  await axe(page);
  await overview.getByRole('button', { name: 'Reise beenden' }).click();
  await expect(overview.getByRole('heading', { name: 'Rückblick' })).toBeVisible();
  await expect(overview.getByRole('heading', { name: 'Heute unterwegs' })).toHaveCount(0);
  await expect(overview.getByText('Tatsächlich ausgegeben')).toBeVisible();
  await overview.getByRole('button', { name: 'Abschluss zurücknehmen' }).click();
  await expect(overview.getByRole('heading', { name: 'Heute unterwegs' })).toBeVisible();

  // Vergangene, abgeschlossene Reise: Rückblick statt Vorbereitung; der Status-Dialog bietet nur Mögliches
  await page.goto('/demo/reisen?trip=4');
  await expect(overview.getByRole('heading', { name: 'Rückblick' })).toBeVisible();
  await expect(overview.getByRole('heading', { name: 'Bis zur Abreise' })).toHaveCount(0);
  await expect(overview.locator('button.tile-card', { hasText: 'Packliste' })).toHaveCount(0);
  await expect(overview.getByRole('button', { name: 'Abschluss zurücknehmen' })).toHaveCount(0);
  await axe(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
});
