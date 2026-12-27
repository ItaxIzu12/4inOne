import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { choose, pickDate, pickTime } from './helpers';

// Reisen › Flüge & Bordkarten als Flight Management (05.12.2026, docs/travel/TRAVEL_FLIGHT_SYSTEM.md, TRAVEL_FLIGHT_UX.md):
// Verbindungen mit Umstieg, Flugkarte nur mit vorhandenen Angaben, Check-in-Status und „Eingecheckt“, Abschnitt und
// Gepäck im Formular, Ortszeiten an Tagen der Zeitumstellung, Flugarchiv – Demo-Daten, Rechner und Handy.

async function go(page: Page, width = 1440, height = 900) {
  await page.setViewportSize({ width, height });
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/reisen/fluege');
  await expect(page.getByRole('heading', { name: 'Flüge & Bordkarten', level: 1 })).toBeVisible();
}
const flightCard = (page: Page, number: string) => page.locator('app-flight-card', { hasText: number });
async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

test('Verbindungen, Flugkarte und Check-in', async ({ page }) => {
  await go(page);
  // Hinflug als eine Verbindung, Rückflug mit Umstieg in München
  await expect(page.locator('.fl-journey__title')).toHaveText(['Hinflug · DUS → VRN', 'Rückflug · VRN → DUS · 1 Umstieg']);
  await expect(page.locator('.fl-layover')).toHaveText(/Umstieg in MUC · 1 Std\. 10 Min\./);

  // Flugkarte: Zeiten in Ortszeit mit Zone, Dauer; nur vorhandene Angaben
  const outbound = flightCard(page, 'XY 1234');
  await expect(outbound.locator('.flight__duration')).toHaveText('1 Std. 15 Min.');
  await expect(outbound.locator('.flight__facts dt')).toHaveText(['Terminal', 'Sitz', 'Klasse', 'Gepäck']);
  await expect(outbound.locator('.flight__facts')).toContainText('1 × 23 kg, Handgepäck 8 kg');
  await expect(outbound.locator('.sr-only')).toContainText('Abflug DUS');
  await expect(outbound).toContainText('Selbst eingetragen · kein Live-Status');
  await expect(outbound.locator('.flight__checkin')).toContainText('laut Airline');
  const planned = flightCard(page, 'XY 2007');
  await expect(planned).toContainText('Geplant');
  await expect(planned.locator('.flight__facts')).toHaveCount(0);
  await expect(planned.locator('.flight__checkin')).toContainText('Keine Check-in-Frist hinterlegt');
  await expect(page.locator('main')).not.toContainText('24–48');

  // Eingecheckt markieren und zurücknehmen
  const back = flightCard(page, 'XY 4410');
  await back.getByRole('button', { name: 'Als eingecheckt markieren' }).click();
  await expect(back.locator('.flight__checkin')).toHaveAttribute('data-state', 'done');
  await expect(back.locator('.flight__checkin')).toContainText('Eingecheckt');
  await back.getByRole('button', { name: 'Zurücknehmen' }).click();
  // seit Travel TC3 hat der Rückflug eine Check-in-Zeit (öffnet am Vortag)
  await expect(back.locator('.flight__checkin')).toHaveAttribute('data-state', 'upcoming');

  // Flugarchiv mit Kennzahlen
  await page.locator('.fl-archive summary').click();
  await expect(page.locator('.fl-stats')).toContainText('Flüge');
  await expect(page.locator('.fl-stats')).toContainText('Flughäfen');
  await axe(page);
});

test('Formular: Abschnitt, Gepäck, Quelle der Frist und Zeitumstellung', async ({ page }) => {
  await go(page);
  await flightCard(page, 'XY 2007').getByRole('button', { name: /bearbeiten/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Abschnitt')).toContainText('Rückflug');
  await dialog.locator('#booking-baggage').fill('Handgepäck 8 kg');
  await dialog.locator('#booking-gate').fill('G12');
  await page.locator('app-modal-form [role="dialog"]').getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toHaveCount(0);
  const planned = flightCard(page, 'XY 2007');
  await expect(planned.locator('.flight__facts dt')).toHaveText(['Gate', 'Gepäck']);

  // Neuer Flug am Tag der Zeitumstellung: 02:30 gibt es zweimal → Wahl nötig; 28.03. 02:30 gibt es nicht
  await page.getByRole('button', { name: 'Flug erfassen' }).click();
  await dialog.locator('#booking-from').fill('MUC');
  await dialog.locator('#booking-to').fill('LIS');
  await dialog.locator('#booking-flight-number').click();
  await expect(dialog).toContainText('Zeitzone Europe/Berlin übernommen');
  await pickDate(page, dialog.getByLabel('Abflug (Ortszeit)'), '2027-10-31');
  await pickTime(page, dialog.getByLabel('Uhrzeit').first(), '02:30');
  await expect(dialog.getByLabel('Welche Uhrzeit ist gemeint?')).toBeVisible();
  await page.locator('app-modal-form [role="dialog"]').getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toContainText('Bitte wähle, welche der beiden Uhrzeiten gemeint ist.');
  await choose(page, 'Welche Uhrzeit ist gemeint?', 'Das zweite Mal (UTC+01:00, schon Winterzeit)');
  await expect(dialog).not.toContainText('Bitte wähle, welche der beiden Uhrzeiten gemeint ist.');

  await pickDate(page, dialog.getByLabel('Abflug (Ortszeit)'), '2027-03-28');
  await expect(dialog.getByLabel('Welche Uhrzeit ist gemeint?')).toHaveCount(0);
  await expect(dialog).toContainText('gibt es wegen der Zeitumstellung nicht');

  // Quelle der Frist erscheint erst mit einer Frist
  await expect(dialog.getByLabel('Woher stammt die Frist?')).toHaveCount(0);
  await expect(dialog).toContainText('Lumiknot errechnet keine Frist');
  await axe(page);
});

test('Handy: Flugkarten ohne Querscrollen, hell und dunkel barrierefrei', async ({ page }) => {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await go(page, 390, 844);
    await expect(page.locator('app-flight-card')).toHaveCount(3);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, `Querscrollen (${scheme})`).toBe(false);
    await axe(page);
  }
});
