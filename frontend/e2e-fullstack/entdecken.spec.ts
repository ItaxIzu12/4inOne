import { expect, test } from '@playwright/test';

/**
 * Entdecken gegen das echte Backend (docs/travel/TRAVEL_DISCOVERY_SYSTEM.md): Idee mit Tags und Favorit, unsicherer Link
 * abgelehnt, Suche und Filter, Übernahme in eine Reise mit Herkunft, Dublette erst nach „Trotzdem übernehmen“, Entwurf
 * nur einmal – und alles nach dem Neuladen wieder da.
 */
const PASSWORT = 'Testlauf-2026!';
const run = Date.now().toString(36);
const API = 'http://localhost:8010/api/v1';
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test('Ideen sammeln, finden und kontrolliert in eine Reise übernehmen', async ({ page }) => {
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill('Lena');
  await page.getByLabel('E-Mail-Adresse').fill(`lena-entdecken-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  const registered = page.waitForResponse((r) => r.url().endsWith('/auth/register/') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  const { access } = await (await registered).json();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  const auth = { Authorization: `Bearer ${access}` };
  const post = async (path: string, data: object, status = 201) => {
    const res = await page.request.post(`${API}/reisen/${path}`, { headers: auth, data });
    expect(res.status(), await res.text()).toBe(status);
    return res.json();
  };

  const trip = await post('trips/', { title: 'Lissabon im Frühling', destination: 'Lissabon', start_date: day(40), end_date: day(44), timezone: 'Europe/Lisbon' });
  await post('ideas/', { kind: 'SIGHT', title: 'Pastéis de Belém', place: 'Lissabon', category: 'FOOD', tags: ['Süßes', '#süßes'], favorite: true,
    url: 'https://example.org/belem' });
  await post('ideas/', { kind: 'DESTINATION', title: 'Madeira', country: 'Portugal', category: 'NATURE', tags: ['Wandern'] });
  // Link als nicht vertrauenswürdige Eingabe
  await post('ideas/', { title: 'Böser Link', url: 'javascript:alert(1)' }, 400);
  await post('ideas/', { title: 'Mit Zugangsdaten', url: 'https://nutzer:pw@example.org/' }, 400);

  await page.goto('/reisen/entdecken');
  if (/onboarding/.test(page.url())) await page.goto('/reisen/entdecken');
  await expect(page.getByRole('heading', { name: 'Favoriten' })).toBeVisible();
  const belem = page.locator('.dc-card', { has: page.locator('.dc-card__title', { hasText: 'Pastéis de Belém' }) });
  await expect(belem.locator('.dc-card__tags li')).toHaveText(['#Süßes']);
  await page.getByRole('searchbox', { name: 'Ideen durchsuchen' }).fill('wandern');
  await expect(page.locator('.dc-card__title')).toHaveText(['Madeira']);
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await page.getByRole('group', { name: 'Kategorie' }).getByRole('button', { name: 'Kulinarik' }).click();
  await expect(page.locator('.dc-card__title')).toHaveText(['Pastéis de Belém']);
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();

  // Übernahme ohne Uhrzeit → Programmpunkt mit Herkunft
  await belem.getByRole('button', { name: 'In Reise übernehmen' }).click();
  const adopt = page.getByRole('dialog', { name: 'In Reise übernehmen' });
  const adopted = page.waitForResponse((r) => r.url().includes('/adopt/') && r.request().method() === 'POST');
  await adopt.getByRole('button', { name: 'Übernehmen' }).click();
  expect((await adopted).status()).toBe(201);
  await expect(belem.getByRole('link', { name: 'Im Ablauf von „Lissabon im Frühling“' })).toBeVisible();

  // Zweites Mal → 409 und Rückfrage; erst „Trotzdem übernehmen“ legt an
  await belem.getByRole('button', { name: 'In Reise übernehmen' }).click();
  const conflict = page.waitForResponse((r) => r.url().includes('/adopt/'));
  await adopt.getByRole('button', { name: 'Übernehmen' }).click();
  expect((await conflict).status()).toBe(409);
  await expect(adopt.locator('.dc-conflict')).toContainText('steht schon im Ablauf von „Lissabon im Frühling“');
  await page.keyboard.press('Escape');
  const events = await (await page.request.get(`${API}/reisen/events/?trip=${trip.id}`, { headers: auth })).json();
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ title: 'Pastéis de Belém', kind: 'FOOD', untimed: true, from_idea: true });
  expect(events[0].note).toContain('https://example.org/belem');

  // Reiseziel als Entwurf – nur einmal
  const madeira = page.locator('.dc-card', { has: page.locator('.dc-card__title', { hasText: 'Madeira' }) });
  await madeira.getByRole('button', { name: 'Als Entwurf merken' }).click();
  await expect(madeira.getByRole('link', { name: 'Im Entwurf „Madeira“' })).toBeVisible();
  const ideas = await (await page.request.get(`${API}/reisen/ideas/?search=madeira`, { headers: auth })).json();
  await post(`ideas/${ideas[0].id}/adopt/`, { target: 'draft' }, 409);

  // Nach dem Neuladen: Favorit, Herkunft und Entwurf sind gespeichert
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Favoriten' })).toBeVisible();
  await expect(page.locator('.dc-card', { has: page.locator('.dc-card__title', { hasText: 'Pastéis de Belém' }) })
    .getByRole('link', { name: 'Im Ablauf von „Lissabon im Frühling“' })).toBeVisible();
  await page.goto(`/reisen?trip=${trip.id}&tab=ablauf`);
  await expect(page.locator('app-trip-itinerary .event', { hasText: 'Pastéis de Belém' })).toContainText('aus Entdecken');
});
