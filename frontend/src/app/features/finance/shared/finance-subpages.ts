import type { IconName } from '../../../shared/ui/icons/app-icon';
import type { FinanceTab } from '../finance-context';

/**
 * Die fünf Unterseiten von Finanzen (?tab=…) – eine Quelle für die Reiterleiste im Bereich und das Untermenü der
 * Seitenleiste (app-shell, 18.12.2026).
 */
export const FINANCE_SUBPAGES: readonly { key: FinanceTab; label: string; short?: string; icon: IconName }[] = [
  { key: 'overview', label: 'Übersicht', icon: 'home' },
  { key: 'transactions', label: 'Transaktionen', icon: 'list' },
  { key: 'contracts', label: 'Verträge & Abos', short: 'Verträge', icon: 'file-text' },
  { key: 'budgets', label: 'Budgets', icon: 'bars' },
  { key: 'goals', label: 'Sparziele', icon: 'piggy' },
];
