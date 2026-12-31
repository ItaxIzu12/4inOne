import AxeBuilder from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';

// Neue Navigation Heute · Plan · Alles · + (D42, docs/LUMIKNOT_V3_PLAN.md Stufe 1). Der Schalter steht in der Entwicklung
// je Gerät um (?navigation=v3); ohne ihn prüfen die übrigen Spezifikationen die bisherige Navigation.
const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1280, height: 800 };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v3'));
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
});
const mobile = (page: Page) => page.getByRole('navigation', { name: 'Mobile Navigation' });
const main = (page: Page) => page.getByRole('navigation', { name: 'Hauptnavigation' });
const axe = async (page: Page) =>
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);

test('phone: three targets and +, exactly one is current', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/demo');
  await expect(mobile(page).getByRole('link')).toHaveText(['Heute', 'Plan', 'Alles']);
  await expect(mobile(page).getByRole('button', { name: 'Neu hinzufügen' })).toBeVisible();
  await expect(mobile(page).locator('[aria-current]')).toHaveText(['Heute']);
  // „+“ steht zwischen Plan und Alles, auch im Lesefluss
  expect(await mobile(page).locator('a, button').allInnerTexts().then((all) => all.map((t) => t.trim()))).toEqual(['Heute', 'Plan', 'Neu hinzufügen', 'Alles']);
  await expect(page.getByRole('button', { name: 'Neu hinzufügen' })).toHaveCount(1); // kein zweites „+“ im Kopf

  await mobile(page).getByRole('link', { name: 'Plan' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Woche', selected: true })).toBeVisible();
  await expect(mobile(page).locator('[aria-current]')).toHaveText(['Plan']);
  await page.getByRole('link', { name: 'Zum Kalender' }).click();
  await expect(page.getByRole('tab', { name: 'Kalender', selected: true })).toBeVisible();

  await mobile(page).getByRole('link', { name: 'Alles' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Alles' })).toBeVisible();
  await expect(page).toHaveTitle(/^Alles/);
  await page.getByRole('main').getByRole('link', { name: 'Vorräte' }).click();
  await expect(page.getByRole('tab', { name: 'Vorräte', selected: true })).toBeVisible();
  await expect(mobile(page).locator('[aria-current="true"]')).toHaveText(['Alles']);
});

test('every function in the directory opens its page', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(LAPTOP);
  await page.goto('/demo/alles');
  const rows = page.locator('.groups a.row');
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  expect(count).toBe(23);
  for (let i = 0; i < count; i++) {
    const label = (await rows.nth(i).innerText()).trim();
    await rows.nth(i).click();
    await expect(page, label).not.toHaveURL(/\/demo\/alles/);
    await expect(page.getByRole('heading', { level: 1 }).first(), label).toBeVisible();
    await expect(page.getByText('Seite nicht gefunden'), label).toHaveCount(0);
    await page.goBack();
    await expect(rows).toHaveCount(count);
  }
});

// Notiz und Einkauf öffnen keinen Dialog, sondern setzen den Fokus ins Feld auf der Seite
const FORMS: [string, RegExp | string][] = [
  ['Ausgabe erfassen', /finanzen/], ['Aufgabe erstellen', /organisation/], ['Termin erstellen', /organisation/], ['Notiz erstellen', '#note-title-input'],
  ['Einkaufsartikel hinzufügen', '#new-item-name'], ['Reise anlegen', /reisen/],
];
for (const [label, target] of FORMS) {
  test(`+ › ${label} leads to the full form, also when its page is already open`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/demo/alles');
    for (const round of ['from another page', 'on the same page']) {
      await mobile(page).getByRole('button', { name: 'Neu hinzufügen' }).click();
      const choice = page.getByRole('dialog', { name: 'Was kommt dazu?' });
      await expect(choice.getByRole('button', { name: 'Aufgabe erstellen' })).toBeFocused();
      if (label === 'Reise anlegen') await choice.getByRole('link', { name: label }).click();
      else {
        await choice.getByRole('button', { name: label }).click();
        await page.getByRole('dialog', { name: label }).getByRole('link', { name: /^(Alle Angaben|Zur Einkaufsliste)$/ }).click();
      }
      await expect(page.getByRole('dialog', { name: label })).toHaveCount(0);
      // Die Auswahl steht noch kurz im Bild, wenn die Adresse schon fertig ist – Escape träfe sonst sie statt des Formulars
      await expect(choice).toHaveCount(0);
      if (target instanceof RegExp) {
        const form = page.getByRole('dialog');
        await expect(form, round).toBeVisible();
        await expect(page).toHaveURL(target);
        await expect(page).not.toHaveURL(/neu=/);
        await page.keyboard.press('Escape');
        await expect(form, round).toHaveCount(0);
      } else {
        const field = page.locator(target);
        await expect(field, round).toBeFocused();
        await expect(page).not.toHaveURL(/neu=/);
        await field.blur();
        // Der Notiz-Editor füllt am Handy den ganzen Bildschirm; zur Leiste geht es über „Notizen“ zurück
        if (label === 'Notiz erstellen') await page.getByRole('button', { name: 'Notizen', exact: true }).click();
      }
    }
  });
}

test('laptop and tablet: horizontal navigation in the brief’s order, no sidebar', async ({ page }) => {
  for (const width of [820, 1280, 1680]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/demo/alles');
    await expect(main(page).getByRole('link')).toHaveText(['Heute', 'Plan', 'Alles']);
    await expect(page.locator('.sidebar')).toHaveCount(0);
    await expect(mobile(page)).toBeHidden();
    await expect(main(page).locator('[aria-current="page"]')).toHaveText(['Alles']);
    // Marke · Ziele · Suche · Glocke · Profil · Neu: eine Zeile, nichts überlappt
    const boxes = await Promise.all(['.mobile-brand', '.demo-badge', '.main-nav', '.gs-trigger', 'app-notification-bell', '.profile-button', '.new-button'].map((s) => page.locator(`.topbar ${s}`).first().boundingBox()));
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.x, `${width}px, ${i}`).toBeGreaterThanOrEqual(boxes[i - 1]!.x + boxes[i - 1]!.width);
    await page.getByRole('button', { name: 'Demo durchsuchen' }).click();
    await expect(page.getByRole('combobox')).toBeFocused();
    await expect(main(page)).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
  }
  // Globale und fachliche Navigation getrennt: im Bereich bleibt „Alles“ aktiv, die Reiter stehen auf der Seite
  await page.goto('/demo/finanzen?tab=goals');
  await expect(main(page).locator('[aria-current="true"]')).toHaveText(['Alles']);
  await expect(page.getByRole('tab', { name: 'Sparziele', selected: true })).toBeVisible();
  await page.goto('/demo/reisen');
  await expect(page.getByRole('navigation', { name: 'Reisen' }).getByRole('link')).toHaveCount(5);
});

test('changing favourites in „Alles“ takes effect at once, also on „Heute“', async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await page.goto('/demo/alles');
  await page.getByRole('button', { name: 'Favoriten ändern' }).click();
  await page.getByRole('button', { name: 'Transaktionen', pressed: true }).click();
  await page.getByRole('button', { name: 'Notizen', pressed: false }).click();
  await axe(page);
  await page.getByRole('button', { name: 'Fertig' }).click();
  await main(page).getByRole('link', { name: 'Heute' }).click();
  await expect(page.getByRole('navigation', { name: 'Favoriten' }).getByRole('link')).toHaveText(['Einkauf', 'Kalender', 'Reisen', 'Sparziele', 'Notizen']);
});

test('keyboard: skip link, the three targets, then „Neu“ with focus back where it was', async ({ page, browserName }) => {
  await page.setViewportSize(LAPTOP);
  await page.goto('/demo');
  await expect(main(page)).toBeVisible();
  const names: string[] = [];
  for (let i = 0; i < 9; i++) {
    // Safari springt mit Tab nur zu Feldern und Knöpfen, mit Option+Tab auch zu Links
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    names.push(await page.evaluate(() => (document.activeElement!.getAttribute('aria-label') ?? document.activeElement!.textContent!).replace(/\s+/g, ' ').trim()));
  }
  expect(names[0]).toBe('Zum Hauptinhalt springen');
  expect(names.slice(2, 5)).toEqual(['Heute', 'Plan', 'Alles']);
  expect(names[8]).toBe('Neu hinzufügen');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Aufgabe erstellen' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Neu hinzufügen' })).toBeFocused();
});

test('Personen & Gruppen stays in the account menu', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/demo');
  await page.locator('.profile-button').click();
  await page.getByRole('menuitem', { name: 'Personen & Gruppen' }).click();
  await expect(page).toHaveURL(/\/demo\/familie/);
});

for (const viewport of [PHONE, LAPTOP])
  test(`back button and unsaved input at ${viewport.width}px: ask first, keep or discard`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/demo');
    await page.getByRole('link', { name: 'Sparziele', exact: true }).click();
    await expect(page).toHaveURL(/tab=goals/);
    // Ohne Eingaben: Zurück und Vorwärts ohne Rückfrage
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: /^Guten/ })).toBeVisible();
    await page.goForward();
    await expect(page.getByRole('tab', { name: 'Sparziele', selected: true })).toBeVisible();

    await page.getByRole('button', { name: 'Neu hinzufügen' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'In einem Satz' }).click();
    await dialog.getByLabel('In einem Satz').fill('Bäcker 4,50');
    await page.goBack();
    await expect(dialog.getByText('Änderungen verwerfen?')).toBeVisible();
    await dialog.getByRole('button', { name: 'Weiter bearbeiten' }).click();
    await expect(page).toHaveURL(/tab=goals/);
    await expect(dialog.getByLabel('In einem Satz')).toHaveValue('Bäcker 4,50');
    await page.goBack();
    await dialog.getByRole('button', { name: 'Verwerfen' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /^Guten/ })).toBeVisible();
  });

test('phone: the floating bar covers neither the end of a page nor a form', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize(PHONE);
  for (const path of ['', '/plan', '/alles', '/finanzen', '/finanzen?tab=transactions', '/haushalt?tab=einkaufen', '/haushalt?tab=aufgaben', '/organisation?tab=notes', '/reisen', '/familie']) {
    await page.goto(`/demo${path}`);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(mobile(page)).toBeVisible();
    // Am Seitenende liegt das letzte Bedienbare über der Leiste
    const gap = await page.evaluate(async () => {
      scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      await new Promise((done) => setTimeout(done, 300));
      const bar = document.querySelector('.mobile-nav')!.getBoundingClientRect().top;
      const fixed = (el: Element | null): boolean => !!el && (['fixed', 'sticky'].includes(getComputedStyle(el).position) || fixed(el.parentElement));
      const ends = [...document.querySelectorAll('main :is(a, button, input, p, li)')].filter((el) => el.checkVisibility() && !fixed(el)).map((el) => el.getBoundingClientRect().bottom);
      const action = [...document.querySelectorAll('.mobile-action, .back-to-top.visible')].map((el) => el.getBoundingClientRect()).filter((r) => r.height).map((r) => r.bottom);
      return bar - Math.max(...ends, ...action);
    });
    expect(gap, path || 'heute').toBeGreaterThanOrEqual(0);
  }
  // Ein Formular liegt über der Leiste: Der Speichern-Knopf ist wirklich zu treffen
  await page.goto('/demo/finanzen');
  await page.getByRole('button', { name: 'Transaktion erfassen' }).first().click();
  const save = page.getByRole('dialog').locator('button[type=submit]');
  await expect(save).toBeVisible();
  expect(await save.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })).toBe(true);
});

test('glass only on the floating bar, solid when less transparency is wanted; targets are at least 44 px', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP');
  await page.setViewportSize(PHONE);
  await page.goto('/demo');
  await expect(mobile(page)).toBeVisible();
  const look = () => mobile(page).evaluate((el) => ({ blur: getComputedStyle(el).backdropFilter, background: getComputedStyle(el).backgroundColor }));
  expect((await look()).blur).toContain('blur');
  expect(await page.evaluate(() => [...document.querySelectorAll('*')].filter((el) => getComputedStyle(el).backdropFilter !== 'none').map((el) => el.className))).toHaveLength(1);
  for (const box of await mobile(page).locator('a, button').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON()))) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
  const solid = await look();
  expect(solid.blur).toBe('none');
  expect(solid.background).toMatch(/^rgb\(/); // ohne Alpha
});

test('the ninth favourite is refused with a reason', async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await page.goto('/demo/alles');
  await page.getByRole('button', { name: 'Favoriten ändern' }).click();
  const free = page.locator('.groups button[aria-pressed="false"]');
  for (let count = 6; count <= 8; count++) {
    await free.first().click();
    await expect(page.locator('.order li')).toHaveCount(count);
  }
  await free.first().click();
  await expect(page.getByRole('status').filter({ hasText: 'Höchstens 8 Favoriten' })).toBeVisible();
  await expect(page.locator('.order li')).toHaveCount(8);
});

test('„Alles“: favourites are sorted with buttons, focus stays, the order shows up on „Heute“', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/demo/alles?favoriten=1');
  const order = page.locator('.order li');
  await expect(order).toHaveText(['Einkauf', 'Kalender', 'Transaktionen', 'Reiseübersicht', 'Sparziele']);
  await expect(page.getByRole('button', { name: 'Einkauf nach vorn' })).toHaveAttribute('aria-disabled', 'true');
  const back = page.getByRole('button', { name: 'Einkauf nach hinten' });
  await back.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Einkauf steht jetzt auf Platz 2 von 5.' })).toBeVisible();
  await expect(back).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(order).toHaveText(['Kalender', 'Transaktionen', 'Einkauf', 'Reiseübersicht', 'Sparziele']);
  for (const button of await page.locator('.order button').all()) {
    const box = (await button.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }
  await axe(page);
  await page.getByRole('button', { name: 'Fertig' }).click();
  await mobile(page).getByRole('link', { name: 'Heute' }).click();
  await expect(page.getByRole('navigation', { name: 'Favoriten' }).getByRole('link')).toHaveText(['Kalender', 'Ausgaben', 'Einkauf', 'Reisen', 'Sparziele']);
});

test('„Alles“: the search filters by name and related words, also while choosing favourites', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/demo/alles');
  const search = page.getByRole('searchbox', { name: 'Funktion suchen' });
  await search.fill('termin');
  await expect(page.locator('.groups a.row')).toHaveText(['Kalender']);
  await expect(page.getByRole('navigation', { name: 'Favoriten' })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: '1 Funktion gefunden' })).toHaveCount(1);
  await search.fill('xyz');
  await expect(page.getByText('Keine Funktion mit „xyz“.')).toBeVisible();
  await axe(page);
  await search.press('Escape');
  await expect(page.locator('.groups a.row')).toHaveCount(23);
  await page.getByRole('button', { name: 'Favoriten ändern' }).click();
  await search.fill('vorr');
  await page.getByRole('button', { name: 'Vorräte', pressed: false }).click();
  await expect(page.locator('.order li')).toHaveCount(6);
});

test('household contracts open from the search, also when „Haushalt“ is already open', async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await page.goto('/demo/haushalt?tab=einkaufen');
  await page.getByRole('button', { name: 'Demo durchsuchen' }).click();
  await page.locator('.gs__input').fill('Haushaltsv');
  await page.getByRole('option', { name: /Haushaltsverträge/ }).click();
  await expect(page).toHaveURL(/bereich=vertraege/);
  await expect(page.getByRole('button', { name: 'Vertrag hinzufügen' }).first()).toBeVisible();
});

test('search finds functions, too', async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await page.goto('/demo');
  await page.getByRole('button', { name: 'Demo durchsuchen' }).click();
  await page.getByRole('combobox').fill('Bordk');
  await page.getByRole('option', { name: /Flüge & Bordkarten/ }).click();
  await expect(page).toHaveURL(/\/demo\/reisen\/fluege$/);
});

for (const scheme of ['light', 'dark'] as const)
  test(`fits and stays accessible from 320 px to 1920 px (${scheme})`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((choice) => localStorage.setItem('4io-darstellung', choice), scheme);
    await page.goto('/demo/alles');
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    for (const width of [320, 390, 820, 1280, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(page.getByRole('heading', { level: 1, name: 'Alles' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px`).toBe(true);
      await axe(page);
    }
    await page.setViewportSize(PHONE);
    await mobile(page).getByRole('button', { name: 'Neu hinzufügen' }).click();
    await expect(page.getByRole('dialog', { name: 'Was kommt dazu?' })).toBeVisible();
    await axe(page);
    await page.keyboard.press('Escape');
    await expect(mobile(page).getByRole('button', { name: 'Neu hinzufügen' })).toBeFocused();
  });

test('without the switch there is no „Alles“ page and the areas stay in the navigation', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lumiknot-navigation', 'v2'));
  await page.setViewportSize(PHONE);
  await page.goto('/demo/alles');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('nicht');
  await page.goto('/demo');
  await expect(mobile(page).getByRole('link')).toHaveText(['Start', 'Finanzen', 'Haushalt', 'Organisation', 'Reisen']);
});
