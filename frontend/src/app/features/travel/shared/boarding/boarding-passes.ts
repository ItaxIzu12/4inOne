import { Component, output, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { ReisenApi, Trip } from '../../data/travel-api.service';
import { BarcodeFormat, BoardingPass, DETECTOR_FORMATS, passDate } from '../boarding-logic';
import { isCurrent, isOriginalFile } from '../boarding-import-logic';
import { saveOfflinePasses } from '../boarding-offline';
import { BoardingImport } from './boarding-import';
import { BoardingPassView } from './boarding-pass-view';

interface DetectedBarcode {
  format: string;
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<DetectedBarcode[]>;
}
type BarcodeDetectorCtor = (new (opts: { formats: string[] }) => BarcodeDetectorLike) & { getSupportedFormats?: () => Promise<string[]> };

/** Text der Fehlermeldung aus einer API-Antwort (oder ein allgemeiner). */
export function boardingError(error: unknown, fallback = 'Die Bordkarte ließ sich nicht hinzufügen.'): string {
  const e = error as { status?: number; error?: { detail?: string } } | null;
  if (e?.error?.detail) return e.error.detail;
  if (e?.status === 0) return 'Keine Verbindung. Versuch es gleich noch einmal.';
  return fallback;
}

/**
 * Reise › Übersicht › „Bordkarten“ (Schritt 1, docs/BORDKARTE_KONZEPT.md): die eigenen Bordkarten dieser Reise. Rein
 * kommt die echte Bordkarte der Airline. PDF und Wallet-Datei (.pkpass) gehen durch den Original-Import
 * (docs/travel/TRAVEL_BOARDING_PASS_IMPORT.md): prüfen, Vorschau, bestätigen – das Original wird unverändert und
 * verschlüsselt gespeichert. Screenshots liest zuerst der Browser selbst (BarcodeDetector, Bild bleibt auf dem Gerät);
 * kann er das nicht, liest der Server den Code und verwirft das Bild sofort. Nur die eigene Person sieht ihre Karten.
 */
@Component({
  selector: 'app-boarding-passes',
  imports: [AppIcon, BoardingPassView, BoardingImport],
  templateUrl: './boarding-passes.html',
  styleUrls: ['../trip-common.scss', './boarding-passes.scss'],
})
export class BoardingPasses {
  private readonly api = inject(ReisenApi);
  private readonly destroyRef = inject(DestroyRef);
  readonly trip = input.required<Trip>();
  /** Darf Buchungen anlegen (dann wird ein Flug aus dem Code vorgeschlagen). */
  readonly canEdit = input(false);
  /** „Als Flug übernehmen“: Vorschlag aus dem Code einer neuen Bordkarte (Reisen V2 Stufe 3) – gespeichert erst im Dialog. */
  readonly suggestFlight = output<NonNullable<BoardingPass['suggestion']>>();
  /** Nach dem Hinzufügen ohne passenden Flug: der Vorschlag, bis man ihn übernimmt oder verwirft. */
  readonly suggestion = signal<BoardingPass['suggestion'] | null>(null);
  /** Ändert sich, sobald Bordkarten hinzukommen oder gehen (Eltern laden z. B. „Meine Flüge“ neu). */
  readonly changed = output<void>();

  readonly passes = signal<BoardingPass[]>([]);
  /** Aktuelle Karten oben; durch eine neue Version ersetzte darunter (bleiben nachvollziehbar). */
  readonly current = computed(() => this.passes().filter(isCurrent));
  readonly replaced = computed(() => this.passes().filter((p) => !isCurrent(p)));
  /** PDF oder Wallet-Datei, gerade in der Prüfung (Original-Import) */
  readonly importFile = signal<File | null>(null);
  readonly loaded = signal(false);
  /** Laden gescheitert: nie so tun, als gäbe es keine Bordkarten. */
  readonly loadError = signal('');
  /** Löschen/Zuordnen gescheitert – steht in der Vollbild-Ansicht, sie verdeckt diese Karte. */
  readonly viewError = signal('');
  readonly busy = signal(false);
  readonly message = signal('');
  readonly openId = signal<number | null>(null);
  readonly open = computed(() => this.passes().find((p) => p.id === this.openId()) ?? null);
  protected readonly passDate = passDate;

  constructor() {
    effect(() => this.load(this.trip().id));
  }

  retry(): void {
    this.load(this.trip().id);
  }
  show(id: number | null): void {
    this.viewError.set('');
    this.openId.set(id);
  }

  private load(tripId: number): void {
    this.api
      .boardingPasses(tripId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (passes) => {
          this.passes.set(passes);
          this.loadError.set('');
          this.loaded.set(true);
          // Offline nur der Code aktueller Karten – Originale (PDF, Wallet) gibt es nur mit Netz
          if (this.api.cachesOffline) saveOfflinePasses(tripId, this.trip().title, passes.filter(isCurrent), new Date(), this.trip().end_date);
        },
        error: (error) => {
          this.passes.update((rows) => rows.filter((p) => p.trip === tripId)); // nie Karten der vorigen Reise stehen lassen
          this.loadError.set(boardingError(error, 'Deine Bordkarten konnten nicht geladen werden.'));
        },
      });
  }

  route(p: BoardingPass): string {
    return p.from_code && p.to_code ? `${p.from_code} → ${p.to_code}` : 'Bordkarte';
  }
  meta(p: BoardingPass): string {
    return [p.flight_number, passDate(p.flight_date), p.seat ? `Sitz ${p.seat}` : ''].filter(Boolean).join(' · ');
  }
  /** Stand in Worten (nicht nur als Farbe): Original, Zuordnung, Version. */
  status(p: BoardingPass): string {
    const parts = [];
    if (p.superseded_by) parts.push('Ersetzt durch neuere Version');
    else if (!p.message) parts.push('Nur Original, kein lesbarer Code');
    else if (p.original) parts.push(p.original.content_type === 'application/pdf' ? 'Original-PDF' : 'Wallet-Datei');
    if (!p.superseded_by) parts.push(p.booking ? 'Flug zugeordnet' : 'Keinem Flug zugeordnet');
    if ((p.legs ?? 1) > 1) parts.push(`Flug ${p.leg} von ${p.legs}`);
    if ((p.version ?? 1) > 1) parts.push(`Version ${p.version}`);
    return parts.join(' · ');
  }

  imported(result: { passes: BoardingPass[]; suggestion: BoardingPass['suggestion'] | null }): void {
    this.importFile.set(null);
    const count = result.passes.length;
    this.message.set(count === 1 ? 'Bordkarte mit Original gespeichert.' : `${count} Bordkarten mit Original gespeichert.`);
    this.suggestion.set(this.canEdit() && result.suggestion ? result.suggestion : null);
    this.load(this.trip().id);
    this.changed.emit();
    if (count === 1) this.openId.set(result.passes[0].id);
  }

  /** Flug bestätigen oder lösen (Vollbild-Ansicht). */
  assign(event: { pass: BoardingPass; booking: number | null }): void {
    this.viewError.set('');
    this.api
      .assignBoardingPass(event.pass.id, event.booking)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (saved) => {
          this.passes.update((rows) => rows.map((r) => (r.id === saved.id ? { ...r, ...saved } : r)));
          this.message.set(saved.booking ? 'Flug zugeordnet.' : 'Zuordnung gelöst.');
          this.changed.emit();
        },
        error: (error) => this.viewError.set(boardingError(error, 'Die Zuordnung ließ sich nicht speichern.')),
      });
  }

  takeSuggestion(): void {
    const s = this.suggestion();
    if (s) this.suggestFlight.emit(s);
    this.suggestion.set(null);
  }

  async pick(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.message.set('');
    const isImage = file.type.startsWith('image/');
    if (!isImage && !isOriginalFile(file)) {
      this.message.set('Bitte eine Wallet-Datei (.pkpass), eine PDF-Bordkarte oder einen Screenshot wählen.');
      return;
    }
    if (!isImage) {
      // PDF oder Wallet-Datei: Original-Import – prüfen, Vorschau, bestätigen (docs/travel/TRAVEL_DOCUMENT_IMPORT_FLOW.md)
      this.importFile.set(file);
      return;
    }
    // Screenshot: zuerst hier auf dem Gerät lesen (Chrome, Android); klappt das nicht, liest der Server das Bild (Safari,
    // Firefox). Gespeichert wird nur der Code, nicht das Bild.
    this.busy.set(true);
    const found = await this.readLocally(file);
    if (found) {
      this.save(this.api.addBoardingPassCode(this.trip().id, found.format, found.message));
      return;
    }
    this.save(this.api.uploadBoardingPass(this.trip().id, file));
  }

  /** Code mit dem BarcodeDetector des Browsers lesen; null, wenn es den nicht gibt oder er nichts findet. */
  private async readLocally(file: File): Promise<{ format: BarcodeFormat; message: string } | null> {
    const Detector = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    if (!Detector) return null;
    try {
      const supported = (await Detector.getSupportedFormats?.()) ?? Object.keys(DETECTOR_FORMATS);
      const formats = Object.keys(DETECTOR_FORMATS).filter((f) => supported.includes(f));
      if (!formats.length) return null;
      const bitmap = await createImageBitmap(file);
      const found = (await new Detector({ formats }).detect(bitmap)).find((b) => DETECTOR_FORMATS[b.format] && b.rawValue);
      bitmap.close?.();
      return found ? { format: DETECTOR_FORMATS[found.format], message: found.rawValue } : null;
    } catch {
      return null;
    }
  }

  private save(request: ReturnType<ReisenApi['addBoardingPassCode']>): void {
    this.busy.set(true);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (pass) => {
        this.busy.set(false);
        this.message.set(
          pass.ambiguous
            ? 'Bordkarte hinzugefügt. Sie passt zu mehreren Flügen dieser Reise – trag am richtigen Flug die Flugnummer ein, dann ordnet Lumiknot sie zu.'
            : 'Bordkarte hinzugefügt.',
        );
        this.suggestion.set(this.canEdit() && pass.suggestion ? pass.suggestion : null);
        this.load(this.trip().id);
        this.changed.emit();
        // Die Karte öffnet sich wie immer; ein Vorschlag steht danach in dieser Karte (unter der Liste)
        this.openId.set(pass.id);
      },
      error: (error) => {
        this.busy.set(false);
        this.message.set(boardingError(error));
      },
    });
  }

  remove(pass: BoardingPass): void {
    this.viewError.set('');
    this.api
      .deleteBoardingPass(pass.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.openId.set(null);
          this.message.set('Bordkarte gelöscht.');
          this.load(this.trip().id);
          this.changed.emit();
        },
        error: (error) => this.viewError.set(boardingError(error, 'Die Bordkarte ließ sich nicht löschen.')),
      });
  }
}
