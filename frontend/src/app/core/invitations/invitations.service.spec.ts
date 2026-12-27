import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { API_BASE_URL } from '../api.config';
import { AuthService } from '../auth/auth.service';
import { InvitationsService } from './invitations.service';

describe('InvitationsService – Reise-Erinnerungen (Travel R1)', () => {
  let service: InvitationsService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthService, useValue: { currentUser: signal(null) } }],
    });
    service = TestBed.inject(InvitationsService);
    backend = TestBed.inject(HttpTestingController);
  });

  it('trennt Erinnerungen von Einladungen und Annahmen und zählt sie als ungelesen', () => {
    service.refresh();
    backend.expectOne(`${API_BASE_URL}/notifications/`).flush({
      unread: 2,
      items: [
        { id: 1, kind: 'REMINDER', read: false, created_at: '2027-07-16T16:05:00Z',
          reminder: { topic: 'CHECKIN', title: 'Online-Check-in ist offen', text: 'Flug VRN → MUC', due_at: '2027-07-16T16:05:00Z',
            due_label: 'fällig 16.07., 18:05 Ortszeit VRN', icon: 'ticket', link: '/reisen/meine-reisen', query: { trip: 9 } } },
        { id: 2, kind: 'CONTACT_ACCEPTED', read: false, created_at: '2027-07-16T15:00:00Z', accepted: { name: 'Lena' } },
      ],
    });
    backend.expectOne(`${API_BASE_URL}/invitations/`).flush({ received: [], sent: [] });

    expect(service.reminders().map((n) => n.reminder.title)).toEqual(['Online-Check-in ist offen']);
    expect(service.accepted().map((n) => n.id)).toEqual([2]);
    expect(service.pending()).toEqual([]);
    expect(service.unread()).toBe(2);
  });
});
