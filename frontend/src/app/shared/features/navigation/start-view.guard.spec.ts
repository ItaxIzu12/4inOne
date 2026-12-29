import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthService, StartView } from '../../../core/auth/auth.service';
import { NavigationV3 } from './navigation-v3';
import { keepOpenedOverReload, startViewGuard } from './start-view.guard';

@Component({ template: '' })
class Page {}

describe('startViewGuard', () => {
  let router: Router;
  function setup(view: StartView | undefined, enabled = true) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '', pathMatch: 'full', component: Page, canActivate: [startViewGuard] }, ...['plan', 'alles', 'login', 'finanzen'].map((path) => ({ path, component: Page }))]),
        { provide: AuthService, useValue: { currentUser: signal({ name: 'Mira', email: 'm@example.com', start_view: view }) } },
        { provide: NavigationV3, useValue: { enabled: signal(enabled) } },
      ],
    });
    router = TestBed.inject(Router);
  }
  const go = async (url: string) => {
    await router.navigateByUrl(url);
    return router.url;
  };
  afterEach(() => vi.restoreAllMocks());

  it('opens the chosen view first, and „Heute“ stays reachable afterwards', async () => {
    setup('plan');
    expect(await go('/')).toBe('/plan');
    expect(await go('/')).toBe('/');
  });

  it('applies after signing in, too', async () => {
    setup('all');
    await go('/login?weiter=%2F');
    expect(await go('/')).toBe('/alles');
  });

  it('leaves links alone: a page opened first, and „Heute“ with parameters', async () => {
    setup('plan');
    expect(await go('/finanzen')).toBe('/finanzen');
    expect(await go('/')).toBe('/');
    TestBed.resetTestingModule();
    setup('plan');
    expect(await go('/?q=x')).toBe('/?q=x');
  });

  it('stays on „Heute“ after a reload', async () => {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'reload' } as unknown as PerformanceEntry]);
    setup('plan');
    expect(await go('/')).toBe('/');
  });

  it('still counts as opened when the app itself had to reload, but only once', async () => {
    keepOpenedOverReload(document);
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'reload' } as unknown as PerformanceEntry]);
    setup('plan');
    expect(await go('/')).toBe('/plan');
    TestBed.resetTestingModule();
    setup('plan');
    expect(await go('/')).toBe('/');
  });

  it('changes nothing by default and without the new navigation', async () => {
    setup(undefined);
    expect(await go('/')).toBe('/');
    TestBed.resetTestingModule();
    setup('plan', false);
    expect(await go('/')).toBe('/');
  });
});
