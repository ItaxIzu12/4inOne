import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { connectionErrorMessage } from '../../shared/features/connections/connections-section';
import { QuickAdd, QuickAddDraft, QuickAddItem, quickAddItems } from '../../shared/features/navigation/quick-add';
import { SegmentOption, Segmented } from '../../shared/ui/data/segmented';
import { AppDatePicker } from '../../shared/ui/form/date-picker';
import { Field } from '../../shared/ui/form/field';
import { ModalForm } from '../../shared/ui/form/modal-form';
import { AppSelect } from '../../shared/ui/form/select';
import { AppTimePicker } from '../../shared/ui/form/time-picker';
import { AppIcon, IconName } from '../../shared/ui/icons/app-icon';
import { Feedback, SaveFeedback, feedbackAction, feedbackText } from '../../shared/ui/save-feedback/save-feedback';
import { isoDay } from '../../shared/utils/dates/calendar-week';
import { FALLBACK_CATEGORY, FinanceCategory, FinanceTransaction, PrivateFinanceApi, euros } from '../finance/data/private-finance-api.service';
import { suggestCategory } from '../finance/shared/category-suggestion';
import { expenseOverrun } from '../finance/shared/finance-tabs';
import { ShoppingListDto, ShoppingOverviewDto } from '../household/data/household-api.service';
import { NOTE_MAX_LENGTH } from '../organization/shared/note-format';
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
/** Erst die Handlung, dann das kurze Formular dazu. Eine Reise braucht mehr Angaben und beginnt gleich in Reisen. */
type ActionKind = Exclude<CaptureKind, 'income'>;
const ACTIONS: Record<QuickAddItem['kind'], string> = {
  task: 'Aufgabe erstellen',
  event: 'Termin erstellen',
  expense: 'Ausgabe erfassen',
  shopping: 'Einkaufsartikel hinzufügen',
  note: 'Notiz erstellen',
  trip: 'Reise anlegen',
};
const ACTION_ORDER = Object.keys(ACTIONS) as QuickAddItem['kind'][];
type Step = 'choose' | 'sentence' | ActionKind;
type FieldName = 'title' | 'amount' | 'body' | 'date' | 'end' | 'trip';
const PLACES: readonly SegmentOption<TaskPlace['kind']>[] = [{ value: 'me', label: 'Nur für mich' }, { value: 'household', label: 'Haushalt' }, { value: 'trip', label: 'Reise' }];
/** Titel in Organisation (backend organisation/models.py) */
const MAX_TITLE = 120;

/**
 * Hinter „+“ (D42): zuerst die Handlung, dann ein kurzes Formular mit dem Nötigsten. „Alle Angaben“ führt mit den
 * Eingaben in das Formular des Bereichs. Daneben bleibt der eine Satz: Was daraus wird, steht vor dem Speichern da und
 * lässt sich mit einem Tipp ändern; fehlt etwas, fragt der Dialog danach.
 */
@Component({
  selector: 'app-capture-dialog',
  imports: [AppDatePicker, AppIcon, AppSelect, AppTimePicker, Field, ModalForm, RouterLink, SaveFeedback, Segmented],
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
  protected readonly maxNote = NOTE_MAX_LENGTH;
  private readonly changes = inject(ChangeDetectorRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly items = computed(() => quickAddItems(this.demo()));
  protected readonly actions = computed(() => ACTION_ORDER.map((kind) => ({ ...this.items().find((i) => i.kind === kind)!, label: ACTIONS[kind] })));

  protected readonly step = signal<Step>('choose');
  /** Art des kurzen Formulars; null bei Auswahl und Satz */
  protected readonly form = computed(() => {
    const step = this.step();
    return step === 'choose' || step === 'sentence' ? null : step;
  });
  protected readonly dialogTitle = computed(() => (this.form() ? ACTIONS[this.form()!] : this.step() === 'sentence' ? 'In einem Satz' : 'Was kommt dazu?'));

  protected readonly text = signal('');
  private readonly now = signal(clock());
  private readonly chosen = signal<CaptureKind | undefined>(undefined);
  private readonly pickedDate = signal('');
  protected readonly typedAmount = signal('');
  private readonly read = computed(() => interpret(this.text(), this.now(), this.chosen()));
  // Felder der kurzen Formulare. Beim Wechsel der Handlung bleiben sie stehen.
  protected readonly name = signal('');
  protected readonly body = signal('');
  protected readonly quantity = signal('');
  protected readonly time = signal('');
  protected readonly endTime = signal('');
  /** Ausgabe: heute, bis jemand etwas anderes wählt */
  protected readonly date = computed(() => this.pickedDate() || (this.form() === 'expense' ? this.now().day : ''));
  /** Es gibt etwas zu zeigen: ein kurzes Formular oder ein Satz */
  protected readonly active = computed(() => !!this.form() || (this.step() === 'sentence' && !!this.text().trim()));
  /** Ungespeichertes, auch wenn es ohne Tippen entstand (Datum, Auswahl, Umschalter) */
  protected readonly changed = computed(
    () =>
      this.placeKind() !== 'me' ||
      [this.text(), this.name(), this.body(), this.quantity(), this.time(), this.endTime(), this.typedAmount(), this.pickedDate(), this.pickedCategory(), this.pickedList()].some((v) => !!v.trim()),
  );
  /** Der Satz fragt nur nach, was darin fehlt. */
  protected readonly needsAmount = computed(() => !this.form() && this.isMoney() && !this.read().amount);
  protected readonly needsDate = computed(() => !this.form() && this.read().kind === 'event' && !this.read().date);
  protected readonly draft = computed<CaptureDraft>(() => {
    const kind = this.form();
    if (kind) {
      const title = this.name().trim();
      return {
        kind,
        title,
        body: this.body().trim(),
        date: this.date() || null,
        time: kind === 'event' ? this.time() || null : null,
        endTime: kind === 'event' ? this.endTime() || null : null,
        amount: parseEuro(this.typedAmount()),
        items: title ? [{ name: title, quantity: this.quantity().trim() }] : [],
      };
    }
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
  protected readonly isMoney = computed(() => this.draft().kind === 'expense' || this.draft().kind === 'income');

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
  private readonly lists = signal<ShoppingListDto[]>([]);
  protected readonly listOptions = computed(() => this.lists().map((l) => ({ value: String(l.id), label: l.name })));
  private readonly pickedList = signal('');
  protected readonly listValue = computed(() => this.pickedList() || String(this.shopping()?.list.id ?? ''));

  /** Was im kurzen Formular noch fehlt; steht nach dem ersten Absenden am Feld. */
  private readonly missing = computed<Partial<Record<FieldName, string>>>(() => {
    const kind = this.form();
    const draft = this.draft();
    const found: Partial<Record<FieldName, string>> = {};
    if (!kind) return found;
    if (kind === 'expense' && !draft.amount) found.amount = this.typedAmount().trim() ? 'Bitte gib den Betrag als Zahl an, zum Beispiel 4,50.' : 'Welcher Betrag? Zum Beispiel 4,50.';
    if (kind === 'task' && !draft.title) found.title = 'Was ist zu tun?';
    if (kind === 'event' && !draft.title) found.title = 'Wie heißt der Termin?';
    if (kind === 'shopping' && !draft.title) found.title = 'Was soll auf die Liste?';
    if (kind === 'note' && !draft.body && !draft.title) found.body = 'Schreib etwas in die Notiz.';
    if (kind === 'event') {
      if (!draft.date) found.date = 'An welchem Tag?';
      if (draft.endTime && !draft.time) found.end = 'Wann beginnt der Termin?';
      else if (draft.endTime && draft.endTime === draft.time) found.end = 'Beginn und Ende sind gleich.';
    }
    if (kind === 'task' && this.placeKind() === 'trip' && this.trips()?.length && !this.trip()) found.trip = 'Für welche Reise?';
    return found;
  });
  private readonly tried = signal(false);
  protected readonly errors = computed(() => (this.tried() ? this.missing() : {}));
  /** „22 bis 1 Uhr“ endet am nächsten Tag – das soll niemand erraten müssen. */
  protected readonly overnight = computed(() => !!this.time() && !!this.endTime() && this.endTime() < this.time());
  protected readonly future = computed(() => this.form() === 'expense' && this.date() > this.now().day);
  /** Formular des Bereichs mit allen Feldern. Haushalt und Reise führen ihre Aufgaben selbst: Dort entstünde sie sonst unbemerkt privat. */
  protected readonly fullForm = computed(() => {
    const kind = this.form();
    return kind && !(kind === 'task' && this.placeKind() !== 'me') ? this.items().find((i) => i.kind === kind)! : null;
  });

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
        this.lists.set([]);
        this.loading = null;
        this.step.set(this.quickAdd.preset() ?? 'choose');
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

  /** Handlung oder Satz gewählt: Das erste Feld bekommt den Fokus noch im selben Tipp, sonst öffnet iOS keine Tastatur. */
  protected go(kind: QuickAddItem['kind'] | 'sentence'): void {
    if (kind === 'trip') return;
    this.step.set(kind);
    this.changes.detectChanges();
    this.focus('[data-first]');
  }
  /** Zurück zur Auswahl; was schon eingegeben ist, bleibt für die nächste Handlung stehen. */
  protected back(): void {
    const from = this.step();
    this.step.set('choose');
    this.tried.set(false);
    this.error.set('');
    this.overrun.set(null);
    this.changes.detectChanges();
    this.focus(`[data-action="${from}"]`);
  }
  private focus(selector: string): void {
    this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
  }
  /** Weiter im Formular des Bereichs, mit dem, was schon dasteht. Es steht nie in der Adresse. */
  protected handOver(kind: QuickAddItem['kind']): void {
    const draft: QuickAddDraft = {
      title: this.name().trim() || undefined,
      body: this.body().trim() || undefined,
      amount: this.typedAmount().trim() || undefined,
      category: this.pickedCategory() || undefined,
      date: this.pickedDate() || undefined,
      time: this.time() || undefined,
      endTime: this.endTime() || undefined,
      quantity: this.quantity().trim() || undefined,
      list: this.pickedList() || undefined,
    };
    const relevant: Record<QuickAddItem['kind'], (keyof QuickAddDraft)[]> = {
      task: ['title', 'date'],
      event: ['title', 'date', 'time', 'endTime'],
      expense: ['title', 'amount', 'category', 'date'],
      shopping: ['title', 'quantity', 'list'],
      note: ['title', 'body'],
      trip: ['title'],
    };
    this.quickAdd.handOver(relevant[kind].some((key) => draft[key]) ? Object.fromEntries(relevant[kind].map((key) => [key, draft[key]])) : null);
    this.leave();
  }
  protected pickList(id: string): void {
    if (id === this.listValue()) return;
    this.pickedList.set(id);
    this.shopping.set(null);
    this.saver.shopping(id).pipe(takeUntilDestroyed(this.destroyed)).subscribe({
      next: (overview) => this.pickedList() === id && this.shopping.set(overview),
      error: (e) => this.pickedList() === id && this.error.set(connectionErrorMessage(e, 'Die Einkaufsliste konnte nicht geladen werden.')),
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
    this.name.set('');
    this.body.set('');
    this.quantity.set('');
    this.time.set('');
    this.endTime.set('');
    this.pickedList.set('');
    this.tried.set(false);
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
        : forkJoin([this.saver.shopping(this.pickedList() || null), this.saver.lists().pipe(catchError(() => of([] as ShoppingListDto[])))]).pipe(
            map(([overview, lists]) => () => {
              this.lists.set(lists);
              if (!this.pickedList() || String(overview.list.id) === this.pickedList()) this.shopping.set(overview);
            }),
          );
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
    this.tried.set(true);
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
    const first = Object.values(this.missing())[0];
    if (first) return first;
    if (this.isMoney()) {
      if (!draft.amount) return 'Welcher Betrag? Zum Beispiel 4,50.';
      if (!this.money()) return 'Einen Moment, deine Kategorien laden noch.';
      return this.category() ? '' : 'Bitte wähle eine Kategorie.';
    }
    if (draft.kind === 'shopping') return !this.shopping() ? 'Einen Moment, deine Einkaufsliste lädt noch.' : draft.items.length ? '' : 'Was soll auf die Liste?';
    if (!draft.title && !draft.body) return 'Schreib noch dazu, worum es geht.';
    if (draft.title.length > MAX_TITLE) return `Bitte kürze den Text auf ${MAX_TITLE} Zeichen.`;
    // Haushalt: nicht aufs Laden warten. Ohne Haushalt lehnt der Server ab und sagt es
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
