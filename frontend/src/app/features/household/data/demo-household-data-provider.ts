import { AttachmentItem } from '../../../shared/features/attachments/attachment-field';
import { Injectable, inject } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { map } from 'rxjs/operators';
import { HttpErrorResponse } from '@angular/common/http';
import { DemoHomeMasterData } from './demo-masterdata';
import { DemoPrivateFinanceApi } from '../../finance/data/demo-private-finance-api';
import { FinanceTransaction, PrivateFinanceApi } from '../../finance/data/private-finance-api.service';
import {
  HaushaltOverviewDto,
  CompleteShoppingResult,
  FolderEntryDto,
  FolderEntryInput,
  Id,
  ItemSuggestionDto,
  MemberLoadDto,
  SectionKey,
  ShoppingItemDto,
  ShoppingItemPatch,
  ShoppingListDto,
  ShoppingListInput,
  ShoppingMemberDto,
  ShoppingOverviewDto,
  RoutineStatsDto,
  TaskDto,
  TaskInput,
  TaskWeekStatsDto,
  TaskEntryKind,
  TaskHistoryEntryDto,
  TaskListStatus,
  UpcomingDeadlineDto,
} from './household-api.service';
import { HaushaltDataProvider } from './household-data-provider';
import { afterCompletion, calendarDates, isRecurring, nextCalendar, plusDays } from '../shared/recurrence-logic';
import { SECTIONS, addDaysIso, addMonthsIso, daysUntil, guessSectionDemo, todayIso } from '../shared/household-logic';
import { UPCOMING_DAYS, cancellationDeadline, computeContractStatus, isRunning, monthlyEquivalent, termOutdated } from '../shared/contracts-logic';

// Sicherheitskritisch wie demo-private-finance-api.ts: diese Datei
// importiert KEINEN HttpClient. Einzige Abhängigkeit sind die privaten
// Demo-Finanzen derselben Routengruppe — dorthin bucht der Einkauf in der
// Demo, genau wie im Backend in die PRIVATEN Finanzen der Person, die
// eingekauft hat (ADR-001). Der Konstruktor prüft, dass es wirklich die
// Demo-Implementierung ist; eine Fehlregistrierung in app.routes.ts fällt
// dadurch sofort auf, statt stillschweigend echte Daten zu schreiben.

// Dieselben Personen wie überall in der Demo: Sophie (du) und Max im Haushalt; Lena ist eine Freundin, nicht im Haushalt.
const SOPHIE: MemberLoadDto = { user_id: 'demo-member-sophie', name: 'Sophie', points: 0, count: 0 };
const MAX: MemberLoadDto = { user_id: 'demo-member-max', name: 'Max', points: 0, count: 0 };
const MEMBERS = [SOPHIE, MAX];
const memberName = (id: Id | null) => MEMBERS.find((m) => m.user_id === id)?.name ?? null;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const DEMO_DEFAULT_PRICE = 3.5;
// „Lebensmittel“ in demo-private-finance-api.ts CATEGORIES.
const DEMO_GROCERIES_CATEGORY = 2;

const DEFAULT_LIST = 'demo-list-1';

function item(
  id: string,
  name: string,
  section: SectionKey,
  quantity = '',
  extra: Partial<ShoppingItemDto> = {},
): ShoppingItemDto {
  const checked = extra.is_checked ?? false;
  return {
    id,
    shopping_list: DEFAULT_LIST,
    name,
    quantity,
    notes: '',
    section,
    is_checked: checked,
    checked_at: checked ? hoursAgo(1) : null,
    checked_by_name: checked ? 'Sophie' : null,
    added_by_name: 'Sophie',
    created_at: hoursAgo(30),
    updated_at: hoursAgo(30),
    ...extra,
  };
}

/** Kurzform für die weiteren Demo-Listen. */
function listItems(list: string, rows: [string, SectionKey, string, boolean?][]): ShoppingItemDto[] {
  return rows.map(([name, section, quantity, checked], index) =>
    item(`${list}-item-${index + 1}`, name, section, quantity, { shopping_list: list, is_checked: !!checked }),
  );
}

function task(partial: Partial<TaskDto> & Pick<TaskDto, 'id' | 'title'>): TaskDto {
  return {
    assigned_to: SOPHIE.user_id,
    assigned_to_name: SOPHIE.name,
    description: '',
    status: 'open',
    due_date: null,
    due_time: null,
    recurrence: null,
    recurrence_days: null,
    recurrence_months: null,
    effort: 1,
    room: '',
    duration_minutes: null,
    priority: 'mittel',
    rotate: false,
    rotation_member_ids: [],
    is_paused: false,
    streak: null,
    is_done: false,
    is_overdue: false,
    last_done_at: null,
    last_done_by_name: null,
    ...partial,
  };
}

/** Gespeichert werden nur Eingaben; Status, Kündigungstag und Fristen berechnet folderEntry() beim Lesen. */
type StoredEntry = FolderEntryInput & { id: Id; created_at: string; updated_at: string };

const BLANK: Omit<FolderEntryInput, 'kind' | 'name'> = {
  provider: '',
  category: '',
  status: 'ACTIVE',
  notes: '',
  cost: null,
  billing_cycle: 'MONTHLY',
  start_date: null,
  end_date: null,
  notice_period_days: null,
  notice_period_months: null,
  auto_renewal: false,
  contract_number: '',
  purchase_date: null,
  warranty_end_date: null,
  maintenance_interval_months: null,
  maintenance_due_date: null,
  last_maintenance: null,
  model: '',
  room: '',
};

function contract(id: string, name: string, provider: string, extra: Partial<FolderEntryInput>): StoredEntry {
  return { ...BLANK, id, kind: 'vertrag', name, provider, created_at: hoursAgo(900), updated_at: hoursAgo(48), ...extra };
}

function device(
  id: string,
  name: string,
  provider: string,
  model: string,
  room: FolderEntryInput['room'],
  extra: Partial<FolderEntryInput>,
): StoredEntry {
  return { ...BLANK, id, kind: 'geraet', name, provider, model, room, created_at: hoursAgo(900), updated_at: hoursAgo(72), ...extra };
}

@Injectable()
export class DemoHaushaltDataProvider implements HaushaltDataProvider {
  private readonly finanzen = inject(PrivateFinanceApi);

  private nextId = 1;
  private lists: Omit<ShoppingListDto, 'item_count' | 'checked_count'>[] = [
    { id: DEFAULT_LIST, name: 'Wocheneinkauf', description: 'Unser regelmäßiger Wocheneinkauf für den Haushalt.', icon: 'wagen', archived: false, created_at: '2024-04-12T10:00:00Z', updated_at: hoursAgo(2), created_by_name: 'Sophie' },
    { id: 'demo-list-2', name: 'Drogerie', description: 'Pflege und Bad.', icon: 'drogerie', archived: false, created_at: '2024-05-02T10:00:00Z', updated_at: hoursAgo(26), created_by_name: 'Sophie' },
    { id: 'demo-list-3', name: 'Baumarkt', description: 'Für das Kinderzimmer.', icon: 'baumarkt', archived: false, created_at: '2024-06-20T10:00:00Z', updated_at: hoursAgo(72), created_by_name: 'Max' },
    { id: 'demo-list-4', name: 'Getränke', description: '', icon: 'getraenke', archived: false, created_at: '2024-07-01T10:00:00Z', updated_at: hoursAgo(5), created_by_name: 'Max' },
    { id: 'demo-list-5', name: 'Party / Gäste', description: 'Grillabend am Samstag.', icon: 'party', archived: false, created_at: '2024-08-15T10:00:00Z', updated_at: hoursAgo(48), created_by_name: 'Sophie' },
  ];
  private items: ShoppingItemDto[] = [
    item('demo-item-1', 'Bananen', 'obst_gemuese', '1 kg'),
    item('demo-item-2', 'Vollkornbrot', 'backwaren', '1 Stück'),
    item('demo-item-3', 'Milch', 'kuehlregal', '2 l'),
    item('demo-item-4', 'Joghurt', 'kuehlregal', '4 Becher'),
    item('demo-item-5', 'Nudeln', 'vorrat', '500 g'),
    item('demo-item-6', 'Spülmittel', 'haushalt'),
    item('demo-item-7', 'Äpfel', 'obst_gemuese', '1 kg', { is_checked: true, added_by_name: 'Max', created_at: hoursAgo(20) }),
    item('demo-item-8', 'Tomaten', 'obst_gemuese', '500 g', { is_checked: true, created_at: hoursAgo(2) }),
    item('demo-item-9', 'Paprika (rot)', 'obst_gemuese', '3 Stück', { added_by_name: 'Max', created_at: hoursAgo(5) }),
    item('demo-item-10', 'Käse (Gouda)', 'kuehlregal', '250 g'),
    item('demo-item-11', 'Brötchen', 'backwaren', '6 Stück', { created_at: hoursAgo(24) }),
    ...listItems('demo-list-2', [
      ['Zahnpasta', 'drogerie', '2 Stück', true], ['Duschgel', 'drogerie', '1 Stück', true], ['Shampoo', 'drogerie', '1 Stück', true],
      ['Deo', 'drogerie', '1 Stück'], ['Wattepads', 'drogerie', '1 Packung'], ['Taschentücher', 'drogerie', '1 Packung'],
      ['Handseife', 'drogerie', '1 Stück'], ['Sonnencreme', 'drogerie', '1 Stück'], ['Pflaster', 'drogerie', '1 Packung'],
    ]),
    ...listItems('demo-list-3', [
      ['Schrauben 4×40', 'sonstiges', '1 Packung', true], ['Dübel 6 mm', 'sonstiges', '20 Stück'], ['Wandfarbe weiß', 'sonstiges', '10 l'],
      ['Abdeckfolie', 'sonstiges', '1 Rolle'], ['Malerkrepp', 'sonstiges', '2 Rollen'], ['Pinselset', 'sonstiges', '1 Stück'],
      ['Glühbirne E27', 'haushalt', '2 Stück'],
    ]),
    ...listItems('demo-list-4', [
      ['Mineralwasser', 'getraenke', '2 Kisten', true], ['Apfelschorle', 'getraenke', '1 Kiste', true], ['Orangensaft', 'getraenke', '2 l', true],
      ['Hafermilch', 'getraenke', '2 l', true], ['Eistee', 'getraenke', '1,5 l', true], ['Kaffee', 'vorrat', '500 g', true],
    ]),
    ...listItems('demo-list-5', [
      ['Grillwürstchen', 'fleisch_fisch', '12 Stück'], ['Grillkäse', 'kuehlregal', '4 Stück'], ['Baguette', 'backwaren', '2 Stück'],
      ['Kartoffelsalat', 'kuehlregal', '1 kg'], ['Chips', 'vorrat', '3 Tüten'], ['Salzstangen', 'vorrat', '2 Tüten'],
      ['Ketchup', 'vorrat', '1 Flasche'], ['Limonade', 'getraenke', '6 Flaschen'], ['Eiswürfel', 'tiefkuehl', '2 Beutel'],
      ['Servietten', 'haushalt', '1 Packung'], ['Pappteller', 'haushalt', '30 Stück'], ['Becher', 'haushalt', '30 Stück'],
    ]),
  ];
  private memory: ItemSuggestionDto[] = [
    { id: 'demo-mem-1', name: 'Eier', section: 'kuehlregal', use_count: 9 },
    { id: 'demo-mem-2', name: 'Butter', section: 'kuehlregal', use_count: 8 },
    { id: 'demo-mem-3', name: 'Äpfel', section: 'obst_gemuese', use_count: 7 },
    { id: 'demo-mem-4', name: 'Kaffee', section: 'vorrat', use_count: 5 },
    { id: 'demo-mem-5', name: 'Toilettenpapier', section: 'haushalt', use_count: 4 },
    { id: 'demo-mem-6', name: 'Tomaten', section: 'obst_gemuese', use_count: 3 },
  ];
  // Wie im Backend (haushalt/services.py price_per_item): die Schätzung nutzt
  // nur den Betrag des Einkaufs selbst, nie die private Buchung — sonst würden
  // private Korrekturen einer Person den ganzen Haushalt beeinflussen.
  private trips: { amount: number; count: number }[] = [];

  private tasks: TaskDto[] = [
    task({ id: 'demo-task-1', title: 'Pflanzen gießen', description: 'Zimmerpflanzen und Balkon', recurrence: 'daily', recurrence_days: 1, due_date: addDaysIso(-1), is_overdue: true, room: 'wohnzimmer', duration_minutes: 10, priority: 'niedrig', streak: 0 }),
    task({ id: 'demo-task-2', title: 'Bad putzen', description: 'Waschbecken, Dusche, WC', recurrence: 'weekly', recurrence_days: 7, effort: 3, due_date: todayIso(), room: 'bad', duration_minutes: 20, streak: 4, category_id: 'demo-cat-reinigung' }),
    task({ id: 'demo-task-3', title: 'Müll rausbringen', description: 'Restmüll und Papier', recurrence: 'weekly', recurrence_days: 7, due_date: addDaysIso(1), room: 'aussen', duration_minutes: 5, priority: 'hoch', streak: 8 }),
    // Heute statt weit in der Zukunft: sonst wäre die einzige einmalige Demo-Aufgabe erst in 9 Tagen abhakbar
    // (siehe tasks-tab.ts notYetDue()) und ein Besuch der Demo könnte sie nie ausprobieren.
    task({ id: 'demo-task-4', title: 'Winterreifen-Termin vereinbaren', effort: 2, due_date: todayIso(), duration_minutes: 15, priority: 'hoch' }),
    task({ id: 'demo-task-5', title: 'Kühlschrank reinigen', effort: 2, due_date: addDaysIso(3), room: 'kueche', duration_minutes: 20, priority: 'niedrig' }),
    task({ id: 'demo-task-6', title: 'Bettwäsche wechseln', description: 'Alle Betten', recurrence: 'weekly', recurrence_days: 7, due_date: addDaysIso(4), room: 'schlafzimmer', duration_minutes: 15, assigned_to: null, assigned_to_name: null, streak: 3 }),
    // Weitere Routinen — erst ab morgen fällig, damit „Heute“ ruhig bleibt.
    task({ id: 'demo-task-7', title: 'Küche sauber halten', description: 'Arbeitsflächen, Spüle, Herd', recurrence: 'daily', recurrence_days: 1, due_date: addDaysIso(1), due_time: '20:00:00', room: 'kueche', duration_minutes: 15, streak: 12, last_done_at: hoursAgo(3), last_done_by_name: 'Sophie' }),
    task({ id: 'demo-task-8', title: 'Wäsche waschen', description: 'Bei Bedarf, mind. 1× täglich', recurrence: 'daily', recurrence_days: 1, due_date: addDaysIso(1), due_time: '22:00:00', room: 'waschkueche', duration_minutes: 10, category_id: 'demo-cat-waesche', assigned_to: MAX.user_id, assigned_to_name: MAX.name, streak: 5, last_done_at: hoursAgo(2), last_done_by_name: 'Max' }),
    task({ id: 'demo-task-9', title: 'Staubsaugen', description: 'Alle Wohnräume', recurrence: 'weekly', recurrence_days: 7, effort: 2, due_date: addDaysIso(2), room: 'alle', duration_minutes: 30, category_id: 'demo-cat-reinigung', assigned_to: MAX.user_id, assigned_to_name: MAX.name, streak: 6 }),
    task({ id: 'demo-task-10', title: 'Rauchmelder prüfen', description: 'Testknopf drücken', recurrence: 'monthly', recurrence_months: 1, due_date: addDaysIso(25), room: 'flur', duration_minutes: 5, assigned_to: MAX.user_id, assigned_to_name: MAX.name, streak: 3 }),
    // Home Phase 04: Beispiel „Nach Erledigung“ – zwei Monate nach dem letzten Putzen wieder dran
    task({ id: 'demo-task-11', title: 'Fenster putzen', description: 'Innen und außen', recurrence_mode: 'erledigung', recurrence_months: 2, category_id: 'demo-cat-reinigung', due_date: addDaysIso(12), room: 'alle', duration_minutes: 60, effort: 3, is_paused: true, streak: 0 }),
    task({ id: 'demo-task-12', title: 'Rasen mähen', description: 'Garten vorne und hinten', recurrence: 'weekly', recurrence_days: 7, due_date: addDaysIso(5), room: 'aussen', duration_minutes: 45, effort: 2, assigned_to: MAX.user_id, assigned_to_name: MAX.name, is_paused: true, streak: 0 }),
  ];
  private load: MemberLoadDto[] = [{ ...SOPHIE, points: 5, count: 3 }, { ...MAX, points: 4, count: 3 }];
  /** Verlauf der Demo (wie TaskCompletion) mit dem Vorher-Stand für „Rückgängig“. */
  private history: DemoEntry[] = [];
  private entrySeq = 1;

  private folder: StoredEntry[] = [
    contract('demo-folder-1', 'Hausratversicherung', 'Beispiel-Versicherung', {
      category: 'Versicherung', cost: '65.00', billing_cycle: 'MONTHLY', start_date: addMonthsIso(todayIso(), -20),
      end_date: addMonthsIso(todayIso(), 5), notice_period_months: 3, auto_renewal: true, contract_number: 'HR-2024-118',
    }),
    contract('demo-folder-9', 'Strom', 'Stadtwerke Beispielstadt', {
      category: 'Energie', cost: '84.00', start_date: addMonthsIso(todayIso(), -10), end_date: addDaysIso(48),
      notice_period_days: 30, auto_renewal: true, contract_number: '4711-0815', notes: 'Zählerstand jährlich melden',
    }),
    contract('demo-folder-10', 'Internet & Telefon', 'Beispiel-Telekom', {
      category: 'Internet', cost: '39.99', end_date: addMonthsIso(todayIso(), 9), notice_period_days: 90, auto_renewal: true,
      next_cost: '34.99', next_cost_from: addMonthsIso(todayIso().slice(0, 8) + '01', 3),
    }),
    contract('demo-folder-11', 'Handyvertrag Sophie', 'Beispiel-Mobil', {
      category: 'Mobilfunk', cost: '17.99', end_date: addMonthsIso(todayIso(), 14), notice_period_days: 30,
    }),
    contract('demo-folder-12', 'Streaming', 'Beispiel-Stream', { category: 'Abo', cost: '13.99' }),
    contract('demo-folder-13', 'Haftpflichtversicherung', 'Beispiel-Versicherung', {
      category: 'Versicherung', cost: '78.00', billing_cycle: 'YEARLY', end_date: addMonthsIso(todayIso(), 7),
      notice_period_months: 3, auto_renewal: true,
    }),
    device('demo-folder-2', 'Heizung', 'Vaillant', 'ecoTEC plus', 'flur', {
      category: 'Heizung', notes: 'Wartungsfirma: Beispiel GmbH', purchase_date: addMonthsIso(todayIso(), -50),
      maintenance_interval_months: 12, maintenance_due_date: addDaysIso(21), last_maintenance: addDaysIso(21 - 365), serial_number: 'DEMO-VA-48213',
    }),
    device('demo-folder-3', 'Waschmaschine', 'Bosch', 'Serie 6 (WGG244Z0CH)', 'bad', {
      category: 'Haushaltsgerät', purchase_date: addMonthsIso(todayIso(), -14), warranty_end_date: addMonthsIso(todayIso(), 10),
      maintenance_interval_months: 12, maintenance_due_date: addMonthsIso(todayIso(), 5), last_maintenance: addMonthsIso(todayIso(), -7),
    }),
    device('demo-folder-4', 'Kühlschrank', 'Samsung', 'RB7300', 'kueche', {
      category: 'Küche', purchase_date: addMonthsIso(todayIso(), -8), warranty_end_date: addMonthsIso(todayIso(), 16),
      maintenance_interval_months: 12, maintenance_due_date: addMonthsIso(todayIso(), 6),
    }),
    device('demo-folder-5', 'Geschirrspüler', 'Siemens', 'iQ300', 'kueche', {
      category: 'Küche', status: 'REPAIR', notes: 'Pumpe defekt – Techniker kommt.', purchase_date: addMonthsIso(todayIso(), -30),
      maintenance_interval_months: 6, maintenance_due_date: addDaysIso(12), last_maintenance: addDaysIso(12 - 182),
    }),
    device('demo-folder-6', 'Staubsauger', 'Dyson', 'V15 Detect', 'flur', {
      category: 'Reinigung', purchase_date: addMonthsIso(todayIso(), -11), warranty_end_date: addMonthsIso(todayIso(), 13),
      maintenance_interval_months: 6, maintenance_due_date: addMonthsIso(todayIso(), 4), last_maintenance: addMonthsIso(todayIso(), -2),
    }),
    device('demo-folder-7', 'Backofen', 'AEG', 'Serie 6000', 'kueche', {
      category: 'Küche', purchase_date: addMonthsIso(todayIso(), -10), warranty_end_date: addMonthsIso(todayIso(), 14),
    }),
    device('demo-folder-8', 'Kaffeemaschine', "De'Longhi", 'Magnifica S', 'kueche', {
      category: 'Küche', purchase_date: addMonthsIso(todayIso(), -22), warranty_end_date: addDaysIso(55),
      maintenance_interval_months: 3, maintenance_due_date: addDaysIso(48), last_maintenance: addDaysIso(48 - 91),
    }),
    device('demo-folder-14', 'Alter Trockner', 'Miele', 'T1', 'waschkueche', {
      category: 'Haushaltsgerät', status: 'RETIRED', purchase_date: '2014-03-01', warranty_end_date: '2016-03-01',
    }),
  ];

  /** Räume und Kategorien der Demo (Haushalt V2) — geteilt mit DemoHomeMasterDataApi. */
  private readonly master = inject(DemoHomeMasterData);

  constructor() {
    if (!(this.finanzen instanceof DemoPrivateFinanceApi)) {
      throw new Error('DemoHaushaltDataProvider darf nur zusammen mit DemoPrivateFinanceApi verwendet werden.');
    }
    // Wie Migration 0013: alte Raumschlüssel und Kategorietexte werden Verweise auf die Stammdaten.
    for (const t of this.tasks) t.room_id = this.master.roomByKey(t.room)?.id ?? null;
    for (const e of this.folder) {
      e.room_id = e.kind === 'geraet' ? (this.master.roomByKey(e.room)?.id ?? null) : null;
      e.category_id = this.master.categoryByName(e.kind, e.category)?.id ?? null;
    }
    this.master.usageOf = (kind, id) => {
      const same = (value: Id | null | undefined) => value != null && String(value) === String(id);
      if (kind === 'room') {
        return { tasks: this.tasks.filter((t) => same(t.room_id)).length, devices: this.folder.filter((e) => same(e.room_id)).length };
      }
      if (this.master.category(id)?.scope === 'aufgabe') return { tasks: this.tasks.filter((t) => same(t.category_id)).length };
      return {
        contracts: this.folder.filter((e) => e.kind === 'vertrag' && same(e.category_id)).length,
        devices: this.folder.filter((e) => e.kind === 'geraet' && same(e.category_id)).length,
      };
    };
  }

  // ---------- Stammdaten-Verweise (wie backend stammdaten.resolve_room / resolve_category) ----------

  /** Aufgabe mit aktuellem Raumnamen (Umbenennen wirkt sofort, wie in der API). */
  private taskOut(t: TaskDto): TaskDto {
    const r = this.master.room(t.room_id);
    return {
      ...t,
      is_overdue: !t.is_done && !!t.due_date && t.due_date < todayIso(),
      room_id: r?.id ?? null,
      room_name: r?.name ?? null,
      room_icon: r?.icon ?? null,
      room_archived: !!r?.is_archived,
      room: r ? ((r.legacy_key as TaskDto['room']) || '') : t.room === 'alle' ? 'alle' : '',
      ...this.phase04Fields(t),
    };
  }

  /** Home Phase 04: Modus, Kategorie, Archiv, Vorschau und jüngster Verlaufseintrag wie TaskSerializer. */
  private phase04Fields(t: TaskDto): Partial<TaskDto> {
    const mode = t.recurrence_mode ?? (t.recurrence_days || t.recurrence_months ? 'kalender' : '');
    const category = this.master.category(t.category_id);
    const last = this.history.filter((e) => e.task_id === t.id).at(-1);
    let next: string[] = [];
    if (mode && !t.is_done && !t.is_paused && t.due_date) {
      if (mode === 'kalender') {
        const start = t.recurrence_start ?? t.due_date;
        next = [t.due_date, ...calendarDates(start, t.rrule ?? '', t.recurrence_days, t.recurrence_months, plusDays(t.due_date, 1), 4)];
      } else {
        next = [t.due_date];
        while (next.length < 5) next.push(afterCompletion(next.at(-1)!, t.recurrence_days, t.recurrence_months));
      }
    }
    return {
      recurrence_mode: mode,
      rrule: t.rrule ?? '',
      recurrence_start: mode === 'kalender' ? (t.recurrence_start ?? t.due_date) : null,
      series_date: mode === 'kalender' ? (t.series_date ?? t.due_date) : null,
      is_postponed: mode === 'kalender' && !!t.series_date && t.series_date !== t.due_date,
      next_dates: next,
      category_id: category?.id ?? null,
      category_name: category?.name ?? null,
      category_archived: !!category?.is_archived,
      is_archived: !!t.archived_at,
      archived_at: t.archived_at ?? null,
      reminder_offset_minutes: t.reminder_offset_minutes ?? null,
      last_entry: last ? { id: last.id, kind: last.kind, done_at: last.done_at, occurrence_date: last.occurrence_date } : null,
    };
  }

  private invalid(field: string, message: string): Observable<never> {
    return throwError(() => new HttpErrorResponse({ status: 400, error: { [field]: [message] } }));
  }

  /** room_id (falls mitgeschickt) vor dem alten Schlüssel; archivierte Räume nur, wenn sie schon gesetzt waren. */
  private resolveRoom(input: { room: TaskDto['room']; room_id?: Id | null }, current: Id | null | undefined): { room_id: Id | null; room: TaskDto['room'] } | string {
    const given = input.room_id !== undefined;
    const r = given ? this.master.room(input.room_id) : input.room && input.room !== 'alle' ? this.master.roomByKey(input.room) : null;
    if (given && input.room_id != null && !r) return 'Ungültiger Raum.';
    if (!given && input.room && input.room !== 'alle' && !r) return 'Diesen Raum gibt es im Haushalt nicht mehr.';
    if (r?.is_archived && String(r.id) !== String(current)) return `„${r.name}“ ist archiviert und kann nicht neu zugeordnet werden.`;
    if (!r) return { room_id: null, room: input.room === 'alle' ? 'alle' : '' };
    return { room_id: r.id, room: (r.legacy_key as TaskDto['room']) || '' };
  }

  // ---------- Einkauf ----------

  private listDto(list: (typeof this.lists)[number]): ShoppingListDto {
    const items = this.items.filter((i) => i.shopping_list === list.id);
    return { ...list, item_count: items.length, checked_count: items.filter((i) => i.is_checked).length };
  }

  private touch(listId: Id): void {
    const list = this.lists.find((l) => l.id === listId);
    if (list) list.updated_at = new Date().toISOString();
  }

  getShoppingLists(archived = false): Observable<ShoppingListDto[]> {
    return of(this.lists.filter((l) => l.archived === archived).map((l) => this.listDto(l)));
  }

  /** Standardliste: die älteste nicht archivierte (wie backend services.active_shopping_list). */
  private defaultList(): (typeof this.lists)[number] {
    return this.lists.find((l) => !l.archived) ?? this.lists[0];
  }

  createShoppingList(input: ShoppingListInput): Observable<ShoppingListDto> {
    const now = new Date().toISOString();
    const created = { archived: false, ...input, name: input.name.trim(), id: `demo-list-new-${this.nextId++}`, created_at: now, updated_at: now, created_by_name: 'Sophie' };
    this.lists.push(created);
    return of(this.listDto(created));
  }

  updateShoppingList(id: Id, input: Partial<ShoppingListInput>): Observable<ShoppingListDto> {
    const found = this.lists.find((l) => l.id === id);
    if (!found) return throwError(() => new Error('Demo-Liste nicht gefunden.'));
    if (input.archived && !found.archived && this.lists.filter((l) => !l.archived).length <= 1) {
      return throwError(() => new Error('Die letzte aktive Einkaufsliste kann nicht archiviert werden.'));
    }
    Object.assign(found, input, { updated_at: new Date().toISOString() });
    return of(this.listDto(found));
  }

  deleteShoppingList(id: Id): Observable<void> {
    if (this.lists.length <= 1) return throwError(() => new Error('Die letzte Einkaufsliste kann nicht gelöscht werden.'));
    this.lists = this.lists.filter((l) => l.id !== id);
    this.items = this.items.filter((i) => i.shopping_list !== id);
    return of(undefined);
  }

  getShopping(listId: Id | null = null): Observable<ShoppingOverviewDto> {
    const list = listId === null ? this.defaultList() : this.lists.find((l) => l.id === listId);
    if (!list) return throwError(() => new Error('Demo-Liste nicht gefunden.'));
    const items = this.items.filter((i) => i.shopping_list === list.id);
    const open = new Set(items.filter((i) => !i.is_checked).map((i) => i.name.toLowerCase()));
    const booked = this.trips.slice(-10);
    const totalAmount = booked.reduce((sum, trip) => sum + trip.amount, 0);
    const totalCount = booked.reduce((sum, trip) => sum + trip.count, 0);
    const owner = list.created_by_name ?? 'Sophie';
    const members: ShoppingMemberDto[] = MEMBERS.map((m) => ({ user_id: m.user_id, name: m.name, is_owner: m.name === owner }));
    return of({
      list: this.listDto(list),
      members,
      items: items.map((i) => ({ ...i })),
      suggestions: [...this.memory]
        .sort((a, b) => b.use_count - a.use_count)
        .filter((m) => !open.has(m.name.toLowerCase()))
        .slice(0, 12),
      sections: SECTIONS,
      price_per_item: (totalCount ? totalAmount / totalCount : DEMO_DEFAULT_PRICE).toFixed(2),
      price_from_history: totalCount > 0,
      can_book_expense: true,
    });
  }

  addItem(name: string, quantity: string, section: SectionKey | null, listId: Id | null = null, notes = ''): Observable<ShoppingItemDto> {
    const trimmed = name.trim();
    const list = listId ?? this.defaultList().id;
    this.touch(list);
    const existing = this.items.find(
      (i) => i.shopping_list === list && !i.is_checked && i.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (existing) {
      if (quantity) existing.quantity = quantity;
      return of({ ...existing });
    }
    const known = this.memory.find((m) => m.name.toLowerCase() === trimmed.toLowerCase());
    const resolved = section ?? known?.section ?? guessSectionDemo(trimmed);
    const created = item(`demo-item-new-${this.nextId++}`, trimmed, resolved, quantity, {
      shopping_list: list,
      notes: notes.trim(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    this.items.push(created);
    if (known) known.use_count += 1;
    else this.memory.push({ id: `demo-mem-new-${this.nextId++}`, name: trimmed, section: resolved, use_count: 1 });
    return of({ ...created });
  }

  updateItem(id: Id, patch: ShoppingItemPatch): Observable<ShoppingItemDto> {
    const found = this.items.find((i) => i.id === id);
    if (!found) return throwError(() => new Error('Demo-Eintrag nicht gefunden.'));
    Object.assign(found, patch, { updated_at: new Date().toISOString() });
    this.touch(found.shopping_list);
    if (patch.is_checked !== undefined) {
      found.checked_at = patch.is_checked ? new Date().toISOString() : null;
      found.checked_by_name = patch.is_checked ? 'Sophie' : null;
    }
    if (patch.section) {
      const known = this.memory.find((m) => m.name.toLowerCase() === found.name.toLowerCase());
      if (known) known.section = patch.section;
    }
    return of({ ...found });
  }

  deleteItem(id: Id): Observable<void> {
    const found = this.items.find((i) => i.id === id);
    if (found) this.touch(found.shopping_list);
    this.items = this.items.filter((i) => i.id !== id);
    return of(undefined);
  }

  completeShopping(amount: number | null, listId: Id | null = null): Observable<CompleteShoppingResult> {
    const list = listId ?? this.defaultList().id;
    const checked = this.items.filter((i) => i.shopping_list === list && i.is_checked);
    if (checked.length === 0) return throwError(() => new Error('Es ist noch nichts abgehakt.'));
    this.items = this.items.filter((i) => !checked.includes(i));
    this.touch(list);
    const result = (transactionId: Id | null): CompleteShoppingResult => ({
      item_count: checked.length,
      amount: amount === null ? null : amount.toFixed(2),
      transaction_id: transactionId,
    });
    if (amount === null) return of(result(null));
    this.trips.push({ amount, count: checked.length });
    // Kategorie „Lebensmittel“ der privaten Demo-Finanzen — wie
    // finanzen/services.py book_shopping_expense im Backend.
    return this.finanzen
      .save('transactions', {
        amount: amount.toFixed(2),
        type: 'EXPENSE',
        category: DEMO_GROCERIES_CATEGORY,
        date: todayIso(),
        note: `Einkauf (${checked.length} Artikel)`,
        currency: 'EUR',
      })
      .pipe(map((transaction) => result((transaction as FinanceTransaction).id)));
  }

  // ---------- Aufgaben ----------

  getOverview(): Observable<HaushaltOverviewDto> {
    const today = todayIso();
    const open = this.tasks.filter((t) => !t.is_done && !t.is_paused);
    const byDate = (a: TaskDto, b: TaskDto) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999');
    const entries = this.folder.map((e) => this.folderEntry(e));
    const devices = entries.filter((e) => e.kind === 'geraet' && e.status !== 'RETIRED');
    const contracts = entries.filter((e) => e.kind === 'vertrag' && isRunning(e));
    const activeLists = this.lists.filter((l) => !l.archived);
    const openItems = this.items
      .filter((i) => !i.is_checked && activeLists.some((l) => l.id === i.shopping_list))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const deadlines = this.upcomingDeadlines(entries);
    const sortedContracts = [...contracts].sort(
      (a, b) =>
        (a.cancellation_deadline ?? '9999').localeCompare(b.cancellation_deadline ?? '9999') || a.name.localeCompare(b.name, 'de'),
    );
    return of({
      summary: {
        open_tasks: open.length,
        due_today: open.filter((t) => t.due_date === today).length,
        overdue_tasks: open.filter((t) => !!t.due_date && t.due_date < today).length,
        recurring_tasks: this.tasks.filter((t) => !!(t.recurrence_days || t.recurrence_months)).length,
        done_this_week: this.doneThisWeek,
        open_shopping_items: openItems.length,
        active_lists: activeLists.length,
        devices: devices.length,
        devices_in_repair: devices.filter((d) => d.status === 'REPAIR').length,
        contracts: contracts.length,
        contracts_expiring: contracts.filter((c) => c.effective_status === 'EXPIRING').length,
        upcoming: deadlines.length,
      },
      open_tasks: open.length,
      overdue_tasks: open.filter((t) => !!t.due_date && t.due_date < today).length,
      today: open
        .filter((t) => !!t.due_date && t.due_date <= today)
        .sort(byDate)
        .slice(0, 5)
        .map((t) => ({ ...t, is_overdue: t.due_date! < today })),
      upcoming: open
        .filter((t) => !t.due_date || t.due_date > today)
        .sort(byDate)
        .slice(0, 5)
        .map((t) => ({ ...t })),
      deadlines: deadlines.slice(0, 8),
      shopping: { open_items: openItems.length, preview: openItems.slice(0, 4).map((i) => i.name), list_id: this.defaultList().id },
      open_shopping_items: openItems.length,
      devices: devices.length,
      device_list: devices.slice(0, 5).map((e) => ({
        id: e.id,
        name: e.name,
        provider: e.provider,
        status: e.status as 'ACTIVE' | 'REPAIR',
        maintenance_due_date: e.maintenance_due_date,
        warranty_end_date: e.warranty_end_date,
      })),
      contracts: contracts.length,
      contracts_monthly: contracts.reduce((sum, e) => sum + Number(e.monthly_equivalent ?? 0), 0).toFixed(2),
      contract_list: sortedContracts.slice(0, 5).map((e) => ({
        id: e.id,
        name: e.name,
        provider: e.provider,
        cost: e.cost,
        billing_cycle: e.billing_cycle,
        cancellation_deadline: e.cancellation_deadline,
        term_outdated: e.term_outdated,
        effective_status: e.effective_status as 'ACTIVE' | 'EXPIRING',
      })),
    });
  }

  /** „Demnächst“ wie backend services.upcoming_deadlines: heute bis in 30 Tagen. */
  private upcomingDeadlines(entries: FolderEntryDto[]): UpcomingDeadlineDto[] {
    const rows: UpcomingDeadlineDto[] = [];
    for (const entry of entries) {
      for (const deadline of entry.deadlines) {
        const days = daysUntil(deadline.datum);
        if (days >= 0 && days <= UPCOMING_DAYS) {
          rows.push({ entry_id: entry.id, kind: entry.kind, art: deadline.art, title: deadline.titel, name: entry.name, date: deadline.datum, days });
        }
      }
    }
    return rows.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'de'));
  }

  getTasks(status: TaskListStatus = 'open'): Observable<TaskDto[]> {
    const today = todayIso();
    const keep = (t: TaskDto) =>
      status === 'archived' ? !!t.archived_at : status === 'done' ? t.is_done : !t.is_done && !t.archived_at;
    return of(
      this.tasks
        .filter(keep)
        .map((t) => ({ ...this.taskOut(t), is_overdue: !!t.due_date && t.due_date < today }))
        .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999')),
    );
  }

  getTaskLoad(): Observable<MemberLoadDto[]> {
    return of(this.load.map((m) => ({ ...m })));
  }

  getRoutineStats(): Observable<RoutineStatsDto> {
    // Beispielwerte im Stil von backend haushalt/services.py routine_stats.
    return of({ completion_rate: 92, done: 46, expected: 50 });
  }

  setTaskPaused(id: Id, paused: boolean): Observable<TaskDto> {
    const found = this.tasks.find((t) => t.id === id);
    if (!found) return throwError(() => new Error('Demo-Aufgabe nicht gefunden.'));
    if (!found.recurrence_days && !found.recurrence_months) {
      return throwError(() => new Error('Pausieren geht nur bei wiederkehrenden Aufgaben.'));
    }
    found.is_paused = paused;
    // Wie im Backend (services.resume_date): nichts nachholen – Kalender: nächster regulärer Termin ab heute, sonst heute.
    if (!paused && found.due_date && found.due_date < todayIso()) {
      found.due_date = this.mode(found) === 'kalender' ? this.regularOnOrAfter(found, todayIso()) : todayIso();
      if (this.mode(found) === 'kalender') found.series_date = found.due_date;
    }
    return of(this.taskOut(found));
  }

  // Beispielwerte wie im Backend (haushalt/services.py week_stats): Erledigungen dieser und der Vorwoche.
  private doneThisWeek = 5;

  getTaskWeek(): Observable<TaskWeekStatsDto> {
    const open = this.tasks.filter((t) => !t.is_done && !t.is_paused);
    return of({
      done_this_week: this.doneThisWeek,
      done_last_week: 3,
      open_total: open.length,
      assigned_to_me: open.filter((t) => t.assigned_to === SOPHIE.user_id).length,
    });
  }

  /** Wie backend TaskSerializer._resolve_recurrence: Modus, eigene Wochenregel, einfache Auswahl oder Intervall. */
  private recurrenceFields(input: TaskInput): Pick<TaskDto, 'recurrence' | 'recurrence_days' | 'recurrence_months' | 'recurrence_mode' | 'rrule'> {
    const mode = input.recurrence_mode ?? (input.recurrence || input.recurrence_days || input.recurrence_months || input.rrule ? 'kalender' : '');
    if (!mode) return { recurrence: null, recurrence_days: null, recurrence_months: null, recurrence_mode: '', rrule: '' };
    if (input.rrule && mode === 'kalender') {
      const weeks = Number(/INTERVAL=(\d+)/.exec(input.rrule)?.[1] ?? 1);
      return { recurrence: null, recurrence_days: 7 * weeks, recurrence_months: null, recurrence_mode: mode, rrule: input.rrule };
    }
    if (input.recurrence === undefined && (input.recurrence_days || input.recurrence_months)) {
      const days = input.recurrence_days ?? null;
      const months = days ? null : (input.recurrence_months ?? null);
      return { recurrence: days === 1 ? 'daily' : days === 7 ? 'weekly' : months === 1 ? 'monthly' : months === 12 ? 'yearly' : null, recurrence_days: days, recurrence_months: months, recurrence_mode: mode, rrule: '' };
    }
    return { ...this.simpleRecurrence(input), recurrence_mode: mode, rrule: '' };
  }

  private simpleRecurrence(input: TaskInput): Pick<TaskDto, 'recurrence' | 'recurrence_days' | 'recurrence_months'> {
    if (input.recurrence === undefined && input.recurrence_days) {
      const days = input.recurrence_days;
      return { recurrence: days === 1 ? 'daily' : days === 7 ? 'weekly' : null, recurrence_days: days, recurrence_months: null };
    }
    const recurrence = input.recurrence ?? null;
    return {
      recurrence,
      recurrence_days: recurrence === 'daily' ? 1 : recurrence === 'weekly' ? 7 : null,
      recurrence_months: recurrence === 'monthly' ? 1 : recurrence === 'yearly' ? 12 : null,
    };
  }

  createTask(input: TaskInput): Observable<TaskDto> {
    const resolved = this.resolveRoom(input, null);
    if (typeof resolved === 'string') return this.invalid(input.room_id !== undefined ? 'room_id' : 'room', resolved);
    const created = task({
      id: `demo-task-new-${this.nextId++}`,
      ...input,
      ...resolved,
      ...this.recurrenceFields(input),
      title: input.title.trim(),
      due_date: input.due_date ?? (input.recurrence || input.recurrence_days || input.recurrence_months || input.recurrence_mode ? todayIso() : null),
      assigned_to_name: memberName(input.assigned_to),
      streak: input.recurrence || input.recurrence_days || input.recurrence_months || input.recurrence_mode ? 0 : null,
      reminder_offset_minutes: input.reminder_offset_minutes ?? null,
      category_id: input.category_id ?? null,
    });
    this.startSeries(created);
    this.tasks.push(created);
    return of(this.taskOut(created));
  }

  updateTask(id: Id, input: TaskInput): Observable<TaskDto> {
    const found = this.tasks.find((t) => t.id === id);
    if (!found) return throwError(() => new Error('Demo-Aufgabe nicht gefunden.'));
    const resolved = this.resolveRoom(input, found.room_id);
    if (typeof resolved === 'string') return this.invalid(input.room_id !== undefined ? 'room_id' : 'room', resolved);
    const fields = this.recurrenceFields(input);
    Object.assign(found, input, resolved, fields, {
      assigned_to_name: memberName(input.assigned_to),
      streak: fields.recurrence_mode ? (found.streak ?? 0) : null,
    });
    this.startSeries(found);
    return of(this.taskOut(found));
  }

  deleteTask(id: Id): Observable<void> {
    this.tasks = this.tasks.filter((t) => t.id !== id);
    return of(undefined);
  }

  completeTask(id: Id, dueDate?: string | null): Observable<TaskDto> {
    const found = this.tasks.find((t) => t.id === id);
    if (!found) return throwError(() => new Error('Demo-Aufgabe nicht gefunden.'));
    // Idempotent wie das Backend: derselbe Termin zählt nur einmal
    if (found.is_done || (dueDate && found.due_date !== dueDate)) return of(this.taskOut(found));
    if (found.is_paused) return throwError(() => new Error('Diese Routine ist pausiert.'));
    if (found.archived_at) return throwError(() => new Error('Diese Aufgabe ist archiviert.'));
    this.load = this.load.map((m) =>
      m.user_id === SOPHIE.user_id ? { ...m, points: m.points + found.effort, count: m.count + 1 } : m,
    );
    this.doneThisWeek += 1;
    const entry = this.record(found, 'erledigt');
    // Demo: die Serie wächst, wenn der laufende Zeitraum noch nicht erledigt war.
    if (found.streak !== null && !(found.last_done_at && found.last_done_at.slice(0, 10) === todayIso())) found.streak += 1;
    found.last_done_at = new Date().toISOString();
    found.last_done_by_name = SOPHIE.name;
    if (isRecurring(found)) this.advance(found, this.nextDue(found));
    else {
      found.is_done = true;
      found.status = 'done';
    }
    entry.resulting_due_date = found.due_date;
    found.is_overdue = false;
    return of(this.taskOut(found));
  }

  skipTask(id: Id, dueDate?: string | null): Observable<TaskDto> {
    const found = this.tasks.find((t) => t.id === id);
    if (!found) return throwError(() => new Error('Demo-Aufgabe nicht gefunden.'));
    if (!isRecurring(found)) return this.invalid('detail', 'Überspringen geht nur bei wiederkehrenden Aufgaben.');
    if (dueDate && found.due_date !== dueDate) return of(this.taskOut(found));
    if (found.is_paused || found.archived_at) return this.invalid('detail', 'Diese Routine ist pausiert oder archiviert.');
    const entry = this.record(found, 'uebersprungen');
    const today = todayIso();
    const next =
      this.mode(found) === 'erledigung'
        ? afterCompletion(found.due_date && found.due_date > today ? found.due_date : today, found.recurrence_days, found.recurrence_months)
        : this.regularAfter(found, maxIso(found.series_date ?? found.due_date ?? today, plusDays(today, -1)));
    this.advance(found, next);
    entry.resulting_due_date = found.due_date;
    return of(this.taskOut(found));
  }

  postponeTask(id: Id, dueDate: string): Observable<TaskDto> {
    const found = this.tasks.find((t) => t.id === id);
    if (!found) return throwError(() => new Error('Demo-Aufgabe nicht gefunden.'));
    if (found.is_done || found.is_paused || found.archived_at) return this.invalid('detail', 'Diese Aufgabe lässt sich gerade nicht verschieben.');
    if (dueDate < todayIso()) return this.invalid('detail', 'Verschieben geht nur auf heute oder später.');
    if (this.mode(found) === 'kalender') found.series_date = found.series_date ?? found.due_date;
    found.due_date = dueDate;
    return of(this.taskOut(found));
  }

  undoTask(id: Id, entryId?: Id | null): Observable<TaskDto> {
    const found = this.tasks.find((t) => t.id === id);
    const last = this.history.filter((e) => e.task_id === id).at(-1);
    if (!found) return throwError(() => new Error('Demo-Aufgabe nicht gefunden.'));
    if (!last || (entryId != null && last.id !== entryId) || found.due_date !== last.resulting_due_date) {
      return throwError(() => new HttpErrorResponse({ status: 409, error: { detail: 'Das lässt sich nicht mehr rückgängig machen.' } }));
    }
    Object.assign(found, last.before, { is_done: false, status: 'open' as const });
    if (last.kind === 'erledigt') {
      this.doneThisWeek = Math.max(0, this.doneThisWeek - 1);
      this.load = this.load.map((m) => (m.user_id === SOPHIE.user_id ? { ...m, points: Math.max(0, m.points - found.effort), count: Math.max(0, m.count - 1) } : m));
    }
    this.history = this.history.filter((e) => e !== last);
    return of(this.taskOut(found));
  }

  reopenTask(id: Id): Observable<TaskDto> {
    return this.undoTask(id);
  }

  getTaskHistory(id: Id): Observable<TaskHistoryEntryDto[]> {
    const found = this.tasks.find((t) => t.id === id);
    return of(
      this.history
        .filter((e) => e.task_id === id)
        .reverse()
        .map((e) => ({ id: e.id, kind: e.kind, done_at: e.done_at, occurrence_date: e.occurrence_date, resulting_due_date: e.resulting_due_date, done_by_name: SOPHIE.name, effort: found?.effort ?? 1 })),
    );
  }

  setTaskArchived(id: Id, archived: boolean): Observable<TaskDto> {
    const found = this.tasks.find((t) => t.id === id);
    if (!found) return throwError(() => new Error('Demo-Aufgabe nicht gefunden.'));
    found.archived_at = archived ? (found.archived_at ?? new Date().toISOString()) : null;
    return of(this.taskOut(found));
  }

  // ---------- Wiederholung (wie backend haushalt/services.py, recurrence.py) ----------

  private mode(t: TaskDto): '' | 'kalender' | 'erledigung' {
    return t.recurrence_mode ?? (t.recurrence_days || t.recurrence_months ? 'kalender' : '');
  }

  /** Startpunkt und regulärer Termin einer Kalenderserie; eine Wochenregel beginnt am ersten passenden Tag. */
  private startSeries(t: TaskDto): void {
    const mode = this.mode(t);
    if (mode !== 'kalender') {
      t.recurrence_start = null;
      t.series_date = null;
      return;
    }
    const start = t.due_date ?? todayIso();
    const first = t.rrule ? (calendarDates(start, t.rrule, null, null, start, 1)[0] ?? start) : start;
    t.due_date = t.recurrence_start = t.series_date = first;
  }

  private regularAfter(t: TaskDto, after: string): string {
    const start = t.recurrence_start ?? t.series_date ?? t.due_date ?? after;
    return nextCalendar(start, t.rrule ?? '', t.recurrence_days, t.recurrence_months, after) ?? plusDays(after, 1);
  }

  private regularOnOrAfter(t: TaskDto, day: string): string {
    return this.regularAfter(t, plusDays(day, -1));
  }

  /** Nach dem Erledigen: Kalender – nach dem späteren von regulärem Termin und heute; Erledigung – heute + Intervall. */
  private nextDue(t: TaskDto): string {
    const today = todayIso();
    if (this.mode(t) === 'erledigung') return afterCompletion(today, t.recurrence_days, t.recurrence_months);
    return this.regularAfter(t, maxIso(t.series_date ?? t.due_date ?? today, today));
  }

  private advance(t: TaskDto, next: string): void {
    t.due_date = next;
    if (this.mode(t) === 'kalender') t.series_date = next;
    if (t.rotate && t.rotation_member_ids.length > 1) {
      const ids = [...t.rotation_member_ids].sort((a, b) => String(a).localeCompare(String(b)));
      const nextId = ids[(ids.findIndex((i) => i === t.assigned_to) + 1) % ids.length];
      t.assigned_to = nextId;
      t.assigned_to_name = memberName(nextId);
    }
  }

  private record(t: TaskDto, kind: TaskEntryKind): DemoEntry {
    const entry: DemoEntry = {
      id: `demo-entry-${this.entrySeq++}`,
      task_id: t.id,
      kind,
      done_at: new Date().toISOString(),
      occurrence_date: t.due_date,
      resulting_due_date: null,
      before: {
        due_date: t.due_date, series_date: t.series_date ?? null, assigned_to: t.assigned_to, assigned_to_name: t.assigned_to_name,
        last_done_at: t.last_done_at, last_done_by_name: t.last_done_by_name, streak: t.streak,
      },
    };
    this.history.push(entry);
    return entry;
  }

  // ---------- Haushaltsordner ----------

  getFolder(): Observable<FolderEntryDto[]> {
    return of(
      this.folder
        .map((entry) => this.folderEntry(entry, false))
        .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, 'de')),
    );
  }

  getFolderEntry(id: Id): Observable<FolderEntryDto> {
    const found = this.folder.find((e) => e.id === id);
    return found ? of(this.folderEntry(found)) : throwError(() => new Error('Demo-Eintrag nicht gefunden.'));
  }

  updateFolderStatus(id: Id, status: FolderEntryDto['status']): Observable<FolderEntryDto> {
    const found = this.folder.find((e) => e.id === id);
    if (!found) return throwError(() => new Error('Demo-Eintrag nicht gefunden.'));
    found.status = status;
    found.updated_at = new Date().toISOString();
    return of(this.folderEntry(found));
  }

  /** Raum (nur Geräte) und Kategorie wie FolderEntrySerializer: Verweis vor Text, Freitext wird Kategorie des Bereichs. */
  private resolveRefs(input: FolderEntryInput, current: StoredEntry | null): Pick<StoredEntry, 'room' | 'room_id' | 'category' | 'category_id'> | Observable<never> {
    let room: Pick<StoredEntry, 'room' | 'room_id'> = { room: '', room_id: null };
    if (input.kind === 'geraet') {
      const resolved = this.resolveRoom(input, current?.room_id);
      if (typeof resolved === 'string') return this.invalid(input.room_id !== undefined ? 'room_id' : 'room', resolved);
      room = resolved;
    }
    const category = input.category_id !== undefined ? this.master.category(input.category_id) : this.master.categoryByName(input.kind, input.category ?? '');
    if (category && category.scope !== input.kind) return this.invalid('category_id', 'Diese Kategorie gehört zu einem anderen Bereich.');
    if (category?.is_archived && String(category.id) !== String(current?.category_id)) {
      return this.invalid('category', `„${category.name}“ ist archiviert und kann nicht neu zugeordnet werden.`);
    }
    return { ...room, category: category?.name ?? '', category_id: category?.id ?? null };
  }

  createFolderEntry(input: FolderEntryInput): Observable<FolderEntryDto> {
    const now = new Date().toISOString();
    const refs = this.resolveRefs(input, null);
    if (refs instanceof Observable) return refs;
    const stored: StoredEntry = applyDuePrice({ ...input, ...refs, id: `demo-folder-new-${this.nextId++}`, created_at: now, updated_at: now });
    this.folder.push(stored);
    return of(this.folderEntry(stored));
  }

  updateFolderEntry(id: Id, input: FolderEntryInput): Observable<FolderEntryDto> {
    const index = this.folder.findIndex((e) => e.id === id);
    if (index === -1) return throwError(() => new Error('Demo-Eintrag nicht gefunden.'));
    const refs = this.resolveRefs({ ...input, room_id: input.room_id ?? (input.room ? undefined : this.folder[index].room_id) }, this.folder[index]);
    if (refs instanceof Observable) return refs;
    this.folder[index] = applyDuePrice({ ...this.folder[index], ...input, ...refs, id, updated_at: new Date().toISOString() });
    return of(this.folderEntry(this.folder[index]));
  }

  deleteFolderEntry(id: Id): Observable<void> {
    this.folder = this.folder.filter((e) => e.id !== id);
    for (const file of this.files.get(id) ?? []) this.blobs.delete(file.id);
    this.files.delete(id);
    return of(undefined);
  }

  // Fotos/PDF in der Demo: nur in diesem Browser-Tab (kein Server)
  private files = new Map<Id, AttachmentItem[]>();
  private blobs = new Map<number, Blob>();
  private nextFileId = 1;
  uploadFolderFile(entryId: Id, file: File): Observable<AttachmentItem> {
    if (!this.folder.some((e) => e.id === entryId)) return throwError(() => new Error('Demo-Eintrag nicht gefunden.'));
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      return throwError(() => new Error('Nur Fotos (JPG, PNG, WebP) und PDF bis 10 MB.'));
    }
    const list = this.files.get(entryId) ?? [];
    if (list.length >= 10) return throwError(() => new Error('Höchstens 10 Dateien je Eintrag.'));
    const item: AttachmentItem = { id: this.nextFileId++, name: file.name, content_type: file.type, size: file.size, can_delete: true };
    this.blobs.set(item.id, file);
    this.files.set(entryId, [...list, item]);
    return of(item);
  }
  folderFileBlob(_entryId: Id, fileId: number): Observable<Blob> {
    const blob = this.blobs.get(fileId);
    return blob ? of(blob) : throwError(() => new Error('Datei nicht gefunden.'));
  }
  removeFolderFile(entryId: Id, fileId: number): Observable<void> {
    this.blobs.delete(fileId);
    this.files.set(entryId, (this.files.get(entryId) ?? []).filter((f) => f.id !== fileId));
    return of(undefined);
  }

  completeMaintenance(id: Id): Observable<FolderEntryDto> {
    const found = this.folder.find((e) => e.id === id);
    if (!found) return throwError(() => new Error('Demo-Eintrag nicht gefunden.'));
    found.maintenance_due_date = found.maintenance_interval_months
      ? addMonthsIso(todayIso(), found.maintenance_interval_months)
      : null;
    found.last_maintenance = todayIso();
    return of(this.folderEntry(found));
  }

  /** Raum- und Kategorieangaben mit aktuellem Namen (Umbenennen wirkt sofort). */
  private folderRefs(input: StoredEntry, isContract: boolean): Partial<FolderEntryDto> {
    const r = isContract ? null : this.master.room(input.room_id);
    const c = this.master.category(input.category_id);
    return {
      room: r ? ((r.legacy_key as FolderEntryDto['room']) || '') : '',
      room_id: r?.id ?? null,
      room_name: r?.name ?? null,
      room_icon: r?.icon ?? null,
      room_archived: !!r?.is_archived,
      category: c?.name ?? input.category ?? '',
      category_id: c?.id ?? null,
      category_archived: !!c?.is_archived,
    };
  }

  /** Eintrag mit abgeleiteten Feldern (Status, Kündigungstag, Monatsanteil, Fristen) — dieselben Regeln wie
   * backend haushalt/services.py und FolderEntrySerializer. Die Vertragsnummer nur in der Detailansicht. */
  private folderEntry(input: StoredEntry, detail = true): FolderEntryDto {
    input = applyDuePrice({ ...input });
    const isContract = input.kind === 'vertrag';
    const deadline = isContract ? cancellationDeadline(input.end_date, input.notice_period_days, input.notice_period_months ?? null) : null;
    const effective = isContract ? computeContractStatus(input) : input.status;
    const maintenance =
      !isContract && input.maintenance_interval_months && !input.maintenance_due_date
        ? addMonthsIso(input.last_maintenance ?? input.purchase_date ?? todayIso(), input.maintenance_interval_months)
        : input.maintenance_due_date;
    const outdated = isContract && termOutdated(input);
    const deadlines: FolderEntryDto['deadlines'] = [];
    if (outdated) {
      deadlines.push({ art: 'laufzeit', datum: todayIso(), titel: `Laufzeitende eintragen: ${input.name}` });
    } else if (isContract && deadline && effective !== 'CANCELLED' && effective !== 'ENDED') {
      const label = input.notice_period_days || input.notice_period_months ? 'Kündigen bis' : 'Vertrag endet';
      deadlines.push({ art: 'kuendigung', datum: deadline, titel: `${label}: ${input.name}` });
    }
    if (!isContract && input.status !== 'RETIRED') {
      if (input.warranty_end_date) deadlines.push({ art: 'garantie', datum: input.warranty_end_date, titel: `Garantie endet: ${input.name}` });
      if (maintenance) deadlines.push({ art: 'wartung', datum: maintenance, titel: `Wartung: ${input.name}` });
    }
    const entry: FolderEntryDto = {
      ...input,
      name: input.name.trim(),
      effective_status: effective,
      monthly_equivalent: isContract ? (monthlyEquivalent(input.cost ?? null, input.billing_cycle)?.toFixed(2) ?? null) : null,
      cancellation_deadline: deadline,
      term_outdated: outdated,
      model: isContract ? '' : input.model,
      ...this.folderRefs(input, isContract),
      cost: isContract ? (input.cost ?? null) : null,
      maintenance_due_date: isContract ? null : maintenance,
      deadlines,
      attachments: [...(this.files.get(input.id) ?? [])],
    };
    if (!isContract || !detail) delete entry.contract_number;
    if (isContract || !detail) delete entry.serial_number;
    if (isContract) entry.reminder_lead_days = input.reminder_lead_days ?? 14;
    return entry;
  }
}

/** Wie backend FolderEntrySerializer: ist der Tag einer angekündigten Preisänderung erreicht, gilt der neue Preis. */
function applyDuePrice<T extends { cost?: string | null; next_cost?: string | null; next_cost_from?: string | null }>(entry: T): T {
  if (entry.next_cost && entry.next_cost_from && entry.next_cost_from <= todayIso()) {
    return { ...entry, cost: entry.next_cost, next_cost: null, next_cost_from: null };
  }
  return entry;
}

function maxIso(a: string, b: string): string {
  return a > b ? a : b;
}

/** Verlaufseintrag der Demo mit dem Stand vor dem Schritt (für „Rückgängig“). */
interface DemoEntry {
  id: Id;
  task_id: Id;
  kind: TaskEntryKind;
  done_at: string;
  occurrence_date: string | null;
  resulting_due_date: string | null;
  before: Pick<TaskDto, 'due_date' | 'series_date' | 'assigned_to' | 'assigned_to_name' | 'last_done_at' | 'last_done_by_name' | 'streak'>;
}

