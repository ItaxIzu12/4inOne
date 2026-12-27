import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * Reisen bei Fehlern (27.12.2026, docs/travel/TRAVEL_TEST_STRATEGY.md): Laden, Leerzustand, API-Fehler mit „Erneut
 * versuchen“, fehlende Rechte beim Speichern und mobile Navigation. Angemeldete Person mit nachgestelltem Backend; alle
 * Daten sind erfunden. Regel: Ein Ladefehler sieht nie aus wie „nichts vorhanden“, ein gescheiterter Klick nie wie Erfolg.
 */
const iso = (offset: number) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const trip = {
  id: 7, title: 'Lissabon', destination: 'Lissabon', departure: '', start_date: iso(10), end_date: iso(14), notes: '', status: 'PLANNED',
  travel_type: '', transport_type: 'FLIGHT', baggage: [], climate: '', budget_amount: null, currency: 'EUR', accommodation: '',
  accommodation_area: '', transport_note: '', created_at: '', updated_at: '', packing_total: 0, packing_packed: 0, tasks_open: 0,
  tasks_total: 0, events_count: 0, budget_spent: '0.00', participants: [], my_role: 'OWNER', timezone: '', places: [],
};
const pass = {
  id: 3, trip: 7, format: 'QR', message: 'M1MUSTER/SOPHIE', from_code: 'DUS', to_code: 'LIS', from_name: 'Düsseldorf', to_name: 'Lissabon',
  flight_number: 'XY 1', flight_date: iso(10), seat: '14C', passenger_name: 'MUSTER/SOPHIE', booking: null, original: null,
};

type Reply = { status?: number; json?: unknown };
/** Angemeldet als Sophie; `api` beantwortet Reisen-Adressen (Muster → Antwort), der Rest ist leer. */
async function signedIn(page: Page, api: Record<string, (r: Route) => Reply>) {
  await page.route('**/api/v1/**', (r) => {
    const url = new URL(r.request().url());
    const key = Object.keys(api).find((k) => url.pathname.endsWith(k));
    return r.fulfill({ json: [], ...(key ? api[key](r) : {}) });
  });
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 't' } }));
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 't', user: { name: 'Sophie', email: 'sophie@example.com', email_verified: true } } }));
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true } }));
  await page.route('**/api/v1/notifications/**', (r) => r.fulfill({ json: { unread: 0, items: [] } }));
  await page.route('**/api/v1/invitations/**', (r) => r.fulfill({ json: { received: [], sent: [], declined: [] } }));
}

for (const [name, path, endpoint, message] of [
  ['Meine Reisen', '/reisen/meine-reisen', '/reisen/trips/', 'Deine Reisen konnten nicht geladen werden.'],
  ['Flüge', '/reisen/fluege', '/reisen/flights/', 'Deine Flüge konnten nicht geladen werden.'],
  ['Dokumente', '/reisen/dokumente', '/reisen/documents/', 'Deine Dokumente konnten nicht geladen werden.'],
  ['Entdecken', '/reisen/entdecken', '/reisen/ideas/', 'Deine Ideen konnten nicht geladen werden.'],
  ['Entwürfe', '/reisen/meine-reisen', '/reisen/drafts/', 'Deine Entwürfe konnten nicht geladen werden.'],
]) {
  test(`${name}: Serverfehler sagt, was fehlt; „Erneut versuchen“ lädt neu`, async ({ page }) => {
    let broken = true;
    await signedIn(page, { [endpoint]: () => (broken ? { status: 500, json: { detail: 'x' } } : {}) });
    await page.goto(path);
    await expect(page.locator('main')).toContainText(message);
    expect((await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
    broken = false;
    await page.getByRole('button', { name: 'Erneut versuchen' }).click();
    await expect(page.locator('main')).not.toContainText(message);
  });
}

test('Entwürfe: ein Ladefehler sieht nicht aus wie „keine Entwürfe“', async ({ page }) => {
  await signedIn(page, { '/reisen/trips/': () => ({ json: [trip] }), '/reisen/drafts/': () => ({ status: 500, json: {} }) });
  await page.goto('/reisen/meine-reisen');
  const card = page.locator('app-trip-drafts');
  await expect(card.getByRole('alert')).toContainText('Deine Entwürfe konnten nicht geladen werden.');
  await expect(card).not.toContainText('Noch kein Termin, aber schon eine Idee?');
});

test('Bordkarten: ein Ladefehler sieht nicht aus wie „keine Bordkarte“', async ({ page }) => {
  let broken = true;
  await signedIn(page, {
    '/reisen/trips/': () => ({ json: [trip] }), '/reisen/trips/7/': () => ({ json: trip }),
    '/reisen/boarding-passes/': () => (broken ? { status: 500, json: {} } : { json: [pass] }),
  });
  await page.goto('/reisen?trip=7');
  const card = page.getByRole('region', { name: 'Bordkarten' });
  await expect(card.getByRole('alert')).toContainText('Deine Bordkarten konnten nicht geladen werden.');
  await expect(card).not.toContainText('Nach dem Online-Check-in');
  broken = false;
  await card.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(card).toContainText('DUS → LIS');
  await expect(card.getByRole('alert')).toHaveCount(0);
});

for (const [name, path, theme] of [['Reise', '/reisen?trip=7', 'dark'], ['Flüge', '/reisen/fluege', 'light']]) {
  test(`Bordkarte löschen scheitert (${name}, ${theme}): die Vollbild-Ansicht sagt es und bleibt offen`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((t) => localStorage.setItem('4io-darstellung', t), theme);
    const flight = {
      id: 5, trip: 7, trip_title: 'Lissabon', kind: 'FLIGHT', title: '', status: 'CONFIRMED', from_place: 'DUS', to_place: 'LIS', start_date: iso(10),
      start_time: '10:00', start_tz: 'Europe/Berlin', starts_at: `${iso(10)}T09:00:00Z`, end_date: iso(10), end_time: '12:00', end_tz: 'Europe/Lisbon',
      ends_at: `${iso(10)}T12:00:00Z`, duration_minutes: 180, airline: 'Beispiel-Airline', flight_number: 'XY 1', visibility: 'PRIVATE', mine: true,
      boarding_passes: [3], provider: '', address: '', note: '', baggage: '', flight_leg: '', checkin_source: '', cost_currency: '', stay_type: '',
      contact_phone: '', contact_email: '', reference_hint: '', has_reference: false,
    };
    await signedIn(page, {
      '/reisen/trips/': () => ({ json: [trip] }), '/reisen/trips/7/': () => ({ json: trip }), '/reisen/flights/': () => ({ json: [flight] }),
      '/reisen/boarding-passes/': () => ({ json: [pass] }),
      '/reisen/boarding-passes/3/': () => ({ status: 500, json: {} }),
    });
    await page.goto(path);
    if (name === 'Reise') await page.getByRole('region', { name: 'Bordkarten' }).getByRole('button', { name: /DUS → LIS/ }).click();
    else await page.locator('app-flight-card').getByRole('button', { name: /Bordkarte/ }).first().click();
    const view = page.getByRole('dialog', { name: /Bordkarte/ });
    await view.getByRole('button', { name: 'Löschen' }).click();
    await view.getByRole('button', { name: 'Löschen' }).click();
    await expect(view.getByRole('alert')).toHaveText('Die Bordkarte ließ sich nicht löschen.');
    expect((await new AxeBuilder({ page }).include('app-boarding-pass-view').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
    await view.getByRole('button', { name: 'Zurück' }).click();
    await expect(view).toHaveCount(0);
  });
}

test('Laden: solange die Antwort aussteht, steht ein Ladehinweis da – kein leerer Zustand', async ({ page }) => {
  let release = () => {};
  const waiting = new Promise<void>((resolve) => (release = resolve));
  await signedIn(page, {});
  await page.route('**/api/v1/reisen/flights/**', async (r) => (await waiting, r.fulfill({ json: [] })));
  await page.goto('/reisen/fluege');
  await expect(page.getByRole('status').filter({ hasText: 'Flüge werden geladen' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Noch keine Flüge.');
  release();
  await expect(page.locator('main')).toContainText('Noch keine Flüge.');
});

test('Rechte entzogen: Speichern mit 403 behält Dialog und Eingabe und meldet den Fehler', async ({ page }) => {
  await signedIn(page, {
    '/reisen/trips/': () => ({ json: [trip] }), '/reisen/trips/7/': () => ({ json: trip }),
    '/reisen/trip-reminders/': (r) => (r.request().method() === 'POST' ? { status: 403, json: { detail: 'Du darfst diese Reise nur ansehen.' } } : {}),
  });
  await page.goto('/reisen?trip=7&tab=planung');
  await page.getByRole('button', { name: 'Erinnerung hinzufügen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Erinnerung hinzufügen' });
  await dialog.getByLabel('Woran?').fill('Tickets laden');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('alert')).toHaveText('Du darfst diese Reise nur ansehen.');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Woran?')).toHaveValue('Tickets laden');
});

test('Nur Lesen: Betrachter:in sieht die Reise ohne Knöpfe zum Bearbeiten', async ({ page }) => {
  const shared = { ...trip, my_role: 'VIEWER' };
  await signedIn(page, { '/reisen/trips/': () => ({ json: [shared] }), '/reisen/trips/7/': () => ({ json: shared }) });
  await page.goto('/reisen?trip=7&tab=buchungen');
  await expect(page.locator('main h1')).toHaveText('Lissabon');
  await expect(page.locator('app-trip-bookings').getByRole('button', { name: 'Buchung', exact: true })).toHaveCount(0);
});

test('Datumsgrenze: Flug Tokio → Los Angeles mit Ankunft am Vortag wird gespeichert', async ({ page }) => {
  await page.route('http://localhost:8000/api/**', (r) => r.abort());
  await page.goto('/demo/reisen?trip=1&tab=buchungen');
  await page.locator('app-trip-bookings').getByRole('button', { name: 'Buchung', exact: true }).click();
  const saved = await page.evaluate(() => {
    // Formular direkt füllen: Kalender und Uhrzeitfeld haben eigene Tests, hier zählt die Prüfung der Zeiten
    const editor = (window as unknown as { ng: { getComponent(e: Element): { setKind(k: string): void; form: { patchValue(v: object): void }; save(): void; submitted(): boolean; fieldError(n: string): string } } }).ng
      .getComponent(document.querySelector('app-booking-editor')!);
    editor.setKind('FLIGHT');
    editor.form.patchValue({ from_place: 'HND', to_place: 'LAX', start_date: '2027-07-10', start_time: '', start_tz: 'Asia/Tokyo', end_date: '2027-07-09', end_time: '18:00', end_tz: 'America/Los_Angeles', flight_number: 'XY 7' });
    editor.save();
    const withoutTime = editor.fieldError('end_date');
    editor.form.patchValue({ start_time: '00:05' });
    editor.save();
    return { withoutTime, date: editor.fieldError('end_date'), time: editor.fieldError('end_time') };
  });
  expect(saved).toEqual({ withoutTime: 'Ankunft vor dem Abflugtag geht nur über die Datumsgrenze – bitte beide Uhrzeiten angeben.', date: '', time: '' });
  await expect(page.locator('app-trip-bookings')).toContainText('HND → LAX');
});
