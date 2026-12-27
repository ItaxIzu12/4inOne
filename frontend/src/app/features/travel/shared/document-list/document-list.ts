import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { ReisenApi, TravelDocument, Trip } from '../../data/travel-api.service';
import { DOCUMENT_META, SENSITIVE, documentLabel, fileSize, validity } from '../document-logic';
import { TripOfflineSync } from '../trip-offline-sync';
import { localDay } from '../travel-logic';

/**
 * Liste von Reisedokumenten (Reisen V2 Stufe 4) – im Reiter „Dokumente“ und auf der Seite „Dokumente & Checklisten“.
 * Art mit Symbol, Name, Gültigkeit in Worten (rot/bernstein nur zusätzlich zum Text), Datei öffnen (geprüfter Abruf,
 * im Browser als Blob – nie als öffentliche Adresse), „Nur ich“/„Für Mitreisende“, Schloss bei verschlüsselten Scans.
 * Stufe 7: je Dokument mit Datei „Offline“ ein/aus (nur mit Konto, nicht in der Demo); Ausweis/Visum erst nach Hinweis,
 * dass die Kopie unverschlüsselt im Speicher dieses Browsers liegt.
 */
@Component({
  selector: 'app-document-list',
  imports: [AppIcon],
  templateUrl: './document-list.html',
  styleUrls: ['../trip-common.scss', './document-list.scss'],
})
export class DocumentList {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);
  protected readonly offline = inject(TripOfflineSync);

  readonly documents = input.required<TravelDocument[]>();
  /** Reise für die Gültigkeitsprüfung („läuft vor Reiseende ab“); auf der Seite je Dokument die eigene Reise. */
  readonly trip = input<Trip | null>(null);
  readonly trips = input<Trip[]>([]);
  readonly showTrip = input(false);
  readonly edit = output<TravelDocument>();

  protected readonly meta = DOCUMENT_META;
  protected readonly label = documentLabel;
  protected readonly size = fileSize;
  readonly today = localDay(new Date());
  readonly message = signal('');
  /** Ausweis/Visum: wartet auf „Trotzdem offline speichern“ */
  readonly confirming = signal<number | null>(null);
  readonly busy = signal<number | null>(null);

  constructor() {
    void this.offline.load();
  }

  status(d: TravelDocument) {
    const trip = this.trip() ?? this.trips().find((t) => t.id === d.trip) ?? null;
    return validity(d, this.today, trip);
  }

  open(d: TravelDocument): void {
    this.message.set('');
    // Fenster sofort öffnen (sonst blockiert der Browser es), Inhalt nach dem geprüften Abruf setzen
    const target = window.open('', '_blank');
    this.api
      .documentFile(d.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          if (target) target.location.href = url;
          else window.location.assign(url);
          setTimeout(() => URL.revokeObjectURL(url), 60_000);
        },
        error: () => {
          target?.close();
          this.message.set(`„${d.title}“ ließ sich nicht öffnen.${d.has_file ? '' : ''} In der Demo gibt es keine Dateien.`);
        },
      });
  }

  /** Herunterladen mit dem gespeicherten Dateinamen – ebenfalls über den geprüften Abruf, nie über eine öffentliche Adresse. */
  download(d: TravelDocument): void {
    this.message.set('');
    this.api
      .documentFile(d.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = d.file_name || d.title;
          a.rel = 'noopener';
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 60_000);
        },
        error: () => this.message.set(`„${d.title}“ ließ sich nicht herunterladen. In der Demo gibt es keine Dateien.`),
      });
  }

  protected sensitive(d: TravelDocument): boolean {
    return SENSITIVE.includes(d.category);
  }

  async toggleOffline(d: TravelDocument, confirmed = false): Promise<void> {
    this.message.set('');
    // Erst wissen, was auf dem Gerät liegt: Ein sehr früher Klick auf „Offline“ entfernte die Kopie sonst nicht
    await this.offline.load();
    if (this.offline.isDocOffline(d.id)) {
      this.confirming.set(null);
      await this.offline.removeDocument(d.id);
      return;
    }
    if (this.sensitive(d) && !confirmed) {
      this.confirming.set(d.id);
      return;
    }
    this.confirming.set(null);
    this.busy.set(d.id);
    const trip = this.trip() ?? this.trips().find((t) => t.id === d.trip) ?? null;
    try {
      const reason = await this.offline.saveDocument(d, d.trip ? (trip?.end_date ?? null) : null);
      if (reason) this.message.set(reason);
    } catch {
      this.message.set(`„${d.title}“ ließ sich nicht offline speichern. Prüfe die Verbindung und versuche es noch einmal.`);
    } finally {
      this.busy.set(null);
    }
  }
}
