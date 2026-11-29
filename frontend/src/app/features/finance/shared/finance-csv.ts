import { FinanceCategory, FinanceTransaction } from '../data/private-finance-api.service';

/** Zeichen, mit denen Tabellenprogramme eine Zelle als Formel lesen (wie `backend/finanzen/reports.py` _FORMULA_START). */
const FORMULA_START = ['=', '+', '-', '@', '\t', '\r'];

/** Textzelle gegen Formel-Injektion schützen: führendes ' (Excel/LibreOffice zeigen den Text, werten nichts aus). */
export function safeCell(value: string): string {
  return FORMULA_START.some((c) => value.trimStart().startsWith(c)) ? `'${value}` : value;
}

function quote(value: string): string {
  return /[";\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const TYPE: Record<FinanceTransaction['type'], string> = { EXPENSE: 'Ausgabe', INCOME: 'Einnahme', REFUND: 'Erstattung' };

/** Gleiches Format wie der Server-Export (`transactions/export/`): Semikolon, BOM, Betrag mit Komma. */
export function transactionsCsv(rows: readonly FinanceTransaction[], categories: readonly FinanceCategory[], today = new Date().toLocaleDateString('sv-SE')): string {
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const lines = [['Datum', 'Art', 'Kategorie', 'Text', 'Betrag (EUR)', 'Status', 'Herkunft'].join(';')];
  for (const t of [...rows].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)) {
    lines.push([
      t.date, TYPE[t.type], quote(safeCell(names.get(t.category) ?? '')), quote(safeCell(t.note ?? '')),
      Number(t.amount).toFixed(2).replace('.', ','), t.date > today ? 'Geplant' : 'Gebucht', t.source === 'RULE' ? 'Aus einer wiederkehrenden Zahlung' : 'Von Hand',
    ].join(';'));
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

/** Datei im Browser speichern (Export), ohne die Seite zu verlassen. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
