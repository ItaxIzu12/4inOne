import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { connectionErrorMessage } from '../../shared/features/connections/connections-section';
import { QuickAdd, QuickAddItem, quickAddItems } from '../../shared/features/navigation/quick-add';
import { AppDatePicker } from '../../shared/ui/form/date-picker';
import { Field } from '../../shared/ui/form/field';
import { ModalForm } from '../../shared/ui/form/modal-form';
import { AppSelect } from '../../shared/ui/form/select';
import { AppIcon, IconName } from '../../shared/ui/icons/app-icon';
import { Feedback, SaveFeedback, feedbackAction, feedbackText } from '../../shared/ui/save-feedback/save-feedback';
import { isoDay } from '../../shared/utils/dates/calendar-week';
import { FALLBACK_CATEGORY, FinanceCategory, FinanceTransaction, PrivateFinanceApi, euros } from '../finance/data/private-finance-api.service';
import { suggestCategory } from '../finance/shared/category-suggestion';
import { expenseOverrun } from '../finance/shared/finance-tabs';
import { ShoppingOverviewDto } from '../household/data/household-api.service';
import { dayWord } from '../organization/shared/organization-logic';
import { CaptureDraft, CaptureKind, interpret } from './capture-logic';
import { CaptureSave, Saved } from './capture-save';

interface KindChoice {
  kind: CaptureKind;
  label: string;
  icon: IconName;
  tone: QuickAddItem['tone'];
}
const KINDS: readonly KindChoice[] = [
  { kind: 'expense', label: 'Ausgabe', icon: 'finance', tone: 'finance' },
  { kind: 'income', label: 'Einnahme', icon: 'finance', tone: 'finance' },
  { kind: 'event', label: 'Termin', icon: 'calendar', tone: 'organisation' },
  { kind: 'task', label: 'Aufgabe', icon: 'check-circle', tone: 'organisation' },
  { kind: 'shopping', label: 'Einkauf', icon: 'basket', tone: 'household' },
  { kind: 'note', label: 'Notiz', icon: 'file-text', tone: 'organisation' },
];
/** Titel in Organisation (backend organisation/models.py) */
const MAX_TITLE = 120;

/**
 * Hinter „+“ (D42, V3 Stufe 4): ein Feld. Was daraus wird, steht vor dem Speichern da und lässt sich mit einem Tipp
 * ändern; fehlt etwas, fragt der Dialog danach. Bei leerem Feld führen dieselben Wege wie bisher in die Formulare.
 */
@Component({
  selector: 'app-capture-dialog',
  imports: [AppDatePicker, AppIcon, AppSelect, Field, ModalForm, RouterLink, SaveFeedback],
  providers: [CaptureSave],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './capture-dialog.html',
  styleUrl: './capture-dialog.scss',
})
export class CaptureDialog {
  readonly demo = input(false);
  protected readonly quickAdd = inject(QuickAdd);
  private readonly saver = inject(CaptureSave);
  private readonly finance = inject(PrivateFinanceApi);
  private readonly destroyed = inject(DestroyRef);

  protected readonly kinds = KINDS;
  protected readonly maxTitle = MAX_TITLE;
  protected readonly forms = computed(() => quickAddItems(this.demo()));

  protected readonly text = signal('');
  private readonly now = signal(clock());
  private readonly chosen = signal<CaptureKind | undefined>(undefined);
  private readonly pickedDate = signal('');
  protected readonly typedAmount = signal('');
  private readonly read = computed(() => interpret(this.text(), this.now(), this.chosen()));
  /** Der Satz fragt nur nach, was darin fehlt. */
  protected readonly needsAmount = computed(() => this.isMoney() && !this.read().amount);
  protected readonly needsDate = computed(() => this.read().kind === 'event' && !this.read().date);
  protected readonly draft = computed<CaptureDraft>(() => {
    const read = this.read();
    return { ...read, amount: read.amount ?? parseEuro(this.typedAmount()), date: read.date ?? (this.needsDate() ? this.pickedDate() || null : null) };
  });
  protected readonly choice = computed(() => KINDS.find((k) => k.kind === this.draft().kind)!);
  protected readonly isMoney = computed(() => this.read().kind === 'expense' || this.read().kind === 'income');

  // Kategorie: aus früheren Buchungen mit demselben Text, sonst „Sonstiges“; immer sichtbar und änderbar
  private readonly money = signal<{ categories: FinanceCategory[]; history: FinanceTransaction[] } | null>(null);
  protected readonly categoryOptions = computed(() => (this.money()?.categories ?? []).map((c) => ({ value: String(c.id), label: c.name, color: c.color })));
  private readonly pickedCategory = signal('');
  protected readonly category = computed(() => {
    const money = this.money();
    if (!money || this.pickedCategory()) return this.pickedCategory();
    const fallback = money.categories.find((c) => c.name === FALLBACK_CATEGORY);
    const known = suggestCategory(this.draft().title, this.draft().kind === 'income' ? 'INCOME' : 'EXPENSE', money.history, { skip: new Set(fallback ? [fallback.id] : []) });
    return String((money.categories.find((c) => c.id === known?.category) ?? fallback ?? money.categories[0])?.id ?? '');
  });
  protected readonly noCategories = computed(() => this.money()?.categories.length === 0);

  protected readonly shopping = signal<ShoppingOverviewDto | null>(null);
  /** Warum die gewählte Art gerade nicht geht (kein Haushalt, keine Verbindung) */
  protected readonly blocked = signal('');
  private loading: 'finance' | 'household' | null = null;

  protected readonly title = computed(() => {
    const draft = this.draft();
    if (draft.kind === 'shopping') return draft.items.map((i) => (i.quantity ? `${i.quantity} ${i.name}` : i.name)).join(', ');
    return draft.title || (this.isMoney() ? this.choice().label : '');
  });
  /** Zweite Zeile: alles, was außer dem Titel gespeichert wird. */
  protected readonly detail = computed(() => {
    const draft = this.draft();
    const day = draft.date ? dayWord(draft.date, new Date(`${this.now().day}T12:00:00`)) : '';
    const time = draft.time ? `${draft.time}${draft.endTime ? `–${draft.endTime}` : ''} Uhr` : '';
    switch (draft.kind) {
      case 'expense':
      case 'income':
        return [draft.amount && euros(draft.amount), day].filter(Boolean).join(' · ');
      case 'event':
        return day ? `${day} · ${time || 'ganztägig'}` : 'Tag fehlt noch';
      case 'task':
        return [day || 'ohne Datum', time].filter(Boolean).join(' · ');
      case 'shopping':
        return this.shopping() ? `auf „${this.shopping()!.list.name}“` : '';
      case 'note':
        return 'nur für dich';
    }
  });

  protected readonly saving = signal(false);
  protected readonly error = signal('');
  /** Ausgabe über dem Monatsbudget: erst nach einem zweiten Tipp, wie im Buchungsformular */
  protected readonly overrun = signal<{ available: string; over: string } | null>(null);
  protected readonly euros = euros;

  protected readonly notice = signal<Feedback | null>(null);
  protected readonly noticeStamp = signal(0);
  protected readonly noticeText = computed(() => feedbackText(this.notice()));
  protected readonly noticeAction = computed(() => feedbackAction(this.notice()));

  constructor() {
    // „heute“ beim Öffnen neu bestimmen und frische Listen holen
    effect(() => {
      if (!this.quickAdd.open()) return;
      untracked(() => {
        this.now.set(clock());
        this.money.set(null);
        this.shopping.set(null);
        this.loading = null;
        this.loadFor(this.text().trim() ? this.choice().tone : null);
      });
    });
    effect(() => {
      const area = this.text().trim() ? this.choice().tone : null;
      untracked(() => this.quickAdd.open() && this.loadFor(area));
    });
    // Jede Änderung am Inhalt macht Fehler und Warnung hinfällig
    effect(() => {
      this.draft();
      this.category();
      untracked(() => {
        this.error.set('');
        this.overrun.set(null);
      });
    });
  }

  protected type(value: string): void {
    this.text.set(value);
    if (!value.trim()) this.reset();
  }
  protected choose(kind: CaptureKind): void {
    this.chosen.set(kind);
  }
  protected pickDate(day: string): void {
    this.pickedDate.set(day);
  }
  protected readonly dateValue = this.pickedDate.asReadonly();
  protected pickCategory(id: string): void {
    this.pickedCategory.set(id);
  }
  protected close(): void {
    if (this.saving()) return;
    this.reset();
    this.quickAdd.open.set(false);
  }
  private reset(): void {
    this.text.set('');
    this.chosen.set(undefined);
    this.pickedDate.set('');
    this.typedAmount.set('');
    this.pickedCategory.set('');
    this.blocked.set('');
  }

  /** Kategorien bzw. Einkaufsliste erst holen, wenn der Satz sie braucht. */
  private loadFor(area: QuickAddItem['tone'] | null): void {
    if (area !== 'finance' && area !== 'household') {
      this.blocked.set('');
      return;
    }
    if (this.loading === area && !this.blocked()) return;
    this.loading = area;
    this.blocked.set('');
    const request: Observable<() => void> =
      area === 'finance'
        ? forkJoin([this.finance.categories(), this.finance.transactions().pipe(catchError(() => of([] as FinanceTransaction[])))]).pipe(
            map(([categories, history]) => () => this.money.set({ categories, history })),
          )
        : this.saver.shopping().pipe(map((overview) => () => this.shopping.set(overview)));
    request.pipe(takeUntilDestroyed(this.destroyed)).subscribe({
      next: (apply) => apply(),
      error: (e) => {
        if (this.loading !== area) return;
        this.blocked.set(
          area === 'household' && e?.status === 400
            ? 'Für Einkäufe brauchst du einen Haushalt. Lege ihn unter „Alles“ › Haushalt an oder trag das hier als Aufgabe ein.'
            : connectionErrorMessage(e, area === 'finance' ? 'Deine Kategorien konnten nicht geladen werden.' : 'Deine Einkaufsliste konnte nicht geladen werden.'),
        );
      },
    });
  }
  protected setupCategories(): void {
    this.finance.setupCategories().pipe(takeUntilDestroyed(this.destroyed)).subscribe({
      next: (categories) => this.money.update((m) => ({ history: m?.history ?? [], categories })),
      error: (e) => this.error.set(connectionErrorMessage(e, 'Die Kategorien konnten nicht angelegt werden.')),
    });
  }

  protected submit(): void {
    if (this.saving() || !this.text().trim()) return;
    const draft = this.draft();
    const problem = this.problem(draft);
    this.error.set(problem);
    if (problem) return;
    this.saving.set(true);
    const context = { category: Number(this.category()), shopping: this.shopping() };
    const check =
      draft.kind === 'expense' && !this.overrun()
        ? this.finance.summary(draft.date!.slice(0, 7)).pipe(
            map((summary) => expenseOverrun(summary, Number(draft.amount), draft.title, context.category)),
            catchError(() => of(null)), // Hilfe, keine Bedingung: ohne Prüfung wird normal gebucht
          )
        : of(null);
    // Nicht an die Seite gebunden: Wer gleich weitergeht, hat trotzdem gespeichert
    check.pipe(switchMap((over) => (over ? of(over) : this.saver.save(draft, context)))).subscribe({
      next: (result) => {
        this.saving.set(false);
        if ('over' in result) return this.overrun.set(result);
        this.reset();
        this.quickAdd.open.set(false);
        this.done(result);
      },
      error: (e) => {
        this.saving.set(false);
        // Der Satz bleibt stehen; noch einmal senden legt nichts doppelt an
        this.error.set(`Noch nicht gespeichert. ${connectionErrorMessage(e, serverText(e) ?? 'Bitte versuche es noch einmal.')}`);
      },
    });
  }
  private problem(draft: CaptureDraft): string {
    if (this.blocked()) return this.blocked();
    if (this.isMoney()) {
      if (!draft.amount) return 'Welcher Betrag? Zum Beispiel 4,50.';
      if (!this.money()) return 'Einen Moment, deine Kategorien laden noch.';
      return this.category() ? '' : 'Bitte wähle eine Kategorie.';
    }
    if (draft.kind === 'shopping') return !this.shopping() ? 'Einen Moment, deine Einkaufsliste lädt noch.' : draft.items.length ? '' : 'Was soll auf die Liste?';
    if (!draft.title) return 'Schreib noch dazu, worum es geht.';
    if (draft.title.length > MAX_TITLE) return `Bitte kürze den Text auf ${MAX_TITLE} Zeichen.`;
    return this.needsDate() && !draft.date ? 'An welchem Tag?' : '';
  }

  private done(saved: Saved): void {
    this.quickAdd.captured.set({ area: saved.area });
    this.say({ message: saved.message, actionLabel: 'Rückgängig', action: () => this.takeBack(saved) });
  }
  private takeBack(saved: Saved): void {
    saved.undo().subscribe({
      next: () => {
        this.quickAdd.captured.set({ area: saved.area });
        this.say('Zurückgenommen.');
      },
      error: (e) =>
        this.say({
          message: `Das Zurücknehmen hat nicht geklappt. ${connectionErrorMessage(e, 'Bitte versuche es noch einmal.')}`,
          actionLabel: 'Noch einmal',
          action: () => this.takeBack(saved),
        }),
    });
  }
  private say(feedback: Feedback): void {
    this.notice.set(feedback);
    this.noticeStamp.update((n) => n + 1);
  }
  protected runNotice(): void {
    const action = this.noticeAction()?.action;
    this.notice.set(null);
    action?.();
  }
}

function clock(): { day: string; time: string } {
  const now = new Date();
  return { day: isoDay(now), time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` };
}
/** „4,5“, „4.50“ oder „1.200“ → „4.50“, „4.50“, „1200.00“ */
function parseEuro(text: string): string | null {
  const value = text.replace(/[\s€]/g, '');
  const m = /^(\d{1,3}(?:\.\d{3})+|\d{1,8})(?:[,.](\d{1,2}))?$/.exec(value);
  const amount = m && `${Number(m[1].replaceAll('.', ''))}.${(m[2] ?? '').padEnd(2, '0')}`;
  return amount && Number(amount) > 0 ? amount : null;
}
/** Erste Meldung einer 400-Antwort, z. B. „Maximal 300 offene Einträge pro Liste.“ */
function serverText(e: unknown): string | null {
  const { status, error } = (e ?? {}) as { status?: number; error?: unknown };
  if (status !== 400 || !error) return null;
  const first = Array.isArray(error) ? error[0] : typeof error === 'object' ? Object.values(error).flat()[0] : null;
  return typeof first === 'string' ? first : null;
}
