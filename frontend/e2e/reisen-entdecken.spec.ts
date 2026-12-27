import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { pickTime } from './helpers';

// Reisen › Entdecken als persönlicher Inspirationsbereich (05.12.2026, docs/travel/TRAVEL_DISCOVERY_SYSTEM.md und
// TRAVEL_DISCOVERY_UX.md): Suche, Filter, Favoriten, Tags, sichere Links, Anlegen/Bearbeiten/Löschen und die
// kontrollierte Übernahme mit Herkunft und Dublettenschutz – Demo-Daten, Rechner und Handy.

async function go(page: Page, path = '/demo/reisen/entdecken', width = 1440, height = 900) {
  await page.setViewportSize({ width, height });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(path);
  await expect(page.getByRole('heading', { name: 'Entdecken', level: 1 })).toBeVisible();
}
const card = (page: Page, title: string) => page.locator('.dc-card', { has: page.locator('.dc-card__title', { hasText: title }) });
const titles = (page: Page, section: string) => page.locator('.dc-section', { has: page.getByRole('heading', { name: section }) }).locator('.dc-card__title');
const submit = (page: Page) => page.locator('app-modal-form [role="dialog"]').getByRole('button', { name: /Speichern|Übernehmen|Trotzdem übernehmen/ }).click();

test('Suchen, filtern, Favoriten und Tags', async ({ page }) => {
  await go(page);
  // Sammlungen: Favoriten oben, darunter die übrigen
  await expect(titles(page, 'Favoriten')).toHaveText(['Madeira', 'Pastéis de Belém']);
  await expect(titles(page, 'Weitere Ideen')).toHaveCount(6);

  // Suche über Notiz, Ort, Tags – ohne Akzente
  await page.getByRole('searchbox', { name: 'Ideen durchsuchen' }).fill('belem');
  await expect(page.locator('.dc-card__title')).toHaveText(['Pastéis de Belém']);
  await expect(page.locator('#dc-all-title')).toContainText('1 Idee');
  await page.getByRole('searchbox', { name: 'Ideen durchsuchen' }).fill('levada');
  await expect(page.locator('.dc-card__title')).toHaveText(['Madeira']);
  await page.getByRole('searchbox', { name: 'Ideen durchsuchen' }).fill('gibtesnicht');
  await expect(page.getByText('Keine Idee passt zu deiner Auswahl.')).toBeVisible();
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(page.locator('.dc-card')).toHaveCount(8);

  // Kategorien inkl. Kulinarik, Abenteuer und eigener Kategorie; Tags; Art
  const categories = page.getByRole('group', { name: 'Kategorie' });
  await categories.getByRole('button', { name: 'Kulinarik' }).click();
  await expect(page.locator('.dc-card__title')).toHaveText(['Pastéis de Belém']);
  await categories.getByRole('button', { name: 'Abenteuer' }).click();
  await expect(page.locator('.dc-card__title')).toHaveText(['Canyoning im Tessin']);
  await categories.getByRole('button', { name: 'Landleben' }).click();
  await expect(page.locator('.dc-card__title')).toHaveText(['Agriturismo am Hang']);
  await categories.getByRole('button', { name: 'Landleben' }).click();
  await page.getByRole('group', { name: 'Tags' }).getByRole('button', { name: '#Wandern' }).click();
  await expect(page.locator('.dc-card__title')).toHaveText(['Madeira', 'Wanderführer Lofoten']);
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await page.getByRole('radiogroup', { name: 'Ansicht' }).getByRole('radio', { name: 'In Reisen' }).click();
  await expect(page.locator('.dc-card__title')).toHaveText(['Reichstagskuppel']);
  await expect(card(page, 'Reichstagskuppel').getByRole('link', { name: 'Im Ablauf von „Berlin Wochenende“' })).toBeVisible();

  // Favorit umschalten: Porto rückt in die Favoriten
  await page.getByRole('radiogroup', { name: 'Ansicht' }).getByRole('radio', { name: 'Alle' }).click();
  const fav = card(page, 'Porto').getByRole('button', { name: 'Porto als Favorit merken' });
  await expect(fav).toHaveAttribute('aria-pressed', 'false');
  await fav.click();
  await expect(titles(page, 'Favoriten')).toHaveText(['Madeira', 'Porto', 'Pastéis de Belém']);
  await expect(card(page, 'Porto').getByRole('button', { name: 'Porto aus den Favoriten nehmen' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('radiogroup', { name: 'Ansicht' }).getByRole('radio', { name: 'Favoriten' }).click();
  await expect(page.locator('.dc-card')).toHaveCount(3);
  // Geteilte Idee von Max: kein Favoriten-Knopf
  await page.getByRole('radiogroup', { name: 'Ansicht' }).getByRole('radio', { name: 'Alle' }).click();
  await expect(card(page, 'Gardasee').locator('.dc-fav')).toHaveCount(0);

  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    expect((await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()).violations, scheme).toEqual([]);
  }
});

test('Idee anlegen, unsicheren Link ablehnen, bearbeiten und löschen', async ({ page }) => {
  await go(page);
  await page.getByRole('button', { name: 'Idee', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Idee hinzufügen' });
  await dialog.getByRole('button', { name: 'Sehenswürdigkeit' }).click();
  await dialog.locator('#idea-title').fill('Klettersteig Pisciadù');
  await dialog.locator('#idea-place').fill('Dolomiten');
  await dialog.getByRole('button', { name: 'Abenteuer' }).click();
  await dialog.locator('#idea-tags').fill('Berge, #Klettern, berge');
  const invalid = 'Bitte eine gültige Adresse ohne Leerzeichen und ohne Zugangsdaten angeben.';
  for (const [bad, message] of [['javascript:alert(1)', 'Bitte eine Adresse mit http:// oder https:// angeben.'],
    ['https://nutzer:pw@example.org/', invalid], ['https://exa mple.org', invalid]]) {
    await dialog.locator('#idea-url').fill(bad);
    await submit(page);
    await expect(page.getByText(message).first()).toBeVisible();
    await expect(dialog).toBeVisible();
  }
  await dialog.locator('#idea-url').fill('https://example.org/pisciadu');
  await dialog.getByText('Als Favorit merken').click();
  await submit(page);
  await expect(dialog).toBeHidden();

  const created = card(page, 'Klettersteig Pisciadù');
  await expect(created.locator('.dc-card__kicker')).toHaveText('Sehenswürdigkeit · Abenteuer');
  await expect(created.locator('.dc-card__tags li')).toHaveText(['#Berge', '#Klettern']);
  await expect(created.getByRole('link', { name: /example\.org/ })).toHaveAttribute('href', 'https://example.org/pisciadu');
  await expect(created.getByRole('link', { name: /example\.org/ })).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  await expect(titles(page, 'Favoriten')).toContainText(['Klettersteig Pisciadù']);

  // Bearbeiten: eigene Kategorie, Tags ändern, kein Favorit mehr
  await created.getByRole('button', { name: 'Klettersteig Pisciadù bearbeiten' }).click();
  const edit = page.getByRole('dialog', { name: 'Idee bearbeiten' });
  await expect(edit.locator('#idea-tags')).toHaveValue('Berge, Klettern');
  await edit.locator('#idea-custom').fill('Klettersteige');
  await edit.locator('#idea-tags').fill('Sommer');
  await edit.getByText('Als Favorit merken').click();
  await submit(page);
  await expect(edit).toBeHidden();
  await expect(created.locator('.dc-card__kicker')).toHaveText('Sehenswürdigkeit · Klettersteige');
  await expect(created.locator('.dc-card__tags li')).toHaveText(['#Sommer']);
  await expect(page.getByRole('group', { name: 'Kategorie' }).getByRole('button', { name: 'Klettersteige' })).toBeVisible();

  // Löschen
  await created.getByRole('button', { name: 'Klettersteig Pisciadù bearbeiten' }).click();
  await page.getByRole('dialog', { name: 'Idee bearbeiten' }).getByRole('button', { name: 'Idee löschen' }).click();
  await page.getByRole('button', { name: 'Ja, löschen' }).click();
  await expect(created).toHaveCount(0);
});

test('Übernahme: Programmpunkt mit Herkunft, Dublette erst nach Rückfrage, Unterkunft geplant, Entwurf nur einmal', async ({ page }) => {
  await go(page);
  // Schon übernommen: Reichstagskuppel steht im Berliner Ablauf → Hinweis statt Dublette
  await card(page, 'Reichstagskuppel').getByRole('button', { name: 'In Reise übernehmen' }).click();
  const adopt = page.getByRole('dialog', { name: 'In Reise übernehmen' });
  await submit(page);
  await expect(adopt.locator('.dc-conflict')).toContainText('„Reichstagskuppel“ steht schon im Ablauf von „Berlin Wochenende“.');
  await expect(adopt.getByRole('button', { name: 'Trotzdem übernehmen' })).toBeVisible();
  await page.keyboard.press('Escape');

  // Neu: Canyoning mit Uhrzeit, dann ein zweites Mal → Rückfrage, „Trotzdem übernehmen“ legt an
  await card(page, 'Canyoning im Tessin').getByRole('button', { name: 'In Reise übernehmen' }).click();
  await pickTime(page, adopt.getByLabel('Uhrzeit (optional)', { exact: true }), '10:00');
  await submit(page);
  await expect(adopt).toBeHidden();
  await expect(page.getByRole('status')).toContainText('„Canyoning im Tessin“ steht jetzt in „Berlin Wochenende“ (Ablauf).');
  await card(page, 'Canyoning im Tessin').getByRole('button', { name: 'In Reise übernehmen' }).click();
  await submit(page);
  await expect(adopt.locator('.dc-conflict')).toContainText('steht schon im Ablauf von „Berlin Wochenende“');
  await submit(page);
  await expect(adopt).toBeHidden();
  await expect(card(page, 'Canyoning im Tessin').locator('.dc-card__trip')).toHaveCount(2);

  // Unterkunft → geplante Buchung mit „Aus Entdecken“
  await card(page, 'Agriturismo am Hang').getByRole('button', { name: 'In Reise übernehmen' }).click();
  await expect(adopt).toContainText('als geplante Unterkunft (noch nicht gebucht)');
  await expect(adopt).toContainText('Gebucht wird nichts.');
  await submit(page);
  await expect(page.getByRole('status')).toContainText('(Buchungen, geplant)');
  const stayLink = card(page, 'Agriturismo am Hang').getByRole('link', { name: 'Unterkunft in „Berlin Wochenende“ (geplant)' });
  await expect(stayLink).toHaveAttribute('href', /tab=buchungen/);

  // Reiseziel als Entwurf – danach kein zweiter Entwurf
  const porto = card(page, 'Porto');
  await porto.getByRole('button', { name: 'Als Entwurf merken' }).click();
  await expect(page.getByRole('status')).toContainText('„Porto“ steht jetzt als Entwurf unter Meine Reisen');
  await expect(porto.getByRole('button', { name: 'Als Entwurf merken' })).toHaveCount(0);
  await expect(porto.getByRole('link', { name: 'Im Entwurf „Porto“' })).toBeVisible();

  // In der Reise: Herkunft sichtbar, die Idee selbst nicht
  await stayLink.click();
  await expect(page).toHaveURL(/trip=1/);
  const stay = page.locator('app-trip-bookings .bk', { hasText: 'Agriturismo am Hang' });
  await expect(stay.locator('.bk__origin')).toHaveText('Aus Entdecken');
  await expect(stay).toContainText('Geplant');
  await page.getByRole('tab', { name: 'Ablauf' }).click();
  await expect(page.locator('app-trip-itinerary .event', { hasText: 'Canyoning im Tessin' }).first()).toContainText('aus Entdecken');
});

test('Handy 390: Werkzeugleiste und Karten ohne Querscrollen, Favorit 44 px', async ({ page }) => {
  await go(page, '/demo/reisen/entdecken', 390, 844);
  await expect(page.locator('.dc-card').first()).toBeVisible();
  const fav = page.locator('.dc-fav').first();
  expect((await fav.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    expect((await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()).violations, scheme).toEqual([]);
  }
});
