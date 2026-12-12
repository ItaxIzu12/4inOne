import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  const root = document.documentElement;
  afterEach(() => {
    root.removeAttribute('data-theme');
    localStorage.clear();
  });

  it('lässt eine vom Server hell gerenderte Website-Seite hell, bis der Router die Route kennt (kein Aufblitzen)', () => {
    root.setAttribute('data-theme', 'light');
    localStorage.setItem('4io-darstellung', 'dark');
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    TestBed.inject(ThemeService);
    expect(root.getAttribute('data-theme')).toBe('light');
  });

  it('setzt sonst sofort die gespeicherte Darstellung', () => {
    localStorage.setItem('4io-darstellung', 'dark');
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    TestBed.inject(ThemeService);
    expect(root.getAttribute('data-theme')).toBe('dark');
  });
});
