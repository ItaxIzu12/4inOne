import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { pickDate, demoNow, freezeDemoDay } from './helpers';

// Beträge „heute“ hängen am Datum (Demo bucht Fixkosten an festen Monatstagen) → fester Demo-Tag.
test.beforeEach(async ({ page }) => freezeDemoDay(page));

/** Finanzen › Übersicht: Zeitraum-Umschalter Heute · Woche · Monat · Benutzerdefiniert (Demo-Daten). */
for (const width of [390, 1440]) {
  test(`overview period views ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.route('http://localhost:8000/api/**', (r) => r.abort());
    await page.goto('/demo/finanzen');
  await page.getByRole('button', { name: 'Anderer Zeitraum' }).click(); // F3: Umschalter erst auf Wunsch
    const switcher = page.getByRole('group', { name: 'Zeitraum der Übersicht' });
    // Standard: Monat — mit der Monatsauswahl unter dem Umschalter
    await expect(switcher.getByRole('button', { name: 'Monat' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#finance-month')).toBeVisible();

    // Heute: Summen, Buchungen, und der Monat bleibt im Blick — aber kein „Tagesbudget“
    await switcher.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(page.locator('#finance-month')).toHaveCount(0);
    const view = page.locator('app-finance-period');
    // Die Datumsauswahl gehört zum Zeitraum-Umschalter: am Rechner in derselben Zeile rechts, am Handy direkt darunter —
    // für jeden Zeitraum an derselben Stelle, vor der Kopfkarte.
    const nav = page.locator('.date-row');
    const switchBox = (await switcher.boundingBox())!;
    const navBox = (await nav.boundingBox())!;
    if (width >= 900) expect(Math.abs(navBox.y + navBox.height / 2 - (switchBox.y + switchBox.height / 2))).toBeLessThan(8);
    else expect(navBox.y).toBeGreaterThan(switchBox.y + switchBox.height - 1);
    expect(navBox.y + navBox.height).toBeLessThanOrEqual((await view.locator('.fin-hero').boundingBox())!.y);
    // Kopfkarte wie im Monat: Ausgaben als große Zahl, Einnahmen und Gespart daneben — nur der Zeitraum ändert sich
    await expect(view.locator('.kpi__label')).toHaveText(['Ausgaben', 'Einnahmen', 'Gespart']);
    await expect(view.locator('.kpi').first()).toContainText('34,80 €');
    await expect(view.locator('.kpi').first()).toContainText('heute');
    await expect(view.locator('.list-title')).toHaveText('Transaktionen heute');
    await expect(view.locator('.rows')).toContainText('REWE');
    await expect(view.locator('.rows')).toContainText('Bäckerei');
    await expect(view.locator('.month')).toContainText('Vom Monatsbudget übrig');
    await expect(view).not.toContainText(/Tagesbudget/i);
    await new AxeBuilder({ page }).include('app-finance-period').withTags(['wcag2a', 'wcag2aa']).analyze().then((r) => expect(r.violations).toEqual([]));

    // Ein Tag ohne Bewegungen: ein Satz statt leerer 0-€-Karten, und der Weg zu den Ausgaben
    await nav.getByRole('button', { name: 'Nächster Tag' }).click();
    await expect(view.locator('.empty')).toContainText('gab es keine Finanzbewegungen');
    await expect(view.locator('.kpi')).toHaveCount(0);
    // „Aktueller Tag“ steht abseits des Weiter-Pfeils (kein versehentliches Antippen beim Blättern): am Rechner links
    // neben der Auswahl, am Handy in eigener Zeile darunter
    const next = (await nav.getByRole('button', { name: 'Nächster Tag' }).boundingBox())!;
    const back = (await nav.getByRole('button', { name: 'Aktueller Tag', exact: true }).boundingBox())!;
    const apart = Math.max(
      back.x - (next.x + next.width),
      next.x - (back.x + back.width),
      back.y - (next.y + next.height),
      next.y - (back.y + back.height),
    );
    expect(apart).toBeGreaterThanOrEqual(12);
    if (width >= 900) expect(back.x + back.width).toBeLessThanOrEqual(next.x); // links von der Auswahl
    await nav.getByRole('button', { name: 'Aktueller Tag', exact: true }).click();
    await expect(view.locator('.kpi').first()).toContainText('34,80 €');

    // Woche: Kalenderwoche, Summen, Top-Kategorien
    await switcher.getByRole('button', { name: 'Woche' }).click();
    await expect(nav.locator('.week-label')).toHaveText(/^\d{2}\.\d{2}\.\d{4} – \d{2}\.\d{2}\.\d{4}$/);
    await expect(page.locator('main')).not.toContainText(/KW \d+/);
    await expect(view.locator('.kpi__label')).toHaveText(['Ausgaben', 'Einnahmen', 'Gespart']);
    await expect(view.locator('.kpi').first()).toContainText('diese Woche');
    await expect(view.locator('.day-head').first()).toBeVisible(); // Woche: nach Tagen gruppiert
    await expect(view.locator('.list-title')).toContainText('Transaktionen');
    await expect(view.getByRole('heading', { name: 'Top-Ausgabenkategorien' })).toBeVisible();

    // Benutzerdefiniert: kein Restbudget für einen frei gewählten Zeitraum. Am letzten Tag eines Monats ist der
    // voreingestellte Zeitraum (1. bis heute) genau dieser Monat — dann gibt es zu Recht das Monatsbudget.
    await switcher.getByRole('button', { name: 'Benutzerdefiniert' }).click();
    const now = demoNow();
    const lastDayOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() === now.getDate();
    if (!lastDayOfMonth) await expect(view.locator('.note')).toContainText('kein Restbudget');
    await expect(view.locator('.kpi__label')).toHaveText(['Ausgaben', 'Einnahmen', 'Gespart']);
    await expect(view.locator('.kpi').first()).toContainText(/\d{2}\.\d{2}\.\d{4} – \d{2}\.\d{2}\.\d{4}/);

    // Zurück zum Monat: Budgetansicht wie bisher — mit denselben Begriffen
    await switcher.getByRole('button', { name: 'Monat' }).click();
    await expect(page.locator('#finance-month')).toBeVisible();
    // Überschrift und Betrag stehen seit 2814812f getrennt (kein „Im Budget übrig · …“ mehr in einer Zeile)
    await expect(page.locator('app-finance-overview-tab .ov-grid > .kpis')).toContainText('Im Budget übrig');
    await expect(page.locator('app-finance-overview-tab .ov-grid > .kpis .hero-stat .kpi__label')).toContainText(['Einnahmen', 'Ausgaben', 'Gespart']);
    await expect(page.locator('#tx-h')).toContainText('Transaktionen');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('the day view switches to the expenses tab from the empty state', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/finanzen');
  await page.getByRole('button', { name: 'Anderer Zeitraum' }).click(); // F3: Umschalter erst auf Wunsch
  const view = page.locator('app-finance-period');
  // Die Datumsauswahl steht unter dem Zeitraum-Umschalter, für jeden Zeitraum an derselben Stelle.
  const nav = page.locator('.date-row');
  await page.getByRole('group', { name: 'Zeitraum der Übersicht' }).getByRole('button', { name: 'Tag', exact: true }).click();
  await nav.getByRole('button', { name: 'Nächster Tag' }).click();
  await view.getByRole('button', { name: /Zu den Ausgaben/ }).click();
  await expect(page.locator('.area-tabs__list [aria-selected="true"]')).toContainText('Transaktionen');
  await expect(page.locator('.tx-switch [aria-pressed="true"]')).toHaveText('Ausgaben');
  await expect(page.getByRole('button', { name: 'Transaktion erfassen', exact: true })).toBeVisible();
});

test('another day never says "Heute": labels carry the date, and the month in view is named', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/finanzen');
  await page.getByRole('button', { name: 'Anderer Zeitraum' }).click(); // F3: Umschalter erst auf Wunsch
  await page.getByRole('group', { name: 'Zeitraum der Übersicht' }).getByRole('button', { name: 'Tag', exact: true }).click();
  const view = page.locator('app-finance-period');
  // Die Datumsauswahl steht unter dem Zeitraum-Umschalter, für jeden Zeitraum an derselben Stelle.
  const nav = page.locator('.date-row');
  await expect(view.locator('.kpi').nth(1)).toContainText('heute');

  // einen Tag zurück — die Zahlen gehören zum gewählten Tag, nicht zu heute
  await nav.getByRole('button', { name: 'Vorheriger Tag' }).click();
  const d = demoNow();
  d.setDate(d.getDate() - 1);
  const label = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
  const content = view.locator('.kpis, .empty');
  // erst auf den neuen Tag warten, dann verzweigen (sonst zählt der Test noch die Kennzahlen von heute)
  await expect(page.locator('#finance-day')).toContainText(label);
  await expect(content.first()).toBeVisible();
  if (await view.locator('.kpi').count()) {
    // Hat der Vortag keine Bewegungen (je nach Datum in den Demodaten), gibt es keine Kennzahlen — dann gilt der Leerzustand unten.
    await expect(view.locator('.kpi__hint').first()).not.toHaveText('heute');
    await expect(view.locator('.kpi').first()).toContainText(`Ausgaben`);
    await expect(view.locator('.kpi').first()).toContainText(`am ${label}`);
    await expect(view.locator('.list-title')).toHaveText(`Transaktionen am ${label}`);
  } else {
    await expect(view.locator('.empty')).toContainText(`Am ${label} gab es keine Finanzbewegungen.`);
  }

  // in den Vormonat: „Monat im Blick“ sagt nicht mehr „diesen Monat“
  const target = demoNow();
  target.setDate(0); // letzter Tag des Vormonats
  const iso = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
  const steps = Math.round((new Date(demoNow().toDateString()).getTime() - new Date(target.toDateString()).getTime()) / 86_400_000) - 1;
  for (let i = 0; i < steps; i++) await nav.getByRole('button', { name: 'Vorheriger Tag' }).click();
  const monthName = target.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  await expect(page.locator('#finance-day')).toContainText(`${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`);
  await expect(view.locator('.month')).toContainText(`im ${monthName}`);
  await expect(view.locator('.month')).not.toContainText('diesen Monat');
});


test('custom period: Bis before Von is refused, the future shows only booked items, and only a whole month has a budget', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/finanzen');
  await page.getByRole('button', { name: 'Anderer Zeitraum' }).click(); // F3: Umschalter erst auf Wunsch
  await page.getByRole('group', { name: 'Zeitraum der Übersicht' }).getByRole('button', { name: 'Benutzerdefiniert' }).click();
  const view = page.locator('app-finance-period');
  // Die Datumsauswahl steht unter dem Zeitraum-Umschalter, für jeden Zeitraum an derselben Stelle.
  const nav = page.locator('.date-row');
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const now = demoNow();
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);

  // Bis vor Von: klare Meldung direkt unter dem Feld, mit dem Feld verknüpft; statt Zahlen ein Hinweis mit Ausweg
  const error = page.locator('#finance-range-error');
  await pickDate(page, page.locator('#finance-to'), iso(new Date(first.getFullYear(), first.getMonth() - 1, 15)));
  await expect(error).toHaveText('Das Enddatum liegt vor dem Startdatum.');
  await expect(error).toHaveAttribute('role', 'alert');
  await expect(nav.locator('.is-invalid')).toHaveCount(1);
  await expect(page.locator('#finance-to')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#finance-to')).toHaveAttribute('aria-describedby', 'finance-range-error');
  const errorBox = await error.boundingBox();
  const navBox = await nav.boundingBox();
  expect(errorBox!.y).toBeGreaterThanOrEqual(navBox!.y + navBox!.height - 1);
  expect(errorBox!.y - (navBox!.y + navBox!.height)).toBeLessThan(40);
  await expect(view.locator('.kpi')).toHaveCount(0);
  await expect(view.locator('.range-empty')).toContainText('Für diesen Zeitraum kann nichts angezeigt werden');
  // „Daten tauschen“ stellt den Zeitraum richtig
  await view.getByRole('button', { name: 'Daten tauschen' }).click();
  await expect(error).toHaveCount(0);
  await expect(view.locator('.kpi')).toHaveCount(3);
  await pickDate(page, page.locator('#finance-from'), iso(first));

  // genau der laufende Monat: echtes Restbudget dieses Monats, und Hinweis auf die Zukunft (bis Monatsende)
  await pickDate(page, page.locator('#finance-to'), iso(last));
  await expect(error).toHaveCount(0);
  if (iso(last) > iso(now)) await expect(view.locator('.note--info')).toContainText('nur Transaktionen, die bereits erfasst sind');
  await expect(view.locator('.month')).toContainText('Vom Monatsbudget übrig');

  // ein Zeitraum, der kein ganzer Monat ist: kein Restbudget
  await pickDate(page, page.locator('#finance-from'), iso(new Date(first.getFullYear(), first.getMonth(), 2)));
  await expect(view.locator('.month')).toHaveCount(0);
  await expect(view.locator('.note').last()).toContainText('kein Restbudget');

  // nur in der Zukunft: erlaubt, aber ohne erfundene Buchungen
  await pickDate(page, page.locator('#finance-to'), iso(new Date(now.getFullYear() + 1, 1, 10)));
  await pickDate(page, page.locator('#finance-from'), iso(new Date(now.getFullYear() + 1, 1, 1)));
  await expect(error).toHaveCount(0);
  await expect(view.locator('.empty')).toContainText('keine Finanzbewegungen');
});

test('the jump-back button follows the period: current day, week or month', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/finanzen');
  await page.getByRole('button', { name: 'Anderer Zeitraum' }).click(); // F3: Umschalter erst auf Wunsch
  const switcher = page.getByRole('group', { name: 'Zeitraum der Übersicht' });
  const nav = page.locator('.date-row');
  const jump = nav.locator('.to-today');
  for (const [period, step, label] of [
    ['Tag', 'Nächster Tag', 'Aktueller Tag'],
    ['Woche', 'Nächste Woche', 'Aktuelle Woche'],
    ['Monat', 'Nächster Monat', 'Aktueller Monat'],
  ]) {
    await switcher.getByRole('button', { name: period, exact: true }).click();
    await expect(jump).toHaveCount(0); // im aktuellen Zeitraum kein Knopf
    await nav.getByRole('button', { name: step }).click();
    await expect(jump).toHaveText(label);
    await jump.click();
    await expect(jump).toHaveCount(0);
  }
  // Auch in den anderen Reitern: Monat zurück auf den aktuellen
  await page.getByRole('tab', { name: 'Budgets', exact: true }).click();
  await nav.getByRole('button', { name: 'Vorheriger Monat' }).click();
  await expect(jump).toHaveText('Aktueller Monat');
  await jump.click();
  await expect(jump).toHaveCount(0);
});

test('day, week and month share one date: zooming keeps you where you are', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route('http://localhost:8000/api/**', (route) => route.abort());
  await page.goto('/demo/finanzen');
  await page.getByRole('button', { name: 'Anderer Zeitraum' }).click(); // F3: Umschalter erst auf Wunsch
  const switcher = page.getByRole('group', { name: 'Zeitraum der Übersicht' });
  const nav = page.locator('.date-row');
  // Zwei Monate weiter, dann in die Woche: sie liegt im gewählten Monat (am 1.), nicht in der aktuellen Woche
  await nav.getByRole('button', { name: 'Nächster Monat' }).click();
  await nav.getByRole('button', { name: 'Nächster Monat' }).click();
  const target = await page.evaluate(() => {
    const d = new Date(); // im Browser: eingefrorene Demo-Uhr
    const m = new Date(d.getFullYear(), d.getMonth() + 2, 1);
    return { day: `01.${String(m.getMonth() + 1).padStart(2, '0')}.${m.getFullYear()}`, month: m.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }) };
  });
  await switcher.getByRole('button', { name: 'Woche', exact: true }).click();
  await expect(nav.locator('.week-label')).toContainText(target.day.slice(3)); // Monat und Jahr des 1.
  await expect(nav.locator('.to-today')).toHaveText('Aktuelle Woche');
  // Woche weiter blättern und zurück in den Monat: der Monat folgt der Woche
  await switcher.getByRole('button', { name: 'Tag', exact: true }).click();
  await expect(page.locator('#finance-day')).toContainText(target.day);
  await switcher.getByRole('button', { name: 'Monat', exact: true }).click();
  await expect(page.locator('#finance-month')).toContainText(target.month);
  await nav.locator('.to-today').click();
  await switcher.getByRole('button', { name: 'Tag', exact: true }).click();
  await expect(nav.locator('.to-today')).toHaveCount(0); // aktueller Monat → heute
});
