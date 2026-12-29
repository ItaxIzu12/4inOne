import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { connectionErrorMessage } from '../../shared/features/connections/connections-section';
import { QuickAdd, QuickAddItem, quickAddItems } from '../../shared/features/navigation/quick-add';
import { SegmentOption, Segmented } from '../../shared/ui/data/segmented';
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
import type { Trip } from '../travel/data/travel-api.service';
import { CaptureDraft, CaptureKind, interpret } from './capture-logic';
import { CaptureSave, Saved, TaskPlace } from './capture-save';

interface KindChoice {
  kind: CaptureKind;
  label: string;
  icon: IconName;
  tone: QuickAddItem['tone'];
}
const LOAD_ERROR = {
  finance: 'Deine Kategorien konnten nicht geladen werden.',
  household: 'Dein Haushalt konnte nicht geladen werden.',
  travel: 'Deine Reisen konnten nicht geladen werden.',
};
const KINDS: readonly KindChoice[] = [
  { kind: 'expense', label: 'Ausgabe', icon: 'finance', tone: 'finance' },
  { kind: 'income', label: 'Einnahme', icon: 'finance', tone: 'finance' },
  { kind: 'event', label: 'Termin', icon: 'calendar', tone: 'organisation' },
  { kind: 'task', label: 'Aufgabe', icon: 'check-circle', tone: 'organisation' },
  { kind: 'shopping', label: 'Einkauf', icon: 'basket', tone: 'household' },
  { kind: 'note', label: 'Notiz', icon: 'file-text', tone: 'organisation' },
];
const PLACES: readonly SegmentOption<TaskPlace['kind']>[] = [{ value: 'me', label: 'Nur für mich' }, { value: 'household', label: 'Haushalt' }, { value: 'trip', label: 'Reise' }];
/** Titel in Organisation (backend organisation/models.py) */
const MAX_TITLE = 120;

/**
 * Hinter „+“ (D42, V3 Stufe 4): ein Feld. Was daraus wird, steht vor dem Speichern da und lässt sich mit einem Tipp
 * ändern; fehlt etwas, fragt der Dialog danach. Bei leerem Feld führen dieselben Wege wie bisher in die Formulare.
 */
@Component({
  selector: 'app-capture-dialog',
  imports: [AppDatePicker, AppIcon, AppSelect, Field, ModalForm, RouterLink, SaveFeedback, Segmented],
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
  private readonly read = computed(() => interpret(this.text(), this.now(), this.chosen() ?? this.quickAdd.preset() ?? undefined));
  /** Es gibt etwas zu zeigen: ein Satz, oder die Art steht schon fest („Aufgabe hinzufügen“) */
  protected readonly active = computed(() => !!this.text().trim() || !!this.quickAdd.preset());
  /** Der Satz fragt nur nach, was darin fehlt. */
  protected readonly needsAmount = computed(() => this.isMoney() && !this.read().amount);
  protected readonly needsDate = computed(() => this.read().kind === 'event' && !this.read().date);
  protected readonly draft = computed<CaptureDraft>(() => {
    const read = this.read();
    return { ...read, amount: read.amount ?? parseEuro(this.typedAmount()), date: read.date ?? (this.needsDate() ? this.pickedDate() || null : null) };
  });
  protected readonly choice = computed(() => {
    const choice = KINDS.find((k) => k.kind === this.draft().kind)!;
    const place = choice.kind === 'task' ? this.placeKind() : 'me';
    return place === 'me' ? choice : { ...choice, tone: place === 'trip' ? ('travel' as const) : ('household' as const) };
  });

  // Aufgabe: persönlich, im Haushalt oder für eine Reise
  protected readonly places = PLACES;
  protected readonly placeKind = signal<TaskPlace['kind']>('me');
  private readonly trips = signal<Trip[] | null>(null);
  protected readonly tripOptions = computed(() => (this.trips() ?? []).map((t) => ({ value: String(t.id), label: t.title })));
  private readonly pickedTrip = signal('');
  /** Nur bei einer einzigen Reise vorgewählt, sonst fragt der Dialog */
  protected readonly trip = computed(() => this.trips()?.find((t) => String(t.id) === (this.pickedTrip() || (this.trips()!.length === 1 ? String(this.trips()![0].id) : ''))) ?? null);
  protected readonly tripValue = computed(() => (this.trip() ? String(this.trip()!.id) : ''));
  private readonly place = computed<TaskPlace>(() => {
    const kind = this.placeKind();
    return kind === 'trip' ? { kind, trip: this.trip() } : { kind };
  });
  /** Wer die Aufgabe sehen wird – vor dem Speichern. */
  protected readonly audience = computed(() => {
    if (this.placeKind() === 'me') return 'Nur du siehst sie.';
    if (this.placeKind() === 'household') return 'Alle in deinem Haushalt sehen sie. Zuständig ist zuerst niemand.';
    return this.trip() && this.trip()!.participants.length > 1 ? 'Alle Mitreisenden sehen sie. Zuständig ist zuerst niemand.' : '';
  });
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
  private loading: 'finance' | 'household' | 'travel' | null = null;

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
        return [day || 'ohne Datum', time, this.placeKind() === 'household' ? 'Haushalt' : this.placeKind() === 'trip' ? this.trip()?.title : ''].filter(Boolean).join(' · ');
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
        this.trips.set(null);
        this.loading = null;
        this.loadFor(this.active() ? this.choice().tone : null);
      });
    });
    effect(() => {
      const area = this.active() ? this.choice().tone : null;
      untracked(() => this.quickAdd.open() && this.loadFor(area));
    });
    // Jede Änderung am Inhalt macht Fehler und Warnung hinfällig
    effect(() => {
      this.draft();
      this.category();
      this.place();
      this.trips(); // „laden noch“ stimmt nicht mehr, sobald sie da sind
      this.shopping();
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
  protected pickTrip(id: string): void {
    this.pickedTrip.set(id);
  }
  protected close(): void {
    if (this.saving()) return;
    this.leave();
  }
  private leave(): void {
    this.reset();
    this.quickAdd.preset.set(null);
    this.quickAdd.open.set(false);
  }
  private reset(): void {
    this.text.set('');
    this.chosen.set(undefined);
    this.pickedDate.set('');
    this.typedAmount.set('');
    this.pickedCategory.set('');
    this.placeKind.set('me');
    this.pickedTrip.set('');
    this.blocked.set('');
  }

  /** Kategorien, Einkaufsliste oder Reisen erst holen, wenn der Satz sie braucht. */
  private loadFor(area: QuickAddItem['tone'] | null): void {
    if (area === null || area === 'organisation') {
      if (this.blocked()) this.loading = null; // beim nächsten Mal neu prüfen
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
        : area === 'travel'
          ? this.saver.trips().pipe(map((trips) => () => {
              this.trips.set(trips);
              if (!trips.length) this.blocked.set('Du hast gerade keine anstehende Reise, in der du etwas eintragen kannst.');
            }))
        // Ohne Haushalt antwortet auch die Einkaufsliste mit 400: So steht es da, bevor jemand speichert
        : this.saver.shopping().pipe(map((overview) => () => this.shopping.set(overview)));
    request.pipe(takeUntilDestroyed(this.destroyed)).subscribe({
      next: (apply) => this.loading === area && apply(),
      error: (e) => {
        if (this.loading !== area) return;
        this.blocked.set(
          area === 'household' && e?.status === 400
            ? this.draft().kind === 'task'
              ? 'Du hast noch keinen Haushalt. Lege ihn unter „Alles“ › Haushalt an oder trag die Aufgabe nur für dich ein.'
              : 'Für Einkäufe brauchst du einen Haushalt. Lege ihn unter „Alles“ › Haushalt an oder trag das hier als Aufgabe ein.'
            : connectionErrorMessage(e, LOAD_ERROR[area]),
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
    if (this.saving() || !this.active()) return;
    const draft = this.draft();
    const problem = this.problem(draft);
    this.error.set(problem);
    if (problem) return;
    this.saving.set(true);
    const context = { category: Number(this.category()), shopping: this.shopping(), place: this.place() };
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
        this.leave();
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
    if (draft.kind === 'task' && this.placeKind() === 'household' && !this.shopping()) return 'Einen Moment, dein Haushalt lädt noch.';
    if (draft.kind === 'task' && this.placeKind() === 'trip' && !this.trip()) return this.trips() ? 'Für welche Reise?' : 'Einen Moment, deine Reisen laden noch.';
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
