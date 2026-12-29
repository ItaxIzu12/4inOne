import { ScrollHint } from '../../../shared/ui/directives/scroll-hint';
import { TravelMedia } from '../shared/travel-media/travel-media';
import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { AppShell } from '../../../layout/app-shell';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { AppTimePicker } from '../../../shared/ui/form/time-picker';
import { Segmented, SegmentOption } from '../../../shared/ui/data/segmented';
import { SearchField } from '../../../shared/ui/data/search-field';
import { IdeaAdoptRequest, IdeaAdoption, IdeaCategory, IdeaKind, ReisenApi, Trip, TripIdea } from '../data/travel-api.service';
import {
  IDEA_CATEGORY_META, IDEA_CATEGORY_ORDER, IDEA_KIND_META, IDEA_KIND_ORDER, IdeaCategoryFilter, IdeaFilter, IdeaOrigin, IdeaView, NO_FILTER,
  adoptTarget, adoptionLabel, customCategories, duplicateText, filterIdeas, ideaCategoryLabel, isFiltered, parseTags, safeHref, tagsError,
  topTags, urlError, urlHost,
} from '../shared/idea-logic';
import { TravelEditorialTheme } from '../shared/travel-editorial-theme';
import { TravelPageHeader } from '../shared/travel-page-header';
import { MobileAction } from '../../../shared/ui/mobile-action/mobile-action';
import { shortRange } from '../shared/travel-logic';
import { SubmissionKey, fileMark } from '../../../shared/utils/idempotency';

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Reisen › Entdecken (Reisen V2 Stufe 5, Spezifikation § 4.5; erweitert 05.12.2026 – docs/travel/TRAVEL_DISCOVERY_UX.md):
 * persönliche Wunschliste – Reiseziele, Sehenswürdigkeiten, Unterkünfte, Links, Notizen – mit Favoriten, Tags, Suche
 * und Filtern. Kein Katalog, keine Bewertungen oder Preise, keine Vorschaubilder fremder Seiten; Fotos nur eigene.
 * „In Reise übernehmen“ legt erst nach Bestätigung etwas an, merkt sich die Herkunft und warnt vor Dubletten.
 */
@Component({
  selector: 'app-discover-page',
  imports: [AppShell, AppIcon, ScrollHint, Field, ModalForm, AppSelect, AppDatePicker, AppTimePicker, Segmented, SearchField, RouterLink, NgTemplateOutlet, ReactiveFormsModule, TravelEditorialTheme, TravelPageHeader, MobileAction, TravelMedia],
  templateUrl: './discover-page.html',
  styleUrls: ['../shared/trip-common.scss', '../trip-dialogs.scss', './discover-page.scss'],
})
export class DiscoverPage {
  private readonly api = inject(ReisenApi);
  /** Noch einmal gesendet (etwa nach einem Verbindungsfehler) bleibt es ein Eintrag. */
  private readonly submission = new SubmissionKey();
  private readonly destroy = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);

  readonly ideas = signal<TripIdea[]>([]);
  readonly trips = signal<Trip[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly photos = signal<Record<number, string>>({});
  protected readonly kindMeta = IDEA_KIND_META;
  protected readonly categoryMeta = IDEA_CATEGORY_META;
  protected readonly categoryLabel = ideaCategoryLabel;
  protected readonly host = urlHost;
  protected readonly href = safeHref;
  protected readonly adoptionText = adoptionLabel;
  readonly kinds = IDEA_KIND_ORDER.map((value) => ({ value, ...IDEA_KIND_META[value] }));
  readonly categories = IDEA_CATEGORY_ORDER.map((value) => ({ value, ...IDEA_CATEGORY_META[value] }));

  // ---------- Suche und Filter (docs/travel/TRAVEL_DISCOVERY_UX.md § 3) ----------
  readonly query = signal('');
  readonly view = signal<IdeaView>('ALL');
  readonly category = signal<IdeaCategoryFilter>('ALL');
  readonly kindFilter = signal<IdeaKind | 'ALL'>('ALL');
  readonly tag = signal('');
  /** E9: Herkunft – nur sichtbar, wenn jemand aus dem Haushalt Ideen teilt */
  readonly origin = signal<IdeaOrigin>('ALL');
  readonly viewOptions: SegmentOption<IdeaView>[] = [
    { value: 'ALL', label: 'Alle' },
    { value: 'FAVORITES', label: 'Favoriten' },
    { value: 'IN_TRIP', label: 'In Reisen' },
  ];
  readonly originOptions: SegmentOption<IdeaOrigin>[] = [
    { value: 'ALL', label: 'Alle' },
    { value: 'MINE', label: 'Von mir' },
    { value: 'HOUSEHOLD', label: 'Aus dem Haushalt' },
  ];
  readonly kindOptions: SelectOption[] = [{ value: 'ALL', label: 'Alle Arten' }, ...IDEA_KIND_ORDER.map((k) => ({ value: k, label: IDEA_KIND_META[k].label }))];
  readonly hasShared = computed(() => this.ideas().some((i) => i.mine === false));
  readonly customs = computed(() => customCategories(this.ideas()));
  readonly tags = computed(() => topTags(this.ideas()));
  readonly filterState = computed<IdeaFilter>(() => ({
    query: this.query(), view: this.view(), category: this.category(), kind: this.kindFilter(), tag: this.tag(),
    origin: this.hasShared() ? this.origin() : 'ALL',
  }));
  readonly filtered = computed(() => isFiltered(this.filterState()));
  readonly shown = computed(() => filterIdeas(this.ideas(), this.filterState()));
  /** Ohne Filter: Favoriten als eigene Sammlung oben, darunter alle übrigen */
  readonly favorites = computed(() => (this.filtered() ? [] : this.shown().filter((i) => i.favorite)));
  readonly others = computed(() => (this.filtered() ? this.shown() : this.shown().filter((i) => !i.favorite)));
  resetFilters(): void {
    this.query.set(NO_FILTER.query);
    this.view.set(NO_FILTER.view);
    this.category.set(NO_FILTER.category);
    this.kindFilter.set(NO_FILTER.kind);
    this.tag.set(NO_FILTER.tag);
    this.origin.set(NO_FILTER.origin);
  }
  pickCategory(value: IdeaCategoryFilter): void {
    this.category.set(this.category() === value ? 'ALL' : value);
  }
  custom(name: string): IdeaCategoryFilter {
    return `custom:${name}`;
  }
  /** Typisiert den Kontext der Karten-Vorlage (ng-template kennt den Typ sonst nicht) */
  asIdea(value: unknown): TripIdea {
    return value as TripIdea;
  }
  pickTag(value: string): void {
    this.tag.set(this.tag() === value ? '' : value);
  }
  setKindFilter(value: string): void {
    this.kindFilter.set(value as IdeaKind | 'ALL');
  }
  /** Reisen, in die ich etwas übernehmen darf */
  readonly editableTrips = computed(() => this.trips().filter((t) => (t.my_role === 'OWNER' || t.my_role === 'EDITOR') && t.status !== 'CANCELLED'));
  readonly tripOptions = computed<SelectOption[]>(() => this.editableTrips().map((t) => ({ value: String(t.id), label: `${t.title} · ${shortRange(t)}` })));
  protected readonly base = computed(() => (this.router.url.startsWith('/demo') ? '/demo/reisen' : '/reisen'));

  /** Herkunft lesbar: wohin die Idee übernommen wurde; die Reise/den Entwurf aus „Reise daraus planen“ zusätzlich */
  origins(idea: TripIdea): { text: string; link: string[] | null; params: Record<string, string | number> | null; draft: boolean }[] {
    const rows: { text: string; link: string[] | null; params: Record<string, string | number> | null; draft: boolean }[] = (idea.adoptions ?? []).map((a) => ({
      text: adoptionLabel(a), link: [this.base()], params: { trip: a.trip, tab: a.type === 'stay' ? 'buchungen' : 'ablauf' }, draft: false,
    }));
    if (idea.trip && idea.trip_title && !(idea.adoptions ?? []).some((a) => a.trip === idea.trip)) {
      rows.push(idea.trip_is_draft
        ? { text: `Im Entwurf „${idea.trip_title}“`, link: [this.base()], params: { filter: 'draft' }, draft: true }
        : { text: `In Reise „${idea.trip_title}“`, link: [this.base()], params: { trip: idea.trip }, draft: false });
    }
    return rows;
  }

  // ---------- Favorit (sofort, mit Rücksprung bei Fehler) ----------
  readonly favoriteError = signal('');
  toggleFavorite(idea: TripIdea): void {
    const favorite = !idea.favorite;
    const set = (value: boolean) => this.ideas.update((list) => list.map((i) => (i.id === idea.id ? { ...i, favorite: value } : i)));
    set(favorite);
    this.favoriteError.set('');
    this.api.saveIdea({ favorite }, null, idea.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      error: () => {
        set(!favorite);
        this.favoriteError.set(`„${idea.title}“ konnte nicht ${favorite ? 'als Favorit gemerkt' : 'aus den Favoriten genommen'} werden.`);
      },
    });
  }

  where(idea: TripIdea): string {
    return [idea.place, idea.country].filter((v) => v.trim()).join(', ');
  }

  constructor() {
    this.load();
    this.destroy.onDestroy(() => Object.values(this.photos()).forEach((url) => URL.revokeObjectURL(url)));
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    forkJoin({ ideas: this.api.ideas(), trips: this.api.trips('upcoming') })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: ({ ideas, trips }) => {
          this.ideas.set(ideas);
          this.trips.set(trips);
          this.loading.set(false);
          ideas.filter((i) => i.has_image).forEach((i) => this.loadPhoto(i.id));
        },
        error: () => {
          this.loading.set(false);
          this.error.set('Deine Ideen konnten nicht geladen werden.');
        },
      });
  }
  private loadPhoto(id: number): void {
    this.api.ideaImage(id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (blob) => {
        const old = this.photos()[id];
        if (old) URL.revokeObjectURL(old);
        this.photos.update((p) => ({ ...p, [id]: URL.createObjectURL(blob) }));
      },
      error: () => undefined,
    });
  }

  // ---------- Idee anlegen/bearbeiten ----------
  readonly editing = signal<TripIdea | null>(null);
  readonly editorOpen = signal(false);
  readonly kind = signal<IdeaKind>('DESTINATION');
  readonly editCategory = signal<IdeaCategory>('NATURE');
  readonly photoFile = signal<File | null>(null);
  readonly removePhoto = signal(false);
  readonly saving = signal(false);
  readonly formError = signal('');
  readonly submitted = signal(false);
  readonly form = this.fb.nonNullable.group({ title: [''], place: [''], country: [''], custom_category: [''], url: [''], note: [''], season: [''],
    tags: [''], favorite: [false], shared_household: [false], share_image: [false] });

  openEditor(idea?: TripIdea): void {
    this.editing.set(idea ?? null);
    this.kind.set(idea?.kind ?? 'DESTINATION');
    this.editCategory.set(idea?.category ?? 'NATURE');
    this.photoFile.set(null);
    this.removePhoto.set(false);
    this.formError.set('');
    this.submitted.set(false);
    this.form.reset({ title: idea?.title ?? '', place: idea?.place ?? '', country: idea?.country ?? '', custom_category: idea?.custom_category ?? '',
      url: idea?.url ?? '', note: idea?.note ?? '', season: idea?.season ?? '', tags: (idea?.tags ?? []).join(', '), favorite: idea?.favorite ?? false,
      shared_household: idea?.shared_household ?? false, share_image: idea?.share_image ?? false });
    this.editorOpen.set(true);
  }
  pickPhoto(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    this.formError.set('');
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type) || file.size > 10 * 1024 * 1024) {
      this.formError.set('Bitte ein Foto (JPG, PNG, WebP) bis 10 MB wählen.');
      return;
    }
    this.photoFile.set(file);
    this.removePhoto.set(false);
  }
  saveIdea(): void {
    this.submitted.set(true);
    const v = this.form.getRawValue();
    if (!v.title.trim() || this.saving()) return;
    const url = v.url.trim();
    const tags = parseTags(v.tags);
    const problem = urlError(url) || tagsError(tags);
    if (problem) {
      this.formError.set(problem);
      return;
    }
    const data: Partial<TripIdea> = {
      kind: this.kind(), category: this.editCategory(), tags, favorite: v.favorite, title: v.title.trim(), place: v.place.trim(), country: v.country.trim(),
      custom_category: v.custom_category.trim(), url, note: v.note.trim(), season: v.season.trim(),
      shared_household: v.shared_household, share_image: v.shared_household && v.share_image,
      ...(this.removePhoto() ? { remove_image: true } : {}),
    };
    const id = this.editing()?.id;
    this.saving.set(true);
    this.api.saveIdea(data, this.photoFile(), id, this.submission.for([data, fileMark(this.photoFile())])).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (saved) => {
        this.submission.reset();
        this.saving.set(false);
        this.editorOpen.set(false);
        this.ideas.update((list) => (id ? list.map((i) => (i.id === id ? saved : i)) : [saved, ...list]));
        if (saved.has_image && this.photoFile()) this.loadPhoto(saved.id);
        if (!saved.has_image) this.photos.update(({ [saved.id]: _, ...rest }) => rest);
      },
      error: (err: { error?: Record<string, string[] | string> }) => {
        this.saving.set(false);
        const first = err?.error ? Object.values(err.error)[0] : null;
        this.formError.set((Array.isArray(first) ? first[0] : first) || 'Die Idee konnte nicht gespeichert werden.');
      },
    });
  }
  deleteIdea(): void {
    const idea = this.editing();
    if (!idea || this.saving()) return;
    this.api.removeIdea(idea.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.editorOpen.set(false);
        this.ideas.update((list) => list.filter((i) => i.id !== idea.id));
      },
      error: () => this.formError.set('Die Idee konnte nicht gelöscht werden.'),
    });
  }

  // ---------- In Reise übernehmen (immer mit Bestätigung, Herkunft und Dublettenschutz im Backend) ----------
  readonly adopting = signal<TripIdea | null>(null);
  readonly adoptError = signal('');
  readonly adoptSaving = signal(false);
  readonly adoptNote = signal('');
  /** 409 der API: steht schon in der Reise – erst „Trotzdem übernehmen“ legt an */
  readonly adoptConflict = signal<IdeaAdoption | null>(null);
  readonly adoptForm = this.fb.nonNullable.group({ trip: [''], date: [''], time: [''] });
  readonly adoptKind = computed(() => (this.adopting() ? adoptTarget(this.adopting()!.kind) : 'event'));
  readonly conflictText = computed(() => {
    const idea = this.adopting();
    const existing = this.adoptConflict();
    return idea && existing ? duplicateText(idea.title, existing) : '';
  });

  adopt(idea: TripIdea): void {
    if (adoptTarget(idea.kind) === 'trip') {
      // Reise daraus planen: Reise-Dialog vorbelegt, gespeichert wird erst dort
      void this.router.navigate([this.base()], { queryParams: { idee: idea.id } });
      return;
    }
    const first = this.editableTrips()[0];
    this.adoptError.set('');
    this.adoptConflict.set(null);
    this.adoptForm.reset({ trip: first ? String(first.id) : '', date: first?.start_date ?? '', time: '' });
    this.adopting.set(idea);
  }
  adoptTripChanged(value: string): void {
    this.adoptForm.controls.trip.setValue(value);
    this.adoptConflict.set(null);
    const trip = this.editableTrips().find((t) => t.id === Number(value));
    if (trip) this.adoptForm.controls.date.setValue(trip.start_date);
  }
  confirmAdopt(): void {
    const idea = this.adopting();
    const v = this.adoptForm.getRawValue();
    const trip = this.editableTrips().find((t) => t.id === Number(v.trip));
    if (!idea || !trip || this.adoptSaving()) return;
    if (this.adoptKind() === 'event' && !v.date) {
      this.adoptError.set('Bitte einen Tag wählen.');
      return;
    }
    const target = this.adoptKind() === 'stay' ? 'stay' : 'event';
    const body: IdeaAdoptRequest = target === 'stay'
      ? { target, trip: trip.id, force: !!this.adoptConflict() }
      : { target, trip: trip.id, date: v.date, time: v.time || null, force: !!this.adoptConflict() };
    this.adoptSaving.set(true);
    this.adoptError.set('');
    this.api.adoptIdea(idea.id, body).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (result) => {
        this.adoptSaving.set(false);
        this.adopting.set(null);
        this.adoptConflict.set(null);
        this.ideas.update((list) => list.map((i) => (i.id === result.idea.id ? result.idea : i)));
        this.adoptNote.set(`„${idea.title}“ steht jetzt in „${trip.title}“ (${target === 'stay' ? 'Buchungen, geplant' : v.time ? 'Ablauf' : 'Ablauf, ohne Uhrzeit'}).`);
      },
      error: (err: { status?: number; error?: { existing?: IdeaAdoption } & Record<string, unknown> }) => {
        this.adoptSaving.set(false);
        if (err?.status === 409 && err.error?.existing) {
          this.adoptConflict.set(err.error.existing);
          return;
        }
        this.adoptError.set(firstError(err?.error) || 'Das hat nicht geklappt. Bitte versuche es erneut.');
      },
    });
  }

  // ---------- Geteilte Idee übernehmen (E9): eigene Kopie ohne Foto und Reise ----------
  readonly copying = signal<number | null>(null);
  copyIdea(idea: TripIdea): void {
    if (this.copying()) return;
    this.copying.set(idea.id);
    this.adoptNote.set('');
    this.draftError.set('');
    this.api.copyIdea(idea.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (copy) => {
        this.copying.set(null);
        this.ideas.update((list) => [copy, ...list]);
        this.adoptNote.set(`„${copy.title}“ steht jetzt auch in deinen Ideen.`);
      },
      error: () => {
        this.copying.set(null);
        this.draftError.set('Die Idee konnte nicht übernommen werden.');
      },
    });
  }

  // ---------- Als Entwurf merken (E5): Reiseziel ohne Termin unter Meine Reisen festhalten – einmal ----------
  readonly drafting = signal<number | null>(null);
  readonly draftError = signal('');
  keepAsDraft(idea: TripIdea): void {
    if (this.drafting()) return;
    this.drafting.set(idea.id);
    this.adoptNote.set('');
    this.draftError.set('');
    this.api.adoptIdea(idea.id, { target: 'draft' }).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (result) => {
        this.drafting.set(null);
        this.ideas.update((list) => list.map((i) => (i.id === result.idea.id ? result.idea : i)));
        this.adoptNote.set(`„${idea.title}“ steht jetzt als Entwurf unter Meine Reisen – ohne Termin, bis du einen Zeitraum festlegst.`);
      },
      error: (err: { status?: number; error?: { existing?: IdeaAdoption } }) => {
        this.drafting.set(null);
        this.draftError.set(err?.status === 409 && err.error?.existing
          ? duplicateText(idea.title, err.error.existing)
          : `„${idea.title}“ ließ sich nicht als Entwurf merken. Bitte versuche es erneut.`);
      },
    });
  }
}

/** Erste Fehlermeldung einer DRF-Antwort ({"feld": ["Text"]} oder {"detail": "Text"}) */
function firstError(error: Record<string, unknown> | undefined): string {
  if (!error) return '';
  const first = Object.values(error)[0];
  return (Array.isArray(first) ? String(first[0] ?? '') : typeof first === 'string' ? first : '');
}
