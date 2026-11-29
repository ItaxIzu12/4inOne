import { GoalRates, SavingsGoal } from '../data/private-finance-api.service';

/**
 * Sparziele: benötigte Monatsrate bis zum Zieltermin — dieselbe Rechnung wie `backend/finanzen/calculation.py`
 * savings_rates: fehlender Betrag / Monate bis einschließlich Zielmonat, auf Cent **aufgerundet**; Termin vorbei = der
 * ganze Rest; erreicht/archiviert oder ohne Termin: keine benötigte Rate. Fortschritt abgerundet, höchstens 100 %.
 */
export function goalRates(goal: Pick<SavingsGoal, 'target_amount' | 'current_amount' | 'target_date' | 'status' | 'monthly_amount'>, today = new Date()): GoalRates {
  const target = Number(goal.target_amount), current = Number(goal.current_amount);
  const missing = Math.max(0, Math.round((target - current) * 100) / 100);
  let monthsLeft: number | null = null, required: number | null = null;
  if (goal.target_date && missing > 0 && goal.status !== 'COMPLETED' && goal.status !== 'ARCHIVED') {
    const ty = Number(goal.target_date.slice(0, 4)), tm = Number(goal.target_date.slice(5, 7));
    monthsLeft = Math.max(0, (ty - today.getFullYear()) * 12 + tm - (today.getMonth() + 1) + 1);
    required = monthsLeft === 0 ? missing : Math.ceil(Math.round((missing / monthsLeft) * 1e6) / 1e4) / 100;
  }
  const planned = goal.monthly_amount === null ? null : Number(goal.monthly_amount);
  return {
    missing: missing.toFixed(2), months_left: monthsLeft, required_monthly: required === null ? null : required.toFixed(2),
    on_track: required === null || planned === null ? null : planned >= required,
    percent: target > 0 ? Math.min(100, Math.floor((current * 100) / target + 1e-9)) : 0,
  };
}
