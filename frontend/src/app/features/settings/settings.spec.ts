import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { Subject, throwError } from 'rxjs';
import { AuthService, AuthUser } from '../../core/auth/auth.service';
import { NavigationV3 } from '../../shared/features/navigation/navigation-v3';
import { Einstellungen } from './settings';

describe('Einstellungen', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Einstellungen],
      providers: [provideRouter([]), provideHttpClient()],
    }).compileComponents();
  });

  function render() {
    const fixture = TestBed.createComponent(Einstellungen);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('lives inside the app shell, has exactly one h1 and one skip-link', () => {
    const el = render();
    expect(el.querySelector('app-shell')).toBeTruthy();
    expect(el.querySelectorAll('h1').length).toBe(1);
    expect(el.querySelectorAll('.skip-link').length).toBe(1);
  });

  it('groups the settings under headings and links every row', () => {
    const el = render();
    const titles = Array.from(el.querySelectorAll('.settings-group__title')).map((h) => h.textContent?.trim());
    expect(titles).toEqual(['Konto', 'Sicherheit', 'Datenschutz und Rechtliches', 'Darstellung']);
    const links = Array.from(el.querySelectorAll('a.settings-row')).map((a) => a.getAttribute('href'));
    expect(links).toEqual([
      '/einstellungen/profil',
      '/einstellungen/zwei-faktor',
      '/einstellungen/sitzungen',
      '/datenschutz',
      '/nutzungsbedingungen',
      '/impressum',
      '/barrierefreiheit',
    ]);
    expect(el.querySelectorAll('.settings-row--soon, .settings-row__badge').length).toBe(0); // nichts mehr „bald“
  });

  it('offers the start view with the new navigation, keeps the choice and takes it back when saving fails', () => {
    TestBed.inject(NavigationV3).enabled.set(true);
    const replies: Subject<AuthUser>[] = [];
    const save = vi.spyOn(TestBed.inject(AuthService), 'updateProfile').mockImplementation(() => {
      replies.push(new Subject<AuthUser>());
      return replies.at(-1)!;
    });
    const fixture = TestBed.createComponent(Einstellungen);
    fixture.detectChanges();
    const el = (fixture.nativeElement as HTMLElement).querySelector('#startansicht')!;
    const chosen = () => { fixture.detectChanges(); return el.querySelector('[aria-checked="true"]')?.textContent?.trim(); };
    const click = (label: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === label)!.click();
    expect(chosen()).toBe('Heute');
    click('Heute');
    expect(save).not.toHaveBeenCalled();
    click('Plan');
    expect(save).toHaveBeenCalledWith({ start_view: 'plan' });
    expect(chosen()).toBe('Plan');
    replies[0].error({ status: 500 });
    expect(chosen()).toBe('Heute');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('nicht gespeichert');
  });

  it('offers Abmelden', () => {
    expect(render().textContent).toContain('Abmelden');
  });

  it('sagt es, wenn das Abmelden scheitert, und täuscht keine Abmeldung vor', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    vi.spyOn(TestBed.inject(AuthService), 'logout').mockReturnValue(throwError(() => ({ status: 0 })));
    const fixture = TestBed.createComponent(Einstellungen);
    fixture.detectChanges();
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.settings-logout')!;
    button.click();
    fixture.detectChanges();
    expect(navigate).not.toHaveBeenCalled();
    expect(button.disabled).toBe(false);
    expect((fixture.nativeElement as HTMLElement).querySelector('.settings-logout__error')?.textContent).toContain('noch angemeldet');
  });
});
