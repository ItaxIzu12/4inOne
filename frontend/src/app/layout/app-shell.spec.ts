import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthService, AuthUser } from '../core/auth/auth.service';
import { AppShell } from './app-shell';

class FakeAuthService {
  readonly isAuthenticated = signal(false);
  readonly currentUser = signal<AuthUser | null>(null);
}

@Component({ standalone: true, imports: [AppShell], template: '<app-shell>Inhalt</app-shell>' })
class Host {}

describe('AppShell', () => {
  async function renderAt(url: string, auth: FakeAuthService) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        provideRouter([
          { path: '**', component: Host },
        ]),
        { provide: AuthService, useValue: auth },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return fixture;
  }

  it('shows a clear "Demo-Modus" non-interactive badge on a public demo route', async () => {
    const fixture = await renderAt('/demo/reisen', new FakeAuthService());
    const el = fixture.nativeElement as HTMLElement;

    const banner = el.querySelector('.demo-banner');
    expect(banner).toBeTruthy();
    expect(banner?.textContent).toContain('Demo-Modus');
    expect(banner?.textContent).toContain('Beispieldaten');
    expect(banner?.querySelector('a, button, [tabindex]')).toBeNull();
    expect(banner?.querySelector('.demo-badge')).toBeTruthy();
  });

  it('shows no demo banner on a real /app route, even while a session is held in memory', async () => {
    const auth = new FakeAuthService();
    auth.isAuthenticated.set(true);
    const fixture = await renderAt('/reisen', auth);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.demo-banner')).toBeNull();
  });

  it('still shows the demo banner on a public route even for an authenticated session (e.g. via "Lumiknot entdecken")', async () => {
    const auth = new FakeAuthService();
    auth.isAuthenticated.set(true);
    const fixture = await renderAt('/demo/finanzen', auth);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.demo-banner')).toBeTruthy();
  });

  it('shows no demo banner on a real, authenticated-only page that has no demo variant (e.g. /einstellungen/profil)', async () => {
    const auth = new FakeAuthService();
    auth.isAuthenticated.set(true);
    const fixture = await renderAt('/einstellungen/profil', auth);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.demo-banner')).toBeNull();
  });

  describe('Darstellung im Kontomenü (19.12.2026)', () => {
    afterEach(() => {
      localStorage.removeItem('4io-darstellung');
      document.documentElement.removeAttribute('data-theme');
    });

    it('offers light, dark and system to everyone, also in the demo, and applies the choice at once', async () => {
      const fixture = await renderAt('/demo/finanzen', new FakeAuthService());
      const el = fixture.nativeElement as HTMLElement;
      el.querySelector<HTMLButtonElement>('.profile-button')!.click();
      fixture.detectChanges();
      const radios = Array.from(el.querySelectorAll<HTMLButtonElement>('.account-menu [role=menuitemradio]'));
      expect(radios.map((r) => r.textContent?.trim())).toEqual(['Hell', 'Dunkel', 'System']);
      expect(el.querySelector('#account-theme-label')?.textContent?.trim()).toBe('Darstellung');

      radios[1].click();
      fixture.detectChanges();
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
      expect(localStorage.getItem('4io-darstellung')).toBe('dark');
      expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);

      radios[2].click();
      fixture.detectChanges();
      expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
      // das Menü bleibt offen, damit man den Unterschied sofort sieht
      expect(el.querySelector('.account-menu')).toBeTruthy();
    });
  });

  describe('Beta-Feedback im Kontomenü', () => {
    const openMenu = (fixture: Awaited<ReturnType<typeof renderAt>>) => {
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.profile-button')!.click();
      fixture.detectChanges();
    };
    const items = (fixture: Awaited<ReturnType<typeof renderAt>>) =>
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.account-menu [role=menuitem]')).map((i) => i.textContent?.trim());

    it('shows "Feedback geben" only when the server has switched the beta on, and asks only once', async () => {
      const auth = new FakeAuthService();
      auth.isAuthenticated.set(true);
      const fixture = await renderAt('/haushalt', auth);
      const http = TestBed.inject(HttpTestingController);
      openMenu(fixture);
      http.expectOne('http://localhost:8000/api/v1/feedback/').flush({ enabled: true, areas: [], tasks: [] });
      fixture.detectChanges();
      expect(items(fixture)).toContain('Feedback geben Beta');
      openMenu(fixture); // schließen
      openMenu(fixture); // wieder öffnen: keine zweite Anfrage
      http.expectNone('http://localhost:8000/api/v1/feedback/');
    });

    it('stays hidden when switched off, in the demo and without an account', async () => {
      const auth = new FakeAuthService();
      auth.isAuthenticated.set(true);
      let fixture = await renderAt('/finanzen', auth);
      let http = TestBed.inject(HttpTestingController);
      openMenu(fixture);
      http.expectOne('http://localhost:8000/api/v1/feedback/').flush({ enabled: false, areas: [], tasks: [] });
      fixture.detectChanges();
      expect(items(fixture).join()).not.toContain('Feedback');

      fixture = await renderAt('/demo/finanzen', auth);
      http = TestBed.inject(HttpTestingController);
      openMenu(fixture);
      http.expectNone('http://localhost:8000/api/v1/feedback/');
      expect(items(fixture).join()).not.toContain('Feedback');

      fixture = await renderAt('/finanzen', new FakeAuthService());
      http = TestBed.inject(HttpTestingController);
      openMenu(fixture);
      http.expectNone('http://localhost:8000/api/v1/feedback/');
    });
  });

  describe('Untermenü und schmale Seitenleiste (18.12.2026)', () => {
    afterEach(() => localStorage.removeItem('4io-seitenleiste'));

    it('lists the sub-pages of the other areas next to them, as real links to the matching tab', async () => {
      const fixture = await renderAt('/demo/haushalt?tab=vorraete', new FakeAuthService());
      const el = fixture.nativeElement as HTMLElement;
      const menu = (domain: string) => el.querySelector(`.flyout[data-domain="${domain}"]`);
      const links = (domain: string) => Array.from(menu(domain)!.querySelectorAll('a')).map((a) => [a.textContent?.trim(), a.getAttribute('href')]);

      expect(links('finance')).toContainEqual(['Budgets', '/demo/finanzen?tab=budgets']);
      expect(links('calendar')).toContainEqual(['Kalender', '/demo/organisation?tab=calendar']);
      expect(links('travel')).toContainEqual(['Flüge & Bordkarten', '/demo/reisen/fluege']);
      expect(menu('finance')!.getAttribute('aria-label')).toBe('Finanzen: Unterseiten');
      expect(el.querySelector('.flyout [aria-current="page"]')).toBeNull();
    });

    it('shows no sub-menu for the area you are in – its tabs are on the page (19.12.2026)', async () => {
      const household = await renderAt('/demo/haushalt?tab=vorraete', new FakeAuthService());
      const hEl = household.nativeElement as HTMLElement;
      expect(hEl.querySelector('.flyout[data-domain="household"]')).toBeNull();
      expect(hEl.querySelector('.sidebar a[data-domain="household"]')?.getAttribute('title')).toBe('Haushalt');

      const trip = await renderAt('/demo/reisen?trip=1', new FakeAuthService());
      const tEl = trip.nativeElement as HTMLElement;
      expect(tEl.querySelector('.flyout[data-domain="travel"]')).toBeNull();
      expect(tEl.querySelector('.flyout[data-domain="finance"]')).toBeTruthy();
    });

    it('remembers the chosen sidebar width on this device', async () => {
      const fixture = await renderAt('/demo', new FakeAuthService());
      const el = fixture.nativeElement as HTMLElement;
      const shell = () => el.querySelector('.shell')!;
      const button = () => el.querySelector<HTMLButtonElement>('.rail-toggle')!;
      const startedRail = shell().classList.contains('is-rail');

      button().click();
      fixture.detectChanges();
      expect(shell().classList.contains('is-rail')).toBe(!startedRail);
      expect(localStorage.getItem('4io-seitenleiste')).toBe(startedRail ? 'wide' : 'rail');
      expect(button().textContent).toContain(startedRail ? 'einklappen' : 'ausklappen');
    });

    it('Escape closes the open sub-menu and returns focus to the area', async () => {
      const fixture = await renderAt('/demo', new FakeAuthService());
      const el = fixture.nativeElement as HTMLElement;
      const item = el.querySelector<HTMLElement>('.nav-item.has-menu')!;
      const inner = item.querySelector<HTMLAnchorElement>('.flyout a')!;
      inner.focus();
      inner.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();

      expect(el.querySelector('.sidebar nav')?.classList.contains('flyouts-off')).toBe(true);
      expect(document.activeElement).toBe(item.querySelector(':scope > a'));
    });
  });
});
