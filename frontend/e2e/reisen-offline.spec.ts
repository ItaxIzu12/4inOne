import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Reisen V2 Stufe 7 – Offline-Kopie mit Konto (die Demo speichert nichts aufs Gerät, deshalb hier mit nachgestellter
 * API): Reise offline nehmen, Ausweis erst nach Hinweis offline speichern, dann auf /offline Reise, Unterkunft und
 * Dokument ohne Server sehen; Abmelden-unabhängig wieder entfernen. Plus WCAG-Prüfung der Offline-Seite.
 */
const iso = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const start = iso(5);
const end = iso(9);

const trip = {
  id: 7, title: 'Lissabon im Frühling', destination: 'Lissabon', departure: 'Düsseldorf', start_date: start, end_date: end,
  notes: '', status: 'PLANNED', travel_type: 'CITY_TRIP', transport_type: 'FLIGHT', baggage: [], climate: '', budget_amount: null,
  currency: 'EUR', accommodation: '', accommodation_area: '', transport_note: '', free_cancellation_until: null, timezone: 'Europe/Lisbon',
  created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z', packing_total: 0, packing_packed: 0, tasks_open: 0,
  tasks_total: 0, events_count: 1, budget_spent: '0.00', participants: [], mine: true, can_edit: true,
};
const events = [{ id: 31, trip: 7, title: 'Tram 28', kind: 'ACTIVITY', starts_at: `${iso(6)}T10:00:00+00:00`, ends_at: null, location: 'Martim Moniz', note: '', timezone: 'Europe/Lisbon',
  local: { start_date: iso(6), start_time: '10:00', end_date: null, end_time: null } }];
const booking = {
  id: 41, trip: 7, kind: 'STAY', title: 'Casa do Rio', status: 'CONFIRMED', provider: '', start_date: start, start_time: '15:00', start_tz: 'Europe/Lisbon',
  end_date: end, end_time: '11:00', end_tz: 'Europe/Lisbon', starts_at: `${start}T14:00:00Z`, ends_at: `${end}T10:00:00Z`, from_place: '', to_place: '',
  address: 'Rua das Flores 12, 1200-195 Lisboa', reference_hint: '••7Q', has_reference: true, free_cancellation_until: null, cost_amount: null,
  cost_currency: '', note: '', visibility: 'TRIP', mine: true,
};
const passport = {
  id: 51, trip: 7, trip_title: trip.title, category: 'ID', custom_category: '', title: 'Reisepass Sophie', valid_until: '2031-05-01', issuing_country: 'DE',
  note: '', visibility: 'PRIVATE', has_file: true, file_name: 'pass.pdf', content_type: 'application/pdf', size: 2048, encrypted: true, mine: true,
};

async function mockAccount(page: Page, theme: 'light' | 'dark' = 'light') {
  await page.addInitScript((t) => localStorage.setItem('4io-darstellung', t), theme);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
  // zuerst alles Übrige leer, danach die genutzten Endpunkte (Playwright prüft die zuletzt registrierte Route zuerst)
  await page.route('**/api/v1/**', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 't' } }));
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 't', user: { name: 'Sophie', email: 'sophie@example.com' } } }));
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true, domains: [] } }));
  await page.route('**/api/v1/reisen/trips/**', (r) => r.fulfill({ json: [trip] }));
  await page.route('**/api/v1/reisen/events/**', (r) => r.fulfill({ json: events }));
  await page.route('**/api/v1/reisen/bookings/**', (r) => r.fulfill({ json: [booking] }));
  await page.route('**/api/v1/reisen/documents/**', (r) => r.fulfill({ json: [passport] }));
  await page.route('**/api/v1/reisen/documents/usage/', (r) => r.fulfill({ json: { used: 2048, quota: 104857600 } }));
  await page.route('**/api/v1/reisen/documents/51/file/', (r) => r.fulfill({ body: '%PDF-1.4 Testpass', contentType: 'application/pdf' }));
  await page.route('**/api/v1/reisen/trips/7/balances/', (r) => r.fulfill({ json: { balances: [], settlements: [], suggestions: [] } }));
}

async function noViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

test('Reise und Ausweis offline nehmen, auf /offline ohne Server lesen, wieder entfernen', async ({ page }) => {
  await mockAccount(page);
  await page.goto('/reisen?trip=7');
  const card = page.getByRole('region', { name: 'Offline auf diesem Gerät' });
  await card.getByRole('button', { name: 'Offline verfügbar machen' }).click();
  await expect(card.getByRole('status')).toContainText('Offline-Stand von heute');

  await page.goto('/reisen?trip=7&tab=dokumente');
  const toggle = page.getByRole('button', { name: 'Reisepass Sophie offline auf diesem Gerät' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(page.getByText('unverschlüsselt')).toBeVisible();
  await page.getByRole('button', { name: 'Trotzdem offline speichern' }).click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');

  // Ab hier kein Server mehr: /offline liest nur noch aus dem Gerät
  await page.unroute('**/api/v1/**');
  await page.route('**/api/v1/**', (r) => r.abort());
  await page.goto('/offline');
  const tripCard = page.getByRole('region', { name: 'Lissabon im Frühling' });
  await expect(tripCard).toContainText('Offline-Stand von heute');
  await expect(tripCard).toContainText('Rua das Flores 12');
  await expect(tripCard).toContainText('Tram 28');
  await expect(tripCard).not.toContainText('7Q'); // keine Buchungsnummer offline
  const docs = page.getByRole('region', { name: 'Deine Dokumente' });
  await expect(docs.getByRole('button', { name: /Reisepass Sophie/ })).toBeVisible();
  await noViolations(page);

  // wieder online: Kopie entfernen → /offline ist leer
  await page.unroute('**/api/v1/**');
  await mockAccount(page);
  await page.goto('/reisen?trip=7');
  await page.getByRole('button', { name: 'Offline-Kopie entfernen' }).click();
  await expect(page.getByRole('button', { name: 'Offline verfügbar machen' })).toBeVisible();
  await page.goto('/reisen?trip=7&tab=dokumente');
  // Sofort klicken, bevor der Stand des Geräts gelesen ist: Die Kopie muss trotzdem verschwinden
  await toggle.click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const req = indexedDB.open('lumiknot-reisen-offline');
            req.onsuccess = () => {
              const count = req.result.transaction('docs').objectStore('docs').count();
              count.onsuccess = () => {
                req.result.close();
                resolve(count.result);
              };
            };
          }),
      ),
    )
    .toBe(0);
  await page.unroute('**/api/v1/**');
  await page.route('**/api/v1/**', (r) => r.abort());
  await page.goto('/offline');
  await expect(page.getByRole('region', { name: 'Lissabon im Frühling' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Deine Dokumente' })).toHaveCount(0);
});

test('In der Demo bleibt die Offline-Kopie aus', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/reisen?trip=2');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Offline auf diesem Gerät' })).toHaveCount(0);
  await page.goto('/demo/reisen?trip=2&tab=dokumente');
  await expect(page.getByRole('button', { name: /offline auf diesem Gerät/ })).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 1280]) {
    test(`/offline mit Reise ist barrierefrei (${width}px, ${theme})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockAccount(page, theme);
      await page.goto('/reisen?trip=7');
      await page.getByRole('button', { name: 'Offline verfügbar machen' }).click();
      await expect(page.getByText(/Offline-Stand von heute/)).toBeVisible();
      await page.goto('/offline');
      await expect(page.getByRole('region', { name: 'Lissabon im Frühling' })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await noViolations(page);
    });
  }
}

test('ohne Netz: Reisen zeigt „Keine Verbindung“ und führt zu den Offline-Kopien (Responsive-Audit 18.12.2026)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAccount(page);
  await page.route('**/api/v1/reisen/trips/**', (r) => r.abort('internetdisconnected'));
  await page.goto('/reisen/meine-reisen');
  await expect(page.getByRole('alert')).toContainText('Keine Verbindung. Deine Reisen lassen sich gerade nicht laden.');
  await expect(page.getByText('Reisen, Dokumente und Bordkarten, die du offline genommen hast')).toBeVisible();
  const link = page.getByRole('link', { name: 'Offline-Kopien öffnen' });
  await expect(link).toHaveAttribute('href', '/offline');
  expect(Math.round((await link.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await noViolations(page);
});
