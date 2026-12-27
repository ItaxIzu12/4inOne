import { Component, computed, input, output } from '@angular/core';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Modal } from '../../../shared/ui/modal/modal';
import { PersonalEvent } from '../data/organization-api.service';
import { AREA_INFO, areaOf, browserTimezone } from '../shared/calendar-logic';
import { longDay } from '../shared/organization-logic';

/**
 * Planner Phase 09 (Cross-Domain): Herkunft eines verknüpften Eintrags aus Finanzen, Haushalt oder Reisen. Statt direkt
 * wegzuspringen sieht man zuerst, woher er kommt (Bereich, Zusammenhang, Ortszeit) und entscheidet: in der Quelle
 * öffnen (dort wird geändert) oder nur im eigenen Kalender ausblenden – die Quelle bleibt dabei unverändert.
 */
@Component({
  selector: 'app-org-source-sheet',
  standalone: true,
  imports: [AppIcon, Modal],
  templateUrl: './org-source-sheet.html',
  styleUrls: ['../shared/org-common.scss', './org-source-sheet.scss'],
})
export class OrgSourceSheet {
  /** Der verknüpfte Eintrag oder null = geschlossen. */
  readonly event = input<PersonalEvent | null>(null);
  readonly busy = input(false);
  readonly openSource = output<PersonalEvent>();
  readonly hide = output<PersonalEvent>();
  readonly closed = output<void>();

  protected readonly area = computed(() => {
    const e = this.event();
    const a = e ? areaOf(e) : null;
    return a ? { key: a, ...AREA_INFO[a] } : null;
  });
  protected readonly when = computed(() => {
    const e = this.event();
    if (!e) return '';
    const start = new Date(e.starts_at);
    if (e.all_day) {
      const day = e.derived?.date ?? '';
      const end = e.ends_at ? new Date(e.ends_at) : null;
      const first = day ? longDay(day) : start.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
      return end ? `${first} bis ${end.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}` : `${first}, ganztägig`;
    }
    return `${start.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(start)} Uhr`;
  });
  /** Ortszeit, wenn der Ort in einer anderen Zone liegt als das Gerät (Flug in Tokio: „00:30 Uhr Ortszeit (Asia/Tokyo)“). */
  protected readonly localTime = computed(() => {
    const e = this.event();
    const zone = e?.derived?.timezone;
    if (!e || e.all_day || !zone || zone === browserTimezone()) return '';
    try {
      const at = new Date(e.starts_at);
      const text = at.toLocaleString('de-DE', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      return `${text} Uhr Ortszeit (${zone.replace(/_/g, ' ')})`;
    } catch {
      return '';
    }
  });
  protected readonly canHide = computed(() => !!this.event()?.derived?.key && !!this.event()?.derived?.date);
}

function clock(d: Date): string {
  return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}
