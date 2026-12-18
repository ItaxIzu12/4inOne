import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ScrollHint } from './scroll-hint';

@Component({
  standalone: true,
  imports: [ScrollHint],
  template: `<div appScrollHint><span>Inhalt</span></div>`,
})
class Host {}

// jsdom kennt kein Layout: Breiten und Scrollposition setzt der Test selbst.
function size(el: HTMLElement, scrollWidth: number, clientWidth: number) {
  Object.defineProperty(el, 'scrollWidth', { configurable: true, get: () => scrollWidth });
  Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => clientWidth });
}
function scrollTo(el: HTMLElement, left: number) {
  Object.defineProperty(el, 'scrollLeft', { configurable: true, get: () => left });
  el.dispatchEvent(new Event('scroll'));
}

describe('ScrollHint', () => {
  async function render(scrollWidth: number, clientWidth: number) {
    const fixture = TestBed.createComponent(Host);
    const strip = fixture.nativeElement.querySelector('[appScrollHint]') as HTMLElement;
    size(strip, scrollWidth, clientWidth);
    fixture.detectChanges();
    await fixture.whenStable();
    return strip;
  }

  it('markiert, auf welcher Seite noch Inhalt liegt, und aktualisiert sich beim Wischen', async () => {
    const strip = await render(300, 100);
    expect(strip.hasAttribute('data-scroll-hint')).toBe(true);
    expect(strip.hasAttribute('data-more-start')).toBe(false);
    expect(strip.hasAttribute('data-more-end')).toBe(true);

    scrollTo(strip, 100);
    expect(strip.hasAttribute('data-more-start')).toBe(true);
    expect(strip.hasAttribute('data-more-end')).toBe(true);

    scrollTo(strip, 200);
    expect(strip.hasAttribute('data-more-start')).toBe(true);
    expect(strip.hasAttribute('data-more-end')).toBe(false);
  });

  it('ohne Überlauf kein Rand (2 px Spielraum für Rundung)', async () => {
    const strip = await render(101, 100);
    expect(strip.hasAttribute('data-more-start')).toBe(false);
    expect(strip.hasAttribute('data-more-end')).toBe(false);
  });
});
