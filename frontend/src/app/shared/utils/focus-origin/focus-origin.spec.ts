import { TestBed } from '@angular/core/testing';
import { FocusOrigin } from './focus-origin';

describe('FocusOrigin', () => {
  let area: HTMLElement;
  let button: HTMLButtonElement;
  let field: HTMLInputElement;
  let origin: FocusOrigin;

  beforeEach(() => {
    area = document.createElement('main');
    area.tabIndex = -1;
    area.innerHTML = '<p>Text</p><button><span>Neu</span></button><input />';
    document.body.appendChild(area);
    button = area.querySelector('button')!;
    field = area.querySelector('input')!;
    origin = TestBed.inject(FocusOrigin);
  });
  afterEach(() => area.remove());

  it('names the clicked button when the browser leaves the focus on the page (Safari)', () => {
    button.querySelector('span')!.click();
    expect(document.activeElement).toBe(document.body);
    expect(origin.element()).toBe(button);
  });

  it('names the clicked button when only the surrounding area got the focus', () => {
    area.focus();
    button.click();
    expect(origin.element()).toBe(button);
  });

  it('prefers a focus that was set elsewhere after the click', () => {
    button.click();
    field.focus();
    expect(origin.element()).toBe(field);
    field.blur();
    expect(origin.element()).toBe(document.body);
  });

  it('forgets the button after a click on plain content, and when it is gone', () => {
    button.click();
    button.remove();
    expect(origin.element()).toBe(document.body);
    area.append(button);
    button.click();
    area.querySelector('p')!.click();
    expect(origin.element()).not.toBe(button);
  });
});
