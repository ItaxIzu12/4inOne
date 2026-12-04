import { TRAVEL_SUBPAGES, travelSectionFor } from './travel-subnav';

describe('Reisen-Navigation', () => {
  it('has exactly the five binding subpages, in order', () => {
    expect(TRAVEL_SUBPAGES.map((p) => p.label)).toEqual([
      'Übersicht',
      'Meine Reisen',
      'Entdecken',
      'Flüge & Bordkarten',
      'Dokumente & Checklisten',
    ]);
  });

  it('marks the subpage from the address, in the app and in the demo', () => {
    expect(travelSectionFor('/reisen')).toBe('');
    expect(travelSectionFor('/reisen/')).toBe('');
    expect(travelSectionFor('/reisen?neu=reise')).toBe('');
    expect(travelSectionFor('/reisen/meine-reisen')).toBe('meine-reisen');
    expect(travelSectionFor('/demo/reisen/entdecken?idee=3')).toBe('entdecken');
    expect(travelSectionFor('/reisen/fluege#archiv')).toBe('fluege');
    expect(travelSectionFor('/demo/reisen/dokumente')).toBe('dokumente');
  });

  it('an opened trip belongs to "Meine Reisen", also when opened from the overview', () => {
    expect(travelSectionFor('/reisen?trip=5')).toBe('meine-reisen');
    expect(travelSectionFor('/reisen?trip=5&tab=budget')).toBe('meine-reisen');
    expect(travelSectionFor('/reisen/meine-reisen?trip=5')).toBe('meine-reisen');
  });

  it('is null outside Reisen and for unknown paths', () => {
    expect(travelSectionFor('/')).toBeNull();
    expect(travelSectionFor('/finanzen')).toBeNull();
    expect(travelSectionFor('/reisenplaner')).toBeNull();
    expect(travelSectionFor('/reisen/unterkuenfte')).toBeNull();
    expect(travelSectionFor('/demo')).toBeNull();
  });
});
