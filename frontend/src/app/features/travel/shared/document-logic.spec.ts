import { documentLabel, fileSize, validity } from './document-logic';

describe('Reisedokumente: Gültigkeit (Hinweis, keine Einreiseberatung)', () => {
  const today = '2027-01-10';
  const trip = { end_date: '2027-03-20' };

  it('erkennt abgelaufen, vor Reiseende und bald', () => {
    expect(validity({ valid_until: '2027-01-01', category: 'ID' }, today)?.tone).toBe('red');
    expect(validity({ valid_until: '2027-03-01', category: 'ID' }, today, trip)?.label).toMatch(/^Läuft vor Reiseende ab/);
    expect(validity({ valid_until: '2027-02-05', category: 'INSURANCE' }, today)?.label).toMatch(/^Läuft bald ab/);
    expect(validity({ valid_until: null, category: 'ID' }, today)).toBeNull();
  });

  it('weist bei Ausweisen auf weniger als 3 Monate nach der Rückkehr hin – nur als Hinweis', () => {
    const v = validity({ valid_until: '2027-05-01', category: 'ID' }, today, trip);
    expect(v?.tone).toBe('amber');
    expect(v?.note).toContain('manche Länder');
    expect(validity({ valid_until: '2027-05-01', category: 'INSURANCE' }, today, trip)?.tone).toBe('gray');
    expect(validity({ valid_until: '2028-01-01', category: 'ID' }, today, trip)?.label).toMatch(/^Gültig bis/);
  });

  it('eigene Kategorie vor der festen, Größe lesbar', () => {
    expect(documentLabel({ category: 'OTHER', custom_category: 'Impfpass' })).toBe('Impfpass');
    expect(documentLabel({ category: 'HOTEL', custom_category: '' })).toBe('Hotelunterlagen');
    expect(fileSize(0)).toBe('0 KB');
    expect(fileSize(2048)).toBe('2 KB');
    expect(fileSize(3 * 1024 * 1024)).toBe('3,0 MB');
  });
});
