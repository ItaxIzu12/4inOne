import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { PushSettings, deviceLabel } from './push-settings';

describe('PushSettings (E8)', () => {
  it('nennt Geräte nur grob nach Browser und System', () => {
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15')).toBe('Safari auf macOS');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0')).toBe('Edge auf Windows');
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36')).toBe('Chrome auf Android');
    expect(deviceLabel('Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0')).toBe('Firefox auf Linux');
    expect(deviceLabel('irgendwas')).toBe('Browser');
  });

  it('ohne Service Worker: Hinweis statt Knopf und kein Abruf', () => {
    TestBed.configureTestingModule({ imports: [PushSettings], providers: [provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(PushSettings);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(['unsupported', 'ios-home']).toContain(fixture.componentInstance.availability());
    expect(text).toContain('Push-Mitteilungen');
    expect((fixture.nativeElement as HTMLElement).querySelector('button')).toBeNull();
    TestBed.inject(HttpTestingController).verify();
  });
});
