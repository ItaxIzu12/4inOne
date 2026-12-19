import { TripIdea } from '../data/travel-api.service';
import { NO_FILTER, adoptTarget, adoptionLabel, customCategories, duplicateText, filterIdeas, ideaCategoryLabel, isFiltered, matchesQuery, parseTags, safeHref, tagsError, topTags, urlError, urlHost } from './idea-logic';

describe('Entdecken: Ideen', () => {
  it('zeigt nur den Host eines Links (ohne Abruf) und lehnt Unsinn ab', () => {
    expect(urlHost('https://www.example.org/madeira?x=1')).toBe('example.org');
    expect(urlHost('kein link')).toBe('');
  });
  it('eigene Kategorie vor der festen; Übernahme je Art', () => {
    expect(ideaCategoryLabel({ category: 'NATURE', custom_category: '' })).toBe('Natur');
    expect(ideaCategoryLabel({ category: 'OTHER', custom_category: 'Kulinarik' })).toBe('Kulinarik');
    expect([adoptTarget('DESTINATION'), adoptTarget('STAY'), adoptTarget('SIGHT'), adoptTarget('LINK')]).toEqual(['trip', 'stay', 'event', 'event']);
  });
});

const idea = (data: Partial<TripIdea> & Pick<TripIdea, 'id' | 'title'>): TripIdea => ({
  kind: 'SIGHT', place: '', country: '', category: 'OTHER', custom_category: '', url: '', note: '', season: '', has_image: false, trip: null,
  mine: true, favorite: false, tags: [], adoptions: [], ...data,
});

describe('Entdecken: sichere Links', () => {
  it('verlinkt nur http(s) ohne Zugangsdaten, Leer- oder Steuerzeichen', () => {
    expect(safeHref(' https://example.org/a?b=1#c ')).toBe('https://example.org/a?b=1#c');
    expect(safeHref('http://example.org')).toBe('http://example.org');
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd', 'ftp://example.org',
      'https://nutzer:pw@example.org', 'https://exa mple.org', 'https://example.org/\nx', '//example.org', '', null, undefined]) {
      expect(safeHref(bad as string)).toBe('');
    }
    expect(urlHost('javascript:alert(1)')).toBe('');
  });
  it('meldet ungeeignete Adressen im Formular', () => {
    expect(urlError('')).toBe('');
    expect(urlError('example.org')).toContain('http://');
    expect(urlError('https://a:b@example.org')).toContain('Zugangsdaten');
    expect(urlError('https://example.org/porto')).toBe('');
  });
});

describe('Entdecken: Tags', () => {
  it('trennt mit Komma, entfernt # und Dubletten', () => {
    expect(parseTags('Wandern, #Frühling,  wandern , , Meer  und Sand')).toEqual(['Wandern', 'Frühling', 'Meer und Sand']);
    expect(parseTags('')).toEqual([]);
  });
  it('begrenzt Anzahl und Länge', () => {
    expect(tagsError(['a'.repeat(31)])).toContain('30');
    expect(tagsError(Array.from({ length: 9 }, (_, i) => `t${i}`))).toContain('8');
    expect(tagsError(['Wandern'])).toBe('');
  });
});

describe('Entdecken: Suche und Filter', () => {
  const ideas = [
    idea({ id: 1, title: 'Madeira', kind: 'DESTINATION', category: 'NATURE', note: 'Levada-Wanderungen', tags: ['Wandern'] }),
    idea({ id: 2, title: 'Pastéis de Belém', category: 'FOOD', place: 'Lissabon', favorite: true, tags: ['Süßes'] }),
    idea({ id: 3, title: 'Canyoning', category: 'ADVENTURE', custom_category: 'Wassersport', adoptions: [{ type: 'event', id: 9, trip: 4, trip_title: 'Tessin' }] }),
    idea({ id: 4, title: 'Gardasee', kind: 'DESTINATION', category: 'RELAX', mine: false, tags: ['wandern'] }),
  ];
  const ids = (list: TripIdea[]) => list.map((i) => i.id);

  it('sucht ohne Rücksicht auf Groß/klein und Akzente über alle Textfelder und Tags', () => {
    expect(matchesQuery(ideas[1], 'belem')).toBe(true);
    expect(matchesQuery(ideas[1], 'LISSABON süß')).toBe(true);
    expect(matchesQuery(ideas[0], 'levada')).toBe(true);
    expect(matchesQuery(ideas[2], 'wassersport')).toBe(true);
    expect(matchesQuery(ideas[0], 'porto')).toBe(false);
  });
  it('Favoriten stehen oben, sonst bleibt die Reihenfolge', () => {
    expect(ids(filterIdeas(ideas, NO_FILTER))).toEqual([2, 1, 3, 4]);
  });
  it('filtert nach Ansicht, Kategorie, eigener Kategorie, Art, Tag und Herkunft', () => {
    expect(ids(filterIdeas(ideas, { ...NO_FILTER, view: 'FAVORITES' }))).toEqual([2]);
    expect(ids(filterIdeas(ideas, { ...NO_FILTER, view: 'IN_TRIP' }))).toEqual([3]);
    expect(ids(filterIdeas(ideas, { ...NO_FILTER, category: 'FOOD' }))).toEqual([2]);
    expect(ids(filterIdeas(ideas, { ...NO_FILTER, category: 'custom:wassersport' }))).toEqual([3]);
    expect(ids(filterIdeas(ideas, { ...NO_FILTER, kind: 'DESTINATION' }))).toEqual([1, 4]);
    expect(ids(filterIdeas(ideas, { ...NO_FILTER, tag: 'WANDERN' }))).toEqual([1, 4]);
    expect(ids(filterIdeas(ideas, { ...NO_FILTER, origin: 'HOUSEHOLD' }))).toEqual([4]);
    expect(ids(filterIdeas(ideas, { ...NO_FILTER, origin: 'MINE', query: 'wandern' }))).toEqual([1]);
    expect(isFiltered(NO_FILTER)).toBe(false);
    expect(isFiltered({ ...NO_FILTER, query: ' x ' })).toBe(true);
  });
  it('sammelt eigene Kategorien und häufige Tags', () => {
    expect(customCategories([...ideas, idea({ id: 5, title: 'X', custom_category: 'wassersport' })])).toEqual(['Wassersport']);
    expect(topTags(ideas)).toEqual(['Wandern', 'Süßes']);
  });
});

describe('Entdecken: Herkunft und Dubletten', () => {
  it('beschreibt, wohin eine Idee übernommen wurde', () => {
    expect(adoptionLabel({ type: 'event', id: 1, trip: 2, trip_title: 'Portugal' })).toBe('Im Ablauf von „Portugal“');
    expect(adoptionLabel({ type: 'stay', id: 1, trip: 2, trip_title: 'Portugal' })).toBe('Unterkunft in „Portugal“ (geplant)');
  });
  it('erklärt eine Dublette', () => {
    expect(duplicateText('Lello', { type: 'event', id: 1, trip: 2, trip_title: 'Portugal', from_idea: true })).toBe('„Lello“ steht schon im Ablauf von „Portugal“.');
    expect(duplicateText('Lello', { type: 'event', id: 1, trip: 2, trip_title: 'Portugal', title: 'livraria lello', from_idea: false }))
      .toBe('In „Portugal“ gibt es im Ablauf schon „livraria lello“.');
    expect(duplicateText('Madeira', { type: 'draft', id: 7, trip: 7, trip_title: 'Madeira' })).toBe('„Madeira“ ist schon der Entwurf „Madeira“.');
  });
});
