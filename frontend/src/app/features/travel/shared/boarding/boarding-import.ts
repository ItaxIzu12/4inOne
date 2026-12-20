import { Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { Field } from '../../../../shared/ui/form/field';
import { ModalForm } from '../../../../shared/ui/form/modal-form';
import { AppDatePicker } from '../../../../shared/ui/form/date-picker';
import { AppSelect, SelectOption } from '../../../../shared/ui/form/select';
import { ReisenApi, Trip } from '../../data/travel-api.service';
import { BoardingPass, passDate } from '../boarding-logic';
import { IMPORT_FIELDS, ImportField, ImportPreview, ImportPreviewSegment, ImportSegmentChoice, fileSize, sourceLabel } from '../boarding-import-logic';

type SegmentForm = FormGroup<{
  add: FormControl<boolean>;
  booking: FormControl<string>;
  replace: FormControl<boolean>;
  fields: FormGroup<Record<ImportField, FormControl<string>>>;
}>;

const NO_FLIGHT = '';

/** Text der Fehlermeldung aus einer API-Antwort. */
function detailOf(error: unknown, fallback: string): string {
  const e = error as { status?: number; error?: { detail?: string } } | null;
  if (e?.error?.detail) return e.error.detail;
  if (e?.status === 0) return 'Keine Verbindung. Versuch es gleich noch einmal.';
  return fallback;
}

/**
 * Original-Bordkarte importieren (docs/travel/TRAVEL_DOCUMENT_IMPORT_FLOW.md): Der Server prüft die Datei und liest sie
 * (speichert dabei nichts); hier sieht die Person jede Angabe mit ihrer Herkunft, korrigiert, wählt den Flug und
 * bestätigt. Erst dann wird das Original unverändert und verschlüsselt gespeichert. Keine Gültigkeitsgarantie – ob die
 * Bordkarte gilt, entscheidet die Airline.
 */
@Component({
  selector: 'app-boarding-import',
  imports: [ReactiveFormsModule, ModalForm, Field, AppIcon, AppDatePicker, AppSelect],
  templateUrl: './boarding-import.html',
  styleUrl: './boarding-import.scss',
})
export class BoardingImport {
  private readonly api = inject(ReisenApi);
  private readonly destroyRef = inject(DestroyRef);
  readonly trip = input.required<Trip>();
  /** Gewählte Datei (PDF oder Wallet-Datei); null = Dialog zu. */
  readonly file = input<File | null>(null);
  readonly closed = output<void>();
  /** Gespeichert: die neuen Bordkarten (eine je übernommenem Segment). */
  readonly imported = output<{ passes: BoardingPass[]; suggestion: BoardingPass['suggestion'] | null }>();

  readonly preview = signal<ImportPreview | null>(null);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly problem = signal('');
  readonly segmentErrors = signal<Record<string, string[]>>({});
  /** Rahmen für den Dialog; je Segment ein eigenes FormGroup (ohne FormArray – hält das Start-Bundle klein) */
  readonly form = new FormGroup({});
  readonly segmentForms = signal<SegmentForm[]>([]);
  protected readonly fieldsList = IMPORT_FIELDS;
  protected readonly sourceLabel = sourceLabel;
  protected readonly fileSize = fileSize;
  protected readonly passDate = passDate;

  readonly flightOptions = computed<SelectOption[]>(() => [
    { value: NO_FLIGHT, label: 'Keinem Flug zuordnen' },
    ...(this.preview()?.flights ?? []).map((f) => ({
      value: String(f.id),
      label: [`${f.from_place || '?'} → ${f.to_place || '?'}`, f.flight_number, passDate(f.start_date), f.start_time].filter(Boolean).join(' · '),
    })),
  ]);
  readonly blocked = computed(() => !!this.preview()?.duplicate_file);
  readonly title = computed(() => (this.preview()?.kind === 'unreadable' ? 'Original von Hand zuordnen' : 'Bordkarte prüfen'));

  constructor() {
    effect(() => {
      const file = this.file();
      if (file) this.load(file);
      else this.reset();
    });
  }

  private reset(): void {
    this.preview.set(null);
    this.problem.set('');
    this.segmentErrors.set({});
    this.segmentForms.set([]);
  }

  private load(file: File): void {
    this.reset();
    this.loading.set(true);
    this.api
      .previewBoardingPass(this.trip().id, file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (preview) => {
          this.loading.set(false);
          this.preview.set(preview);
          this.segmentForms.set(preview.segments.map((seg) => this.segmentForm(seg, preview)));
        },
        error: (error) => {
          this.loading.set(false);
          this.problem.set(detailOf(error, 'Die Datei ließ sich nicht prüfen.'));
        },
      });
  }

  private segmentForm(seg: ImportPreviewSegment, preview: ImportPreview): SegmentForm {
    const fields = {} as Record<ImportField, FormControl<string>>;
    for (const [name] of IMPORT_FIELDS) fields[name] = new FormControl(seg.fields[name].value, { nonNullable: true });
    const booking = seg.suggested_booking ?? (preview.kind === 'unreadable' && preview.flights.length === 1 ? preview.flights[0].id : null);
    return new FormGroup({
      // Schon gespeichert (gleicher Code): standardmäßig weglassen – übernehmen heißt dann „als neue Version“
      add: new FormControl(seg.duplicate_of === null, { nonNullable: true }),
      booking: new FormControl(booking ? String(booking) : NO_FLIGHT, { nonNullable: true }),
      // Gleicher Flug, anderer Code (z. B. neuer Sitz): standardmäßig als neue Version
      replace: new FormControl(seg.replaceable.length === 1, { nonNullable: true }),
      fields: new FormGroup(fields),
    });
  }

  segmentAt(index: number): ImportPreviewSegment {
    return this.preview()!.segments[index];
  }

  flightHint(seg: ImportPreviewSegment): string {
    if (this.preview()?.kind === 'unreadable') return 'Kein lesbarer Code: bitte den Flug selbst wählen.';
    if (seg.suggested_booking) return 'Vorgeschlagen: gleiche Flugnummer (oder Strecke) am selben Tag. Bitte prüfen.';
    if (seg.ambiguous) return 'Mehrere Flüge passen – bitte den richtigen wählen.';
    return this.preview()?.flights.length ? 'Kein Flug passt sicher. Wähle ihn selbst oder ordne später zu.' : 'In dieser Reise gibt es noch keinen Flug.';
  }

  /** Alles, was die Person sieht, geht mit: auch unveränderte Werte (der Server merkt sich nur echte Korrekturen). */
  private choices(): ImportSegmentChoice[] {
    const preview = this.preview()!;
    return this.segmentForms().map((group, index) => {
      const seg = preview.segments[index];
      const value = group.getRawValue();
      const replaces = seg.duplicate_of ?? (value.replace && seg.replaceable.length === 1 ? seg.replaceable[0] : null);
      return {
        leg: seg.leg,
        add: value.add,
        booking: value.booking === NO_FLIGHT ? null : Number(value.booking),
        replaces: value.add ? replaces : null,
        fields: { ...value.fields },
      };
    });
  }

  save(): void {
    const file = this.file();
    if (!file || !this.preview() || this.blocked()) return;
    const choices = this.choices();
    if (!choices.some((c) => c.add)) {
      this.problem.set('Bitte mindestens einen Flug übernehmen – oder abbrechen.');
      return;
    }
    this.problem.set('');
    this.segmentErrors.set({});
    this.saving.set(true);
    this.api
      .importBoardingPass(this.trip().id, file, choices)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (passes) => {
          this.saving.set(false);
          // Neuer Flug nur anbieten, wenn ein übernommenes Segment keinen Flug hat und der Server einen Vorschlag hatte
          const open = this.preview()!.segments.find((s, i) => choices[i].add && !choices[i].booking && s.suggestion);
          this.imported.emit({ passes, suggestion: open?.suggestion ?? null });
        },
        error: (error) => {
          this.saving.set(false);
          const segments = (error as { error?: { segments?: unknown } })?.error?.segments;
          if (segments && typeof segments === 'object') {
            const out: Record<string, string[]> = {};
            for (const [leg, errors] of Object.entries(segments as Record<string, Record<string, string>>)) out[leg] = Object.values(errors ?? {});
            this.segmentErrors.set(out);
            this.problem.set('Bitte die markierten Angaben prüfen.');
          } else {
            this.problem.set(detailOf(error, 'Die Bordkarte ließ sich nicht speichern.'));
          }
        },
      });
  }

  close(): void {
    this.closed.emit();
  }
}
