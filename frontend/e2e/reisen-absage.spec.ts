import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * Travel TC7 (27.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): Reise in der Demo vorbereiten und absagen →
 * „Was hängt an dieser Reise?“ zeigt die Folgen, je Folge ein Knopf; Löschen fragt nach, der Fokus bleibt in der Karte;
 * wieder aufgenommen verschwindet die Liste. axe ohne Befunde, hell und dunkel, 390 px und Desktop.
 */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

for (const [width, theme] of [[390, 'light'], [390, 'dark'], [1440, 'light'], [1440, 'dark']] as const) {
  test(`Reise absagen und Folgen klären (${width} px, ${theme})`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    await page.addInitScript((t) => localStorage.setItem('4io-darstellung', t), theme);
    await page.route('http://localhost:8000/api/**', (r) => r.abort());
    const axe = async () => expect((await new AxeBuilder({ page }).include('app-trip-consequences').withTags(TAGS).analyze()).violations).toEqual([]);

    // Etwas an die Reise hängen: zwei Einkäufe aus der Packliste, Aufgaben zu Hause
    await page.goto('/demo/reisen?trip=1&tab=packliste');
    await page.getByRole('button', { name: 'Auf Einkaufsliste' }).click();
    await expect(page.locator('.buy').getByRole('status')).toBeVisible();
    await page.getByRole('tab', { name: 'Übersicht' }).click();
    const prep = page.locator('app-trip-home-prep');
    await prep.getByRole('button', { name: 'Aufgaben auswählen' }).click();
    await prep.getByRole('button', { name: /Aufgaben? anlegen/ }).click();
    await expect(prep.getByRole('status')).toBeVisible();
    await expect(page.locator('app-trip-consequences')).toHaveCount(0);

    // Absagen
    await page.getByRole('button', { name: 'Reise bearbeiten' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /^Status/ }).or(dialog.getByRole('combobox', { name: 'Status' })).first().click();
    await page.getByRole('option', { name: 'Abgesagt' }).click();
    await dialog.getByRole('button', { name: /Speichern/ }).click();

    const card = page.getByRole('region', { name: 'Was hängt an dieser Reise?' });
    await expect(card.getByRole('listitem')).toHaveCount(2);
    await expect(card).toContainText('2 offene Einträge auf der Einkaufsliste');
    await expect(prep).toHaveCount(0);
    await axe();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    // Löschen fragt nach; Abbrechen ändert nichts und gibt den Fokus zurück
    const remove = card.getByRole('button', { name: /^Von der Liste löschen/ });
    await remove.click();
    await expect(card.getByRole('button', { name: 'Ja, löschen' })).toBeFocused();
    await axe();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(remove).toBeFocused();
    await remove.click();
    await card.getByRole('button', { name: 'Ja, löschen' }).click();
    await expect(card.getByRole('status')).toHaveText('Die offenen Einträge sind von der Einkaufsliste gelöscht.');
    await expect(card.getByRole('heading')).toBeFocused();
    await expect(card.getByRole('listitem')).toHaveCount(1);

    await card.getByRole('button', { name: /^Archivieren/ }).click();
    await card.getByRole('button', { name: 'Ja, archivieren' }).click();
    await expect(card).toContainText('Hier ist nichts mehr offen.');
    await axe();

    // Wieder aufnehmen: keine Folgen mehr, die Vorbereitung ist zurück
    await page.locator('.lifecycle-bar button').click();
    await expect(card).toHaveCount(0);
    await expect(prep.getByRole('button', { name: 'Aufgaben auswählen' })).toBeVisible();
  });
}
