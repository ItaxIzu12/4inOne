import { TestBed } from '@angular/core/testing';
import { PersonalEvent } from '../data/organization-api.service';
import { OrgSourceSheet } from './org-source-sheet';

function linked(overrides: Partial<PersonalEvent> = {}, derived: Partial<NonNullable<PersonalEvent['derived']>> = {}): PersonalEvent {
  return {
    id: -1, title: 'Flug HND → FRA', starts_at: '2026-12-20T15:30:00Z', ends_at: null, all_day: false, recurrence: '',
    location: 'HND', description: '', category: 'sonstiges', calendar: null, calendar_name: 'Reise „Japan“ · Ablauf',
    calendar_color: 'slate', created_by: '', can_edit: false,
    derived: { kind: 'TRIP_ITINERARY', source_type: 'TRIP', source_id: 3, domain: 'reisen', key: 'booking:9', date: '2026-12-21', timezone: 'Asia/Tokyo', context: 'Japan', ...derived },
    ...overrides,
  } as PersonalEvent;
}

describe('OrgSourceSheet (Planner Phase 09)', () => {
  async function render(event: PersonalEvent | null) {
    await TestBed.configureTestingModule({ imports: [OrgSourceSheet] }).compileComponents();
    const fixture = TestBed.createComponent(OrgSourceSheet);
    fixture.componentRef.setInput('event', event);
    fixture.detectChanges();
    return fixture;
  }

  it('shows origin, area, local time and both actions – the source is opened, not changed', async () => {
    const fixture = await render(linked());
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="dialog"]')?.getAttribute('aria-labelledby')).toBe('source-sheet-h');
    expect(el.querySelector('h2')?.textContent).toContain('Flug HND → FRA');
    expect(el.textContent).toContain('Reise „Japan“ · Ablauf');
    expect(el.textContent).toContain('Reisen · Japan');
    expect(el.textContent).toContain('Ortszeit (Asia/Tokyo)');
    expect(el.textContent).toContain('in Reisen bleibt alles, wie es ist');
    const opened: PersonalEvent[] = [];
    const hidden: PersonalEvent[] = [];
    fixture.componentInstance.openSource.subscribe((e) => opened.push(e));
    fixture.componentInstance.hide.subscribe((e) => hidden.push(e));
    const buttons = [...el.querySelectorAll<HTMLButtonElement>('.ss__actions button')];
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['In Reisen öffnen', 'Im Kalender ausblenden']);
    buttons[0].click();
    buttons[1].click();
    expect(opened.length).toBe(1);
    expect(hidden[0].derived?.key).toBe('booking:9');
  });

  it('uses the area icon with text (never colour alone) and offers no hiding without a key', async () => {
    const fixture = await render(linked({ all_day: true, title: 'Verlängert sich: Internet', calendar_name: 'Aus Haushalt › Vertrag' },
      { kind: 'CONTRACT_REMINDER', source_type: 'CONTRACT', domain: 'haushalt', key: undefined, date: '2026-12-21', timezone: '' }));
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.ss__icon.is-area-haushalt')).toBeTruthy();
    expect(el.textContent).toContain('ganztägig');
    expect(el.textContent).not.toContain('Ortszeit');
    expect([...el.querySelectorAll('.ss__actions button')].map((b) => b.textContent?.trim())).toEqual(['In Haushalt öffnen']);
  });

  it('renders nothing when closed', async () => {
    const fixture = await render(null);
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="dialog"]')).toBeNull();
  });
});
