import { tripBudgetInEur, tripFinance } from './auto-link-rules';

describe('Reisebudget in Finanzen (E6: fremde Währung zum Richtkurs in Euro)', () => {
  it('Euro bleibt unverändert, fremde Währung wird auf ganze Euro umgerechnet, ohne Kurs nichts', () => {
    expect(tripBudgetInEur('900.00', 'EUR', null)).toBe(900);
    expect(tripBudgetInEur('250000.00', 'JPY', 1 / 160)).toBe(1563);
    expect(tripBudgetInEur('500.00', 'CHF', null)).toBeNull();
  });

  it('die Vorschau nennt den Richtkurs und bleibt bei fehlendem Kurs ehrlich', () => {
    const ok = tripFinance('Japan', '2027-05-01', 'PLANNED', '250000.00', 'JPY', true, 1 / 160);
    expect(ok.problem).toBe('');
    expect(ok.preview).toContain('≈ aus 250000.00 JPY zum Richtkurs');
    expect(ok.preview).toMatch(/^Finanzen › Geplant: 1\.563,00/);
    const none = tripFinance('Davos', '2027-02-01', 'PLANNED', '500.00', 'CHF', true, null);
    expect(none.problem).toContain('kein aktueller Richtkurs');
    expect(tripFinance('Davos', '2027-02-01', 'PLANNED', '500.00', 'CHF', false, 1).problem).toContain('Nur wer die Reise angelegt hat');
  });
});
