import { ErrorNoticeService, ErrorNotice } from '../error-notice/error-notice';
import { vi } from 'vitest';
import { ApplicationRef, Component, signal } from '@angular/core';
import { CONFIRM_DISCARD, UnsavedChanges } from './unsaved-changes';
import { TestBed } from '@angular/core/testing';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Field } from './field';
import { ModalForm } from './modal-form';

@Component({
  standalone: true,
  imports: [ModalForm, Field, ErrorNotice],
  template: `
    <app-modal-form
      title="Sparziel erstellen"
      [open]="open()"
      [saving]="saving()"
      [error]="error()"
      [deleteLabel]="canDelete() ? 'Eintrag löschen' : ''"
      [changed]="changed()"
      (submitted)="submit()"
      (closed)="closes = closes + 1"
      (deleted)="deletes = deletes + 1"
    >
      <app-field label="Titel" hint="Kurz halten" [optional]="optional()">
        <input id="t" required />
      </app-field>
    </app-modal-form><app-error-notice />
  `,
})
class Host {
  open = signal(true);
  saving = signal(false);
  error = signal('');
  canDelete = signal(false);
  changed = signal(false);
  optional = signal(false);
  nextError: string | null = null;
  submit() {
    this.submits++;
    if (this.nextError !== null) this.error.set(this.nextError);
  }
  submits = 0;
  closes = 0;
  deletes = 0;
}

describe('ModalForm', () => {
  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const buttons = () => Array.from(el.querySelectorAll('button')).map((b) => b.textContent?.trim());
    const click = (label: string) => {
      (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === label) as HTMLButtonElement).click();
      fixture.detectChanges();
    };
    return { fixture, host: fixture.componentInstance, el, buttons, click };
  }

  it('shows the title as accessible dialog name and renders the fields', () => {
    const { el } = setup();
    const dialog = el.querySelector('[role="dialog"]') as HTMLElement;
    const heading = el.querySelector('h2') as HTMLElement;
    expect(heading.textContent).toBe('Sparziel erstellen');
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(el.querySelector('app-field input')).not.toBeNull();
  });

  it('labels the projected control through a wrapping label and shows hint and optional marker', () => {
    const { fixture, host, el } = setup();
    const label = el.querySelector('label.field__control') as HTMLLabelElement;
    expect(label.contains(el.querySelector('#t'))).toBe(true);
    expect(label.textContent).toContain('Titel');
    expect(el.querySelector('.field__hint')?.textContent).toBe('Kurz halten');
    expect(label.textContent).not.toContain('(optional)');
    host.optional.set(true);
    fixture.detectChanges();
    expect(label.textContent).toContain('(optional)');
    expect(label.textContent).toContain('Titel (optional)'); // echtes Leerzeichen für Screenreader
  });

  it('emits submitted on save and closed on cancel', () => {
    const { fixture, host, click } = setup();
    click('Speichern');
    click('Abbrechen');
    expect(host.submits).toBe(1);
    expect(host.closes).toBe(1);
    fixture.detectChanges();
  });

  it('does not submit while saving and disables the actions', () => {
    const { fixture, host, el } = setup();
    host.saving.set(true);
    fixture.detectChanges();
    const save = el.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(save.textContent?.trim()).toBe('Wird gespeichert …');
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    expect(host.submits).toBe(0);
  });

  it('shows the error text as an alert', () => {
    const { fixture, host, el } = setup();
    host.error.set('Bitte Betrag prüfen.');
    fixture.detectChanges();
    expect(el.querySelector('app-error-notice [role="alert"]')?.getAttribute('role')).toBe('alert');
    expect(el.querySelector('app-error-notice [role="alert"]')?.textContent).toBe('Bitte Betrag prüfen.');
  });

  it('dismisses the notice after five seconds without clearing the form error', () => {
    vi.useFakeTimers();
    try {
      const { fixture, host, el } = setup();
      host.error.set('Bitte Betrag prüfen.');
      fixture.detectChanges();
      vi.advanceTimersByTime(4999);
      fixture.detectChanges();
      expect(el.querySelector('app-error-notice aside')).not.toBeNull();
      vi.advanceTimersByTime(1);
      fixture.detectChanges();
      expect(el.querySelector('app-error-notice aside')).toBeNull();
      expect(host.error()).toBe('Bitte Betrag prüfen.');
      fixture.destroy();
    } finally { vi.useRealTimers(); }
  });

  it('closes only the notice and shows the same error on another submission', async () => {
    const { fixture, host, el, click } = setup();
    host.error.set('Bitte Betrag prüfen.');
    fixture.detectChanges();
    (el.querySelector('[aria-label="Fehlermeldung schließen"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('app-error-notice aside')).toBeNull();
    expect(host.closes).toBe(0);
    click('Speichern');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('app-error-notice [role="alert"]')?.textContent).toBe('Bitte Betrag prüfen.');
  });

  it('never replays the old error after successful revalidation', async () => {
    const { fixture, host, el, click } = setup();
    host.error.set('Pflichtfeld fehlt');
    fixture.detectChanges();
    const notices = TestBed.inject(ErrorNoticeService);
    const show = vi.spyOn(notices, 'show');
    show.mockClear();
    host.nextError = '';
    click('Speichern');
    await fixture.whenStable();
    expect(show).not.toHaveBeenCalled();
    expect(el.querySelector('app-error-notice aside')).toBeNull();
  });

  it('replaces an obsolete error with the current validation result', async () => {
    const { fixture, host, click } = setup();
    host.error.set('Titel fehlt');
    fixture.detectChanges();
    const notices = TestBed.inject(ErrorNoticeService);
    const show = vi.spyOn(notices, 'show');
    show.mockClear();
    host.nextError = 'Datum fehlt';
    click('Speichern');
    await fixture.whenStable();
    expect(notices.message()).toBe('Datum fehlt');
    expect(show.mock.calls.every(([message]) => message === 'Datum fehlt')).toBe(true);
  });

  it('keeps an accessible field error until the empty field is corrected', async () => {
    const { fixture, el, click } = setup();
    click('Speichern');
    await fixture.whenStable();
    fixture.detectChanges();
    const input = el.querySelector('#t') as HTMLInputElement;
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const errorId = input.getAttribute('aria-describedby')!;
    expect(el.querySelector('#' + errorId)?.textContent).toContain('Bitte Titel angeben');
    input.value = 'Korrigiert';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(el.querySelector('.field__error')).toBeNull();
  });

  it('offers no delete button unless a delete label is given', () => {
    const { buttons } = setup();
    expect(buttons()).not.toContain('Eintrag löschen');
  });

  it('asks before deleting: only the confirmation emits deleted, keeping cancels it', () => {
    const { fixture, host, buttons, click } = setup();
    host.canDelete.set(true);
    fixture.detectChanges();

    click('Eintrag löschen');
    expect(host.deletes).toBe(0);
    expect(buttons()).toEqual(expect.arrayContaining(['Ja, löschen', 'Behalten']));

    click('Behalten');
    expect(host.deletes).toBe(0);
    expect(buttons()).toContain('Eintrag löschen');

    click('Eintrag löschen');
    click('Ja, löschen');
    expect(host.deletes).toBe(1);
  });

  it('forgets a pending delete confirmation when the dialog is closed and reopened', () => {
    const { fixture, host, buttons, click } = setup();
    host.canDelete.set(true);
    fixture.detectChanges();
    click('Eintrag löschen');

    host.open.set(false);
    fixture.detectChanges();
    host.open.set(true);
    fixture.detectChanges();

    expect(buttons()).toContain('Eintrag löschen');
    expect(buttons()).not.toContain('Ja, löschen');
  });
});


@Component({
  standalone: true,
  imports: [ModalForm, Field, ReactiveFormsModule],
  template: `
    <app-modal-form [formGroup]="form" title="Reaktiv" [open]="true" (submitted)="saved = form.getRawValue().title">
      <app-field label="Titel"><input id="rt" formControlName="title" /></app-field>
    </app-modal-form>
  `,
})
class ReactiveHost {
  form = new FormGroup({ title: new FormControl('Start', { nonNullable: true, validators: Validators.required }) });
  saved = '';
}

describe('ModalForm with reactive forms', () => {
  it('focuses the first invalid control after submission', async () => {
    const fixture = TestBed.createComponent(ReactiveHost);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.form.controls.title.setValue('');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    (el.querySelector('button[type="submit"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(document.activeElement).toBe(el.querySelector('#rt'));
  });

  it('binds formControlName inside the dialog in both directions and submits with Enter/Save', () => {
    const fixture = TestBed.createComponent(ReactiveHost);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector('#rt') as HTMLInputElement;

    expect(input.value).toBe('Start');
    input.value = 'Neu';
    input.dispatchEvent(new Event('input'));
    expect(fixture.componentInstance.form.getRawValue().title).toBe('Neu');

    (el.querySelector('button[type="submit"]') as HTMLButtonElement).click();
    expect(fixture.componentInstance.saved).toBe('Neu');
  });

  it('shows "missing" messages only after Save — not on blur or when leaving the field', async () => {
    const fixture = TestBed.createComponent(ReactiveHost);
    fixture.componentInstance.form.controls.title.setValue('');
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector('#rt') as HTMLInputElement;
    const error = () => el.querySelector('.field__error')?.textContent ?? null;

    input.focus();
    input.dispatchEvent(new Event('blur'));
    fixture.componentInstance.form.markAllAsTouched();
    fixture.detectChanges();
    expect(error()).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBeNull();

    (el.querySelector('button[type="submit"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(error()).toBe('Bitte Titel angeben.');

    // Danach live: verschwindet, sobald die Angabe stimmt.
    input.value = 'Hotel';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(error()).toBeNull();
  });
});

describe('ModalForm – Verwerfen nur mit CONFIRM_DISCARD (Reisen)', () => {
  function setup(confirm: boolean) {
    TestBed.configureTestingModule({ providers: [{ provide: CONFIRM_DISCARD, useValue: confirm }] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const text = () => el.textContent ?? '';
    const click = (label: string) => {
      (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === label) as HTMLButtonElement).click();
      fixture.detectChanges();
    };
    const type = (value: string) => {
      const input = el.querySelector('#t') as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      fixture.detectChanges();
    };
    return { fixture, host: fixture.componentInstance, el, text, click, type, unsaved: TestBed.inject(UnsavedChanges) };
  }

  it('without the switch, Abbrechen closes at once even after typing (other areas unchanged)', () => {
    const { host, click, type, unsaved } = setup(false);
    type('Neues Fahrrad');
    expect(unsaved.pending).toBe(false);
    click('Abbrechen');
    expect(host.closes).toBe(1);
  });

  it('asks when something was chosen without typing', () => {
    const { fixture, host, click, text } = setup(true);
    host.changed.set(true);
    fixture.detectChanges();
    click('Abbrechen');
    expect(text()).toContain('Änderungen verwerfen?');
    expect(host.closes).toBe(0);
  });

  it('a dialog that opens with carried-over input is protected at once, the next one is not', () => {
    const { fixture, host, unsaved } = setup(true);
    const reopen = () => {
      host.open.set(false);
      fixture.detectChanges();
      host.open.set(true);
      fixture.detectChanges();
    };
    unsaved.carry();
    reopen();
    expect(unsaved.pending).toBe(true);
    reopen();
    expect(unsaved.pending).toBe(false);
  });

  it('closes without asking while nothing was typed', () => {
    const { host, click, text } = setup(true);
    click('Abbrechen');
    expect(host.closes).toBe(1);
    expect(text()).not.toContain('Änderungen verwerfen?');
  });

  it('asks before discarding typed input; "Weiter bearbeiten" keeps the dialog, "Verwerfen" closes it', () => {
    const { host, click, type, text, unsaved } = setup(true);
    type('Neues Fahrrad');
    expect(unsaved.pending).toBe(true);
    click('Abbrechen');
    expect(host.closes).toBe(0);
    expect(text()).toContain('Änderungen verwerfen?');
    click('Weiter bearbeiten');
    expect(text()).not.toContain('Änderungen verwerfen?');
    expect((document.querySelector('#t') as HTMLInputElement | null)?.value ?? 'Neues Fahrrad').toBe('Neues Fahrrad');
    click('Abbrechen');
    click('Verwerfen');
    expect(host.closes).toBe(1);
    expect(unsaved.pending).toBe(false);
  });

  it('Escape asks as well, and a second Escape returns to editing', () => {
    const { host, type, text, fixture } = setup(true);
    type('x');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(text()).toContain('Änderungen verwerfen?');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(text()).not.toContain('Änderungen verwerfen?');
    expect(host.closes).toBe(0);
  });

  it('the route guard waits for the answer: keep editing blocks, discard lets the navigation go', async () => {
    const { click, type, unsaved } = setup(true);
    type('x');
    const first = unsaved.confirmLeave() as Promise<boolean>;
    TestBed.inject(ApplicationRef).tick();
    click('Weiter bearbeiten');
    await expect(first).resolves.toBe(false);
    const second = unsaved.confirmLeave() as Promise<boolean>;
    TestBed.inject(ApplicationRef).tick();
    click('Verwerfen');
    await expect(second).resolves.toBe(true);
    expect(unsaved.confirmLeave()).toBe(true);
  });

  it('saving and reopening start clean', () => {
    const { host, type, fixture, unsaved } = setup(true);
    type('x');
    host.open.set(false);
    fixture.detectChanges();
    expect(unsaved.pending).toBe(false);
    host.open.set(true);
    fixture.detectChanges();
    expect(unsaved.pending).toBe(false);
  });
});
