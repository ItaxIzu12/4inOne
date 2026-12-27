import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Observable } from 'rxjs';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import {
  HomeLinksApi,
  Id,
  MaintenancePlannerRow,
  MaintenancePlannerState,
  homeLinkError,
} from '../../../shared/features/connections/home-links-api.service';
import { MaintenancePlanDto } from '../data/inventory.models';

const TONE: Record<string, 'ok' | 'warn' | 'danger'> = {
  ACTIVE: 'ok',
  DONE: 'ok',
  DIVERGED: 'warn',
  SOURCE_ARCHIVED: 'warn',
  EVENT_DELETED: 'danger',
  FAILED: 'danger',
};

/**
 * „Im Kalender“ (Home Phase 08 § 5): eine Wartung als echter Termin im eigenen Planner. Verschieben, Erledigen und
 * Zurücknehmen ziehen den Termin nach; wer den Termin im Planner von Hand verschiebt, behält ihn – hier steht dann
 * „Abweichend“ mit „Angleichen“. Gelöscht wird ein Termin nur auf ausdrücklichen Wunsch.
 */
@Component({
  selector: 'app-maintenance-planner',
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './maintenance-planner.html',
  styleUrls: ['../shared/household-common.scss', '../shared/home-links.scss'],
})
export class MaintenancePlanner {
  private readonly api = inject(HomeLinksApi);

  readonly entryId = input.required<Id>();
  /** Die Wartungen der Seite – ändern sie sich, wird der Kalenderstand neu geholt. */
  readonly plans = input.required<MaintenancePlanDto[]>();

  protected readonly state = signal<MaintenancePlannerState | null>(null);
  protected readonly hidden = signal(false);
  protected readonly loadError = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal<Id | null>(null);
  protected readonly confirmUnlink = signal<Id | null>(null);
  protected readonly status = signal('');

  protected readonly rows = computed(() => {
    const byId = new Map((this.state()?.plans ?? []).map((r) => [String(r.plan), r]));
    return this.plans()
      .filter((p) => !p.is_archived || byId.get(String(p.id))?.link)
      .map((p) => ({ plan: p, row: byId.get(String(p.id)) ?? null }));
  });

  constructor() {
    effect(() => {
      this.entryId();
      this.plans();
      untracked(() => this.load());
    });
  }

  protected load(): void {
    this.loadError.set('');
    this.api.maintenancePlanner(this.entryId()).subscribe({
      next: (s) => this.state.set(s),
      error: (e: { status?: number }) => {
        if (e?.status === 403 || e?.status === 404) this.hidden.set(true);
        else this.loadError.set(homeLinkError(e, 'Der Kalenderstand konnte nicht geladen werden.'));
      },
    });
  }

  protected tone(row: MaintenancePlannerRow): string {
    return TONE[row.link?.status ?? ''] ?? 'ok';
  }

  protected add(plan: MaintenancePlanDto): void {
    this.run(plan, this.api.addMaintenanceEvent(plan.id), `„${plan.title}“ steht im Kalender.`);
  }
  protected align(plan: MaintenancePlanDto): void {
    this.run(plan, this.api.alignMaintenanceEvent(plan.id), `Termin für „${plan.title}“ angeglichen.`);
  }
  protected unlink(plan: MaintenancePlanDto, deleteEvent: boolean): void {
    this.confirmUnlink.set(null);
    this.run(plan, this.api.unlinkMaintenanceEvent(plan.id, deleteEvent), deleteEvent ? 'Termin gelöscht.' : 'Verknüpfung gelöst – der Termin bleibt im Kalender.');
  }

  private run(plan: MaintenancePlanDto, call: Observable<MaintenancePlannerState>, done: string): void {
    if (this.busy()) return;
    this.busy.set(plan.id);
    this.error.set('');
    this.status.set('');
    call.subscribe({
      next: (s) => {
        this.busy.set(null);
        this.state.set(s);
        this.status.set(done);
      },
      error: (e: unknown) => {
        this.busy.set(null);
        this.error.set(homeLinkError(e));
        this.load();
      },
    });
  }

  protected day(iso: string | null): string {
    return iso ? new Date(`${iso.slice(0, 10)}T12:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
  }
  protected moment(iso: string): string {
    return new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
}
