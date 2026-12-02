import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Observable, forkJoin } from 'rxjs';
import { AppShell } from '../../../layout/app-shell';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { AppTimePicker } from '../../../shared/ui/form/time-picker';
import { Segmented, SegmentOption } from '../../../shared/ui/data/segmented';
import { IdeaCategory, IdeaKind, ReisenApi, Trip, TripIdea } from '../data/travel-api.service';
import { IDEA_CATEGORY_META, IDEA_CATEGORY_ORDER, IDEA_KIND_META, IDEA_KIND_ORDER, adoptTarget, ideaCategoryLabel, urlHost } from '../shared/idea-logic';
import { TravelEditorialTheme } from '../shared/travel-editorial-theme';
import { TravelSubnav } from '../shared/travel-subnav';
import { shortRange } from '../shared/travel-logic';

type Filter = 'ALL' | IdeaCategory | 'IN_TRIP';
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Reisen › Entdecken (Reisen V2 Stufe 5, Spezifikation § 4.5): persönliche Wunschliste – Reiseziele, Sehenswürdigkeiten,
 * Unterkünfte, Links, Notizen –, nach Kategorie gefiltert. Kein Katalog, keine Bewertungen oder Preise, keine
 * Vorschaubilder fremder Seiten; Fotos nur eigene. „In Reise übernehmen“ legt erst nach Bestätigung etwas an.
 */
@Component({
  selector: 'app-discover-page',
  imports: [AppShell, AppIcon, Field, ModalForm, AppSelect, AppDatePicker, AppTimePicker, Segmented, ReactiveFormsModule, TravelEditorialTheme, TravelSubnav],
  templateUrl: './discover-page.html',
  styleUrls: ['../shared/trip-common.scss', '../trip-dialogs.scss', './discover-page.scss'],
})
export class DiscoverPage {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);

  readonly ideas = signal<TripIdea[]>([]);
  readonly trips = signal<Trip[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly filter = signal<Filter>('ALL');
  readonly photos = signal<Record<number, string>>({});
  protected readonly kindMeta = IDEA_KIND_META;
  protected readonly categoryMeta = IDEA_CATEGORY_META;
  protected readonly categoryLabel = ideaCategoryLabel;
  protected readonly host = urlHost;
  readonly kinds = IDEA_KIND_ORDER.map((value) => ({ value, ...IDEA_KIND_META[value] }));
  readonly categories = IDEA_CATEGORY_ORDER.map((value) => ({ value, ...IDEA_CATEGORY_META[value] }));
  readonly filterOptions: SegmentOption<Filter>[] = [
    { value: 'ALL', label: 'Alle' },
    ...IDEA_CATEGORY_ORDER.filter((c) => c !== 'OTHER').map((c) => ({ value: c as Filter, label: IDEA_CATEGORY_META[c].label })),
    { value: 'IN_TRIP', label: 'In Reisen' },
  ];
  readonly shown = computed(() => {
    const f = this.filter();
    return this.ideas().filter((i) => (f === 'ALL' ? true : f === 'IN_TRIP' ? !!i.trip : i.category === f));
  });
  /** Reisen, in die ich etwas übernehmen darf */
  readonly editableTrips = computed(() => this.trips().filter((t) => (t.my_role === 'OWNER' || t.my_role === 'EDITOR') && t.status !== 'CANCELLED'));
  readonly tripOptions = computed<SelectOption[]>(() => this.editableTrips().map((t) => ({ value: String(t.id), label: `${t.title} · ${shortRange(t)}` })));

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
  readonly category = signal<IdeaCategory>('NATURE');
  readonly photoFile = signal<File | null>(null);
  readonly removePhoto = signal(false);
  readonly saving = signal(false);
  readonly formError = signal('');
  readonly submitted = signal(false);
  readonly form = this.fb.nonNullable.group({ title: [''], place: [''], country: [''], custom_category: [''], url: [''], note: [''], season: [''] });

  openEditor(idea?: TripIdea): void {
    this.editing.set(idea ?? null);
    this.kind.set(idea?.kind ?? 'DESTINATION');
    this.category.set(idea?.category ?? 'NATURE');
    this.photoFile.set(null);
    this.removePhoto.set(false);
    this.formError.set('');
    this.submitted.set(false);
    this.form.reset({ title: idea?.title ?? '', place: idea?.place ?? '', country: idea?.country ?? '', custom_category: idea?.custom_category ?? '',
      url: idea?.url ?? '', note: idea?.note ?? '', season: idea?.season ?? '' });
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
    if (url && !/^https?:\/\//i.test(url)) {
      this.formError.set('Bitte eine Adresse mit http:// oder https:// angeben.');
      return;
    }
    const data: Partial<TripIdea> = {
      kind: this.kind(), category: this.category(), title: v.title.trim(), place: v.place.trim(), country: v.country.trim(),
      custom_category: v.custom_category.trim(), url, note: v.note.trim(), season: v.season.trim(),
      ...(this.removePhoto() ? { remove_image: true } : {}),
    };
    const id = this.editing()?.id;
    this.saving.set(true);
    this.api.saveIdea(data, this.photoFile(), id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (saved) => {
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

  // ---------- In Reise übernehmen (immer mit Bestätigung) ----------
  readonly adopting = signal<TripIdea | null>(null);
  readonly adoptError = signal('');
  readonly adoptSaving = signal(false);
  readonly adoptNote = signal('');
  readonly adoptForm = this.fb.nonNullable.group({ trip: [''], date: [''], time: [''] });
  readonly adoptKind = computed(() => (this.adopting() ? adoptTarget(this.adopting()!.kind) : 'event'));

  adopt(idea: TripIdea): void {
    if (adoptTarget(idea.kind) === 'trip') {
      // Reise daraus planen: Reise-Dialog vorbelegt, gespeichert wird erst dort
      void this.router.navigate([this.router.url.startsWith('/demo') ? '/demo/reisen' : '/reisen'], { queryParams: { idee: idea.id } });
      return;
    }
    const first = this.editableTrips()[0];
    this.adoptError.set('');
    this.adoptForm.reset({ trip: first ? String(first.id) : '', date: first?.start_date ?? '', time: '' });
    this.adopting.set(idea);
  }
  adoptTripChanged(value: string): void {
    this.adoptForm.controls.trip.setValue(value);
    const trip = this.editableTrips().find((t) => t.id === Number(value));
    if (trip) this.adoptForm.controls.date.setValue(trip.start_date);
  }
  confirmAdopt(): void {
    const idea = this.adopting();
    const v = this.adoptForm.getRawValue();
    const trip = this.editableTrips().find((t) => t.id === Number(v.trip));
    if (!idea || !trip || this.adoptSaving()) return;
    if (this.adoptKind() === 'event' && (!v.date || !v.time)) {
      this.adoptError.set('Bitte Tag und Uhrzeit wählen.');
      return;
    }
    const note = [idea.note, idea.url].filter((x) => x.trim()).join(' · ').slice(0, 240);
    const request: Observable<unknown> = this.adoptKind() === 'stay'
      ? this.api.saveBooking({ trip: trip.id, kind: 'STAY', title: idea.title, status: 'PLANNED', address: [idea.place, idea.country].filter((x) => x.trim()).join(', '),
          start_date: trip.start_date, end_date: trip.end_date, note })
      : this.api.saveEvent(trip.timezone
          ? { trip: trip.id, title: idea.title, kind: 'ACTIVITY', location: idea.place, note, timezone: trip.timezone, starts_local: `${v.date}T${v.time}` }
          : { trip: trip.id, title: idea.title, kind: 'ACTIVITY', location: idea.place, note, starts_at: new Date(`${v.date}T${v.time}`).toISOString() });
    this.adoptSaving.set(true);
    this.adoptError.set('');
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.api.saveIdea({ trip: trip.id }, null, idea.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
          next: (saved) => this.ideas.update((list) => list.map((i) => (i.id === saved.id ? saved : i))),
          error: () => undefined,
        });
        this.adoptSaving.set(false);
        this.adopting.set(null);
        this.adoptNote.set(`„${idea.title}“ steht jetzt in „${trip.title}“ (${this.adoptKind() === 'stay' ? 'Buchungen, geplant' : 'Ablauf'}).`);
      },
      error: () => {
        this.adoptSaving.set(false);
        this.adoptError.set('Das hat nicht geklappt. Bitte versuche es erneut.');
      },
    });
  }
}
