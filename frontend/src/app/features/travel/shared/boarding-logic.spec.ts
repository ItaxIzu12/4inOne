import { julianToDate, maskedPnr, parseBcbp, passDate } from './boarding-logic';
import { offlinePasses, saveOfflinePasses } from './boarding-offline';
import { OFFLINE_BOARDING_KEY, clearOfflineData } from '../../../core/offline/offline-keys';
import { BoardingPass } from './boarding-logic';

/** Pflichtteil eines IATA-BCBP-Codes (60 Zeichen) mit erfundenen Beispieldaten – wie backend/reisen/test_boarding.py. */
function bcbp(day = 338, name = 'MUSTER/SOPHIE MS'): string {
  return `M1${name.padEnd(20)}EK7X2PQ DUSLISXY 1234 ${String(day).padStart(3, '0')}Y014C00067100`;
}

function pass(id: number, flight_date: string | null, message: string | null = 'x'): BoardingPass {
  return {
    id, trip: 1, format: 'QR', message, source: 'image', passenger_name: '', pnr_hint: '', airline_name: '', flight_number: '',
    from_code: 'DUS', from_name: '', to_code: 'LIS', to_name: '', flight_date, boarding_time: '', departure_time: '', gate: '',
    seat: '', group: '', sequence: '',
  };
}

describe('Bordkarte: BCBP lesen', () => {
  it('liest den Pflichtteil wie das Backend', () => {
    expect(bcbp()).toHaveLength(60);
    const data = parseBcbp(bcbp(), new Date(2026, 10, 22))!;
    expect(data.passenger_name).toBe('Sophie Muster');
    expect([data.from_code, data.to_code, data.flight_number, data.seat, data.sequence, data.pnr]).toEqual(['DUS', 'LIS', 'XY 1234', '14C', '67', 'K7X2PQ']);
    expect(data.flight_date).toBe('2026-12-04');
  });

  it('erkennt Nicht-Codes und wählt das Jahr nahe an heute', () => {
    expect(parseBcbp('kein Code')).toBeNull();
    expect(parseBcbp(bcbp().replace('DUS', 'D1S'))).toBeNull();
    expect(julianToDate(5, new Date(2026, 11, 28))).toBe('2027-01-05');
    expect(julianToDate(360, new Date(2027, 0, 3))).toBe('2026-12-26');
    expect(maskedPnr('K7X2PQ')).toBe('K7••••');
    expect(passDate(null)).toBe('');
  });
});

describe('Bordkarte: offline auf dem Gerät', () => {
  beforeEach(() => localStorage.clear());

  it('merkt aktuelle Karten, lässt vergangene weg und wird beim Abmelden gelöscht', () => {
    const now = new Date('2026-11-22T10:00:00Z');
    saveOfflinePasses(1, 'Lissabon', [pass(1, '2026-12-04'), pass(2, '2026-11-01'), pass(3, '2026-12-05', null)], now);
    expect(offlinePasses(now).map((e) => [e.title, e.pass.id])).toEqual([['Lissabon', 1]]);
    saveOfflinePasses(1, 'Lissabon', [], now);
    expect(localStorage.getItem(OFFLINE_BOARDING_KEY)).toBeNull();
    saveOfflinePasses(1, 'Lissabon', [pass(1, '2026-12-04')], now);
    clearOfflineData();
    expect(offlinePasses(now)).toEqual([]);
  });

  it('löscht abgelaufene Karten beim Lesen auch aus dem Speicher (ohne neues Laden, z. B. auf /offline)', () => {
    saveOfflinePasses(1, 'Lissabon', [pass(1, '2026-12-04')], new Date('2026-11-22T10:00:00Z'));
    expect(offlinePasses(new Date('2026-12-05T10:00:00Z'))).toHaveLength(1); // Flugtag + 1 noch da
    expect(offlinePasses(new Date('2026-12-06T10:00:00Z'))).toEqual([]);
    expect(localStorage.getItem(OFFLINE_BOARDING_KEY)).toBeNull();
  });

  it('Karten ohne Flugdatum gelten bis einen Tag nach Reiseende, ohne Reiseende höchstens 30 Tage', () => {
    const saved = new Date('2026-11-22T10:00:00Z');
    saveOfflinePasses(1, 'Lissabon', [pass(3, null)], saved, '2026-12-10');
    expect(offlinePasses(new Date('2026-12-11T10:00:00Z'))).toHaveLength(1);
    expect(offlinePasses(new Date('2026-12-12T10:00:00Z'))).toEqual([]);
    saveOfflinePasses(2, 'Rom', [pass(4, null)], saved);
    expect(offlinePasses(new Date('2026-12-22T10:00:00Z'))).toHaveLength(1);
    expect(offlinePasses(new Date('2026-12-23T10:00:00Z'))).toEqual([]);
  });

  it('alte Einträge ohne Reiseende (vor dem 30.11.2026 gespeichert) laufen nach 30 Tagen ab', () => {
    localStorage.setItem(
      OFFLINE_BOARDING_KEY,
      JSON.stringify({ savedAt: '2026-11-01T10:00:00Z', trips: { '7': { title: 'Alt', passes: [pass(9, null)] } } }),
    );
    expect(offlinePasses(new Date('2026-11-20T10:00:00Z'))).toHaveLength(1);
    expect(offlinePasses(new Date('2026-12-02T10:00:00Z'))).toEqual([]);
  });
});
