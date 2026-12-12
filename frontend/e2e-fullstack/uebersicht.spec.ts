import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Planner Phase 04 gegen das echte Backend: Übersicht – Aufgabe schnell anlegen, in den Tagesfokus nehmen, abhaken,
 * nach dem Neuladen noch da; eine zweite Person sieht weder Fokus noch Aufgabe und kann sie nicht wählen.
 * Testkonten nur in der frischen Testdatenbank; das Passwort ist ein reiner Testwert.
 */
const PASSWORT = 'Testlauf-2026!';
const run = Date.now().toString(36);

async function registrieren(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/registrieren');
  await page.getByLabel('Vorname').fill(name);
  await page.getByLabel('E-Mail-Adresse').fill(`${name.toLowerCase()}-uebersicht-${run}@example.test`);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
  await page.getByLabel('Passwort wiederholen').fill(PASSWORT);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page).not.toHaveURL(/registrieren/, { timeout: 15_000 });
  await page.goto('/organisation');
  if (/onboarding/.test(page.url())) await page.goto('/organisation');
  return page;
}

test('Übersicht: schnell anlegen, Tagesfokus, abhaken, neu laden, fremd unsichtbar – alles echt', async ({ browser }) => {
  const sophie = await registrieren(browser, 'Sophie');
  const titel = `Rechnung zahlen ${run}`;
  const focus = sophie.locator('section[aria-labelledby="focus-h"]');
  await expect(focus).toContainText('Wähle bis zu drei Aufgaben');

  // Schnell anlegen: Aufgabe ist heute fällig
  const field = sophie.locator('app-planner-quick-create').getByRole('textbox');
  const angelegt = sophie.waitForResponse((r) => r.url().includes('/api/v1/organisation/tasks/') && r.request().method() === 'POST');
  await field.fill(titel);
  await field.press('Enter');
  expect((await angelegt).status()).toBe(201);
  await expect(sophie.locator('section[aria-labelledby="day-tasks-h"]')).toContainText(titel);

  // In den Tagesfokus
  await focus.getByRole('button', { name: /Aufgabe wählen/ }).click();
  const gewaehlt = sophie.waitForResponse((r) => r.url().includes('/api/v1/organisation/focus/') && r.request().method() === 'POST');
  await focus.locator('.focus-pick__option', { hasText: titel }).click();
  const eintrag = await gewaehlt;
  expect(eintrag.status()).toBe(201);
  const { task } = (await eintrag.json()) as { task: { id: number } };
  await expect(focus).toContainText('0 von 1 erledigt');

  // Abhaken im Fokus speichert die Aufgabe selbst
  const gespeichert = sophie.waitForResponse((r) => r.url().includes(`/api/v1/organisation/tasks/${task.id}/`) && r.request().method() === 'PATCH');
  await focus.getByRole('button', { name: `${titel} erledigen` }).click();
  expect((await gespeichert).status()).toBe(200);
  await expect(focus).toContainText('1 von 1 erledigt');

  // Neu laden: Fokus und Status kommen aus der Datenbank
  await sophie.reload();
  await expect(sophie.locator('section[aria-labelledby="focus-h"]')).toContainText('1 von 1 erledigt');

  // Zweite Person: leerer Fokus, fremde Aufgabe nicht wählbar (auch nicht direkt über die API)
  const max = await registrieren(browser, 'Max');
  await expect(max.locator('section[aria-labelledby="focus-h"]')).toContainText('Wähle bis zu drei Aufgaben');
  await expect(max.getByText(titel)).toHaveCount(0);
  const result = await max.evaluate(async (taskId) => {
    const csrf = await fetch('http://localhost:8010/api/v1/auth/csrf/', { credentials: 'include' });
    const { csrfToken } = (await csrf.json()) as { csrfToken: string };
    const tokenRes = await fetch('http://localhost:8010/api/v1/auth/refresh/', {
      method: 'POST', credentials: 'include', headers: { 'X-CSRFToken': csrfToken, 'Content-Type': 'application/json' }, body: '{}',
    });
    const { access } = (await tokenRes.json()) as { access: string };
    const headers = { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' };
    const list = await fetch('http://localhost:8010/api/v1/organisation/focus/', { headers });
    const post = await fetch('http://localhost:8010/api/v1/organisation/focus/', {
      method: 'POST', headers, body: JSON.stringify({ day: new Date().toISOString().slice(0, 10), task_id: taskId }),
    });
    return { list: await list.json(), post: post.status, body: await post.json() };
  }, task.id);
  expect(result.list).toEqual([]);
  expect(result.post).toBe(400);
  expect(result.body).toEqual({ task_id: ['Nicht gefunden.'] });
});
