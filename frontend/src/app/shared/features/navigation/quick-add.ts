import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import type { IconName } from '../../ui/icons/app-icon';
import { appPath } from './directory';

/** Formulare hinter „+“: führt zum bestehenden Formular des Bereichs (?neu=…), keine eigenen Formulare. */
export interface QuickAddItem {
  label: string;
  icon: IconName;
  tone: 'finance' | 'organisation' | 'household' | 'travel';
  path: string;
  query: Record<string, string>;
}

const ITEMS: readonly QuickAddItem[] = [
  { label: 'Transaktion', icon: 'finance', tone: 'finance', path: 'finanzen', query: { tab: 'transactions', neu: 'buchung' } },
  { label: 'Aufgabe', icon: 'check-circle', tone: 'organisation', path: 'organisation', query: { tab: 'tasks', neu: 'aufgabe' } },
  { label: 'Termin', icon: 'calendar', tone: 'organisation', path: 'organisation', query: { neu: 'termin' } },
  { label: 'Notiz', icon: 'file-text', tone: 'organisation', path: 'organisation', query: { tab: 'notes', neu: 'notiz' } },
  { label: 'Einkauf', icon: 'basket', tone: 'household', path: 'haushalt', query: { tab: 'einkaufen', neu: 'artikel' } },
  { label: 'Reise', icon: 'travel', tone: 'travel', path: 'reisen', query: { neu: 'reise' } },
];

export function quickAddItems(demo: boolean): QuickAddItem[] {
  return ITEMS.map((item) => ({ ...item, path: appPath(item.path, demo) }));
}

/** Auswahl hinter „+“ offen? Eine Stelle, damit auch die Startseite sie öffnen kann; gezeichnet wird sie von der Hülle. */
@Injectable({ providedIn: 'root' })
export class QuickAdd {
  readonly open = signal(false);
  /** Vorgewählte Art, solange der Dialog offen ist: „Aufgabe hinzufügen“ fragt nicht erst, was es wird. */
  readonly preset = signal<'task' | null>(null);
  start(kind: 'task'): void {
    this.preset.set(kind);
    this.open.set(true);
  }
  /** Zuletzt über „+“ erfasst oder zurückgenommen; offene Seiten laden daraufhin neu (onCaptured). */
  readonly captured = signal<{ area: QuickAddItem['tone'] } | null>(null);
}

/** Seite, die schon offen ist, lädt neu, sobald über „+“ etwas in einem dieser Bereiche entstanden ist. Im Konstruktor aufrufen. */
export function onCaptured(areas: readonly QuickAddItem['tone'][], reload: () => void): void {
  const captured = inject(QuickAdd).captured;
  const before = untracked(captured);
  effect(() => {
    const now = captured();
    if (now && now !== before && areas.includes(now.area)) untracked(reload);
  });
}
