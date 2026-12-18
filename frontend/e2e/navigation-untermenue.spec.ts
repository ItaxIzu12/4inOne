import { expect, test } from '@playwright/test';

// Seitenleiste schmal am Laptop, Untermenü der Bereiche beim Darüberfahren und mit der Tastatur (18.12.2026).
// Die Bereiche wechseln den Reiter, wenn sich ?tab= ändert – auch über die Zurück-Taste.

test.describe('Laptop 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('narrow sidebar by default; hovering an area opens its sub-pages, a click opens the tab', async ({ page }) => {
    await page.goto('/demo/haushalt');
    const sidebar = page.locator('.sidebar');
    await expect(page.getByRole('heading', { level: 1, name: 'Haushalt' })).toBeVisible();
    expect((await sidebar.boundingBox())!.width).toBeLessThanOrEqual(80);

    const finance = page.locator('.nav-item').filter({ has: page.locator('a[data-domain="finance"]') });
    const menu = finance.locator('.flyout');
    await expect(menu).toBeHidden();
    await finance.locator(':scope > a').hover();
    await expect(menu).toBeVisible();
    // Weg der Maus ins Menü hält es offen
    await menu.getByRole('link', { name: 'Transaktionen' }).hover();
    await expect(menu).toBeVisible();
    await menu.getByRole('link', { name: 'Budgets' }).click();
    await expect(page).toHaveURL(/\/demo\/finanzen\?tab=budgets$/);
    await expect(page.getByRole('tab', { name: 'Budgets', selected: true })).toBeVisible();
    // nach dem Klick bleibt das Untermenü zu, auch wenn die Maus noch auf der Leiste steht
    await expect(menu).toBeHidden();

    // innerhalb von Finanzen: anderer Reiter über das Untermenü, Zurück-Taste führt zurück
    await page.mouse.move(700, 700);
    await finance.locator(':scope > a').hover();
    await menu.getByRole('link', { name: 'Sparziele' }).click();
    await expect(page.getByRole('tab', { name: 'Sparziele', selected: true })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('tab', { name: 'Budgets', selected: true })).toBeVisible();

    // Klick auf das Bereichssymbol: das Untermenü bleibt zu, solange die Maus darauf steht; danach öffnet es wieder
    const household = page.locator('.nav-item').filter({ has: page.locator('a[data-domain="household"]') });
    await household.locator(':scope > a').click();
    await expect(page).toHaveURL(/\/demo\/haushalt$/);
    await expect(household.locator('.flyout')).toBeHidden();
    await finance.locator(':scope > a').hover();
    await expect(menu).toBeVisible();
    await household.locator(':scope > a').hover();
    await expect(household.locator('.flyout')).toBeVisible();
  });

  test('keyboard: focus opens the sub-menu, Tab walks into it, Escape closes it and returns to the area', async ({ page }) => {
    await page.goto('/demo/organisation');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.locator('.sidebar nav .nav-item a').first().focus();
    await page.keyboard.press('Tab'); // Finanzen
    await page.keyboard.press('Tab'); // Finanzen › Übersicht
    const menu = page.getByRole('group', { name: 'Finanzen: Unterseiten' });
    await expect(menu).toBeVisible();
    await expect(page.locator(':focus')).toHaveText('Übersicht');
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(page.locator(':focus')).toHaveAttribute('data-domain', 'finance');

    // Organisation: Reiterwechsel über das Untermenü, während die Seite offen ist
    const org = page.getByRole('group', { name: 'Organisation: Unterseiten' });
    await page.locator('.sidebar a[data-domain="calendar"]').hover();
    await org.getByRole('link', { name: 'Notizen' }).click();
    await expect(page).toHaveURL(/tab=notes/);
    await expect(page.getByRole('tab', { name: 'Notizen', selected: true })).toBeVisible();
  });

  test('the sidebar can be widened and the choice is remembered', async ({ page }) => {
    await page.goto('/demo');
    const sidebar = page.locator('.sidebar');
    await page.getByRole('button', { name: 'Seitenleiste ausklappen' }).click();
    await expect(page.getByRole('button', { name: 'Seitenleiste einklappen' })).toBeVisible();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeGreaterThan(200);
    await page.reload();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeGreaterThan(200);
    await page.getByRole('button', { name: 'Seitenleiste einklappen' }).click();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeLessThanOrEqual(80);
  });
});

test('large screen (1680 px): wide sidebar by default with names', async ({ page }) => {
  await page.setViewportSize({ width: 1680, height: 900 });
  await page.goto('/demo');
  await expect(page.locator('.sidebar .nav-label', { hasText: 'Finanzen' })).toBeVisible();
  expect((await page.locator('.sidebar').boundingBox())!.width).toBeGreaterThan(200);
});

test('phone (390 px): no sidebar, no sub-menu, bottom tab bar as before', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/demo');
  await expect(page.locator('.sidebar')).toBeHidden();
  await expect(page.locator('.flyout').first()).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Mobile Navigation' })).toBeVisible();
});
