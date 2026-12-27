import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { GlobalSearch } from './global-search';
import { GlobalSearchService } from './global-search.service';

class FakeSearchService {
  search(query: string) {
    return of({ query, groups: [] });
  }
}

// Kopfzeilen-Suche seit 19.12.2026: zu nur eine Lupe, offen das Feld mit Trefferliste.
describe('GlobalSearch', () => {
  function render() {
    TestBed.configureTestingModule({ imports: [GlobalSearch], providers: [provideRouter([])] });
    TestBed.overrideComponent(GlobalSearch, { set: { providers: [{ provide: GlobalSearchService, useClass: FakeSearchService }] } });
    const fixture = TestBed.createComponent(GlobalSearch);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  const tick = () => new Promise((r) => setTimeout(r));
  afterEach(() => document.body.innerHTML = '');

  it('shows only a labelled search button while closed', () => {
    const { el } = render();
    const trigger = el.querySelector<HTMLButtonElement>('.gs-trigger')!;
    expect(trigger.getAttribute('aria-label')).toBe('Suchen');
    expect(trigger.getAttribute('aria-keyshortcuts')).toContain('Meta+K');
    expect(el.querySelector('input')).toBeNull();
  });

  it('opens the field on click and focuses it', async () => {
    const { fixture, el } = render();
    el.querySelector<HTMLButtonElement>('.gs-trigger')!.click();
    fixture.detectChanges();
    await tick();
    const input = el.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    expect(input).toBeTruthy();
    expect(document.activeElement).toBe(input);
    expect(el.querySelector('.gs__close')?.getAttribute('aria-label')).toBe('Suche schließen');
  });

  it('⌘K opens it from anywhere', async () => {
    const { fixture, el } = render();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }));
    fixture.detectChanges();
    await tick();
    expect(document.activeElement).toBe(el.querySelector('input'));
  });

  it('Escape closes the field, clears it and returns focus to the button', async () => {
    const { fixture, el } = render();
    fixture.componentInstance.expand();
    fixture.detectChanges();
    await tick();
    const input = el.querySelector<HTMLInputElement>('input')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    await tick();
    expect(el.querySelector('input')).toBeNull();
    expect(fixture.componentInstance.query()).toBe('');
    expect(document.activeElement).toBe(el.querySelector('.gs-trigger'));
  });

  it('a click elsewhere closes the field but keeps what was typed', async () => {
    const { fixture, el } = render();
    fixture.componentInstance.expand();
    fixture.detectChanges();
    fixture.componentInstance.onInput('REWE');
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('input')).toBeNull();
    expect(fixture.componentInstance.query()).toBe('REWE');
  });
});
