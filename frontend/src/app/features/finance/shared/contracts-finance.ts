import { FolderEntryDto } from '../../household/data/household-api.service';
import { RuleFrequency } from '../data/private-finance-api.service';

/**
 * Verträge & Abos in Finanzen (D27) — dieselbe Rechnung wie `backend/finanzen/contracts.py`: normalisierte Kosten
 * (nur Anzeige, FCS § 6.3), Zahlungsrhythmus und ob ein Vertrag am Enddatum ausläuft.
 */
export const CONTRACT_FREQUENCY: Record<FolderEntryDto['billing_cycle'], RuleFrequency> = {
  MONTHLY: 'MONTHLY', QUARTERLY: 'QUARTERLY', YEARLY: 'YEARLY', ONE_TIME: 'ONCE',
};
const MONTHS: Partial<Record<FolderEntryDto['billing_cycle'], number>> = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 };

/** Kaufmännisch auf Cent (ROUND_HALF_UP wie im Backend), ohne Gleitkomma-Ausreißer bei x,xx5. */
export function roundCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function yearlyCost(entry: Pick<FolderEntryDto, 'cost' | 'billing_cycle'>): number | null {
  const months = MONTHS[entry.billing_cycle];
  if (!months || entry.cost === null || entry.cost === undefined) return null;
  return roundCents((Number(entry.cost) * 12) / months);
}

export function monthlyCost(entry: Pick<FolderEntryDto, 'cost' | 'billing_cycle'>): number | null {
  const yearly = yearlyCost(entry);
  return yearly === null ? null : roundCents(yearly / 12);
}

/** Läuft am Enddatum aus: gekündigt/beendet oder ohne automatische Verlängerung. */
export function runsOut(entry: Pick<FolderEntryDto, 'end_date' | 'auto_renewal' | 'status' | 'effective_status'>): boolean {
  return !!entry.end_date && (['CANCELLED', 'ENDED'].includes(entry.status) || ['CANCELLED', 'ENDED'].includes(entry.effective_status) || !entry.auto_renewal);
}

/** Zählt für die laufenden Kosten (gekündigt läuft bis zum Ende weiter). */
export function isRunningContract(entry: Pick<FolderEntryDto, 'effective_status'>): boolean {
  return ['ACTIVE', 'EXPIRING', 'CANCELLED'].includes(entry.effective_status);
}

export interface ContractTotals {
  monthly: number;
  yearly: number;
  oneTime: number;
  running: number;
  hiddenCosts: number;
}

export function contractTotals(entries: readonly FolderEntryDto[]): ContractTotals {
  let yearly = 0, oneTime = 0, running = 0, hidden = 0;
  for (const e of entries) {
    if (e.cost_visible === false) hidden++;
    if (!isRunningContract(e)) continue;
    running++;
    const y = yearlyCost(e);
    if (y !== null) yearly += y;
    if (e.billing_cycle === 'ONE_TIME' && e.cost !== null) oneTime += Number(e.cost);
  }
  return { monthly: roundCents(yearly / 12), yearly: roundCents(yearly), oneTime: roundCents(oneTime), running, hiddenCosts: hidden };
}

/** Preis an einem Tag: ab `next_cost_from` der angekündigte neue Preis (wie haushalt.services.cost_on). */
export function costOnDay(entry: Pick<FolderEntryDto, 'cost' | 'next_cost' | 'next_cost_from'>, day: string): string | null {
  return entry.next_cost && entry.next_cost_from && day >= entry.next_cost_from ? entry.next_cost : entry.cost;
}
