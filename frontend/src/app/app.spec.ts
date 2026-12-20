import { provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { HouseholdInviteModalService } from './core/household/household-invite-modal.service';

describe('App', () => {
  let fixture: ComponentFixture<App>;
  let router: Router;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient()],
    }).compileComponents();

    fixture = TestBed.createComponent(App);
    router = TestBed.inject(Router);
  });

  it('should create the app', () => {
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('loads the shared invite dialog only when someone opens it (kept out of the initial bundle)', async () => {
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-household-invite-modal')).toBeNull();

    TestBed.inject(HouseholdInviteModalService).open();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(compiled.querySelector('app-household-invite-modal')).not.toBeNull();
    expect(compiled.querySelector('#household-invite-heading')?.textContent).toContain('Person einladen');
  });

  it('renders legal pages in the public frame, without the app navigation (e.g. /impressum)', async () => {
    fixture.detectChanges();
    await router.navigateByUrl('/impressum');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-public-shell app-brand')?.textContent).toContain('Lumiknot');
    // Besucher ohne Konto sollen nicht über die App-Navigation auf der Anmeldung landen.
    expect(compiled.querySelector('app-header')).toBeNull();
    expect(compiled.querySelector('app-bottom-nav')).toBeNull();
    expect(compiled.textContent).not.toContain('Kompass');
  });

  it('shows no global header before the first navigation has finished (no flash of the old header on reload)', () => {
    fixture.detectChanges(); // noch keine Navigation abgeschlossen
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-header')).toBeNull();
    expect(compiled.querySelector('app-footer')).toBeNull();
  });

  it('hides the global header on /login and /registrieren (its own "Anmelden"-Button there would be redundant)', async () => {
    fixture.detectChanges();
    await router.navigateByUrl('/login');
    fixture.detectChanges();
    await fixture.whenStable();

    let compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-header')).toBeNull();

    await router.navigateByUrl('/registrieren');
    fixture.detectChanges();
    await fixture.whenStable();

    compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-header')).toBeNull();
  });

  it('uses the app navigation and hides the marketing chrome on the dashboard', async () => {
    fixture.detectChanges();
    await router.navigateByUrl('/demo');
    fixture.detectChanges();
    await fixture.whenStable();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-shell .sidebar')).toBeTruthy();
    expect(compiled.querySelector('app-header')).toBeNull();
    // Footer ist überall vorhanden — auch im Dashboard, siehe app.html.
    expect(compiled.querySelector('.site-footer')).toBeNull();
    expect(compiled.querySelector('app-bottom-nav .nav-item')).toBeNull();
  });
});
