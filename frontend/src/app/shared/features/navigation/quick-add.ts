import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import type { IconName } from '../../ui/icons/app-icon';
import { appPath } from './directory';

/** Formulare hinter „+“: führt zum bestehenden Formular des Bereichs (?neu=…), keine eigenen Formulare. */
export interface QuickAddItem {
  kind: 'expense' | 'task' | 'event' | 'note' | 'shopping' | 'trip';
  label: string;
  icon: IconName;
  tone: 'finance' | 'organisation' | 'household' | 'travel';
  path: string;
  query: Record<string, string>;
}

const ITEMS: readonly QuickAddItem[] = [
  { kind: 'expense', label: 'Transaktion', icon: 'finance', tone: 'finance', path: 'finanzen', query: { tab: 'transactions', neu: 'buchung' } },
  { kind: 'task', label: 'Aufgabe', icon: 'check-circle', tone: 'organisation', path: 'organisation', query: { tab: 'tasks', neu: 'aufgabe' } },
  { kind: 'event', label: 'Termin', icon: 'calendar', tone: 'organisation', path: 'organisation', query: { neu: 'termin' } },
  { kind: 'note', label: 'Notiz', icon: 'file-text', tone: 'organisation', path: 'organisation', query: { tab: 'notes', neu: 'notiz' } },
  { kind: 'shopping', label: 'Einkauf', icon: 'basket', tone: 'household', path: 'haushalt', query: { tab: 'einkaufen', neu: 'artikel' } },
  { kind: 'trip', label: 'Reise', icon: 'travel', tone: 'travel', path: 'reisen', query: { neu: 'reise' } },
];

export function quickAddItems(demo: boolean): QuickAddItem[] {
  return ITEMS.map((item) => ({ ...item, path: appPath(item.path, demo) }));
}

/** Schon Eingegebenes auf dem Weg ins Formular des Bereichs („Alle Angaben“). Nur im Speicher, nie in der Adresse. */
export interface QuickAddDraft {
  title?: string;
  body?: string;
  amount?: string;
  category?: string;
  date?: string;
  time?: string;
  endTime?: string;
  quantity?: string;
  list?: string;
}

/** Auswahl hinter „+“ offen? Eine Stelle, damit auch die Startseite sie öffnen kann; gezeichnet wird sie von der Hülle. */
@Injectable({ providedIn: 'root' })
export class QuickAdd {
  readonly open = signal(false);
  /** Vorgewählte Art, solange der Dialog offen ist: „Aufgabe hinzufügen“ öffnet gleich das kurze Formular. */
  readonly preset = signal<'task' | null>(null);
  start(kind: 'task'): void {
    this.preset.set(kind);
    this.open.set(true);
  }
  /** Übergabe an das Formular, das als Nächstes über ?neu=… aufgeht */
  private draft: QuickAddDraft | null = null;
  handOver(draft: QuickAddDraft | null): void {
    this.draft = draft;
  }
  /** Genau einmal: Das nächste neue Formular beginnt wieder leer. */
  takeDraft(): QuickAddDraft | null {
    const draft = this.draft;
    this.draft = null;
    return draft;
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
