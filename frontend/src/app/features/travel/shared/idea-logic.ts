import { IconName } from '../../../shared/ui/icons/app-icon';
import { IdeaAdoption, IdeaCategory, IdeaKind, TripIdea } from '../data/travel-api.service';

/** Entdecken (Reisen V2 Stufe 5, erweitert 05.12.2026 – docs/travel/TRAVEL_DISCOVERY_SYSTEM.md) – reine Logik. */
export const IDEA_KIND_META: Record<IdeaKind, { label: string; icon: IconName }> = {
  DESTINATION: { label: 'Reiseziel', icon: 'map-pin' },
  SIGHT: { label: 'Sehenswürdigkeit', icon: 'ticket' },
  STAY: { label: 'Unterkunft', icon: 'bed' },
  LINK: { label: 'Webseite', icon: 'link' },
  NOTE: { label: 'Notiz', icon: 'file-text' },
};
export const IDEA_KIND_ORDER: IdeaKind[] = ['DESTINATION', 'SIGHT', 'STAY', 'LINK', 'NOTE'];
export const IDEA_CATEGORY_META: Record<IdeaCategory, { label: string; icon: IconName }> = {
  NATURE: { label: 'Natur', icon: 'mountain' },
  CITY: { label: 'Städte', icon: 'grid' },
  CULTURE: { label: 'Kultur', icon: 'star' },
  RELAX: { label: 'Erholung', icon: 'sun' },
  FOOD: { label: 'Kulinarik', icon: 'utensils' },
  ADVENTURE: { label: 'Abenteuer', icon: 'flag' },
  OTHER: { label: 'Sonstiges', icon: 'tag' },
};
export const IDEA_CATEGORY_ORDER: IdeaCategory[] = ['NATURE', 'CITY', 'CULTURE', 'RELAX', 'FOOD', 'ADVENTURE', 'OTHER'];
export const MAX_TAGS = 8;
export const MAX_TAG_LENGTH = 30;

export function ideaCategoryLabel(i: Pick<TripIdea, 'category' | 'custom_category'>): string {
  return i.custom_category.trim() || IDEA_CATEGORY_META[i.category].label;
}

/** „example.org“ aus einer Adresse – zeigt, wohin ein Link führt, ohne die Seite abzurufen. */
export function urlHost(url: string): string {
  return safeHref(url) ? new URL(url).hostname.replace(/^www\./, '') : '';
}

/**
 * Gespeicherte Links sind nicht vertrauenswürdig: als `href` nur http(s) mit Rechnername, ohne Zugangsdaten und ohne
 * Leer-/Steuerzeichen (wie backend idea_views.clean_url). Alles andere wird nicht verlinkt.
 */
export function safeHref(url: string | null | undefined): string {
  const value = (url ?? '').trim();
  // eslint-disable-next-line no-control-regex
  if (!value || /[\s\u0000-\u001f\u007f]/.test(value)) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname || parsed.username || parsed.password) return '';
    return value;
  } catch {
    return '';
  }
}

/** Fehlertext für das Link-Feld, sonst ''. */
export function urlError(url: string): string {
  const value = url.trim();
  if (!value) return '';
  if (!/^https?:\/\//i.test(value)) return 'Bitte eine Adresse mit http:// oder https:// angeben.';
  return safeHref(value) ? '' : 'Bitte eine gültige Adresse ohne Leerzeichen und ohne Zugangsdaten angeben.';
}

/** „Wandern, #Frühling, wandern“ → ['Wandern', 'Frühling'] – wie backend idea_views.clean_tags (ohne Längenfehler). */
export function parseTags(text: string): string[] {
  const tags: string[] = [];
  for (const raw of text.split(',')) {
    const tag = raw.replace(/#/g, ' ').split(/\s+/).filter(Boolean).join(' ');
    if (tag && !tags.some((t) => t.toLocaleLowerCase('de') === tag.toLocaleLowerCase('de'))) tags.push(tag);
  }
  return tags;
}

/** Fehlertext für das Tag-Feld, sonst ''. */
export function tagsError(tags: string[]): string {
  if (tags.some((t) => t.length > MAX_TAG_LENGTH)) return `Ein Tag darf höchstens ${MAX_TAG_LENGTH} Zeichen haben.`;
  if (tags.length > MAX_TAGS) return `Höchstens ${MAX_TAGS} Tags je Idee.`;
  return '';
}

/** Kategorie-Filter: eine feste Kategorie oder eine eigene („custom:Kulinarik Japan“). */
export type IdeaCategoryFilter = 'ALL' | IdeaCategory | `custom:${string}`;
export type IdeaView = 'ALL' | 'FAVORITES' | 'IN_TRIP';
export type IdeaOrigin = 'ALL' | 'MINE' | 'HOUSEHOLD';
export interface IdeaFilter {
  query: string;
  view: IdeaView;
  category: IdeaCategoryFilter;
  kind: IdeaKind | 'ALL';
  tag: string;
  origin: IdeaOrigin;
}
export const NO_FILTER: IdeaFilter = { query: '', view: 'ALL', category: 'ALL', kind: 'ALL', tag: '', origin: 'ALL' };

const fold = (value: string) => value.toLocaleLowerCase('de').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Volltext über Name, Ort, Land, Notiz, Reisezeit, eigene Kategorie und Tags; Umlaute/Akzente egal („belem“ findet „Belém“). */
export function matchesQuery(idea: TripIdea, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = fold([idea.title, idea.place, idea.country, idea.note, idea.season, idea.custom_category, ...(idea.tags ?? [])].join(' '));
  return words.every((w) => haystack.includes(w));
}

export function isInTrip(idea: TripIdea): boolean {
  return !!idea.trip || !!idea.adoptions?.length;
}

/** Gefiltert und sortiert: Favoriten zuerst, sonst die zuletzt gemerkten oben (Reihenfolge der API bleibt). */
export function filterIdeas(ideas: TripIdea[], f: IdeaFilter): TripIdea[] {
  const tag = fold(f.tag);
  const shown = ideas.filter((i) => {
    if (f.origin === 'MINE' && i.mine === false) return false;
    if (f.origin === 'HOUSEHOLD' && i.mine !== false) return false;
    if (f.view === 'FAVORITES' && !i.favorite) return false;
    if (f.view === 'IN_TRIP' && !isInTrip(i)) return false;
    if (f.kind !== 'ALL' && i.kind !== f.kind) return false;
    if (f.category.startsWith('custom:')) {
      if (fold(i.custom_category.trim()) !== fold(f.category.slice(7))) return false;
    } else if (f.category !== 'ALL' && i.category !== f.category) return false;
    if (tag && !(i.tags ?? []).some((t) => fold(t) === tag)) return false;
    return matchesQuery(i, f.query);
  });
  return shown.map((idea, index) => ({ idea, index }))
    .sort((a, b) => Number(!!b.idea.favorite) - Number(!!a.idea.favorite) || a.index - b.index)
    .map((x) => x.idea);
}

export function isFiltered(f: IdeaFilter): boolean {
  return !!f.query.trim() || f.view !== 'ALL' || f.category !== 'ALL' || f.kind !== 'ALL' || !!f.tag || f.origin !== 'ALL';
}

/** Eigene Kategorien, die tatsächlich vorkommen – alphabetisch, ohne Dubletten (Groß/klein egal). */
export function customCategories(ideas: TripIdea[]): string[] {
  const seen = new Map<string, string>();
  for (const i of ideas) {
    const name = i.custom_category.trim();
    if (name && !seen.has(fold(name))) seen.set(fold(name), name);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'de'));
}

/** Häufigste Tags zuerst (höchstens `limit`), bei Gleichstand alphabetisch. */
export function topTags(ideas: TripIdea[], limit = 12): string[] {
  const counts = new Map<string, { name: string; n: number }>();
  for (const i of ideas) {
    for (const t of i.tags ?? []) {
      const entry = counts.get(fold(t)) ?? { name: t, n: 0 };
      entry.n += 1;
      counts.set(fold(t), entry);
    }
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'de')).slice(0, limit).map((e) => e.name);
}

/** Was „In Reise übernehmen“ anlegt: Reiseziel → neue Reise, Unterkunft → geplante Unterkunftsbuchung, sonst Programmpunkt. */
export function adoptTarget(kind: IdeaKind): 'trip' | 'stay' | 'event' {
  return kind === 'DESTINATION' ? 'trip' : kind === 'STAY' ? 'stay' : 'event';
}

/** „Im Ablauf von „Portugal““ – Herkunft lesbar, ohne Daten der Reise preiszugeben. */
export function adoptionLabel(a: IdeaAdoption): string {
  const where = `„${a.trip_title}“`;
  switch (a.type) {
    case 'event': return `Im Ablauf von ${where}`;
    case 'stay': return `Unterkunft in ${where} (geplant)`;
    case 'draft': return `Entwurf ${where}`;
    default: return `Reise ${where}`;
  }
}

/** Hinweis bei einer Dublette (409 der API) */
export function duplicateText(title: string, existing: IdeaAdoption): string {
  const where = `„${existing.trip_title}“`;
  if (existing.type === 'draft') return `„${title}“ ist schon der Entwurf ${where}.`;
  if (existing.type === 'trip') return `Aus „${title}“ ist schon die Reise ${where} geworden.`;
  const place = existing.type === 'stay' ? 'als Unterkunft' : 'im Ablauf';
  return existing.from_idea
    ? `„${title}“ steht schon ${place} von ${where}.`
    : `In ${where} gibt es ${place} schon „${existing.title ?? title}“.`;
}
