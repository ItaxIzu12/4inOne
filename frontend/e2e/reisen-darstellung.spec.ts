import { test, expect, Page } from '@playwright/test';

// Abschlussprüfung Reisen V1 (27.12.2026, docs/travel/TRAVEL_FINAL_PRODUCT_AUDIT.md): kleine Darstellungsfehler, die
// auf den Screenshots der echten Anwendung auffielen und nicht zurückkommen sollen.

const PAGES = ['/demo/reisen', '/demo/reisen/meine-reisen', '/demo/reisen/entdecken', '/demo/reisen/fluege', '/demo/reisen/dokumente'];

async function phone(page: Page, url: string) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await expect(page.locator('app-travel-page-header h1')).toBeVisible();
}

for (const [name, width, height] of [['Handy', 390, 844], ['Rechner', 1440, 900]] as const) {
  test(`${name}: der Seitenkopf steht auf allen fünf Unterseiten an derselben Stelle`, async ({ page }) => {
    const spots: string[] = [];
    for (const url of PAGES) {
      await page.setViewportSize({ width, height });
      await page.goto(url);
      const icon = page.locator('app-travel-page-header .heading-icon');
      await expect(icon).toBeVisible();
      const box = (await icon.boundingBox())!;
      spots.push(`${Math.round(box.x)}/${Math.round(box.y)}`);
    }
    expect(new Set(spots).size, spots.join(', ')).toBe(1);
  });
}

test('Handy: Hauptknopf überall in der Reisefarbe', async ({ page }) => {
  const colours: string[] = [];
  for (const url of ['/demo/reisen/meine-reisen', '/demo/reisen/entdecken', '/demo/reisen/dokumente']) {
    await phone(page, url);
    const button = page.locator('.mobile-action__btn');
    await expect(button).toBeVisible();
    colours.push(await button.evaluate((el) => getComputedStyle(el).backgroundColor));
  }
  expect(new Set(colours).size, colours.join(' | ')).toBe(1);
});

test('Kopfkarte: der Zeitraum wird links nicht abgeschnitten', async ({ page }) => {
  await page.goto('/demo/reisen');
  const facts = page.locator('.pass__facts').first();
  await expect(facts).toBeVisible();
  const { cut, text } = await facts.evaluate((el) => {
    const left = parseFloat(getComputedStyle(el).clipPath.replace(/[()]/g, ' ').trim().split(/\s+/).pop() ?? '0');
    const range = document.createRange();
    range.selectNodeContents(el.querySelector('span')!);
    return { cut: el.getBoundingClientRect().left + left, text: range.getBoundingClientRect().left };
  });
  expect(text).toBeGreaterThanOrEqual(cut + 1);
});

test('Flugkarte: die Richtung steht nicht doppelt, wenn der Titel schon „Hinflug“ heißt', async ({ page }) => {
  await page.goto('/demo/reisen');
  const card = page.locator('app-flight-card').filter({ has: page.locator('.flight__carrier', { hasText: /^\s*Hinflug\s*$/ }) }).first();
  await expect(card).toBeVisible();
  await expect(card.locator('.flight__leg')).toHaveCount(0);
});
