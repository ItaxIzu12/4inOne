import { test, expect, Page } from '@playwright/test';
import { choose, dateCell, pickDate } from './helpers';
import AxeBuilder from '@axe-core/playwright';

// Reisen V1 (docs/REISEN_V1.md): Meine Reisen → eine Reise mit Übersicht, Planung, Packliste, Budget.

function iso(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// Demo-Reisen liegen an festen Kalendertagen (demo-travel-api.ts: Berlin in 12 Tagen, Ski ab dem nächsten 6. Feb.,
// Sommer ab dem nächsten 11. Juli, je mindestens 30 Tage voraus). Neue Testreisen weichen ihnen aus, sonst erscheint je
// nach Tag im Jahr der Überschneidungsdialog (CI-Fehler am 14.12.2026: Japan iso(200–209) traf den 11. Juli).
function daysToNext(month: number, day: number, min = 30): number {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let target = new Date(now.getFullYear(), month - 1, day);
  while ((target.getTime() - today.getTime()) / 86_400_000 < min) target = new Date(target.getFullYear() + 1, month - 1, day);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}
function freeDays(from: number, nights: number): [string, string] {
  const taken: [number, number][] = [[12, 14], [daysToNext(2, 6), daysToNext(2, 6) + 5], [daysToNext(7, 11), daysToNext(7, 11) + 14]];
  for (let start = from; ; start++) {
    const end = start + nights;
    if (taken.every(([a, b]) => end < a - 1 || start > b + 1)) return [iso(start), iso(end)];
  }
}
async function axe(page: Page) {
  // Erst prüfen, wenn Einblend-Animationen fertig sind (sonst misst axe Zwischenfarben).
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
}
async function noOverflow(page: Page, label: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label).toBe(true);
}
async function submit(page: Page) {
  await page.locator('app-modal-form form').evaluate((f: HTMLFormElement) => f.requestSubmit());
}
async function tab(page: Page, label: string) {
  // Seit Reisen V2 Stufe 1 liegen Planung (jetzt „Aufgaben“) und Packliste unter „Vorbereitung“.
  const prep: Record<string, string> = { Planung: 'Aufgaben', Packliste: 'Packliste' };
  if (prep[label]) {
    await page.locator('.area-tabs__list[role="tablist"] [role="tab"]', { hasText: 'Vorbereitung' }).click();
    await page.getByRole('radiogroup', { name: 'Vorbereitung' }).getByRole('radio', { name: prep[label] }).click();
    return;
  }
  await page.locator('.area-tabs__list[role="tablist"] [role="tab"]', { hasText: label }).click();
}
// Stufe 6: /demo/reisen ist die Übersicht – die meisten Tests beginnen bei der Liste aller Reisen
async function openDemo(page: Page, path = '/demo/reisen/meine-reisen') {
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto(path);
  await expect(page.locator('main h1')).toBeVisible();
}
/** „Reise erstellen“: am Rechner oben im Kopf, am Handy der feste Knopf unten. */
async function createTrip(page: Page, title: string, destination: string, from: string, to: string) {
  await page.locator('.page-heading .primary:visible, app-mobile-action button:visible').first().click();
  await page.locator('#trip-title').fill(title);
  await page.locator('#trip-destination').fill(destination);
  await pickDate(page, page.getByLabel('Erster Tag', { exact: true }), from);
  await pickDate(page, page.getByLabel('Letzter Tag', { exact: true }), to);
}

for (const width of [390, 1440]) {
  test(`Reise anlegen, öffnen, bearbeiten, absagen und löschen (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await openDemo(page);

    // Tag 20–23: die Demo-Reisen liegen bei Tag 12–14 bzw. immer ≥ 30 Tage entfernt (daysToNext) – keine Überschneidung,
    // egal an welchem Tag der Test läuft (vorher 60–63: am 05.12. überschnitt sich das mit „Skifahren Schweiz“)
    await createTrip(page, 'Städtetrip Wien', 'Wien', iso(20), iso(23));
    await page.locator('#trip-departure').fill('DUS');
    await page.locator('#trip-accommodation').fill('Hotel Sacher');
    await submit(page);

    // Neue Reise öffnet sich direkt; Vorschläge sind optional.
    await expect(page.getByRole('heading', { name: 'Reise erstellt' })).toBeVisible();
    await page.getByRole('button', { name: 'Ohne Vorschläge starten' }).click();
    await expect(page.locator('main h1')).toHaveText('Städtetrip Wien');
    await expect(page.locator('.area-tabs__list[role="tablist"] [role="tab"]')).toHaveText(['Übersicht', 'Ablauf', 'Buchungen', 'Vorbereitung', 'Budget', 'Dokumente']);
    await expect(page.locator('app-trip-overview .facts')).toContainText('DUS');
    await expect(page.locator('app-trip-overview .pass__stub')).toHaveText('20 Tage bis zur Abreise');
    await expect(page.locator('app-trip-overview .pass__route')).toContainText('DUS');

    await page.getByRole('button', { name: 'Reise bearbeiten' }).click();
    await page.locator('#trip-title').fill('Städtetrip Wien lang');
    await choose(page, 'Status', 'Abgesagt');
    await submit(page);
    await expect(page.locator('main h1')).toHaveText('Städtetrip Wien lang');
    await expect(page.locator('.trip-heading .status')).toHaveText('Abgesagt');

    await page.getByRole('navigation', { name: 'Pfad' }).getByRole('link', { name: 'Meine Reisen' }).click();
    await page.getByRole('button', { name: /Abgesagt/ }).click();
    await expect(page.locator('app-trip-list :is(.trip, .row)', { hasText: 'Städtetrip Wien lang' })).toBeVisible();
    await noOverflow(page, `Meine Reisen @ ${width}`);
    await axe(page);

    await page.locator('app-trip-list :is(.trip, .row)', { hasText: 'Städtetrip Wien lang' }).click();
    await page.getByRole('button', { name: 'Reise bearbeiten' }).click();
    await page.getByRole('button', { name: 'Reise löschen' }).click();
    await expect(page.getByText('Wirklich löschen?')).toBeVisible();
    await page.getByRole('button', { name: 'Ja, löschen' }).click();
    await expect(page.locator('app-trip-list')).toBeVisible();
    await expect(page.getByText('Städtetrip Wien lang')).toHaveCount(0);
  });
}

test('Datum: Ende vor Beginn wird am Feld erklärt; eine neue Reise beginnt frühestens heute', async ({ page }) => {
  await openDemo(page);
  // Der Kalender bietet für das Ende nur Tage ab dem Beginn an — der Fehler entsteht, wenn der Beginn später verschoben wird.
  await createTrip(page, 'Falsch', 'Hamburg', iso(20), iso(27));
  await pickDate(page, page.getByLabel('Erster Tag', { exact: true }), iso(30));
  await submit(page);
  await expect(page.getByText('Das Ende darf nicht vor dem Beginn liegen.')).toBeVisible();
  // Tage vor heute sind für den Beginn gesperrt (vergangene Bestandsreisen bleiben bearbeitbar, siehe DESIGN.md).
  await expect(await dateCell(page, page.getByLabel('Erster Tag', { exact: true }), iso(-30))).toBeDisabled();
  await page.keyboard.press('Escape');
  await pickDate(page, page.getByLabel('Erster Tag', { exact: true }), iso(0));
  await pickDate(page, page.getByLabel('Letzter Tag', { exact: true }), iso(2));
  await submit(page);
  await page.getByRole('button', { name: 'Ohne Vorschläge starten' }).click();
  await expect(page.locator('app-trip-overview .pass')).toBeVisible();
});

test('Überschneidung wird erklärt; „Daten prüfen“ führt zurück, „Trotzdem speichern“ speichert', async ({ page }) => {
  await openDemo(page);
  await createTrip(page, 'Potsdam', 'Potsdam', iso(13), iso(14));
  await submit(page);
  await expect(page.getByRole('alert')).toContainText('Diese Reise überschneidet sich mit „Berlin Wochenende“');
  await page.getByRole('button', { name: 'Daten prüfen' }).click();
  await expect(page.locator('#trip-title')).toHaveValue('Potsdam');
  await submit(page);
  await page.getByRole('button', { name: 'Trotzdem speichern' }).click();
  await page.getByRole('button', { name: 'Ohne Vorschläge starten' }).click();
  await expect(page.locator('main h1')).toHaveText('Potsdam');
});

test('Wetter am Ziel: nach Reisemonat vorgeschlagen, Wintersport → Schnee, eigene Wahl bleibt — und prägt die Vorschläge', async ({ page }) => {
  await openDemo(page);
  const [from, to] = freeDays(60, 4);
  await createTrip(page, 'Bergwoche', 'Arlberg', from, to);
  await page.getByRole('button', { name: /Weitere Angaben/ }).click();
  const month = Number(from.slice(5, 7));
  const expected = month >= 6 && month <= 8 ? 'Warm' : month >= 11 || month <= 2 ? 'Kalt' : 'Mild';
  const weather = page.getByLabel(/^Wetter am Ziel/);
  await expect(weather).toContainText(expected);
  await expect(page.getByText('Geschätzt nach Reisemonat – bitte prüfen')).toBeVisible();

  await choose(page, 'Reiseart (optional)', 'Wintersport');
  await expect(weather).toContainText('Schnee');
  await expect(page.getByText('Aus „Wintersport“ übernommen – bitte prüfen')).toBeVisible();

  // Eigene Wahl: bleibt, auch wenn sich das Datum ändert.
  await weather.click();
  await page.getByRole('option', { name: 'Mild', exact: true }).click();
  await expect(page.getByText(/bitte prüfen/)).toHaveCount(0);
  await pickDate(page, page.getByLabel('Erster Tag', { exact: true }), iso(61));
  await expect(weather).toContainText('Mild');

  await submit(page);
  // Die Demo-Reise „Davos“ liegt immer am nächsten 6. Februar; je nach heutigem Datum berührt Tag 61–64 sie.
  const suggestions = page.getByRole('button', { name: 'Vorschläge ansehen' });
  const overlap = page.getByRole('button', { name: 'Trotzdem speichern' });
  await expect(suggestions.or(overlap)).toBeVisible();
  if (await overlap.isVisible()) await overlap.click();
  await suggestions.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Passend zu Wintersport · Mild');
  await expect(dialog).toContainText('Skibrille');
  await expect(dialog).toContainText('Regenjacke');
  await expect(dialog).toContainText('Skipass kaufen');
});

test('Gepäck ist kombinierbar: Handgepäck und Aufgabegepäck, bleibt beim Bearbeiten erhalten und prägt die Vorschläge', async ({ page }) => {
  await openDemo(page);
  await createTrip(page, 'Mallorca', 'Palma, Spanien', ...freeDays(40, 7));
  await page.getByRole('button', { name: /Weitere Angaben/ }).click();
  const group = page.getByRole('group', { name: /Gepäck/ });
  await expect(group.getByRole('button')).toHaveText(['Handgepäck', 'Aufgabegepäck', 'Gepäck im Auto']);
  await expect(page.getByText('Nur Handgepäck')).toHaveCount(0);
  await group.getByRole('button', { name: 'Handgepäck', exact: true }).click();
  await group.getByRole('button', { name: 'Aufgabegepäck' }).click();
  await expect(group.getByRole('button', { name: 'Handgepäck', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(group.getByRole('button', { name: 'Aufgabegepäck' })).toHaveAttribute('aria-pressed', 'true');
  await expect(group.getByRole('button', { name: 'Gepäck im Auto' })).toHaveAttribute('aria-pressed', 'false');
  await submit(page);

  await page.getByRole('button', { name: 'Vorschläge ansehen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Kofferanhänger');
  await expect(dialog).toContainText('Handgepäck-Maße und Flüssigkeitsregel prüfen');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();

  await page.getByRole('button', { name: 'Reise bearbeiten' }).click();
  await page.getByRole('button', { name: /Weitere Angaben/ }).click();
  await expect(page.getByRole('group', { name: /Gepäck/ }).locator('[aria-pressed="true"]')).toHaveText(['Handgepäck', 'Aufgabegepäck']);
});

test('Vorschläge: aus der Planung nur Aufgaben, aus der Packliste nur Packstücke — angehakt wird übernommen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDemo(page, '/demo/reisen?trip=3&tab=planung');
  await page.getByRole('button', { name: 'Vorschläge ansehen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Vorschläge für die Planung' })).toBeVisible();
  await expect(dialog).toContainText('Unterkunft prüfen');
  await expect(dialog).not.toContainText('Reisepass');
  await expect(dialog).toContainText(/(\d+) von \1 ausgewählt/);
  await axe(page);

  await dialog.getByRole('button', { name: 'Alle abwählen' }).click();
  await expect(dialog.getByRole('button', { name: 'Nichts ausgewählt' })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'Unterkunft prüfen' }).check();
  await dialog.getByRole('checkbox', { name: /^Koffer packen/ }).check();
  await dialog.getByRole('button', { name: '2 Aufgaben übernehmen' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('app-trip-planning .row', { hasText: 'Unterkunft prüfen' })).toBeVisible();
  await expect(page.locator('app-trip-planning .row', { hasText: 'Koffer packen' })).toBeVisible();

  await tab(page, 'Packliste');
  await page.getByRole('button', { name: 'Vorlage verwenden' }).click();
  await expect(dialog.getByRole('heading', { name: 'Vorschläge für die Packliste' })).toBeVisible();
  await expect(dialog).toContainText('Reisepass / Ausweis');
  await expect(dialog).not.toContainText('Unterkunft prüfen');
  await expect(dialog.getByRole('heading', { name: /Wichtige Dokumente/ })).toBeVisible();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toHaveCount(0);
});

test('Planung: Aufgabe hinzufügen und erledigen — der Zähler folgt überall', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=1&tab=planung');
  await page.locator('#trip-task-quick').fill('Hotel buchen');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /Offen 5/ })).toBeVisible();
  // Erledigt verschwindet die Aufgabe aus „Offen“ — deshalb klicken statt check() (das auf das Kästchen wartet).
  await page.locator('app-trip-planning .row', { hasText: 'Hotel buchen' }).getByRole('checkbox').click();
  await expect(page.getByRole('button', { name: /Offen 4/ })).toBeVisible();
  await tab(page, 'Übersicht');
  await expect(page.locator('app-trip-overview .pass__chip', { hasText: 'Aufgaben' })).toHaveText('4 Aufgaben offen');

  // Mit Datum, Uhrzeit und Zuständigkeit über das Formular.
  await tab(page, 'Planung');
  await page.locator('#trip-task-quick').fill('Online Check-in Rückflug');
  await page.getByRole('button', { name: 'Mit Datum, Uhrzeit und Zuständigkeit hinzufügen' }).click();
  await expect(page.locator('#task-item-title')).toHaveValue('Online Check-in Rückflug');
  await pickDate(page, page.getByLabel(/^Fällig am/), iso(13));
  await page.getByLabel(/^Wer kümmert sich\?/).click();
  await page.getByRole('option', { name: 'Max', exact: true }).click();
  await submit(page);
  await expect(page.locator('app-trip-planning .row', { hasText: 'Online Check-in Rückflug' })).toContainText('Max');
});

test('Packliste: Reisepass, Ladekabel, Jacke — zwei abgehakt ergibt 2 von 3', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=3&tab=packliste');
  await expect(page.getByRole('heading', { name: 'Noch keine Packliste' })).toBeVisible();
  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click();
  await page.locator('#packing-item-title').fill('Reisepass');
  await submit(page);
  for (const item of ['Ladekabel', 'Jacke']) {
    await page.locator('#packing-quick').fill(item);
    await page.keyboard.press('Enter');
    await expect(page.locator('app-trip-packing .item', { hasText: item })).toBeVisible();
  }
  for (const item of ['Reisepass', 'Ladekabel']) await page.locator('app-trip-packing .item', { hasText: item }).getByRole('checkbox').check();
  await expect(page.locator('#pk-progress')).toHaveText('2 von 3 gepackt');
  await page.locator('app-trip-packing .item', { hasText: 'Reisepass' }).getByRole('checkbox').uncheck();
  await expect(page.locator('#pk-progress')).toHaveText('1 von 3 gepackt');
});

test('Budget: 700 € Budget, Hotel 280 € und Zug 140 € ergeben 420 € ausgegeben, 280 € übrig — auch vor der Reise', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=3&tab=budget');
  await expect(page.getByRole('heading', { name: 'Noch kein Reisebudget' })).toBeVisible();
  await page.getByRole('button', { name: 'Gesamtbudget festlegen' }).click();
  await page.locator('#plan-total').fill('700');
  await choose(page, 'Währung', 'EUR – Euro');
  await submit(page);
  for (const [title, amount, date] of [['Hotel', '280', iso(-20)], ['Zug', '140', iso(-3)]]) {
    await page.locator('app-trip-budget').getByRole('button', { name: 'Ausgabe hinzufügen' }).click();
    await page.locator('#expense-title').fill(title);
    await page.locator('#expense-amount').fill(amount);
    await pickDate(page, page.getByLabel('Bezahlt am', { exact: true }), date);
    await submit(page);
    await expect(page.locator('app-trip-budget .exp', { hasText: title })).toBeVisible();
  }
  await expect(page.locator('app-trip-budget .kpis dd')).toHaveText(['700 €', '420 €', '280 €']);
  // Ausgaben nach Tag gruppiert; vor dem ersten Reisetag steht es am Tageskopf
  await expect(page.locator('app-trip-budget .exp-day').first()).toContainText('vor der Reise');
});

test('Reisebudget: leer speichern erklärt, was fehlt; „1.500“ wird 1.500 und bleibt sichtbar', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=3&tab=budget');
  await page.getByRole('button', { name: 'Budget festlegen' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(page.locator('#plan-total')).toBeFocused();
  await expect(page.getByText(/Bitte gib/)).toHaveCount(0);
  await page.getByLabel('Währung', { exact: true }).click();
  const options = page.getByRole('option');
  await expect(options).toHaveCount(30);
  await expect(options.filter({ hasText: 'JPY – Japanischer Yen' })).toHaveCount(1);
  await expect(options.filter({ hasText: 'GBP – Britisches Pfund' })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await submit(page);
  await expect(dialog).toBeVisible();
  await expect(page.getByText('Bitte gib ein Gesamtbudget größer als 0 ein.').first()).toBeVisible();

  await page.locator('#plan-total').pressSequentially('1.500');
  await expect(page.getByText('Bitte gib ein Gesamtbudget größer als 0 ein.')).toHaveCount(0);
  // Umrechnung live, als Richtkurs gekennzeichnet (Demo: Beispielkurs).
  await expect(dialog.locator('app-fx-hint')).toContainText('≈ 1.595,74 € in deiner Heimatwährung');
  await expect(dialog.locator('app-fx-hint')).toContainText('Der tatsächliche Wechselkurs deiner Bank, Karte oder Wechselstube kann abweichen.');
  await submit(page);
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('app-trip-budget .kpis')).toContainText('1.500 CHF');
  await expect(page.locator('app-trip-budget .kpis')).toContainText('≈ 1.596 €');
});

test('Budget-Kategorie: Zeile antippen, Betrag ändern und Planung wieder entfernen', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=3&tab=budget');
  await page.getByRole('button', { name: 'Budget festlegen' }).first().click();
  await page.locator('#plan-total').pressSequentially('1000');
  await page.locator('#plan-UNTERKUNFT').pressSequentially('300');
  await submit(page);
  const row = page.getByRole('button', { name: /^Unterkunft .*Planung bearbeiten$/ });
  await expect(row).toContainText('von 300 CHF');

  await row.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Unterkunft planen' })).toBeVisible();
  await expect(page.locator('#cat-plan-amount')).toHaveValue('300,00');
  await expect(page.locator('#cat-plan-amount')).toBeFocused();
  await page.locator('#cat-plan-amount').fill('450');
  await submit(page);
  await expect(dialog).toHaveCount(0);
  await expect(row).toContainText('von 450 CHF');

  await row.click();
  await dialog.getByRole('button', { name: 'Planung entfernen' }).click();
  await dialog.getByRole('button', { name: 'Ja, löschen' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Unterkunft: / })).toHaveCount(0);
});

test('Japan: Reisewährung aus dem Ziel, Ausgaben in Yen und Euro, ohne Budget nur „Bisher ausgegeben“', async ({ page }) => {
  await openDemo(page);
  await createTrip(page, 'Japanreise', 'Tokio, Japan', ...freeDays(200, 9));
  await submit(page);
  await page.getByRole('button', { name: 'Ohne Vorschläge starten' }).click();
  await tab(page, 'Budget');

  // Ausgabe ohne Budget: Yen vorausgewählt, Euro-Gegenwert live.
  await page.locator('app-trip-budget').getByRole('button', { name: 'Ausgabe hinzufügen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Währung', { exact: true })).toContainText('JPY – Japanischer Yen');
  await page.locator('#expense-title').fill('Restaurant');
  await page.locator('#expense-amount').pressSequentially('8.500');
  await expect(dialog.locator('app-fx-hint')).toContainText('≈ 48,71 € in deiner Heimatwährung');
  await dialog.getByRole('group', { name: 'Kategorie' }).getByRole('button', { name: 'Essen' }).click();
  await expect(dialog.getByRole('group', { name: 'Kategorie' }).getByRole('button', { name: 'Essen' })).toHaveAttribute('aria-pressed', 'true');
  await submit(page);
  await expect(dialog).toHaveCount(0);
  const budget = page.locator('app-trip-budget');
  await expect(budget.getByRole('heading', { name: 'Noch kein Gesamtbudget' })).toBeVisible();
  await expect(budget.locator('.kpis')).toContainText('Bisher ausgegeben');
  await expect(budget.locator('.kpis')).toContainText('8.500 ¥');
  await expect(budget).not.toContainText(/Verbleibend|Über Budget|verbraucht/);
  await expect(budget.locator('.exp li', { hasText: 'Restaurant' })).toContainText('8.500 ¥');
  await expect(budget.locator('.exp li', { hasText: 'Restaurant' })).toContainText('≈ 48,71 €');

  // Flug vorab in Euro bezahlt: bleibt 100 €, zählt mit 17.450 JPY ins Budget — nie 8.500 + 100.
  await budget.getByRole('button', { name: 'Ausgabe hinzufügen' }).click();
  await page.locator('#expense-title').fill('Flug');
  await page.locator('#expense-amount').pressSequentially('100');
  await choose(page, 'Währung', 'EUR – Euro');
  // In der Heimatwährung bezahlt: keine redundante „≈ … €“-Zeile; der Yen-Wert fürs Budget entsteht intern.
  await expect(dialog.locator('app-fx-hint .fx')).toHaveCount(0);
  await submit(page);
  await expect(budget.locator('.exp li', { hasText: 'Flug' })).toContainText('100,00 €');
  await expect(budget.locator('.exp li', { hasText: 'Flug' })).not.toContainText('≈');

  await budget.getByRole('button', { name: 'Budget festlegen' }).click();
  await expect(dialog.getByLabel('Währung', { exact: true })).toContainText('JPY – Japanischer Yen');
  // Ohne Tausenderpunkt getippt — beim Verlassen formatiert.
  await page.locator('#plan-total').pressSequentially('250000');
  await page.keyboard.press('Tab');
  await expect(page.locator('#plan-total')).toHaveValue('250.000');
  await submit(page);
  await expect(budget.locator('.kpis dd.num:not(.approx)')).toHaveText(['250.000 ¥', '25.950 ¥', '224.050 ¥']);
  await expect(budget.locator('.rate-note')).toContainText('Beispielkurs (Demo)');
});

// ---------- Echtes Konto mit anderer Heimatwährung (keine Währung ist bevorzugt) ----------

async function liveTrip(page: Page, home: string, trip: { currency: string; budget_amount?: string | null; destination?: string }) {
  const data = {
    id: 7, title: 'Testreise', destination: trip.destination ?? 'Tokio, Japan', departure: '', start_date: iso(30), end_date: iso(35), notes: '',
    status: 'PLANNED', travel_type: '', transport_type: '', baggage: [], climate: '', budget_amount: trip.budget_amount ?? null,
    currency: trip.currency, accommodation: '', accommodation_area: '', transport_note: '', created_at: '2026-10-01T10:00:00Z',
    updated_at: '2026-10-01T10:00:00Z', packing_total: 0, packing_packed: 0, tasks_open: 0, tasks_total: 0, events_count: 0,
    budget_spent: '0.00', participants: [], my_role: 'OWNER',
  };
  await page.route('**/api/v1/**', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 't' } }));
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 't', user: { name: 'Mira', email: 'mira@example.com', home_currency: home } } }));
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true, domains: [] } }));
  await page.route('**/api/v1/fx/rates/', (r) =>
    r.fulfill({ json: { available: true, base: 'EUR', rate_date: iso(-1), source: 'EZB-Referenzkurs', rates: { EUR: '1', CHF: '0.94', JPY: '174.5', USD: '1.10' } } }),
  );
  await page.route('**/api/v1/reisen/trips/**', (r) => r.fulfill({ json: /trips\/7\/$/.test(r.request().url()) ? data : [data] }));
  await page.goto('/reisen?trip=7&tab=budget');
  await expect(page.locator('main h1')).toHaveText('Testreise');
}

test('Heimatwährung CHF: 120 € werden in Franken umgerechnet, das Budget ebenso — nichts nimmt Euro an', async ({ page }) => {
  await liveTrip(page, 'CHF', { currency: 'JPY', budget_amount: '250000.00' });
  const budget = page.locator('app-trip-budget');
  await expect(budget.locator('.kpis')).toContainText('250.000 ¥');
  await expect(budget.locator('.kpis')).toContainText('≈ 1.347 CHF');
  await expect(budget.locator('.kpis')).not.toContainText('≈ 0');
  await expect(budget.locator('.kpis')).not.toContainText('€');
  await expect(budget.locator('.rate-note')).toContainText('Umrechnung nach aktuellem Richtkurs (EZB-Referenzkurs');

  await budget.getByRole('button', { name: 'Ausgabe hinzufügen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Währung', { exact: true })).toContainText('JPY – Japanischer Yen');
  await page.locator('#expense-amount').pressSequentially('120');
  await choose(page, 'Währung', 'EUR – Euro');
  const hint = dialog.locator('app-fx-hint');
  await expect(hint).toContainText('≈ 112,80 CHF in deiner Heimatwährung');
  await expect(hint).toContainText('1 EUR ≈ 0,94 CHF');
  await expect(hint).toContainText('Der tatsächliche Wechselkurs deiner Bank, Karte oder Wechselstube kann abweichen.');
  // In der Heimatwährung bezahlt: keine Umrechnungszeile.
  await choose(page, 'Währung', 'CHF – Schweizer Franken');
  await expect(hint.locator('.fx')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await dialog.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(dialog).toHaveCount(0);
});

for (const width of [360, 390, 430]) {
  test(`Umrechnung am Handy (${width}px): kein Querscrollen, barrierearm`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await liveTrip(page, 'CHF', { currency: 'JPY', budget_amount: '250000.00' });
    await noOverflow(page, 'Budget');
    await page.locator('app-trip-budget').getByRole('button', { name: 'Ausgabe hinzufügen' }).first().click();
    await page.locator('#expense-title').fill('Restaurant');
    await page.locator('#expense-amount').pressSequentially('8.500');
    await expect(page.getByRole('dialog').locator('app-fx-hint')).toContainText('≈ 45,79 CHF');
    await noOverflow(page, 'Ausgabe-Dialog');
    await axe(page);
  });
}

test('Heimatwährung JPY: 100 € erscheinen als Yen-Wert', async ({ page }) => {
  await liveTrip(page, 'JPY', { currency: 'EUR', destination: 'Lissabon, Portugal' });
  await page.locator('app-trip-budget').getByRole('button', { name: 'Ausgabe hinzufügen' }).click();
  const dialog = page.getByRole('dialog');
  await page.locator('#expense-amount').pressSequentially('100');
  await expect(dialog.locator('app-fx-hint')).toContainText('≈ 17.450 ¥ in deiner Heimatwährung');
  await expect(dialog.locator('app-fx-hint')).toContainText('1 EUR ≈ 174,5 JPY');
});

test('Kurs nicht verfügbar: Betrag bleibt erfassbar, kein geratener Wert', async ({ page }) => {
  await liveTrip(page, 'EUR', { currency: 'JPY' });
  await page.route('**/api/v1/fx/rates/', (r) => r.fulfill({ json: { available: false, base: 'EUR', rate_date: null, rates: {} } }));
  await page.reload();
  await page.locator('app-trip-budget').getByRole('button', { name: 'Ausgabe hinzufügen' }).click();
  const dialog = page.getByRole('dialog');
  await page.locator('#expense-amount').pressSequentially('8.500');
  await expect(dialog.locator('app-fx-hint')).toContainText('Umrechnung derzeit nicht verfügbar.');
  await expect(dialog.locator('app-fx-hint')).not.toContainText('≈');
});

test('Ausgabe: Fehler erst nach „Speichern“, live korrigiert; Abbrechen prüft nichts', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=3&tab=budget');
  const open = () => page.locator('app-trip-budget').getByRole('button', { name: 'Ausgabe hinzufügen' }).click();
  await open();
  const dialog = page.getByRole('dialog');
  await page.locator('#expense-title').click();
  await page.locator('#expense-amount').click();
  await dialog.getByRole('heading').click();
  await expect(dialog.locator('.field__error')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toHaveCount(0);

  await open();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog.locator('.field__error')).toHaveText(['Bitte Beschreibung angeben.', 'Bitte gib einen Betrag ein.']);
  await expect(page.locator('#expense-title')).toBeFocused();
  await page.locator('#expense-amount').pressSequentially('12');
  await expect(dialog.locator('.field__error')).toHaveText(['Bitte Beschreibung angeben.']);
  await page.locator('#expense-title').fill('Kaffee');
  await expect(dialog.locator('.field__error')).toHaveCount(0);
});

test('alle Ansichten passen bei 360, 390, 430, Tablet und Desktop ohne Querscrollen und sind barrierearm', async ({ page }) => {
  // 6 Ansichten × 5 Breiten mit axe: allein ~21 s, im vollen Lauf mit zwei Browsern knapp über 30 s
  test.setTimeout(90_000);
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  const paths = ['', '?trip=1', '?trip=1&tab=ablauf', '?trip=1&tab=planung', '?trip=1&tab=packliste', '?trip=1&tab=budget'];
  for (const width of [360, 390, 430, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of paths) {
      await page.goto(`/demo/reisen${path}`);
      await expect(page.locator('main h1')).toBeVisible();
      await noOverflow(page, `${path || 'Meine Reisen'} @ ${width}`);
    }
  }
  for (const path of paths.slice(1)) {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(`/demo/reisen${path}`);
    await expect(page.locator('main h1')).toBeVisible();
    await axe(page);
  }
});

test('Teilnehmer: einladen und verwalten in der Planung, Hinweis zur Privatsphäre', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=1&tab=planung');
  await expect(page.locator('app-trip-planning .privacy')).toContainText('nicht deine Finanzen, deinen Haushalt oder deinen Kalender');
  await page.getByRole('button', { name: 'Verwalten' }).click();
  await choose(page, 'Person', 'Lena');
  await page.locator('.participants-editor').getByRole('button', { name: 'Einladen' }).click();
  // Einladung statt sofortiger Teilnahme: Lena ist erst dabei, wenn sie annimmt.
  await expect(page.locator('.participants-editor')).toContainText('Einladung gesendet. Lena ist dabei, sobald Lena annimmt.');
  await expect(page.locator('.participants-editor .row', { hasText: 'Lena' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Max entfernen' }).click();
  await expect(page.locator('.participants-editor .row', { hasText: 'Max' })).toHaveCount(0);
});

// Echtes (angemeldetes) Konto ohne jede Reise: kein Fake-Trip, klarer Leerzustand.
test('ein echtes Konto ohne Reisen sieht „Noch keine Reisen“, nie eine Demo-Reise', async ({ page }) => {
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 'test' } }));
  await page.route('**/api/v1/auth/refresh/', (r) =>
    r.fulfill({ json: { access: 'test', user: { name: 'Mira', email: 'mira@example.com' } } }),
  );
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true } }));
  await page.route('**/api/v1/reisen/trips/**', (r) => r.fulfill({ json: [] }));
  await page.goto('/reisen');
  await expect(page.getByRole('heading', { name: 'Noch keine Reisen' })).toBeVisible();
  await expect(page.getByText('Plane deine erste Reise')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reise erstellen' })).toHaveCount(1);
  await expect(page.getByText('Berlin Wochenende')).toHaveCount(0);
});

test('eine fremde oder gelöschte Reise verrät nichts', async ({ page }) => {
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 'test' } }));
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 'test', user: { name: 'Mira', email: 'mira@example.com' } } }));
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true } }));
  await page.route('**/api/v1/reisen/trips/**', (r) => r.fulfill({ json: [] }));
  await page.goto('/reisen?trip=42');
  await expect(page.getByRole('heading', { name: 'Reise nicht gefunden' })).toBeVisible();
  await expect(page.getByText('oder du hast keinen Zugriff darauf')).toBeVisible();
});

// Viele Reisen: Jetzt unterwegs + Als Nächstes als Bordkarte, weitere kommende als Karten, Vergangen als Zeilen, eingekürzt.
test('viele Reisen bleiben übersichtlich: Bordkarte nur für jetzt und als Nächstes, Rest als Karten und Zeilen', async ({ page }) => {
  let id = 1;
  const trip = (start: number, len: number, extra: Record<string, unknown> = {}) => ({
    id, title: `Reise ${id++}`, destination: 'Ziel', departure: '', start_date: iso(start), end_date: iso(start + len), notes: '',
    status: 'PLANNED', travel_type: '', transport_type: '', baggage: [], climate: '', budget_amount: null, currency: 'EUR',
    accommodation: '', accommodation_area: '', transport_note: '', created_at: '', updated_at: '', packing_total: 10, packing_packed: 4,
    tasks_open: 2, tasks_total: 3, events_count: 0, budget_spent: '0.00', participants: [], my_role: 'OWNER', ...extra,
  });
  const trips = [trip(-1, 3), ...[10, 30, 60, 90].map((s) => trip(s, 2)), ...[-20, -50, -80, -110, -140].map((s) => trip(s, 2, { status: 'DONE' })), trip(40, 2, { status: 'CANCELLED' })];
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 'test' } }));
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 'test', user: { name: 'Mira', email: 'mira@example.com', email_verified: true } } }));
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true } }));
  await page.route('**/api/v1/notifications/**', (r) => r.fulfill({ json: { unread: 0, items: [] } }));
  await page.route('**/api/v1/invitations/**', (r) => r.fulfill({ json: { received: [], sent: [], declined: [] } }));
  await page.route('**/api/v1/reisen/trips/**', (r) => r.fulfill({ json: trips }));
  await page.goto('/reisen/meine-reisen');

  const list = page.locator('app-trip-list');
  await expect(list.getByRole('heading', { name: 'Jetzt unterwegs' })).toBeVisible();
  await expect(list.locator('.pass')).toHaveCount(2); // unterwegs + als Nächstes
  await expect(list.locator('.later-card')).toHaveCount(3);
  await expect(list.locator('#tl-past-list .row')).toHaveCount(3);
  await expect(list.locator('#tl-past-list')).not.toContainText('gepackt'); // vorbei: keine offenen Punkte mehr
  await list.getByRole('button', { name: 'Alle 5 vergangenen Reisen anzeigen' }).click();
  await expect(list.locator('#tl-past-list .row')).toHaveCount(5);
  await axe(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await noOverflow(page, 'viele Reisen 360px');
});

// Sharing: Wer aus einer Reise entfernt wird, während die Seite offen ist, sieht beim nächsten Klick (bzw. beim
// Zurückkehren in den Tab) sofort „kein Zugriff“ — keine veraltete Reise mit scheinbar funktionierenden Knöpfen.
for (const trigger of ['Aktion', 'Tab-Wechsel'] as const) {
  test(`aus der Reise entfernt (${trigger}): die offene Seite zeigt sofort „kein Zugriff“`, async ({ page }) => {
    let removed = false;
    const trip = {
      id: 7, title: 'Berlin', destination: 'Berlin', departure: '', start_date: iso(10), end_date: iso(12), notes: '', status: 'PLANNED',
      travel_type: '', transport_type: '', baggage: [], climate: '', budget_amount: null, currency: 'EUR', accommodation: '',
      accommodation_area: '', transport_note: '', created_at: '', updated_at: '', packing_total: 1, packing_packed: 0, tasks_open: 0,
      tasks_total: 0, events_count: 0, budget_spent: '0.00', participants: [], my_role: 'EDITOR',
    };
    await page.route('**/api/v1/**', (r) => r.fulfill({ json: [] }));
    await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 't' } }));
    await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 't', user: { name: 'Ben', email: 'ben@example.com', email_verified: true } } }));
    await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true } }));
    await page.route('**/api/v1/notifications/**', (r) => r.fulfill({ json: { unread: 0, items: [] } }));
    await page.route('**/api/v1/invitations/**', (r) => r.fulfill({ json: { received: [], sent: [], declined: [] } }));
    await page.route('**/api/v1/reisen/trips/**', (r) =>
      removed ? r.fulfill({ status: 404, json: { detail: 'Nicht gefunden.' } }) : r.fulfill({ json: /trips\/7\//.test(r.request().url()) ? trip : [trip] }),
    );
    await page.route('**/api/v1/reisen/packing-items/**', (r) => {
      if (removed) return r.fulfill(r.request().method() === 'GET' ? { json: [] } : { status: 404, json: { detail: 'Nicht gefunden.' } });
      return r.fulfill({ json: [{ id: 1, trip: 7, title: 'Reisepass', is_packed: false, quantity: 1, category: '', note: '', packed_at: null, created_at: '' }] });
    });
    await page.goto('/reisen?trip=7&tab=packliste');
    await expect(page.locator('main h1')).toHaveText('Berlin');

    removed = true; // Sophie entfernt Ben — auf dem Server, nicht in diesem Browser
    await page.unroute('**/api/v1/reisen/trips/**');
    await page.route('**/api/v1/reisen/trips/**', (r) => r.fulfill(/trips\/7\//.test(r.request().url()) ? { status: 404, json: {} } : { json: [] }));
    if (trigger === 'Aktion') {
      await page.locator('#packing-quick').fill('Ladekabel');
      await page.keyboard.press('Enter');
    } else {
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    }
    await expect(page.getByRole('heading', { name: 'Reise nicht gefunden' })).toBeVisible();
    await expect(page.getByText('Berlin', { exact: true })).toHaveCount(0);
  });
}

test('Ablauf: Tage mit Programmpunkten, Bearbeiten speichert; die Stornofrist steht auf Bordkarte und in den Details', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=1');
  // Frist in 8 Tagen: Marke auf der Bordkarte und Zeile in den Reisedetails
  await expect(page.locator('.pass__chip').first()).toHaveText(/^Kostenlos stornierbar bis /);
  await expect(page.locator('.facts')).toContainText(/Stornierung\s*Kostenlos bis .* · noch 8 Tage/);

  await tab(page, 'Ablauf');
  await expect(page).toHaveURL(/tab=ablauf/);
  const days = page.locator('.day:not(.is-edge)');
  await expect(days).toHaveCount(3);
  await expect(days.first()).toContainText('Tag 1 · Anreise');
  await expect(days.first().locator('.event b')).toHaveText(['ICE nach Berlin', 'Check-in Hotel Central', 'Abendessen im Lindenhof']);
  await expect(days.first()).toContainText('08:12 – 12:31');

  await page.getByRole('button', { name: 'Check-in Hotel Central bearbeiten' }).click();
  await expect(page.locator('#event-title')).toHaveValue('Check-in Hotel Central');
  await page.locator('#event-note').fill('Buchungsnummer 2934 1187 · Zimmer 412');
  await submit(page);
  await expect(page.locator('app-modal-form [role="dialog"]')).toHaveCount(0);
  await expect(days.first()).toContainText('Zimmer 412');
  await axe(page);
});

test('Stornofrist: beim Anlegen sichtbar (ohne „Weitere Angaben“), ohne Frist ein Hinweis zum Eintragen, keine Ortsvorschläge', async ({ page }) => {
  await openDemo(page);
  await page.locator('.page-heading .primary:visible, app-mobile-action button:visible').first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: /Unterkunft/ })).toBeVisible();
  await expect(dialog.getByText('Kostenlos stornierbar bis')).toBeVisible();
  // Schnellsuche beim Tippen ist in Reisen vorerst aus
  await dialog.locator('#trip-destination').fill('Bar');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Reise mit Unterkunft, aber ohne Frist: „Noch nicht eingetragen · Eintragen“ öffnet den Dialog
  await page.goto('/demo/reisen?trip=2');
  const row = page.locator('.facts div', { hasText: 'Stornierung' });
  await expect(row).toContainText('Noch nicht eingetragen');
  await row.getByRole('button', { name: 'Eintragen' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Reise bearbeiten' })).toBeVisible();
});

test('Wer schuldet wem: Max schuldet Sophie 70 €, „nur für Max“ zählt nur bei ihm, beglichen und zurückgenommen — allein keine Karte', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=1&tab=budget');
  const split = page.locator('app-trip-split');
  await expect(split.getByRole('heading', { name: 'Wer schuldet wem' })).toBeVisible();
  await expect(split.locator('.moves li').first()).toContainText(/Max\s*gibt\s*Sophie\s*70,00\s€/);
  await expect(split).toContainText('1 Ausgabe zählt noch nicht mit'); // Kurtaxe ohne Zahler
  await expect(page.locator('app-trip-budget .exp li', { hasText: 'Museum' })).toContainText('Max hat bezahlt');

  // Neue Ausgabe: „Bezahlt von“ ist man selbst; nur für Max → Max schuldet 30 € mehr
  await page.locator('app-trip-budget').getByRole('button', { name: 'Ausgabe hinzufügen' }).click();
  await page.locator('#expense-title').fill('Taxi');
  await page.locator('#expense-amount').fill('30');
  await expect(page.getByLabel('Bezahlt von', { exact: true })).toContainText('Sophie (Du)');
  await page.getByRole('group', { name: 'Für wen' }).getByRole('button', { name: 'Sophie (Du)' }).click();
  await submit(page);
  await expect(split.locator('.moves li').first()).toContainText('100,00 €');

  await split.getByRole('button', { name: 'Als beglichen markieren' }).click();
  await expect(split).toContainText('Alles ausgeglichen.');
  await expect(split.locator('.moves--done')).toContainText('Max an Sophie');
  await axe(page);
  await split.getByRole('button', { name: /Zurücknehmen/ }).click();
  await expect(split.locator('.moves li').first()).toContainText('100,00 €');

  await page.goto('/demo/reisen?trip=4&tab=budget');
  await expect(page.locator('app-trip-budget')).toBeVisible();
  await expect(page.locator('app-trip-split')).toHaveCount(0);
});

test('Buchungen: Mietwagen und Flug im Ablauf, Ortszeit mit +1, fehlende Angaben sichtbar, Nummer nur gekürzt', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=2');
  await tab(page, 'Buchungen');
  await expect(page).toHaveURL(/tab=buchungen/);
  const list = page.locator('app-trip-bookings');
  await expect(list.locator('.bk__title')).toHaveText(['DUS → VRN', 'VRN → MUC', 'MUC → DUS', 'Malcesine → Limone', 'Mietwagen']);
  await expect(list.locator('.bk').first()).toContainText('Nur ich');
  await expect(list.locator('.bk__code').first()).toHaveText('X7••••');
  await list.getByRole('button', { name: /Buchungsnummer anzeigen/ }).click();
  await expect(list.locator('.bk__code').first()).toHaveText('X7K2PQ');
  // Bisherige Unterkunft (Freitext) → Buchung
  await expect(list.locator('.bk-legacy')).toContainText('Ferienwohnung Limone');
  await list.getByRole('button', { name: 'In Buchung umwandeln' }).click();
  await expect(list.locator('.bk-legacy')).toHaveCount(0);
  await expect(list.locator('.bk__title')).toContainText(['Ferienwohnung Limone']);
  await expect(list.locator('.bk', { hasText: 'Ferienwohnung Limone' })).toContainText('noch nicht gebucht');

  // Neue Buchung: Flug über Nacht mit zwei Zeitzonen
  await list.getByRole('button', { name: 'Buchung', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Flug' }).click();
  await dialog.locator('#booking-from').fill('VRN');
  await dialog.locator('#booking-to').fill('DUS');
  await submit(page);
  await expect(dialog.getByText('Bitte gib die Uhrzeit an.').first()).toBeVisible();
  await page.keyboard.press('Escape');
  // Eingaben verwerfen: Reisen fragt vorher nach
  await dialog.getByRole('button', { name: 'Verwerfen' }).click();

  await tab(page, 'Ablauf');
  const flight = page.locator('.event', { hasText: 'DUS → VRN' });
  await expect(flight).toContainText('Buchung');
  await expect(flight.locator('.event__time')).toContainText('07:10');
  await expect(page.locator('.event', { hasText: 'Mietwagen abholen' })).toBeVisible();
  await expect(page.locator('.event', { hasText: 'Check-in Ferienwohnung Limone' })).toBeVisible();
  await noOverflow(page, 'Ablauf mit Buchungen');
  await axe(page);
});

test('Ortszeit: mit Zeitzone am Ziel gilt die Uhrzeit eines neuen Programmpunkts als Ortszeit', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=2');
  await page.locator('.trip-edit button').click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#trip-timezone').click();
  await page.getByRole('option', { name: /^Asia\/Tokyo · / }).click();
  await submit(page);
  await expect(page.locator('app-modal-form [role="dialog"]')).toHaveCount(0);
  await tab(page, 'Ablauf');
  await page.locator('app-trip-itinerary .primary').click();
  await expect(page.getByRole('dialog')).toContainText('Ortszeit Asia/Tokyo');
  await page.keyboard.press('Escape');
  // Bestehende ältere Programmpunkte ohne Zone bleiben in Gerätezeit (keine stille Umrechnung)
});

test('Flüge & Bordkarten: Untermenü, Flugkarte mit Bordkarte, Check-in-Hinweis, Archiv, Flug erfassen mit Flughafen', async ({ page }) => {
  await openDemo(page);
  // Untermenü: am Desktop in der Seitenleiste, auf Tablet/Handy als Reiterleiste der Seite – jeweils das sichtbare
  await expect(page.locator('a:visible', { hasText: 'Meine Reisen' }).first()).toHaveAttribute('aria-current', 'page');
  await page.locator('a:visible', { hasText: 'Flüge & Bordkarten' }).first().click();
  await expect(page).toHaveURL(/\/demo\/reisen\/fluege$/);
  await expect(page.getByRole('heading', { name: 'Flüge & Bordkarten', level: 1 })).toBeVisible();

  const card = page.locator('app-flight-card').first();
  await expect(card.locator('.flight__route')).toContainText('DUS');
  await expect(card.locator('.flight__route')).toContainText('VRN');
  await expect(card).toContainText('Italien Sommerurlaub');
  // Nur vorhandene Angaben (kein „Gate folgt“), Check-in aus der eingetragenen Frist samt Quelle
  await expect(card.locator('.flight__facts')).toContainText('Terminal');
  await expect(card.locator('.flight__facts')).not.toContainText('Gate');
  await expect(card).toContainText('laut Airline');
  await expect(card).not.toContainText('24–48');
  await card.getByRole('button', { name: 'Bordkarte' }).click();
  await expect(page.getByRole('dialog', { name: 'Bordkarte Düsseldorf nach Verona' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.locator('.fl-archive summary').click();
  await expect(page.locator('.fl-archive-list')).toContainText('DUS → LIS');

  await page.getByRole('button', { name: 'Flug erfassen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Flug hinzufügen' })).toBeVisible();
  await dialog.locator('#booking-from').fill('zrh');
  await dialog.locator('#booking-to').click();
  await expect(dialog).toContainText('Zurich Airport · Zeitzone Europe/Zurich übernommen – bitte prüfen');
  await expect(dialog.locator('#booking-flight-number')).toBeVisible();
  await expect(dialog).toContainText('Lumiknot errechnet keine Frist');
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(dialog).toHaveCount(0);
  await noOverflow(page, 'Flüge');
  await axe(page);
});

test('Dokumente: in der Reise ohne Datei anlegen, Ausweis bleibt privat, Seite mit „Bitte prüfen“ und Vorlagen', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=1');
  await tab(page, 'Dokumente');
  await expect(page).toHaveURL(/tab=dokumente/);
  const docs = page.locator('app-trip-documents');
  await expect(docs).toContainText('Hotel Central – Bestätigung');
  await expect(docs).toContainText('Für Mitreisende');

  await docs.getByRole('button', { name: 'Dokument', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Ausweis / Reisepass' }).click();
  await expect(dialog).toContainText('ein Scan ist nicht nötig');
  await expect(dialog.locator('#doc-visibility')).toHaveCount(0); // Ausweis: immer privat
  await dialog.locator('#doc-title').fill('Personalausweis');
  await submit(page);
  await expect(page.locator('app-modal-form [role="dialog"]')).toHaveCount(0);
  await expect(docs.locator('.dl__item', { hasText: 'Personalausweis' })).toContainText('Nur ich');

  // Seite „Dokumente & Checklisten“: Reisepass ohne Scan, Vorlagen
  await page.goto('/demo/reisen/dokumente');
  await expect(page.getByRole('heading', { name: 'Dokumente & Checklisten', level: 1 })).toBeVisible();
  await expect(page.locator('#lib-general').locator('..')).toContainText('Reisepass');
  await expect(page.locator('.lib-templates')).toContainText('Städtetrip Winter');
  // Suche und Filter
  const all = await page.locator('.dl__item').count();
  await page.getByRole('searchbox', { name: 'Suchen' }).fill('fährt');
  await expect(page.locator('.dl__item')).toHaveCount(1);
  await expect(page.locator('.dl__item')).toContainText('Fährticket');
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await page.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Ohne Datei' }).click();
  await expect(page.locator('.dl__item')).toHaveCount(all); // Demo: keine Dateien
  await page.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Mit Datei' }).click();
  await expect(page.getByText('Nichts gefunden.')).toBeVisible();
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();

  // Vorlage bearbeiten (Name, Menge), duplizieren – getrennt von den Reisen
  await page.getByRole('button', { name: 'Vorlage Städtetrip Winter bearbeiten' }).click();
  const tpl = page.getByRole('dialog');
  await expect(tpl).toContainText('Reisen, die sie schon nutzen, behalten ihre eigenen Einträge');
  await tpl.getByLabel('Name').fill('Winter in der Stadt');
  await tpl.getByLabel('Menge für Eintrag 2').fill('2');
  await tpl.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('.lib-templates')).toContainText('Winter in der Stadt');
  await page.getByRole('button', { name: 'Vorlage Winter in der Stadt duplizieren' }).click();
  await expect(page.locator('.lib-templates')).toContainText('Winter in der Stadt (Kopie)');
  // Vorbereitung: Termine relativ zum Reisebeginn
  await expect(page.locator('.lib-templates')).toContainText('Fernreise vorbereiten');
  await expect(page.locator('.lib-templates')).toContainText('ab 60 Tage vorher');
  await page.getByRole('button', { name: 'Neue Vorlage für Reisevorbereitung' }).click();
  await tpl.getByLabel('Name').fill('Kurztrip');
  await tpl.getByLabel('Eintrag 1', { exact: true }).fill('Tickets drucken');
  await tpl.getByLabel('Tage vor Reisebeginn für Eintrag 1').fill('3');
  await tpl.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('.lib-templates')).toContainText('Kurztrip');
  await noOverflow(page, 'Dokumente & Checklisten');
  await axe(page);
});

test('Eigene Vorlage: aus der Packliste speichern und in einer anderen Reise anwenden (nur Angehaktes)', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=1');
  await tab(page, 'Packliste');
  const menu = page.locator('app-trip-packing app-template-menu');
  await menu.getByRole('button', { name: 'Eigene Vorlagen' }).click();
  await menu.getByLabel('Aktuelle Liste als Vorlage speichern').fill('Berlin-Liste');
  await menu.getByRole('button', { name: 'Speichern' }).click();
  await expect(menu).toContainText('Vorlage „Berlin-Liste“ gespeichert');

  await page.goto('/demo/reisen?trip=3&tab=packliste');
  await page.locator('app-trip-packing app-template-menu').getByRole('button', { name: 'Eigene Vorlagen' }).click();
  await page.locator('app-trip-packing app-template-menu').getByRole('button', { name: /^Städtetrip Winter/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Vorlage „Städtetrip Winter“' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Artikel übernehmen/ })).toBeVisible();
});

test('Entdecken: Ideen filtern, anlegen, als Programmpunkt übernehmen und Reise aus einem Ziel planen', async ({ page }) => {
  await openDemo(page, '/demo/reisen/entdecken');
  await expect(page.getByRole('heading', { name: 'Entdecken', level: 1 })).toBeVisible();
  const cards = page.locator('.dc-card');
  await expect(cards).toHaveCount(8); // sieben eigene + „Gardasee“, von Max im Haushalt geteilt (E9)
  const natur = page.getByRole('group', { name: 'Kategorie' }).getByRole('button', { name: 'Natur' });
  await natur.click();
  await expect(cards).toHaveCount(2);
  await expect(page.locator('.dc-card', { hasText: 'Wanderführer Lofoten' }).getByRole('link', { name: /example\.org/ })).toHaveAttribute('rel', /noopener/);
  await natur.click();
  await expect(cards).toHaveCount(8);

  // Neue Sehenswürdigkeit, Link ohne http wird abgelehnt
  await page.getByRole('button', { name: 'Idee', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Sehenswürdigkeit' }).click();
  await dialog.locator('#idea-title').fill('Museumsinsel');
  await dialog.locator('#idea-place').fill('Berlin');
  await dialog.locator('#idea-url').fill('javascript:alert(1)');
  await submit(page);
  await expect(page.getByText('Bitte eine Adresse mit http:// oder https:// angeben.').first()).toBeVisible();
  await dialog.locator('#idea-url').fill('');
  await submit(page);
  await expect(page.locator('app-modal-form [role="dialog"]')).toHaveCount(0);
  const card = page.locator('.dc-card', { hasText: 'Museumsinsel' });
  await expect(card).toBeVisible();

  // Übernehmen: erst Bestätigung mit Reise und Tag; ohne Uhrzeit steht der Punkt oben im Tag
  await card.getByRole('button', { name: 'In Reise übernehmen' }).click();
  const adopt = page.getByRole('dialog', { name: 'In Reise übernehmen' });
  await expect(adopt).toContainText('als Programmpunkt im Ablauf');
  await submit(page);
  await expect(page.getByRole('status')).toContainText('„Museumsinsel“ steht jetzt in „Berlin Wochenende“ (Ablauf, ohne Uhrzeit).');
  await expect(card.getByRole('link', { name: 'Im Ablauf von „Berlin Wochenende“' })).toBeVisible();

  // Reiseziel → Reise-Dialog vorbelegt
  await page.locator('.dc-card', { hasText: 'Madeira' }).getByRole('button', { name: 'Reise daraus planen' }).click();
  await expect(page).toHaveURL(/\/demo\/reisen/);
  const trip = page.getByRole('dialog', { name: 'Reise erstellen' });
  await expect(trip.locator('#trip-destination')).toHaveValue('Portugal');
  await expect(trip.locator('#trip-title')).toHaveValue('Madeira');
  await page.keyboard.press('Escape');

  await page.goto('/demo/reisen/entdecken');
  await noOverflow(page, 'Entdecken');
  await axe(page);
});

test('Reisen-Übersicht (Stufe 6): nächste Reise, Hinweise, Vorbereitung, Budget und Sparen getrennt, Wege weiter', async ({ page }) => {
  await openDemo(page, '/demo/reisen');
  await expect(page.locator('main h1')).toHaveText('Reisen');
  await expect(page.locator('a:visible', { hasText: 'Übersicht' }).first()).toHaveAttribute('aria-current', 'page');
  const home = page.locator('app-travel-home');
  await expect(home.locator('.th-hero')).toContainText('Berlin Wochenende');
  await expect(home.getByRole('heading', { name: 'Braucht deine Aufmerksamkeit' })).toBeVisible();
  await expect(home.locator('.th-attention')).toContainText('Hotel Central kostenlos stornieren');
  await expect(home.getByRole('heading', { name: 'Vorbereitung' })).toBeVisible();
  await expect(home).toContainText('12 von 24 gepackt');
  await expect(home.getByRole('heading', { name: 'Reisebudget' })).toBeVisible();
  await expect(home.getByRole('heading', { name: 'Gespart' })).toBeVisible();
  await expect(home.getByRole('heading', { name: 'Nächste Flüge' })).toBeVisible();
  await expect(home.getByRole('heading', { name: 'Gemerkte Ideen' })).toBeVisible();
  // Reise beginnt bald: Vorbereitung vor den Flügen (Reihenfolge nach Reisestatus, TRAVEL_OVERVIEW.md)
  const headings = await home.locator('h2').allTextContents();
  expect(headings.indexOf('Vorbereitung')).toBeLessThan(headings.indexOf('Nächste Flüge'));
  await axe(page);

  // Ein Hinweis führt in die Reise, „Meine Reisen“ in die Liste
  await home.locator('.th-attention .th-row').first().click();
  await expect(page).toHaveURL(/trip=1/);
  await expect(page).toHaveURL(/tab=buchungen/);
  await page.getByRole('navigation', { name: 'Pfad' }).getByRole('link', { name: 'Meine Reisen' }).click();
  await expect(page).toHaveURL(/\/demo\/reisen\/meine-reisen$/);
  await expect(page.locator('main h1')).toHaveText('Meine Reisen');
  await expect(page.locator('app-trip-list')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto('/demo/reisen');
  await expect(page.locator('app-travel-home')).toBeVisible();
  await noOverflow(page, 'Übersicht 390px');
});

test('Übersicht: Aufgabe aus einer Vorlage mit Termin vor Reisebeginn erscheint als überfällig', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=1&tab=planung');
  const menu = page.locator('app-trip-planning app-template-menu');
  await menu.getByRole('button', { name: 'Eigene Vorlagen' }).click();
  await menu.getByRole('button', { name: /^Fernreise vorbereiten/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Impfungen prüfen');
  await dialog.getByRole('button', { name: /Aufgaben? übernehmen/ }).click();
  await expect(dialog).toHaveCount(0);

  // Innerhalb der App wechseln – Neuladen setzt die Demo zurück (in einer Reise führt der Pfad zurück zur Übersicht)
  await page.getByRole('navigation', { name: 'Pfad' }).getByRole('link', { name: 'Reisen', exact: true }).click();
  const attention = page.locator('app-travel-home .th-attention');
  await expect(attention).toContainText('Aufgabe überfällig');
  await attention.locator('.th-row', { hasText: 'Aufgabe überfällig' }).click();
  await expect(page).toHaveURL(/trip=1/);
  await expect(page).toHaveURL(/tab=planung/);
});

test('Abwesenheit im Haushalt (Stufe 6): erst nach Einschalten, nur Name und Zeitraum', async ({ page }) => {
  await openDemo(page, '/demo/reisen?trip=1');
  await page.getByRole('button', { name: 'Reise bearbeiten' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reise bearbeiten' });
  await dialog.getByText('Im Haushalt zeigen, dass ich unterwegs bin').click();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  // Ohne Neuladen in den Haushalt (die Demo hält Änderungen nur im Speicher)
  await page.locator('a:visible[href="/demo/haushalt"]').first().click();
  const away = page.getByRole('region', { name: 'Unterwegs' });
  await expect(away.getByRole('heading', { name: 'Unterwegs' })).toBeVisible();
  await expect(away).toContainText('Sophie (Du)');
  await expect(away).not.toContainText('Berlin');
});
