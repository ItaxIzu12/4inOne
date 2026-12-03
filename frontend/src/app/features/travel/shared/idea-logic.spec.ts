import { adoptTarget, ideaCategoryLabel, urlHost } from './idea-logic';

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
