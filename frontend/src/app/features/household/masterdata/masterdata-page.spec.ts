import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, throwError } from 'rxjs';
import { DemoPrivateFinanceApi } from '../../finance/data/demo-private-finance-api';
import { PrivateFinanceApi } from '../../finance/data/private-finance-api.service';
import { DemoHaushaltDataProvider } from '../data/demo-household-data-provider';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';
import { DemoHomeMasterData, DemoHomeMasterDataApi } from '../data/demo-masterdata';
import { HomeMasterDataApi } from '../data/masterdata-api.service';
import { MasterDataPage } from './masterdata-page';
import { RoomDto } from '../data/masterdata.models';

/** Demo-API, deren Räume-Abruf einmal mit einem Netzfehler scheitert. */
class FailingOnceApi extends DemoHomeMasterDataApi {
  static failures = 1;
  override rooms(...args: Parameters<DemoHomeMasterDataApi['rooms']>): Observable<RoomDto[]> {
    if (FailingOnceApi.failures-- > 0) return throwError(() => new HttpErrorResponse({ status: 0 }));
    return super.rooms(...args);
  }
}

function setup(api: typeof DemoHomeMasterDataApi = DemoHomeMasterDataApi) {
  TestBed.configureTestingModule({
    imports: [MasterDataPage],
    providers: [
      provideRouter([]),
      { provide: PrivateFinanceApi, useClass: DemoPrivateFinanceApi },
      { provide: HAUSHALT_DATA_PROVIDER, useClass: DemoHaushaltDataProvider },
      { provide: HomeMasterDataApi, useClass: api },
    ],
  });
  const fixture = TestBed.createComponent(MasterDataPage);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}
const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('MasterDataPage (Demo)', () => {
  it('zeigt die vorbelegten Räume mit ihrer Verwendung', () => {
    const { el } = setup();
    // die Demo-Aufgaben liegen in Räumen — Bad hat eine Aufgabe
    TestBed.inject(HAUSHALT_DATA_PROVIDER);
    const rows = [...el.querySelectorAll('.md-row')].map(text);
    expect(rows.length).toBe(9);
    expect(rows[0]).toContain('Küche');
  });

  it('legt einen Raum an und meldet doppelte Namen am Feld', () => {
    const { fixture, el } = setup();
    const input = el.querySelector<HTMLInputElement>('.md-add input')!;
    input.value = 'Küche';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('.md-add')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(text(el.querySelector('.md-add .field__error'))).toContain('gibt es schon');

    input.value = 'Hobbykeller';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('.md-add')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect([...el.querySelectorAll('.md-row')].map(text).some((r) => r.includes('Hobbykeller'))).toBe(true);
  });

  it('erklärt beim Löschen eines verwendeten Raums, warum es nicht geht', () => {
    const { fixture, el } = setup();
    TestBed.inject(DemoHomeMasterData).usageOf = (kind, id) => (kind === 'room' && id === 'demo-room-kueche' ? { tasks: 2 } : {});
    el.querySelector<HTMLButtonElement>('[aria-label="Küche löschen"]')!.click();
    fixture.detectChanges();
    const component = fixture.componentInstance as unknown as { confirmDelete(): void; deleteError(): string };
    component.confirmDelete();
    fixture.detectChanges();
    expect(component.deleteError()).toContain('wird noch verwendet');
    expect(component.deleteError()).toContain('2 Aufgaben');
  });

  it('zeigt einen Ladefehler mit „Erneut versuchen“', () => {
    FailingOnceApi.failures = 1;
    const { fixture, el } = setup(FailingOnceApi);
    expect(text(el.querySelector('app-state-block'))).toContain('Keine Verbindung');
    const retry = [...el.querySelectorAll<HTMLButtonElement>('app-state-block button')].find((b) => text(b) === 'Erneut versuchen')!;
    retry.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.md-row').length).toBe(9);
  });

  it('zeigt bei Einheiten einen Leerzustand mit Erklärung', () => {
    const { fixture, el } = setup();
    TestBed.inject(DemoHomeMasterData).units = [];
    const component = fixture.componentInstance as unknown as { changeSection(s: string): void; store: { reload(): void } };
    component.store.reload();
    component.changeSection('einheiten');
    fixture.detectChanges();
    expect(text(el.querySelector('app-state-block'))).toContain('Noch keine eigenen Einheiten');
  });
});
