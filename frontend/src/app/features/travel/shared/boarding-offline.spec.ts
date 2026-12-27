import { OFFLINE_BOARDING_KEY } from '../../../core/offline/offline-keys';
import { BoardingPass } from './boarding-logic';
import { keepOfflinePasses, offlinePasses, saveOfflinePasses } from './boarding-offline';

// Sicherheitsprüfung 27.12.2026: Bordkarten von Reisen, die ich nicht mehr sehen darf, verschwinden vom Gerät.
describe('keepOfflinePasses', () => {
  const pass = (id: number) => ({ id, message: 'M1…', flight_date: null }) as unknown as BoardingPass;
  const later = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);

  beforeEach(() => {
    localStorage.removeItem(OFFLINE_BOARDING_KEY);
    saveOfflinePasses(1, 'Lissabon', [pass(11)], new Date(), later);
    saveOfflinePasses(2, 'Rom', [pass(22)], new Date(), later);
  });
  afterEach(() => localStorage.removeItem(OFFLINE_BOARDING_KEY));

  it('behält nur die Karten sichtbarer Reisen', () => {
    keepOfflinePasses(new Set([2]));
    expect(offlinePasses().map((p) => p.pass.id)).toEqual([22]);
  });

  it('ohne sichtbare Reise ist der Eintrag ganz weg', () => {
    keepOfflinePasses(new Set());
    expect(localStorage.getItem(OFFLINE_BOARDING_KEY)).toBeNull();
  });
});
