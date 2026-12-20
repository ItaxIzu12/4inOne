import { firstValueFrom } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { localDay } from '../shared/organization-logic';
import { addDays } from '../shared/org-overview-logic';
import { DemoOrganisationApi } from './demo-organization-api';

/** Planner Phase 09: Fristen in der Demo wie services.project_deadlines im Server. */
describe('DemoOrganisationApi.deadlines', () => {
  function api(): DemoOrganisationApi {
    TestBed.configureTestingModule({ providers: [DemoOrganisationApi] });
    return TestBed.inject(DemoOrganisationApi);
  }

  it('lists target dates of running projects and their open milestones in range, by date', async () => {
    const today = localDay(new Date());
    const rows = await firstValueFrom(api().deadlines({ start: addDays(today, 1), end: addDays(today, 30) }));
    expect(rows.map((r) => [r.key, r.date])).toEqual([
      ['m3', addDays(today, 5)],
      ['p1', addDays(today, 20)],
      ['m4', addDays(today, 24)],
      ['m5', addDays(today, 30)],
    ]);
    expect(rows[1]).toMatchObject({ kind: 'PROJECT_TARGET', project_title: 'Umzug vorbereiten', project_kind: 'PROJECT', milestone_id: null });
    expect(rows[0]).toMatchObject({ kind: 'MILESTONE', title: 'Umzugsfirma gebucht', milestone_id: 3, project_id: 1 });
  });

  it('brings nothing from paused, archived or finished projects and nothing for done milestones', async () => {
    const demo = api();
    const today = localDay(new Date());
    const range = { start: addDays(today, -400), end: today };
    const rows = await firstValueFrom(demo.deadlines(range));
    expect(rows.map((r) => r.key)).toEqual(['p3']); // Steuererklärung (überfällig, läuft noch); erledigte Meilensteine fehlen
    await firstValueFrom(demo.updateProject(3, { status: 'COMPLETED', version: 1 }));
    expect(await firstValueFrom(demo.deadlines(range))).toEqual([]);
  });
});
