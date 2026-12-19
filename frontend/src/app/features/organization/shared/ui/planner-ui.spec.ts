import { Component, Type, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ConnectedObject } from '../../../../shared/features/connections/connections-api.service';
import { PlannerAgendaItem } from './planner-agenda-item';
import { PlannerDateSelector, mondayOf } from './planner-date-selector';
import { PlannerEvent } from './planner-event';
import { PlannerFilterBar } from './planner-filter-bar';
import { PlannerNoteCard, notePreview } from './planner-note-card';
import { PlannerPriority } from './planner-priority';
import { PlannerProgress, plannerPercent } from './planner-progress';
import { PlannerProjectCard } from './planner-project-card';
import { PlannerQuickCreate, QuickCreateSubmit } from './planner-quick-create';
import { PlannerTaskRow } from './planner-task-row';

function render<T>(type: Type<T>) {
  const fixture = TestBed.createComponent(type);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, host: fixture.componentInstance };
}

const TRIP: ConnectedObject = { type: 'TRIP', id: 1, title: 'Berlin Wochenende', subtitle: '', domain: 'reisen' };
const BUDGET: ConnectedObject = { type: 'BUDGET', id: 2, title: 'Umzugsbudget', subtitle: '', domain: 'finanzen' };

describe('Planner helpers', () => {
  it('plannerPercent rounds down and caps at 0–100', () => {
    expect(plannerPercent(2, 3)).toBe(66);
    expect(plannerPercent(5, 5)).toBe(100);
    expect(plannerPercent(7, 5)).toBe(100);
    expect(plannerPercent(1, 0)).toBe(0);
  });
  it('notePreview strips markdown marks and shortens', () => {
    expect(notePreview('# Titel\n* eins\n* zwei')).toBe('Titel eins zwei');
    expect(notePreview('a'.repeat(300), 10)).toBe('aaaaaaaaa…');
  });
  it('mondayOf finds the Monday of the week, across month borders', () => {
    expect(mondayOf('2026-12-09')).toBe('2026-12-07');
    expect(mondayOf('2026-12-07')).toBe('2026-12-07');
    expect(mondayOf('2027-01-03')).toBe('2026-12-28');
  });
});

@Component({
  standalone: true,
  imports: [PlannerTaskRow],
  template: `<app-planner-task-row title="Steuer abgeben" [done]="done()" [late]="true" due="Sa., 6. Dez." priority="HIGH" project="Finanzen"
    [subtasks]="{ total: 3, done: 1 }" [links]="links" (toggle)="toggled = toggled + 1" (open)="opened = opened + 1" />`,
})
class TaskRowHost {
  readonly done = signal(false);
  readonly links = [TRIP];
  toggled = 0;
  opened = 0;
}

describe('PlannerTaskRow', () => {
  it('has separate buttons to complete and to open, and says overdue in words', () => {
    const { el, host, fixture } = render(TaskRowHost);
    const check = el.querySelector<HTMLButtonElement>('app-done-toggle button')!;
    expect(check.getAttribute('aria-label')).toBe('Steuer abgeben erledigen');
    check.click();
    el.querySelector<HTMLButtonElement>('.ptr__main')!.click();
    expect(host.toggled).toBe(1);
    expect(host.opened).toBe(1);
    expect(el.textContent).toContain('Überfällig');
    expect(el.querySelector('[aria-label="1 von 3 Unteraufgaben erledigt"]')).not.toBeNull();
    expect(el.textContent).toContain('Priorität Hoch');
    expect(el.textContent).toContain('Verknüpft mit Berlin Wochenende');

    host.done.set(true);
    fixture.detectChanges();
    expect(el.querySelector('app-planner-task-row')!.classList).toContain('is-done');
    expect(el.textContent).not.toContain('Überfällig');
    expect(check.getAttribute('aria-label')).toBe('Steuer abgeben wieder öffnen');
  });
});

@Component({
  standalone: true,
  imports: [PlannerPriority],
  template: `<app-planner-priority level="HIGH" [label]="true" /><app-planner-priority level="LOW" [quiet]="true" /><app-planner-priority level="MEDIUM" />`,
})
class PriorityHost {}

describe('PlannerPriority', () => {
  it('fills bars by level, hides LOW when quiet, keeps the word for screen readers', () => {
    const { el } = render(PriorityHost);
    const [high, low, medium] = Array.from(el.querySelectorAll<HTMLElement>('app-planner-priority'));
    expect(high.querySelectorAll('i.is-on').length).toBe(3);
    expect(high.textContent).toContain('Hoch');
    expect(low.hidden).toBe(true);
    expect(medium.querySelectorAll('i.is-on').length).toBe(2);
    expect(medium.querySelector('.sr-only')!.textContent).toBe('Priorität Mittel');
  });
});

@Component({
  standalone: true,
  imports: [PlannerEvent],
  template: `<app-planner-event title="Lenas Umzug" time="10:00–16:00" location="Gartenstraße 12" color="violet" calendar="Lena"
    [readonly]="true" [recurring]="true" [now]="true" [links]="[trip, budget]" /><app-planner-event variant="chip" title="Badminton" time="19:00" color="rose" />`,
})
class EventHost {
  readonly trip = TRIP;
  readonly budget = BUDGET;
}

describe('PlannerEvent', () => {
  it('reads as one sentence, carries the calendar colour and stays readable without aria-label mismatch', () => {
    const { el } = render(EventHost);
    const [block, chip] = Array.from(el.querySelectorAll<HTMLElement>('app-planner-event'));
    expect(block.getAttribute('data-color')).toBe('violet');
    const button = block.querySelector('button')!;
    expect(button.hasAttribute('aria-label')).toBe(false);
    expect(button.querySelector(':scope > .sr-only')!.textContent).toBe(
      'Lenas Umzug, läuft gerade, 10:00–16:00, Gartenstraße 12, Kalender Lena, wiederkehrend, nur lesbar, verknüpft mit Berlin Wochenende, Umzugsbudget',
    );
    expect(chip.getAttribute('data-variant')).toBe('chip');
    expect(chip.querySelector('.pe__dot')).not.toBeNull();
  });
});

@Component({
  standalone: true,
  imports: [PlannerAgendaItem],
  template: `<app-planner-agenda-item title="Präsentation" kind="task" start="11:00" (toggle)="toggled = true" /><app-planner-agenda-item title="Geburtstag" [allDay]="true" color="rose" [now]="true" />`,
})
class AgendaHost {
  toggled = false;
}

describe('PlannerAgendaItem', () => {
  it('uses a check for tasks and a colour bar for events', () => {
    const { el, host } = render(AgendaHost);
    const [task, event] = Array.from(el.querySelectorAll<HTMLElement>('app-planner-agenda-item'));
    task.querySelector<HTMLButtonElement>('app-done-toggle button')!.click();
    expect(host.toggled).toBe(true);
    expect(task.hasAttribute('data-color')).toBe(false);
    expect(event.getAttribute('data-color')).toBe('rose');
    expect(event.textContent!.replace(/\u00ad/g, '')).toContain('Ganztägig');
    expect(event.textContent).toContain('Jetzt');
  });
});

@Component({
  standalone: true,
  imports: [PlannerDateSelector],
  template: `<app-planner-date-selector [(value)]="day" today="2026-12-09" [marks]="{ '2026-12-10': 2 }" />`,
})
class DateHost {
  readonly day = signal('2026-12-09');
}

describe('PlannerDateSelector', () => {
  it('shows the week, marks today and days with entries, and moves by keyboard and buttons', async () => {
    const { el, host, fixture } = render(DateHost);
    const days = el.querySelectorAll<HTMLButtonElement>('.pds__day');
    expect(days.length).toBe(7);
    expect(days[0].id).toBe('pds-2026-12-07');
    expect(days[2].getAttribute('aria-current')).toBe('date');
    expect(days[2].getAttribute('aria-pressed')).toBe('true');
    expect(days[3].textContent).toContain('Donnerstag, 10. Dezember, 2 Einträge');
    expect(el.querySelector<HTMLButtonElement>('.pds__today')!.disabled).toBe(true);

    el.querySelector('.pds__strip')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(host.day()).toBe('2026-12-10');
    el.querySelector('.pds__strip')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
    expect(host.day()).toBe('2026-12-13');
    el.querySelector<HTMLButtonElement>('[aria-label="Nächste Woche"]')!.click();
    fixture.detectChanges();
    expect(host.day()).toBe('2026-12-20');
    expect(el.querySelector('.pds__month')!.textContent).toBe('Dezember 2026');
    el.querySelector<HTMLButtonElement>('[aria-label="Nächste Woche"]')!.click();
    el.querySelector<HTMLButtonElement>('[aria-label="Nächste Woche"]')!.click();
    fixture.detectChanges();
    expect(host.day()).toBe('2027-01-03');
    expect(el.querySelector('.pds__month')!.textContent).toBe('Dezember 2026 – Januar 2027');
    el.querySelector<HTMLButtonElement>('.pds__today')!.click();
    expect(host.day()).toBe('2026-12-09');
  });

  it('keeps keyboard focus on the new day when PageDown changes the week', async () => {
    const { el, host, fixture } = render(DateHost);
    document.body.appendChild(el);
    el.querySelector<HTMLButtonElement>('#pds-2026-12-09')!.focus();
    el.querySelector('.pds__strip')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown' }));
    await fixture.whenStable();
    expect(host.day()).toBe('2026-12-16');
    expect(document.activeElement?.id).toBe('pds-2026-12-16');
    el.remove();
  });
});

@Component({
  standalone: true,
  imports: [PlannerProgress],
  template: `<app-planner-progress [done]="3" [total]="5" label="Umzug" unit="Meilensteinen" /><app-planner-progress variant="ring" [done]="0" [total]="0" label="Neu" />`,
})
class ProgressHost {}

describe('PlannerProgress', () => {
  it('is a progressbar with a full sentence and handles “nothing planned”', () => {
    const { el } = render(ProgressHost);
    const [bar, ring] = Array.from(el.querySelectorAll<HTMLElement>('[role="progressbar"]'));
    expect(bar.getAttribute('aria-valuenow')).toBe('60');
    expect(bar.getAttribute('aria-valuetext')).toBe('3 von 5 Meilensteinen erledigt, 60 Prozent');
    expect(ring.getAttribute('aria-valuetext')).toBe('Noch nichts geplant');
    expect(ring.querySelector('svg')).not.toBeNull();
  });
});

@Component({
  standalone: true,
  imports: [PlannerProjectCard],
  template: `<app-planner-project-card title="Steuer" [done]="1" [total]="4" target="6. Dez. 2026" [late]="true" (open)="opened = true" />
    <app-planner-project-card title="Spanisch" kind="GOAL" status="PAUSED" [interactive]="false" />`,
})
class ProjectHost {
  opened = false;
}

describe('PlannerProjectCard', () => {
  it('opens via one button, shows overdue in words, can be read-only', () => {
    const { el, host } = render(ProjectHost);
    const [steuer, spanisch] = Array.from(el.querySelectorAll<HTMLElement>('app-planner-project-card'));
    steuer.querySelector<HTMLButtonElement>('button.ppc__open')!.click();
    expect(host.opened).toBe(true);
    expect(steuer.textContent).toContain('Überfällig');
    expect(spanisch.querySelector('button')).toBeNull();
    expect(spanisch.classList).toContain('is-muted');
    expect(spanisch.textContent).toContain('Pausiert');
    expect(spanisch.textContent).toContain('Ziel');
  });
});

@Component({
  standalone: true,
  imports: [PlannerNoteCard],
  template: `<app-planner-note-card body="Telefon Hausverwaltung&#10;030 123456" [pinned]="true" [attachments]="2" />`,
})
class NoteHost {}

describe('PlannerNoteCard', () => {
  it('uses the first line as heading when there is no title and marks pinned for screen readers', () => {
    const { el } = render(NoteHost);
    expect(el.querySelector('.pnc__open')!.textContent).toContain('Telefon Hausverwaltung');
    expect(el.querySelector('.pnc__open')!.textContent).toContain('Angeheftet:');
    expect(el.querySelector('.pnc__body')!.textContent).toBe('030 123456');
    expect(el.textContent).toContain('2 Anhänge');
  });
});

@Component({
  standalone: true,
  imports: [PlannerQuickCreate],
  template: `<app-planner-quick-create #quick [kinds]="['task', 'note']" (created)="created.push($event)" />`,
})
class QuickHost {
  readonly quick = viewChild.required<PlannerQuickCreate>('quick');
  created: QuickCreateSubmit[] = [];
}

describe('PlannerQuickCreate', () => {
  it('submits a trimmed title with the chosen kind, stays disabled when empty, clears after done()', () => {
    const { el, host, fixture } = render(QuickHost);
    const add = el.querySelector<HTMLButtonElement>('.pqc__add')!;
    expect(add.disabled).toBe(true);
    expect(el.querySelectorAll('[role="radio"]').length).toBe(2);
    const input = el.querySelector<HTMLInputElement>('.pqc__input')!;
    input.value = '  Kartons kaufen ';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(add.disabled).toBe(false);
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    expect(host.created).toEqual([{ kind: 'task', title: 'Kartons kaufen' }]);
    host.quick().done();
    fixture.detectChanges();
    expect(input.value).toBe('');
    expect(el.textContent).toContain('Aufgabe angelegt');
  });
});

@Component({
  standalone: true,
  imports: [PlannerFilterBar],
  template: `<app-planner-filter-bar [views]="views" defaultView="open" [chips]="chips" [(view)]="view" [(query)]="query" [(active)]="active" [results]="0" />`,
})
class FilterHost {
  readonly views = [{ value: 'open', label: 'Offen' }, { value: 'done', label: 'Erledigt' }];
  readonly chips = [{ key: 'high', label: 'Priorität hoch' }];
  readonly view = signal('open');
  readonly query = signal('');
  readonly active = signal<readonly string[]>([]);
}

describe('PlannerFilterBar', () => {
  it('toggles chips, shows reset only when something is active, and resets everything', () => {
    const { el, host, fixture } = render(FilterHost);
    expect(el.querySelector('.pfb__reset')).toBeNull();
    el.querySelector<HTMLButtonElement>('.pfb__chip')!.click();
    fixture.detectChanges();
    expect(host.active()).toEqual(['high']);
    expect(el.querySelector('.pfb__chip')!.getAttribute('aria-pressed')).toBe('true');
    expect(el.textContent).toContain('Keine Treffer');
    host.query.set('steuer');
    host.view.set('done');
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.pfb__reset')!.click();
    fixture.detectChanges();
    expect(host.active()).toEqual([]);
    expect(host.query()).toBe('');
    expect(host.view()).toBe('open');
    expect(el.querySelector('.pfb__reset')).toBeNull();
  });
});
