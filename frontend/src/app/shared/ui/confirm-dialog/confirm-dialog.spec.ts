import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ConfirmDialog } from './confirm-dialog';

@Component({
  standalone: true,
  imports: [ConfirmDialog],
  template: `<app-confirm-dialog [open]="open()" title="Aufgabe löschen?" text="Das lässt sich nicht rückgängig machen." [tone]="tone()"
    confirmLabel="Endgültig löschen" (confirmed)="confirmed = confirmed + 1" (closed)="open.set(false)" />`,
})
class Host {
  readonly open = signal(true);
  readonly tone = signal<'default' | 'danger'>('danger');
  confirmed = 0;
}

describe('ConfirmDialog', () => {
  it('builds on app-modal-form: title, text, red confirm button for danger, cancel closes', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = document.body;
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('Aufgabe löschen?');
    expect(dialog.textContent).toContain('Das lässt sich nicht rückgängig machen.');
    const submit = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(submit.textContent).toContain('Endgültig löschen');
    expect(submit.classList).toContain('mf-btn--danger');
    expect(submit.classList).not.toContain('mf-btn--primary');
    submit.click();
    expect(fixture.componentInstance.confirmed).toBe(1);

    fixture.componentInstance.tone.set('default');
    fixture.detectChanges();
    expect(submit.classList).toContain('mf-btn--primary');

    const cancel = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('Abbrechen'))!;
    cancel.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.open()).toBe(false);
  });
});
