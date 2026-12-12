import { TravelDocument } from '../data/travel-api.service';
import { documentLabel, fileSize, filterDocuments, reminderDate, validity } from './document-logic';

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

describe('Reisedokumente: Erinnerung, Suche und Filter', () => {
  const today = '2027-01-10';
  const doc = (d: Partial<TravelDocument>): TravelDocument => ({ id: 1, trip: null, category: 'OTHER', custom_category: '', title: '', valid_until: null,
    issuing_country: '', note: '', visibility: 'PRIVATE', has_file: false, file_name: '', content_type: '', size: 0, encrypted: false, mine: true, ...d });

  it('eigene Erinnerung ersetzt die 30-Tage-Grenze', () => {
    expect(validity({ valid_until: '2027-04-01', category: 'ID', remind_days_before: 90 }, today)?.tone).toBe('amber');
    expect(validity({ valid_until: '2027-04-01', category: 'ID' }, today)?.tone).toBe('gray');
    expect(validity({ valid_until: '2027-02-01', category: 'ID', remind_days_before: 7 }, today)?.tone).toBe('gray');
    expect(reminderDate({ valid_until: '2027-04-01', remind_days_before: 90 })).toBe('2027-01-01');
    expect(reminderDate({ valid_until: null, remind_days_before: 90 })).toBeNull();
  });

  it('sucht in Name, Art, Reise, Notiz und Dateiname, filtert nach Art und Status', () => {
    const docs = [
      doc({ id: 1, title: 'Fährticket', category: 'TRANSPORT', has_file: true, file_name: 'faehre.pdf' }),
      doc({ id: 2, title: 'Tisch im Da Mario', category: 'RESERVATION', note: 'Freitag 19 Uhr', trip_title: 'Gardasee' }),
      doc({ id: 3, title: 'Reisepass', category: 'ID', valid_until: '2027-01-20' }),
    ];
    const f = (query = '', category: TravelDocument['category'] | '' = '', status: 'all' | 'attention' | 'file' | 'nofile' = 'all') =>
      filterDocuments(docs, { query, category, status }, today).map((d) => d.id);
    expect(f('gardasee')).toEqual([2]);
    expect(f('FREITAG')).toEqual([2]);
    expect(f('faehre')).toEqual([1]);
    expect(f('reservierung')).toEqual([2]);
    expect(f('', 'TRANSPORT')).toEqual([1]);
    expect(f('', '', 'file')).toEqual([1]);
    expect(f('', '', 'nofile')).toEqual([2, 3]);
    expect(f('', '', 'attention')).toEqual([3]);
  });
});
