import { describe, expect, it } from 'vitest';
import { fileSize, isCurrent, isOriginalFile, sourceLabel } from './boarding-import-logic';
import { BoardingPass } from './boarding-logic';

describe('Original-Import von Bordkarten', () => {
  it('nimmt PDF und Wallet-Datei als Original, Bilder nicht', () => {
    expect(isOriginalFile({ name: 'karte.PDF', type: '' })).toBe(true);
    expect(isOriginalFile({ name: 'karte', type: 'application/vnd.apple.pkpass' })).toBe(true);
    expect(isOriginalFile({ name: 'karte.png', type: 'image/png' })).toBe(false);
  });

  it('sagt die Herkunft in Worten, unsichere Angaben mit Prüfhinweis', () => {
    expect(sourceLabel('code', false)).toBe('Aus dem Code');
    expect(sourceLabel('wallet', true)).toContain('bitte prüfen');
    expect(sourceLabel('derived', true)).toContain('Jahr ergänzt');
    expect(sourceLabel('missing', true)).toContain('Fehlt');
    expect(sourceLabel('missing', false)).toBe('Nicht enthalten');
  });

  it('erkennt ersetzte Versionen und zeigt Größen lesbar', () => {
    expect(isCurrent({ superseded_by: null } as BoardingPass)).toBe(true);
    expect(isCurrent({ superseded_by: 4 } as BoardingPass)).toBe(false);
    expect(fileSize(2048)).toBe('2 KB');
    expect(fileSize(1.5 * 1024 * 1024)).toBe('1,5 MB');
  });
});
