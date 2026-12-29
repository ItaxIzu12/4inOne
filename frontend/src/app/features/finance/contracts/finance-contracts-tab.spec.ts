import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { DEMO_MODE } from '../../../core/demo-context';
import { AutoLinksApi } from '../../../shared/features/connections/auto-links-api.service';
import { FolderEntryDto } from '../../household/data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../../household/data/household-data-provider';
import { PrivateFinanceApi, RuleOccurrence } from '../data/private-finance-api.service';
import { FINANCE_CONTEXT } from '../finance-context';
import { FinanceContractsTab } from './finance-contracts-tab';

const contract: FolderEntryDto = {
  id: 'demo-contract-1',
  kind: 'vertrag',
  name: 'Zeitschrift',
  provider: 'Verlag',
  category: 'Abo',
  status: 'ACTIVE',
  effective_status: 'ACTIVE',
  notes: '',
  cost: '9.90',
  billing_cycle: 'MONTHLY',
  monthly_equivalent: '9.90',
  start_date: null,
  end_date: null,
  notice_period_days: null,
  cancellation_deadline: null,
  auto_renewal: false,
  purchase_date: null,
  warranty_end_date: null,
  maintenance_interval_months: null,
  maintenance_due_date: null,
  last_maintenance: null,
  model: '',
  room: '',
  deadlines: [],
};

function setup(entries: FolderEntryDto[] = []) {
  const household = {
    getFolder: vi.fn(() => of(entries)),
    createFolderEntry: vi.fn(() => of(contract)),
    updateFolderEntry: vi.fn(() => of(contract)),
    deleteFolderEntry: vi.fn(() => of(undefined)),
  };
  const finance = { rules: () => of([]), occurrences: () => of([]) };
  const context = { load: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: DEMO_MODE, useValue: true },
      { provide: HAUSHALT_DATA_PROVIDER, useValue: household },
      { provide: PrivateFinanceApi, useValue: finance },
      { provide: AutoLinksApi, useValue: { states: () => of([]) } },
      { provide: FINANCE_CONTEXT, useValue: context },
    ],
  });
  const fixture = TestBed.createComponent(FinanceContractsTab);
  fixture.detectChanges();
  return { fixture, tab: fixture.componentInstance, element: fixture.nativeElement as HTMLElement, household, context };
}

describe('Verträge & Abos', () => {
  it.each([false, true])('hat keine doppelte Anlegen-Aktion in der Liste (Verträge vorhanden: %s)', (hasContracts) => {
    const { element } = setup(hasContracts ? [contract] : []);
    const actions = Array.from(element.querySelectorAll('button'));
    expect(actions.some((button) => button.textContent?.trim() === 'Vertrag hinzufügen')).toBe(false);
    expect(element.textContent).toContain(hasContracts ? contract.name : 'Noch kein Vertrag');
  });

  it('verlinkt den konkreten Vertrag im Haushaltsordner', () => {
    const { element } = setup([contract]);
    const href = element.querySelector('a.ct-link')?.getAttribute('href');
    const url = new URL(href ?? '', 'http://localhost');
    expect(url.pathname).toBe('/demo/haushalt');
    expect(url.searchParams.get('vertrag')).toBe(contract.id);
    expect(url.hash).toBe('#haushalt-vertrag-demo-contract-1');
  });

  it('erklärt am Vertrag und im Dialog, wer den Betrag sehen kann', () => {
    const otherContract = { ...contract, id: 2, name: 'Internet', cost: null, cost_visible: false };
    const { element, fixture, tab } = setup([contract, otherContract]);
    const scopes = Array.from(element.querySelectorAll('.ct-item app-scope-note'));
    expect(scopes[0].textContent).toContain('Betrag nur für dich sichtbar');
    expect(scopes[1].textContent).toContain('Betrag für dich ausgeblendet');

    tab.edit(otherContract);
    fixture.detectChanges();
    const notice = element.querySelector('[role="dialog"] app-scope-note');
    expect(notice?.textContent).toContain('Erwachsene in deinem Haushalt sehen die Vertragsdetails.');
    expect(notice?.textContent).toContain('Der Betrag ist für dich ausgeblendet.');
  });

  it('zeigt die früheste offene Zahlung des Vertrags und überspringt erledigte Zahlungen', () => {
    const { fixture, tab, element } = setup([contract]);
    tab.rules.set([{
      id: 7, title: contract.name, type: 'EXPENSE', amount: '9.90', currency: 'EUR', category: null,
      frequency: 'MONTHLY', anchor_date: '2026-10-01', end_date: null, active: true, note: '',
      source_type: 'CONTRACT', source_id: contract.id,
    }]);
    const occurrence = (date: string, status: RuleOccurrence['status'], rule = 7): RuleOccurrence => ({
      rule, title: contract.name, type: 'EXPENSE', category: null, date, amount: '9.90', status,
      transaction: null, source_type: 'CONTRACT', source_id: contract.id,
    });
    tab.occurrences.set([
      occurrence('2027-02-01', 'planned'),
      occurrence('2026-10-01', 'booked'),
      occurrence('2026-11-01', 'skipped'),
      occurrence('2026-11-15', 'due', 8),
      occurrence('2026-12-01', 'due'),
    ]);
    fixture.detectChanges();

    expect(tab.nextPayment(contract)?.date).toBe('2026-12-01');
    expect(element.querySelector('.ct-facts')?.textContent).toContain('Nächste Zahlung');
    expect(element.querySelector('.ct-facts')?.textContent).toContain(tab.date('2026-12-01'));
  });

  it('erklärt ungültige Vertragsdaten vor dem Speichern', () => {
    const { tab, household } = setup();
    tab.edit(null);
    tab.patch('cost', '-2');
    tab.patch('start', '2027-01-01');
    tab.patch('end', '2026-12-31');
    tab.save();

    expect(tab.errors()).toMatchObject({
      name: 'Gib dem Vertrag einen Namen.',
      cost: 'Bitte einen gültigen Betrag eingeben.',
      end_date: 'Das Ende darf nicht vor dem Beginn liegen.',
    });
    expect(household.createFolderEntry).not.toHaveBeenCalled();
    expect(tab.dialogOpen()).toBe(true);
  });

  it('legt einen Vertrag an, normalisiert den Betrag und aktualisiert Finanzen', () => {
    const { tab, household, context } = setup();
    tab.edit(null);
    tab.patch('name', ' Zeitschrift ');
    tab.patch('cost', '9,90');
    tab.save();

    expect(household.createFolderEntry).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'vertrag', name: 'Zeitschrift', cost: '9.90',
    }), expect.any(String)); // Schlüssel gegen doppeltes Anlegen
    expect(tab.dialogOpen()).toBe(false);
    expect(context.load).toHaveBeenCalledOnce();
  });

  it('behält bei einem Fehler den Entwurf und speichert beim erneuten Versuch', () => {
    const { tab, household } = setup([contract]);
    household.updateFolderEntry.mockReturnValueOnce(throwError(() => ({ error: { detail: 'Bitte erneut versuchen.' } })));
    tab.edit(contract);
    tab.patch('name', 'Magazin');
    tab.save();

    expect(tab.errors()['form']).toBe('Bitte erneut versuchen.');
    expect(tab.draft().name).toBe('Magazin');
    expect(tab.dialogOpen()).toBe(true);
    expect(tab.busy()).toBe(false);

    tab.save();
    expect(household.updateFolderEntry).toHaveBeenLastCalledWith(contract.id, expect.objectContaining({ name: 'Magazin' }));
    expect(tab.dialogOpen()).toBe(false);
  });

  it('löscht den ausgewählten Vertrag und aktualisiert die Übersicht', () => {
    const { tab, household, context } = setup([contract]);
    tab.edit(contract);
    tab.remove();

    expect(household.deleteFolderEntry).toHaveBeenCalledWith(contract.id);
    expect(tab.dialogOpen()).toBe(false);
    expect(tab.notice()).toContain('Bestätigte Transaktionen bleiben erhalten.');
    expect(context.load).toHaveBeenCalledOnce();
  });
});
