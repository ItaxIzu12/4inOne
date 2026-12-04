import { TestBed } from '@angular/core/testing';
import { Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { AuthService } from './auth.service';
import { authGuard, safeReturnUrl } from './auth.guard';

describe('authGuard', () => {
  function run(url: string, authenticated = false, offline = false) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { isAuthenticated: signal(authenticated), offline: signal(offline) } },
      ],
    });
    return TestBed.runInInjectionContext(() => authGuard({} as never, { url } as RouterStateSnapshot));
  }
  const serialize = (result: unknown) => TestBed.inject(Router).serializeUrl(result as UrlTree);

  it('lets signed-in people through', () => {
    expect(run('/reisen', true)).toBe(true);
  });

  it('keeps a deep link for after the sign-in', () => {
    expect(serialize(run('/reisen?trip=5&tab=budget'))).toBe('/login?weiter=%2Freisen%3Ftrip%3D5%26tab%3Dbudget');
  });

  it('plain start page needs no target', () => {
    expect(serialize(run('/'))).toBe('/login');
  });

  it('offline goes to the offline page as before', () => {
    expect(serialize(run('/reisen', false, true))).toBe('/offline');
  });
});

describe('safeReturnUrl', () => {
  it('accepts internal paths', () => {
    expect(safeReturnUrl('/reisen?trip=5')).toBe('/reisen?trip=5');
    expect(safeReturnUrl('/reisen/dokumente')).toBe('/reisen/dokumente');
  });

  it('never leaves the app and never loops back to the sign-in', () => {
    for (const bad of [null, '', 'https://evil.example', '//evil.example', '/\\evil.example', 'reisen', '/login', '/login?weiter=/x', '/registrieren', '/demo/reisen', '/' + 'a'.repeat(2001)]) {
      expect(safeReturnUrl(bad)).toBe('/');
    }
  });
});
