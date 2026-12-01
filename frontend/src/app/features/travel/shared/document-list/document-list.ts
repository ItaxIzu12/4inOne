import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { ReisenApi, TravelDocument, Trip } from '../../data/travel-api.service';
import { DOCUMENT_META, documentLabel, fileSize, validity } from '../document-logic';
import { localDay } from '../travel-logic';

/**
 * Liste von Reisedokumenten (Reisen V2 Stufe 4) – im Reiter „Dokumente“ und auf der Seite „Dokumente & Checklisten“.
 * Art mit Symbol, Name, Gültigkeit in Worten (rot/bernstein nur zusätzlich zum Text), Datei öffnen (geprüfter Abruf,
 * im Browser als Blob – nie als öffentliche Adresse), „Nur ich“/„Für Mitreisende“, Schloss bei verschlüsselten Scans.
 */
@Component({
  selector: 'app-document-list',
  imports: [AppIcon],
  templateUrl: './document-list.html',
  styleUrl: './document-list.scss',
})
export class DocumentList {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);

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
}
