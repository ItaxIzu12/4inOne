import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Haushalt in der neuen Navigation (D42, docs/DESIGN_SYSTEM.md): Klappkarte, „Im Blick“, Einkaufen im Laden, Abschluss.
// Offline, geteilte Haushalte und Rechte gegen die echte Datenbank: e2e-fullstack/haushalt-v3.spec.ts.
async function open(page: Page, width = 1280, mode: 'light' | 'dark' = 'light') {
  await page.addInitScript((m) => {
    localStorage.setItem('lumiknot-navigation', 'v3');
    localStorage.setItem('4io-darstellung', m);
  }, mode);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: mode });
  await page.setViewportSize({ width, height: 844 });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/haushalt');
  await expect(shop(page).locator('.row').first()).toBeVisible();
}
const shop = (page: Page) => page.locator('app-fold-shopping');
const tasks = (page: Page) => page.locator('app-fold-tasks');
const start = (page: Page) => shop(page).getByRole('button', { name: 'Einkaufsmodus starten' }).click();

test('the card shows the missing articles and today’s tasks with who does them', async ({ page }) => {
  await open(page);
  await expect(shop(page).getByRole('heading', { name: 'Wocheneinkauf' })).toBeVisible();
  await expect(shop(page).locator('.sub')).toHaveText('9 Artikel fehlen, 2 sind schon im Wagen');
  await expect(tasks(page).locator('.sub')).toContainText('3 Aufgaben, etwa 45 Min.');
  await expect(tasks(page).locator('.row').first()).toContainText('Zuständig: Sophie');
  await expect(page.locator('.page-subtitle')).toHaveText('Einkauf und Aufgaben für Sophie und Max');
  // Jede Aufgabe steht genau einmal da, der Rest erst auf Wunsch
  await expect(page.getByText('Bad putzen', { exact: true })).toHaveCount(1);
  await expect(page.locator('#hh-more')).toHaveCount(0);
});

test('tick, undo and add an article without leaving the overview', async ({ page }) => {
  await open(page);
  await shop(page).getByRole('button', { name: 'Milch, 2 l abhaken' }).click();
  await expect(shop(page).locator('.sub')).toHaveText('8 Artikel fehlen, 3 sind schon im Wagen');
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(shop(page).locator('.sub')).toHaveText('9 Artikel fehlen, 2 sind schon im Wagen');
  const field = shop(page).getByLabel('Artikel hinzufügen');
  await field.fill('3 kg Kartoffeln');
  await field.press('Enter');
  await expect(shop(page).locator('.row', { hasText: 'Kartoffeln' })).toContainText('3 kg');
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();
});

test('completing a task updates the count', async ({ page }) => {
  await open(page);
  await tasks(page).getByRole('button', { name: 'Bad putzen als erledigt markieren' }).click();
  await expect(tasks(page).locator('.sub')).toContainText('3 von 5 erledigt');
});

test('reminders mix the areas; everything else stays behind one button', async ({ page }) => {
  await open(page);
  const eye = page.getByRole('region', { name: 'Im Blick' });
  await expect(eye.getByRole('listitem')).toHaveCount(3);
  await expect(eye).toContainText('Hackfleisch');
  await expect(eye).toContainText('1 Vertrag bald kündbar');
  await expect(eye.getByRole('button', { name: 'Entsorgen: Hackfleisch' })).toBeVisible();
  const more = page.getByRole('button', { name: /Mehr aus dem Haushalt/ });
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  for (const name of [/Nach Räumen/, /Anstehende Routinen/, /^Vorräte/, /Inventar & Wartung/, /^Verträge/, /Diesen Monat erledigt/]) {
    await expect(page.locator('#hh-more').getByRole('heading', { name })).toBeVisible();
  }
  await eye.getByRole('button', { name: /1 Vertrag bald kündbar/ }).click();
  await expect(page).toHaveURL(/bereich=vertraege/);
});

test('shopping on the phone takes the page and gives it back', async ({ page }) => {
  await open(page, 390);
  await start(page);
  const heading = page.getByRole('heading', { level: 1, name: 'Noch 9 Artikel' });
  await expect(heading).toBeFocused();
  await expect(page.getByRole('tab').first()).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Mobile Navigation' })).toBeHidden();
  await page.getByRole('button', { name: /Milch, 2 l abhaken/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Noch 8 Artikel' })).toBeVisible();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(heading).toBeVisible();
  await page.getByRole('button', { name: 'Beenden' }).click();
  await expect(page.getByRole('navigation', { name: 'Mobile Navigation' })).toBeVisible();
  await expect(page.getByRole('tab', { selected: true })).toBeVisible();
});

test('leaving the page during shopping brings the navigation back', async ({ page }) => {
  await open(page);
  await start(page);
  await expect(page.locator('#mode-heading')).toBeVisible();
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Plan' }).click();
  await expect(page.locator('#mode-heading')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('navigation', { name: 'Mobile Navigation' })).toBeVisible();
});

test('nothing is booked before the amount is confirmed', async ({ page }) => {
  await open(page, 390);
  await start(page);
  await page.getByRole('button', { name: 'Einkauf abschließen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('2 Artikel gekauft, alles bekommen');
  await expect(dialog.getByRole('button', { name: 'Ohne Betrag abschließen' })).toBeVisible();
  await dialog.getByText('Artikel und Mengen prüfen').click();
  await dialog.getByRole('button', { name: /gekauft – antippen/ }).first().click();
  await expect(dialog).toContainText('1 Artikel gekauft, 1 bleibt auf der Liste');
  await dialog.getByLabel(/Betrag in Euro/).fill('12,40');
  await dialog.getByLabel(/Betrag in Euro/).blur();
  await dialog.getByRole('button', { name: /12,40.€ als Ausgabe buchen/ }).click();
  await expect(page.getByText(/Einkauf abgeschlossen · 12,40.€ in Finanzen gebucht/)).toBeVisible();
});

for (const [width, mode] of [[1280, 'light'], [768, 'dark'], [390, 'light'], [320, 'dark']] as const) {
  test(`${width} px ${mode}: no overflow, reachable targets, no axe findings`, async ({ page }) => {
    await open(page, width, mode);
    const check = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      const small = await page.locator('#hh-panel').evaluate((p) => [...p.querySelectorAll('button, summary')].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && (r.height < 43.5 || r.width < 43.5);
      }).map((b) => b.textContent?.trim() || b.getAttribute('aria-label')));
      expect(small).toEqual([]);
      expect((await new AxeBuilder({ page }).include('#hh-panel').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
    };
    await check();
    await start(page);
    await expect(page.locator('#mode-heading')).toBeVisible();
    await check();
  });
}
