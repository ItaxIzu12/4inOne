import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { AuthService, AuthUser, ProfileChanges } from '../../../core/auth/auth.service';
import { DEFAULT_FAVORITES, DIRECTORY_ENTRIES } from './directory';
import { FAVORITES_MAX, FavoritesService } from './favorites.service';

describe('FavoritesService', () => {
  const user = signal<AuthUser | null>(null);
  let calls: { changes: ProfileChanges; reply: Subject<AuthUser> }[];
  let service: FavoritesService;
  const keys = (demo = false) => service.entries(demo).map((entry) => entry.key);
  const answer = (i: number) => {
    const next = { ...user()!, ...calls[i].changes } as AuthUser;
    user.set(next);
    calls[i].reply.next(next);
    calls[i].reply.complete();
  };

  beforeEach(() => {
    calls = [];
    user.set({ name: 'Mira', email: 'm@example.com', favorites: null });
    const auth = {
      currentUser: user,
      updateProfile: (changes: ProfileChanges) => {
        const reply = new Subject<AuthUser>();
        calls.push({ changes, reply });
        return reply;
      },
    };
    TestBed.configureTestingModule({ providers: [{ provide: AuthService, useValue: auth }] });
    service = TestBed.inject(FavoritesService);
  });

  it('shows the default until something was changed, and nothing when all were removed', () => {
    expect(keys()).toEqual(DEFAULT_FAVORITES);
    user.set({ ...user()!, favorites: [] });
    expect(keys()).toEqual([]);
  });

  it('skips keys this version does not know', () => {
    user.set({ ...user()!, favorites: ['gibt-es-nicht', 'finance-goals'] });
    expect(keys()).toEqual(['finance-goals']);
  });

  it('applies changes at once and sends quick clicks one after another, newest last', () => {
    service.toggle('organization-notes', false);
    service.toggle('finance-transactions', false);
    const wanted = [...DEFAULT_FAVORITES.filter((k) => k !== 'finance-transactions'), 'organization-notes'];
    expect(keys()).toEqual(wanted);
    expect(calls.length).toBe(1);
    answer(0);
    expect(keys()).toEqual(wanted);
    expect(calls.length).toBe(2);
    expect(calls[1].changes).toEqual({ favorites: wanted });
    answer(1);
    expect(keys()).toEqual(wanted);
    expect(calls.length).toBe(2);
  });

  it('returns to the stored state and says so when saving fails', () => {
    service.toggle('organization-notes', false);
    calls[0].reply.error(new Error('offline'));
    expect(keys()).toEqual(DEFAULT_FAVORITES);
    expect(service.error()).toContain('nicht gespeichert');
    service.toggle('organization-notes', false);
    expect(service.error()).toBe('');
  });

  it('stops at the maximum', () => {
    user.set({ ...user()!, favorites: DIRECTORY_ENTRIES.slice(0, FAVORITES_MAX).map((entry) => entry.key) });
    expect(service.toggle(DIRECTORY_ENTRIES[FAVORITES_MAX].key, false)).toBe(false);
    expect(calls.length).toBe(0);
  });

  it('moves a favourite one place, stores the order and stops at both ends', () => {
    const [a, b, c, ...rest] = DEFAULT_FAVORITES;
    expect(service.move(a, -1, false)).toBeNull();
    expect(service.move(rest.at(-1)!, 1, false)).toBeNull();
    expect(service.move('organization-notes', 1, false)).toBeNull();
    expect(calls.length).toBe(0);
    expect(service.move(a, 1, false)).toBe(2);
    expect(service.move(a, 1, false)).toBe(3);
    expect(keys()).toEqual([b, c, a, ...rest]);
    expect(calls[0].changes).toEqual({ favorites: [b, a, c, ...rest] });
    answer(0);
    expect(calls[1].changes).toEqual({ favorites: [b, c, a, ...rest] });
  });

  it('keeps demo changes in memory and away from the account', () => {
    service.toggle('organization-notes', true);
    expect(keys(true)).toContain('organization-notes');
    expect(keys()).toEqual(DEFAULT_FAVORITES);
    expect(calls.length).toBe(0);
  });
});
