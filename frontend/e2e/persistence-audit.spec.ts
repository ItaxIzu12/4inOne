import { test, expect, Page } from '@playwright/test';

// Persistence-Audit (Beta) im Browser: Das Backend ist die einzige Quelle der Wahrheit. Ein fehlgeschlagenes
// Speichern darf nie wie gespeichert aussehen, ein Doppelklick erzeugt nur eine Anfrage, und nach dem Neuladen
// zeigt die Seite genau den Stand des Servers. Backend-Seite: backend/core/test_persistence_audit.py.

async function mockOrganisation(page: Page, opts: { failPost?: boolean; slowPost?: boolean } = {}) {
  await page.route('**/api/v1/**', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/auth/csrf/', (r) => r.fulfill({ json: { csrfToken: 'test' } }));
  await page.route('**/api/v1/auth/refresh/', (r) => r.fulfill({ json: { access: 'test', user: { name: 'Mira', email: 'mira@example.com', email_verified: true } } }));
  await page.route('**/api/v1/onboarding/profile/', (r) => r.fulfill({ json: { needs_onboarding: false, completed: true } }));
  await page.route('**/api/v1/notifications/**', (r) => r.fulfill({ json: { unread: 0, items: [] } }));
  await page.route('**/api/v1/invitations/**', (r) => r.fulfill({ json: { received: [], sent: [], declined: [] } }));
  const server = { notes: [] as Record<string, unknown>[], posts: 0 };
  await page.route('**/api/v1/organisation/notes/**', async (r) => {
    const method = r.request().method();
    if (method === 'POST') {
      server.posts++;
      if (opts.slowPost) await new Promise((resolve) => setTimeout(resolve, 600));
      if (opts.failPost) return r.fulfill({ status: 500, json: { detail: 'Ein interner Fehler ist aufgetreten.' } });
      const note = { id: server.notes.length + 1, title: '', pinned: false, version: 1, ...r.request().postDataJSON(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      server.notes.push(note);
      return r.fulfill({ status: 201, json: note });
    }
    if (method === 'PATCH') {
      const note = server.notes.find((n) => r.request().url().includes(`/notes/${n['id']}/`))!;
      const { version: _v, ...changes } = r.request().postDataJSON();
      Object.assign(note, changes, { version: (note['version'] as number) + 1 });
      return r.fulfill({ json: note });
    }
    return r.fulfill({ json: server.notes });
  });
  return server;
}

/** Planner Phase 07: Notizen speichern automatisch (docs/planner/07-notes.md § 4) – kein Dialog, kein Speichern-Knopf. */
async function writeNewNote(page: Page) {
  await page.goto('/organisation');
  await page.getByRole('tab', { name: 'Notizen', exact: true }).click();
  await page.getByRole('button', { name: 'Notiz erstellen', exact: true }).first().click();
  await page.getByRole('textbox', { name: 'Notizinhalt' }).click();
  await page.keyboard.type('Arztfragen');
}
const status = (page: Page) => page.locator('.npane__state');

test('fehlgeschlagenes Speichern: Text bleibt im Editor, nichts erscheint als gespeichert', async ({ page }) => {
  const server = await mockOrganisation(page, { failPost: true });
  await writeNewNote(page);
  await expect(status(page)).toHaveText(/Speichern fehlgeschlagen/);
  await expect(page.getByText('Dein Text bleibt hier, bis er gespeichert ist.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Notizinhalt' })).toHaveText('Arztfragen');
  await expect(status(page)).not.toHaveText(/Gespeichert/);
  await expect(page.locator('.nrow .note__title')).toHaveCount(0);
  expect(server.posts).toBeGreaterThanOrEqual(1);
});

test('Weiterschreiben während der ersten Speicherung erzeugt genau eine Notiz', async ({ page }) => {
  const server = await mockOrganisation(page, { slowPost: true });
  await writeNewNote(page);
  await page.waitForTimeout(1200); // erste Anfrage läuft (600 ms Antwortzeit)
  await page.keyboard.type(' und Blutwerte');
  await expect(status(page)).toHaveText(/Gespeichert \d/, { timeout: 8000 });
  await expect(page.locator('.nrow .note__title')).toHaveText(['Arztfragen und Blutwerte']);
  expect(server.posts).toBe(1);
  expect(server.notes[0]['body']).toBe('Arztfragen und Blutwerte');
});

test('nach dem Neuladen zeigt die Seite genau den Stand des Servers', async ({ page }) => {
  const server = await mockOrganisation(page);
  await writeNewNote(page);
  await expect(page.locator('.nrow .note__title')).toHaveText(['Arztfragen']);
  server.notes.length = 0; // auf dem Server inzwischen gelöscht (z. B. auf einem anderen Gerät)
  await page.reload();
  await page.getByRole('tab', { name: 'Notizen', exact: true }).click();
  await expect(page.getByText('Noch keine Notizen.')).toBeVisible();
});
