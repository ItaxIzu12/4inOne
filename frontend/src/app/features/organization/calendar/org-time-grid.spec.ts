import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PersonalEvent } from '../data/organization-api.service';
import { defaultDraft } from '../shared/calendar-logic';
import { OrgRecurrenceEditor } from './org-recurrence-editor';
import { OrgReminderPicker } from './org-reminder-picker';
import { EventMove, OrgTimeGrid } from './org-time-grid';

function event(id: number, start: string, end: string | null, over: Partial<PersonalEvent> = {}): PersonalEvent {
  return { id, title: `Termin ${id}`, starts_at: new Date(start).toISOString(), ends_at: end ? new Date(end).toISOString() : null, all_day: false, recurrence: '', location: '', description: '', category: 'sonstiges', ...over };
}

describe('Zeitraster (Planner Phase 05)', () => {
  function render(events: PersonalEvent[], days = ['2026-12-09']) {
    const fixture = TestBed.createComponent(OrgTimeGrid);
    fixture.componentRef.setInput('days', days);
    fixture.componentRef.setInput('events', events);
    fixture.componentRef.setInput('now', new Date('2026-12-09T10:30'));
    fixture.detectChanges();
    return fixture;
  }

  it('places events on the time axis, overlapping ones side by side, all-day ones in the top row', () => {
    const fixture = render([
      event(1, '2026-12-09T09:00', '2026-12-09T10:00'),
      event(2, '2026-12-09T09:30', '2026-12-09T10:30'),
      event(3, '2026-12-09T00:00', null, { all_day: true, title: 'Feiertag' }),
    ]);
    const el: HTMLElement = fixture.nativeElement;
    const blocks = [...el.querySelectorAll<HTMLElement>('.tg__ev')];
    expect(blocks).toHaveLength(2);
    expect(blocks[0].style.top).toBe('432px'); // 9 Std. × 48 px
    expect(blocks[0].style.width).toContain('50%');
    expect(blocks[1].textContent).toContain('überschneidet sich');
    expect(el.querySelector('.tg__chip')?.textContent).toContain('Feiertag');
    expect(el.querySelector<HTMLElement>('.tg__now')?.style.top).toBe('504px');
  });

  it('opens an event with the keyboard and marks only own single events as draggable', () => {
    const fixture = render([event(1, '2026-12-09T09:00', '2026-12-09T10:00'), event(2, '2026-12-09T12:00', null, { recurrence: 'weekly' })]);
    const opened: PersonalEvent[] = [];
    fixture.componentInstance.openEvent.subscribe((e) => opened.push(e));
    const [single, series] = [...fixture.nativeElement.querySelectorAll('.tg__ev')] as HTMLElement[];
    single.dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true }));
    expect(opened.map((e) => e.id)).toEqual([1]);
    expect(single.classList).toContain('is-draggable');
    expect(series.classList).not.toContain('is-draggable');
  });

  it('dragging a block moves it by quarter hours and reports the new times', () => {
    const fixture = render([event(1, '2026-12-09T09:00', '2026-12-09T10:00')]);
    const moves: EventMove[] = [];
    fixture.componentInstance.move.subscribe((m) => moves.push(m));
    const block: HTMLElement = fixture.nativeElement.querySelector('.tg__ev');
    const pointer = (type: string, y: number) => {
      const e = new MouseEvent(type, { clientX: 100, clientY: y, bubbles: true, button: 0 }) as PointerEvent;
      Object.defineProperty(e, 'pointerId', { value: 1 });
      block.dispatchEvent(e);
    };
    pointer('pointerdown', 100);
    pointer('pointermove', 172); // 72 px = 1,5 Std.
    pointer('pointerup', 172);
    expect(moves).toHaveLength(1);
    expect(new Date(moves[0].starts_at).getHours()).toBe(10);
    expect(new Date(moves[0].starts_at).getMinutes()).toBe(30);
    expect(new Date(moves[0].ends_at!).getHours()).toBe(11);
  });

  it('a click into a free slot asks for a new event at that quarter hour', () => {
    const fixture = render([]);
    const slots: { day: string; time: string }[] = [];
    fixture.componentInstance.add.subscribe((s) => slots.push(s));
    const area: HTMLElement = fixture.nativeElement.querySelector('.tg__slots');
    const top = area.getBoundingClientRect().top;
    area.dispatchEvent(new MouseEvent('click', { clientY: top + 14.5 * 48, bubbles: true }));
    expect(slots).toEqual([{ day: '2026-12-09', time: '14:30' }]);
  });
});

describe('Eigene Wiederholung und Erinnerungen (Planner Phase 05)', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  it('the recurrence editor toggles weekdays, explains the rule and reports problems', () => {
    const fixture = TestBed.createComponent(OrgRecurrenceEditor);
    fixture.componentRef.setInput('draft', defaultDraft('2026-12-09'));
    fixture.componentRef.setInput('startDay', '2026-12-09');
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.rec__summary')?.textContent).toContain('wöchentlich am Mi');
    const monday = [...el.querySelectorAll<HTMLButtonElement>('.rec__day')].find((b) => b.textContent?.trim() === 'Mo')!;
    monday.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.draft().days).toEqual(['WE', 'MO']);
    expect(el.querySelector('.rec__summary')?.textContent).toContain('am Mo, Mi');
    [...el.querySelectorAll<HTMLButtonElement>('.rec__day')].filter((b) => b.getAttribute('aria-pressed') === 'true').forEach((b) => b.click());
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('mindestens einen Wochentag');
  });

  it('the reminder picker toggles lead times and explains the channel', () => {
    const fixture = TestBed.createComponent(OrgReminderPicker);
    fixture.componentRef.setInput('channel', 'off');
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const chips = [...el.querySelectorAll<HTMLButtonElement>('.rem__chip')];
    chips[3].click();
    chips[1].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.selected()).toEqual([10, 60]);
    expect(el.querySelector('.rem__hint')?.textContent).toContain('Push-Mitteilung');
    fixture.componentRef.setInput('channel', 'on');
    fixture.componentRef.setInput('allDay', true);
    fixture.detectChanges();
    expect(chips[0].textContent?.trim()).toBe('Am Tag, 9 Uhr');
    expect(el.querySelector('.rem__hint')?.textContent).toContain('9 Uhr');
  });
});
