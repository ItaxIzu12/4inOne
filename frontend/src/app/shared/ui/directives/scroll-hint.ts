import { Directive, ElementRef, OnDestroy, afterNextRender, inject } from '@angular/core';

/**
 * Wischleisten (Reiter, Umschalter, Chips): zeigt, dass es seitlich weitergeht. Setzt `data-more-start` und
 * `data-more-end`, solange links bzw. rechts noch Inhalt verborgen ist; die Maske dazu steht global in `styles.css`
 * (weicher Rand von 24 px nur auf dieser Seite, keine Farbfläche). Ohne Überlauf: keine Attribute, kein Rand.
 * O16, Entscheidung vom 18.12.2026 („Weicher Rand“), siehe docs/travel/TRAVEL_MOBILE_UX.md § 3.
 */
@Directive({ selector: '[appScrollHint]', standalone: true, host: { 'data-scroll-hint': '' } })
export class ScrollHint implements OnDestroy {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private observer?: ResizeObserver;
  private readonly update = () => {
    const { scrollLeft, scrollWidth, clientWidth } = this.el;
    // 2 px Spielraum: Rundung bei Zoom und Unterpixel-Breiten
    this.el.toggleAttribute('data-more-start', scrollLeft > 2);
    this.el.toggleAttribute('data-more-end', scrollLeft + clientWidth < scrollWidth - 2);
  };

  constructor() {
    afterNextRender(() => {
      this.el.addEventListener('scroll', this.update, { passive: true });
      if (typeof ResizeObserver !== 'undefined') {
        this.observer = new ResizeObserver(this.update);
        this.observer.observe(this.el);
        for (const child of Array.from(this.el.children)) this.observer.observe(child);
      }
      this.update();
    });
  }

  ngOnDestroy(): void {
    this.el.removeEventListener('scroll', this.update);
    this.observer?.disconnect();
  }
}
