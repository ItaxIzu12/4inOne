import { ErrorNoticeService } from '../error-notice/error-notice';
import { Component, HostListener, ElementRef, DestroyRef, Injector, afterNextRender, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { IconClose } from '../icons/icon-close';
import { FocusOrigin } from '../../utils/focus-origin/focus-origin';
import { ScrollLockHandle } from '../../utils/scroll-lock/scroll-lock';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Generische Modal-Basis (Backdrop, Fokus-Falle, Escape-Handling,
 * Body-Scroll-Sperre) — EINZIGER Ort für dieses Verhalten im Projekt, damit
 * künftige Dialoge (z. B. das Transaktions-Modal in features/finance)
 * dieselbe Komponente wiederverwenden statt eine eigene, später
 * auseinanderlaufende Implementierung zu bekommen.
 *
 * Der Inhalt (inkl. der Überschrift, auf die `labelledBy` zeigt) wird per
 * Content-Projection eingesetzt — die Komponente selbst kennt den Inhalt
 * nicht, nur das Rahmenverhalten.
 */
@Component({
  selector: 'app-modal',
  standalone: true,
  imports: [IconClose],
  templateUrl: './modal.html',
  styleUrl: './modal.css',
})
export class Modal {
  protected readonly notices = inject(ErrorNoticeService);
  readonly open = input.required<boolean>();
  readonly labelledBy = input.required<string>();
  readonly closeLabel = input('Schließen');
  /** Ohne Innenabstand: der Inhalt (z. B. ModalForm) gestaltet Kopf, Körper und Fuß selbst. */
  readonly flush = input(false);
  /** Schließt ein Klick auf den abgedunkelten Hintergrund den Dialog? Bei Formularen nein: ein versehentlicher
   * Klick daneben würde sonst alle Eingaben verwerfen. Geschlossen wird dann nur bewusst (×, Abbrechen, Esc). */
  readonly dismissOnBackdrop = input(true);
  protected readonly nudge = signal(false);
  private nudgeTimer?: ReturnType<typeof setTimeout>;
  readonly closed = output<void>();

  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private previouslyFocused: HTMLElement | null = null;
  private readonly scrollLock = new ScrollLockHandle();
  private wasOpen = false;
  private readonly injector = inject(Injector);
  private readonly focusOrigin = inject(FocusOrigin);

  constructor() {
    effect(() => {
      if (this.open()) {
        this.previouslyFocused = this.focusOrigin.element();
        // afterNextRender wäre hier eleganter, aber die Komponente muss
        // erst @if(open()) neu rendern (Zero-Frame-Verzögerung nötig) —
        // ein Mikrotask reicht dafür zuverlässig aus.
        queueMicrotask(() => this.focusFirstElement());
        this.scrollLock.set(true);
      } else {
        // Nur ein Dialog, der wirklich offen war, gibt seine Sperre frei — geschlossene Dialoge auf derselben
        // Seite dürfen die Sperre eines anderen nicht aufheben.
        // Erst entsperren, dann den Fokus ohne Scrollen zurückgeben: Das auslösende Element war beim Öffnen sichtbar.
        // Sonst scrollte der Browser beim Fokussieren unter gesperrtem `html` (sanftes Scrollen) teils ganz nach oben.
        this.scrollLock.set(false);
        if (this.wasOpen) this.restoreFocus();
      }
      this.wasOpen = this.open();
    });

    inject(DestroyRef).onDestroy(() => this.scrollLock.set(false));
  }

  /**
   * Fokus zurück an das auslösende Element. Travel-A11y-Audit (18.12.2026): Der feste Hauptknopf am Handy
   * (`app-mobile-action`) ist ausgeblendet, solange ein `.modal-panel` im DOM steht (styles.css) – der sofortige
   * Versuch scheiterte dort, der Fokus fiel auf den Seitenanfang. Dann nach dem nächsten Rendern noch einmal, aber
   * nur, wenn der Fokus nicht schon woanders ist.
   */
  private restoreFocus(): void {
    const target = this.previouslyFocused;
    if (!target?.isConnected) return;
    target.focus({ preventScroll: true });
    if (document.activeElement === target) return;
    afterNextRender(
      () => {
        const active = document.activeElement;
        if (target.isConnected && (!active || active === document.body)) target.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  private focusableElements(): HTMLElement[] {
    const panelEl = this.panel()?.nativeElement;
    if (!panelEl) return [];
    return [
      ...Array.from(panelEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)),
      ...Array.from(document.querySelectorAll<HTMLElement>('app-error-notice button')),
    ];
  }

  /** Ein Feld mit `data-autofocus` hat Vorrang (z. B. der Betrag beim schnellen Erfassen), sonst das erste fokussierbare. */
  private focusFirstElement(): void {
    const preferred = this.panel()?.nativeElement.querySelector<HTMLElement>('[data-autofocus]');
    const [first] = this.focusableElements();
    (preferred ?? first)?.focus();
  }

  /** Klick auf den Hintergrund: schließen — oder bei Formularen kurz „anstupsen“, damit klar ist, dass der Klick
   * angekommen ist und der Dialog absichtlich offen bleibt. */
  protected onBackdropClick(): void {
    if (this.dismissOnBackdrop()) return this.requestClose();
    this.nudge.set(true);
    clearTimeout(this.nudgeTimer);
    this.nudgeTimer = setTimeout(() => this.nudge.set(false), 400);
  }

  protected requestClose(): void {
    this.closed.emit();
  }

  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    if (!this.open()) return;
    const panels = document.querySelectorAll('.modal-panel');
    if (panels[panels.length - 1] !== this.panel()?.nativeElement) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.requestClose();
      return;
    }

    if (event.key !== 'Tab') return;

    // Fokus-Falle: Tab am letzten Element springt zum ersten (und
    // umgekehrt bei Shift+Tab am ersten), damit der Fokus nie in den
    // Hintergrund der Seite entkommt.
    const elements = this.focusableElements();
    if (elements.length === 0) return;

    const index = elements.indexOf(document.activeElement as HTMLElement);
    event.preventDefault();
    const next = event.shiftKey
      ? (index <= 0 ? elements.length - 1 : index - 1)
      : (index + 1) % elements.length;
    elements[next].focus();
  }
}
