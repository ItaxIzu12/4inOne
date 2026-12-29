import { BRAND, BrandSection } from '../../../core/brand/brand.config';
import { FINANCE_SUBPAGES } from '../../../features/finance/shared/finance-subpages';
import { HOUSEHOLD_SUBPAGES } from '../../../features/household/shared/household-subpages';
import { ORGANIZATION_SUBPAGES } from '../../../features/organization/shared/organization-subpages';
import { TRAVEL_SUBPAGES, travelSectionFor } from '../../../features/travel/shared/travel-subnav';
import type { IconName } from '../../ui/icons/app-icon';

/** Eine Funktion im Verzeichnis „Alles“ (D42). */
export interface DirectoryEntry {
  /** Stabil: steht als Favorit im Konto (`UserPreference.favorites`). Nur a–z, 0–9 und „-“. */
  readonly key: string;
  readonly label: string;
  readonly icon: IconName;
  /** Farbton des Bereichs; ohne Bereich (Personen & Gruppen) neutral. */
  readonly area: BrandSection | null;
  /** Pfad ohne führenden Schrägstrich, in Demo und App gleich. */
  readonly path: string;
  readonly query: Readonly<Record<string, string>> | null;
  /** Seite nur mit Konto: fehlt in der Demo. */
  readonly accountOnly?: true;
}
export interface DirectoryGroup {
  readonly key: string;
  readonly label: string;
  readonly entries: readonly DirectoryEntry[];
}

type Tab = { readonly key: string; readonly label: string; readonly icon?: IconName };

/** Eigene Symbole, wo die Seite sonst dasselbe trüge wie ihre Nachbarin (Kalender, Reisen). */
const ICONS: Readonly<Record<string, IconName>> = { 'organization-today': 'clipboard', 'travel-meine-reisen': 'luggage' };

/** Reiter eines Bereichs als Einträge. Die Übersicht trägt den Namen des Bereichs, damit er auffindbar bleibt. */
function tabs(area: BrandSection, list: readonly Tab[], labels: Record<string, string> = {}): DirectoryEntry[] {
  const info = BRAND.areas[area];
  return list.map((tab, i) => ({
    key: `${area}-${tab.key}`,
    label: labels[tab.key] ?? (i === 0 ? info.label : tab.label),
    icon: ICONS[`${area}-${tab.key}`] ?? (i === 0 ? info.icon : (tab.icon ?? 'list')),
    area,
    path: info.route,
    query: { tab: tab.key },
  }));
}

/** Alle Funktionen nach dem, was man tun will. Quelle sind die Reiterlisten der Bereiche – hier entsteht keine zweite. */
export const DIRECTORY: readonly DirectoryGroup[] = [
  { key: 'planung', label: 'Planung', entries: tabs('organization', ORGANIZATION_SUBPAGES) },
  {
    key: 'zuhause',
    label: 'Zuhause',
    entries: [
      // Eigener Name, weil „Aufgaben“ allein (Favoriten, Suche) mit denen aus Organisation verwechselbar wäre
      ...tabs('household', HOUSEHOLD_SUBPAGES, { aufgaben: 'Haushaltsaufgaben', einkaufen: 'Einkauf', inventar: 'Geräte & Inventar' }),
      { key: 'household-vertraege', label: 'Haushaltsverträge', icon: 'file-text', area: 'household', path: 'haushalt', query: { bereich: 'vertraege' } },
      { key: 'household-einrichten', label: 'Räume & Einstellungen', icon: 'door', area: 'household', path: 'haushalt/einrichten', query: null },
    ],
  },
  { key: 'finanzen', label: 'Finanzen', entries: tabs('finance', FINANCE_SUBPAGES, { overview: 'Finanzübersicht' }) },
  {
    key: 'reisen',
    label: 'Reisen',
    entries: TRAVEL_SUBPAGES.map((page) => ({
      key: `travel-${page.path || 'uebersicht'}`,
      label: page.path ? page.label : 'Reiseübersicht',
      icon: ICONS[`travel-${page.path}`] ?? (page.icon === 'home' ? BRAND.areas.travel.icon : page.icon),
      area: 'travel' as const,
      path: page.path ? `reisen/${page.path}` : 'reisen',
      query: null,
    })),
  },
  {
    key: 'gemeinsam',
    label: 'Gemeinsam',
    entries: [
      { key: 'personen-gruppen', label: 'Personen & Gruppen', icon: 'people', area: null, path: 'familie', query: null },
      // „Wer sieht was“ braucht ein Konto, in der Demo gibt es die Seite nicht
      { key: 'geteilte-bereiche', label: 'Geteilte Bereiche', icon: 'share', area: null, path: 'einstellungen/freigaben', query: null, accountOnly: true },
    ],
  },
];

/** Wörter, unter denen man eine Funktion ebenfalls sucht. Sie stehen nirgends, sie helfen nur beim Finden. */
const TERMS: Readonly<Record<string, string>> = {
  'finance-overview': 'Finanzen Geld',
  'finance-transactions': 'Ausgaben Einnahmen Geld',
  'finance-contracts': 'Abonnements Versicherungen',
  'finance-goals': 'Sparen Geld',
  'household-uebersicht': 'Zuhause',
  'household-aufgaben': 'Routinen Putzplan',
  'household-einkaufen': 'Einkaufslisten Einkaufsliste',
  'household-vorraete': 'Lebensmittel',
  'household-inventar': 'Garantie Wartung',
  'household-vertraege': 'Strom Internet Versicherungen',
  'household-einrichten': 'Zimmer',
  'organization-today': 'Planung',
  'organization-calendar': 'Termine',
  'organization-tasks': 'To-do',
  'travel-uebersicht': 'Reisen Urlaub',
  'travel-dokumente': 'Reisepass Ausweis',
  'travel-entdecken': 'Ideen Reiseziele',
  'personen-gruppen': 'Familie Mitglieder',
  'geteilte-bereiche': 'Freigaben Teilen',
};

export const DIRECTORY_ENTRIES: readonly DirectoryEntry[] = DIRECTORY.flatMap((group) => group.entries);
const BY_KEY = new Map(DIRECTORY_ENTRIES.map((entry) => [entry.key, entry]));
export const directoryEntry = (key: string): DirectoryEntry | undefined => BY_KEY.get(key);

/** Solange niemand etwas geändert hat: Einkauf, Kalender, Ausgaben, Reisen, Sparziele (Auftrag vom 29.12.2026). */
export const DEFAULT_FAVORITES: readonly string[] = ['household-einkaufen', 'organization-calendar', 'finance-transactions', 'travel-uebersicht', 'finance-goals'];

/** Adresse in App oder Demo; `''` ist die Startseite. */
export function appPath(path: string, demo: boolean): string {
  return `${demo ? '/demo' : ''}${path ? `/${path}` : demo ? '' : '/'}`;
}

/** Welche Funktion zeigt diese Adresse? `null` auf Heute, Alles und unbekannten Seiten. */
export function entryForUrl(url: string): DirectoryEntry | null {
  const [rawPath, query = ''] = url.split('#')[0].split('?');
  const path = rawPath.replace(/^\/demo(?=\/|$)/, '').replace(/^\/+|\/+$/g, '');
  const travel = travelSectionFor(url);
  if (travel !== null) return directoryEntry(`travel-${travel || 'uebersicht'}`) ?? null;
  const here = DIRECTORY_ENTRIES.filter((entry) => entry.path === path);
  const params = new URLSearchParams(query);
  return here.find((entry) => entry.query && Object.entries(entry.query).every(([name, value]) => params.get(name) === value)) ?? here[0] ?? null;
}

export type PrimaryTarget = 'today' | 'plan' | 'all';
/** Hauptziel zur Adresse: Bereichsseiten samt Kalender gehören zu „Alles“. `exact` = man ist genau dort. */
export function primaryForUrl(url: string): { target: PrimaryTarget; exact: boolean } {
  const path = url.split(/[?#]/)[0].replace(/^\/demo(?=\/|$)/, '').replace(/^\/+|\/+$/g, '');
  if (!path) return { target: 'today', exact: true };
  if (path === 'plan') return { target: 'plan', exact: true };
  if (path === 'alles') return { target: 'all', exact: true };
  return { target: 'all', exact: false };
}

/** Das Verzeichnis, wie es hier gilt: in der Demo ohne die Seiten, die ein Konto brauchen. */
export function directoryFor(demo: boolean): readonly DirectoryGroup[] {
  return demo ? DIRECTORY.map((group) => ({ ...group, entries: group.entries.filter((entry) => !entry.accountOnly) })) : DIRECTORY;
}

const startsWord = (text: string, q: string): boolean => {
  const low = text.toLocaleLowerCase('de');
  return low.startsWith(q) || low.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(q));
};

/** Funktionen, deren Name (oder ein Wort darin) mit der Eingabe beginnt, danach die über verwandte Wörter gefundenen. */
export function findEntries(query: string, demo = false): DirectoryEntry[] {
  const q = query.trim().toLocaleLowerCase('de');
  if (!q) return [];
  const all = directoryFor(demo).flatMap((group) => group.entries);
  const named = all.filter((entry) => startsWord(entry.label, q));
  return [...named, ...all.filter((entry) => !named.includes(entry) && startsWord(TERMS[entry.key] ?? '', q))];
}
