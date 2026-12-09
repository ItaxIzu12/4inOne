import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ConnectedObject } from './connections-api.service';
import { LinkHints } from './link-hints';

const ITEMS: ConnectedObject[] = [
  { type: 'TRIP', id: 1, title: 'Berlin Wochenende', subtitle: '', domain: 'reisen' },
  { type: 'BUDGET', id: 2, title: 'Umzugsbudget', subtitle: '', domain: 'finanzen' },
  { type: 'TRANSACTION', id: 3, title: 'Bahn', subtitle: '', domain: 'finanzen' },
];

@Component({
  standalone: true,
  imports: [LinkHints],
  template: `<app-link-hints [items]="items" /><app-link-hints [items]="items" [compact]="true" /><app-link-hints [items]="[]" [compact]="true" />`,
})
class Host {
  readonly items = ITEMS;
}

describe('LinkHints compact (Planner Phase 03)', () => {
  it('shows one symbol per area plus the count, with all titles for screen readers and as tooltip', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const [full, compact, empty] = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('app-link-hints'));
    expect(full.querySelectorAll('.hint').length).toBeGreaterThan(1);
    expect(compact.querySelectorAll('.hint__dot').length).toBe(2);
    expect(compact.querySelector('.hint__n')!.textContent).toBe('3');
    expect(compact.querySelector('.sr-only')!.textContent).toBe('Verknüpft mit Berlin Wochenende, Umzugsbudget, Bahn');
    expect(compact.getAttribute('title')).toBe('Verknüpft mit Berlin Wochenende, Umzugsbudget, Bahn');
    expect(empty.textContent!.trim()).toBe('');
  });
});
