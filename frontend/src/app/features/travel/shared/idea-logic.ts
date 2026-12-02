import { IconName } from '../../../shared/ui/icons/app-icon';
import { IdeaCategory, IdeaKind, TripIdea } from '../data/travel-api.service';

/** Entdecken (Reisen V2 Stufe 5) – reine Logik. */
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
  OTHER: { label: 'Sonstiges', icon: 'tag' },
};
export const IDEA_CATEGORY_ORDER: IdeaCategory[] = ['NATURE', 'CITY', 'CULTURE', 'RELAX', 'OTHER'];

export function ideaCategoryLabel(i: Pick<TripIdea, 'category' | 'custom_category'>): string {
  return i.custom_category.trim() || IDEA_CATEGORY_META[i.category].label;
}

/** „example.org“ aus einer Adresse – zeigt, wohin ein Link führt, ohne die Seite abzurufen. */
export function urlHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Was „In Reise übernehmen“ anlegt: Reiseziel → neue Reise, Unterkunft → geplante Unterkunftsbuchung, sonst Programmpunkt. */
export function adoptTarget(kind: IdeaKind): 'trip' | 'stay' | 'event' {
  return kind === 'DESTINATION' ? 'trip' : kind === 'STAY' ? 'stay' : 'event';
}
