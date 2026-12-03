import { DestroyRef, Signal, computed, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Invitation, InvitationsService } from '../../../core/invitations/invitations.service';
import { SelectOption } from '../../../shared/ui/form/select';
import { ContactOption, ReisenApi, Trip, TripParticipant } from '../data/travel-api.service';

/**
 * Teilnehmer-Dialog einer Reise — Zustand und Ablauf, aus travel.ts gelöst (Reisen V2 Stufe 0, 30.11.2026; Verhalten
 * unverändert). Teilnehmer entstehen nur über Einladungen (core/invitations.py); verwalten darf nur, wer OWNER ist
 * (reisen/permissions.py TripParticipantManagePermission) — das Backend prüft es ohnehin.
 */
export class ParticipantsEditor {
  constructor(
    private readonly deps: {
      api: ReisenApi;
      invitations: InvitationsService;
      demoMode: boolean;
      destroy: DestroyRef;
      trips: Signal<Trip[]>;
      /** Reiseliste neu laden (Rollen und Teilnehmer haben sich geändert). */
      refresh: () => void;
      /** Ich habe eine fremde Reise verlassen: zurück zu Meine Reisen und neu laden. */
      left: () => void;
    },
  ) {}

  readonly tripId = signal<number | null>(null);
  readonly trip = computed(() => this.deps.trips().find((t) => t.id === this.tripId()) ?? null);
  readonly canManage = computed(() => this.trip()?.my_role === 'OWNER');
  readonly saving = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly contacts = signal<ContactOption[]>([]);
  readonly contactOptions = computed<SelectOption[]>(() => this.contacts().map((c) => ({ value: String(c.id), label: c.name })));
  readonly contactId = signal<number | null>(null);
  readonly contactValue = computed(() => (this.contactId() !== null ? String(this.contactId()) : ''));
  readonly role = signal<'VIEWER' | 'EDITOR'>('VIEWER');
  /** Offene Einladungen zu dieser Reise (dieselbe Quelle wie Glocke und Personen & Gruppen). */
  readonly pendingInvites = computed(() => {
    const tripId = this.tripId();
    return this.deps.invitations.sent().filter((i) => i.scope.type === 'TRIP' && i.scope.id === tripId);
  });

  open(trip: Trip): void {
    this.tripId.set(trip.id);
    this.error.set('');
    this.notice.set('');
    this.contactId.set(null);
    this.role.set('VIEWER');
    if (trip.my_role !== 'OWNER') return;
    if (!this.deps.demoMode) this.deps.invitations.refresh();
    this.deps.api
      .contacts()
      .pipe(takeUntilDestroyed(this.deps.destroy))
      .subscribe({
        next: (contacts) => this.contacts.set(contacts),
        error: () => this.contacts.set([]),
      });
  }

  close(): void {
    if (this.saving()) return;
    this.tripId.set(null);
  }

  add(): void {
    const tripId = this.tripId();
    const contactId = this.contactId();
    if (!tripId || contactId === null || this.saving()) return;
    const name = this.contacts().find((c) => c.id === contactId)?.name ?? 'Die Person';
    this.saving.set(true);
    this.error.set('');
    this.notice.set('');
    this.deps.api
      .inviteParticipant(tripId, contactId, this.role())
      .pipe(takeUntilDestroyed(this.deps.destroy))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.contactId.set(null);
          this.role.set('VIEWER');
          this.notice.set(`Einladung gesendet. ${name} ist dabei, sobald ${name} annimmt.`);
          if (!this.deps.demoMode) this.deps.invitations.refresh();
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.error.set(InvitationsService.errorText(err));
        },
      });
  }

  revoke(invitation: Invitation): void {
    this.notice.set('');
    this.deps.invitations.revoke(invitation).pipe(takeUntilDestroyed(this.deps.destroy)).subscribe();
  }

  changeRole(participant: TripParticipant, role: TripParticipant['role']): void {
    this.error.set('');
    this.deps.api
      .updateParticipantRole(participant.id, role)
      .pipe(takeUntilDestroyed(this.deps.destroy))
      .subscribe({
        next: () => this.deps.refresh(),
        error: () => this.error.set(`Die Rolle von „${participant.display_name}“ konnte nicht geändert werden.`),
      });
  }

  remove(participant: TripParticipant): void {
    this.error.set('');
    this.deps.api
      .removeParticipant(participant.id)
      .pipe(takeUntilDestroyed(this.deps.destroy))
      .subscribe({
        next: () => {
          // Wer die Reise selbst verlässt, sieht sie danach nicht mehr — zurück zu Meine Reisen.
          if (participant.is_self && this.trip()?.my_role !== 'OWNER') {
            this.tripId.set(null);
            this.deps.left();
            return;
          }
          this.deps.refresh();
        },
        error: () => this.error.set(`„${participant.display_name}“ konnte nicht entfernt werden.`),
      });
  }
}
