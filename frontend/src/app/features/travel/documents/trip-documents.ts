import { Component, computed, input, output } from '@angular/core';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { TravelDocument, Trip } from '../data/travel-api.service';
import { DocumentList } from '../shared/document-list/document-list';
import { validity } from '../shared/document-logic';
import { localDay } from '../shared/travel-logic';

/**
 * Reise › Dokumente (Reisen V2 Stufe 4): Unterlagen dieser Reise – eigene und von Mitreisenden geteilte. Oben ein Hinweis,
 * wenn ein Dokument vor dem Reiseende abläuft. Reiseunabhängige Dokumente (Reisepass, Jahrespolice) stehen auf der
 * Seite „Dokumente & Checklisten“.
 */
@Component({
  selector: 'app-trip-documents',
  imports: [AppIcon, DocumentList],
  template: `
    <section class="card" aria-labelledby="docs-title">
      <div class="card-head">
        <div>
          <h2 id="docs-title" class="card-title"><app-icon name="folder" aria-hidden="true" />Dokumente</h2>
          <p class="muted docs-intro">Buchungsbestätigung, Versicherung, Visum – griffbereit. Nur du siehst deine, außer du teilst sie mit den Mitreisenden.</p>
        </div>
        <button type="button" class="primary" (click)="add.emit()"><app-icon name="plus" aria-hidden="true" />Dokument</button>
      </div>
      @if (warnings()) {
        <p class="docs-warn"><app-icon name="info" aria-hidden="true" />{{ warnings() === 1 ? 'Ein Dokument läuft' : warnings() + ' Dokumente laufen' }} vor dem Reiseende ab oder sind abgelaufen.</p>
      }
      @if (documents().length) {
        <app-document-list [documents]="documents()" [trip]="trip()" (edit)="edit.emit($event)" />
      } @else {
        <div class="empty">
          <app-icon name="folder" aria-hidden="true" />
          <p>Noch keine Dokumente für diese Reise. Ein Reisepass braucht keinen Scan – Name und Ablaufdatum genügen für die Erinnerung.</p>
        </div>
      }
    </section>
  `,
  styleUrls: ['../shared/trip-common.scss'],
  styles: `
    .docs-intro { margin: var(--space-1) 0 0; }
    .docs-warn { display: flex; align-items: center; gap: var(--space-2); margin: 0 0 var(--space-3); color: var(--error); font-size: var(--fs-meta); font-weight: 600; }
    .docs-warn app-icon { width: 16px; height: 16px; flex: none; }
  `,
})
export class TripDocuments {
  readonly trip = input.required<Trip>();
  readonly documents = input.required<TravelDocument[]>();
  readonly add = output<void>();
  readonly edit = output<TravelDocument>();
  readonly warnings = computed(() => {
    const today = localDay(new Date());
    return this.documents().filter((d) => validity(d, today, this.trip())?.tone === 'red').length;
  });
}
