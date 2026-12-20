import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Travel R5 (19.12.2026, docs/travel/TRAVEL_REMINDER_SYSTEM.md): „Meine Erinnerungen“ in Reise › Vorbereitung (Demo) –
 * anlegen, bearbeiten, löschen per Tastatur und Maus, Fokus kehrt zurück, axe ohne Befunde in Karte und Dialog,
 * hell und dunkel, 390 px und Desktop.
 */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function open(page: Page, width: number, theme: 'light' | 'dark') {
  await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
  await page.addInitScript((t) => localStorage.setItem('4io-darstellung', t), theme);
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/reisen?trip=1&tab=planung');
  await expect(page.getByRole('heading', { name: 'Meine Erinnerungen' })).toBeVisible();
}

for (const [width, theme] of [[390, 'light'], [1440, 'dark']] as const) {
  test(`Meine Erinnerungen: anlegen, bearbeiten, löschen (${width} px, ${theme})`, async ({ page }) => {
    await open(page, width, theme);
    const card = page.locator('app-trip-reminders section');
    await expect(card).toContainText('Bahn-Tickets aufs Handy laden');
    await expect(card).toContainText('Nur für dich');
    expect((await new AxeBuilder({ page }).include('app-trip-reminders').withTags(TAGS).analyze()).violations).toEqual([]);

    const add = card.getByRole('button', { name: 'Erinnerung hinzufügen' });
    await add.click();
    const dialog = page.getByRole('dialog', { name: 'Erinnerung hinzufügen' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Steht nur hier, nicht in der Glocke oder im Push.')).toBeVisible();
    expect((await new AxeBuilder({ page }).include('[role=dialog]').withTags(TAGS).analyze()).violations).toEqual([]);
    await dialog.getByLabel('Woran?').fill('Sonnencreme einpacken');
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(dialog).toBeHidden();
    await expect(card).toContainText('Sonnencreme einpacken');
    await expect(card.getByRole('status')).toHaveText('Erinnerung angelegt.');
    await expect(add).toBeFocused();

    const edit = card.getByRole('button', { name: 'Sonnencreme einpacken bearbeiten' });
    await expect(edit).toHaveCSS('height', '44px');
    await edit.focus();
    await page.keyboard.press('Enter');
    const editDialog = page.getByRole('dialog', { name: 'Erinnerung bearbeiten' });
    await editDialog.getByLabel('Woran?').fill('Sonnencreme kaufen');
    await editDialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(card).toContainText('Sonnencreme kaufen');
    await expect(card.getByRole('status')).toHaveText('Erinnerung gespeichert.');

    await card.getByRole('button', { name: 'Sonnencreme kaufen bearbeiten' }).click();
    const delDialog = page.getByRole('dialog', { name: 'Erinnerung bearbeiten' });
    await delDialog.getByRole('button', { name: 'Erinnerung löschen' }).click();
    await delDialog.getByRole('button', { name: 'Ja, löschen' }).click();
    await expect(card).not.toContainText('Sonnencreme kaufen');
    await expect(card.getByRole('status')).toHaveText('Erinnerung gelöscht.');
  });
}
