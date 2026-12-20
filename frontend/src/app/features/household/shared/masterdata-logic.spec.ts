import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { DemoHomeMasterData, DemoHomeMasterDataApi } from '../data/demo-masterdata';
import { idFromOption, masterDataError, pickerOptions, roomOptions, storageOptions, usageText } from './masterdata-logic';
import { RoomDto, StorageLocationDto } from '../data/masterdata.models';

const room = (id: number, name: string, archived = false): RoomDto => ({
  id, name, sort_order: id, is_archived: archived, archived_at: archived ? '2026-12-01T00:00:00Z' : null,
  created_at: '', updated_at: '', usage: {}, in_use: false, icon: 'household', legacy_key: '',
});

describe('masterdata-logic', () => {
  it('bietet archivierte Einträge nur an, wenn sie gerade gewählt sind', () => {
    const rooms = [room(1, 'Küche'), room(2, 'Keller', true), room(3, 'Bad')];
    expect(roomOptions(rooms, null).map((o) => o.label)).toEqual(['Ohne Raum', 'Küche', 'Bad']);
    expect(roomOptions(rooms, 2).map((o) => [o.value, o.label])).toEqual([
      ['', 'Ohne Raum'], ['1', 'Küche'], ['2', 'Keller (archiviert)'], ['3', 'Bad'],
    ]);
    expect(pickerOptions(rooms, '2', null).map((o) => o.value)).toEqual(['1', '2', '3']);
  });

  it('zeigt Lagerorte mit ihrem Raum', () => {
    const location: StorageLocationDto = { ...room(5, 'Regal'), room_id: 1, room_name: 'Keller' };
    expect(storageOptions([location], null)[1].label).toBe('Regal · Keller');
  });

  it('übersetzt Auswahlwerte in Ids', () => {
    expect(idFromOption('')).toBeNull();
    expect(idFromOption('12')).toBe(12);
    expect(idFromOption('demo-room-bad')).toBe('demo-room-bad');
  });

  it('beschreibt Verwendungen in Worten', () => {
    expect(usageText({ tasks: 1, devices: 2, storage_locations: 0 })).toBe('1 Aufgabe · 2 Geräte');
    expect(usageText({})).toBe('');
  });

  it('macht aus API-Fehlern lesbare Meldungen', () => {
    const err = (status: number, error: unknown) => new HttpErrorResponse({ status, error });
    expect(masterDataError(err(400, { name: ['Gibt es schon.'] }), 'x')).toBe('Gibt es schon.');
    expect(masterDataError(err(409, { detail: '„Bad“ wird noch verwendet.', code: 'in_use', usage: { tasks: 2 } }), 'x')).toBe(
      '„Bad“ wird noch verwendet. (2 Aufgaben)',
    );
    expect(masterDataError(err(403, { detail: 'nope' }), 'x')).toBe('Das dürfen nur Erwachsene im Haushalt ändern.');
    expect(masterDataError(err(404, {}), 'x')).toContain('gibt es nicht mehr');
    expect(masterDataError(err(0, null), 'x')).toContain('Keine Verbindung');
    expect(masterDataError(err(500, null), 'Fallback')).toBe('Fallback');
    expect(masterDataError(new Error('boom'), 'Fallback')).toBe('Fallback');
  });
});

describe('DemoHomeMasterDataApi', () => {
  function setup() {
    TestBed.configureTestingModule({ providers: [DemoHomeMasterDataApi] });
    return { api: TestBed.inject(DemoHomeMasterDataApi), data: TestBed.inject(DemoHomeMasterData) };
  }
  const status = async (request: Promise<unknown>) => {
    try {
      await request;
      return 200;
    } catch (error) {
      return (error as HttpErrorResponse).status;
    }
  };

  it('hat die neun vorbelegten Räume und lehnt doppelte Namen ab', async () => {
    const { api } = setup();
    expect((await firstValueFrom(api.rooms())).length).toBe(9);
    expect(await status(firstValueFrom(api.createRoom({ name: 'küche' })))).toBe(400);
    const created = await firstValueFrom(api.createRoom({ name: 'Hobbykeller', icon: 'blocks' }));
    expect(created.legacy_key).toBe('');
  });

  it('archiviert statt zu löschen, solange etwas verweist (409 mit Verwendung)', async () => {
    const { api, data } = setup();
    data.usageOf = (kind, id) => (kind === 'room' && id === 'demo-room-bad' ? { tasks: 2 } : {});
    const error = await firstValueFrom(api.deleteRoom('demo-room-bad')).catch((e: HttpErrorResponse) => e);
    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect((error as HttpErrorResponse).status).toBe(409);
    expect(masterDataError(error, '')).toContain('2 Aufgaben');
    await firstValueFrom(api.updateRoom('demo-room-bad', { archived: true }));
    expect((await firstValueFrom(api.rooms())).some((r) => r.id === 'demo-room-bad')).toBe(false);
    expect((await firstValueFrom(api.rooms('archiviert'))).map((r) => r.id)).toEqual(['demo-room-bad']);
    // ein archivierter Raum wird keinem neuen Lagerort zugeordnet
    expect(await status(firstValueFrom(api.createStorageLocation({ name: 'Schrank', room_id: 'demo-room-bad' })))).toBe(400);
  });

  it('prüft Einheiten wie der Server', async () => {
    const { api } = setup();
    expect(await status(firstValueFrom(api.createUnit({ name: 'Gramm extra', symbol: 'g', dimension: 'MASS', factor: '1' })))).toBe(400);
    expect(await status(firstValueFrom(api.createUnit({ name: 'Riesig', symbol: 'R', dimension: 'MASS', factor: '0' })))).toBe(400);
    const pack = await firstValueFrom(api.createUnit({ name: 'Packung', symbol: 'Pkg', dimension: 'MASS', factor: '500' }));
    expect([pack.factor, pack.base_symbol]).toEqual(['500.000', 'g']);
    expect(await status(firstValueFrom(api.updateUnit(pack.id, { factor: '250' })))).toBe(400);
    expect(await status(firstValueFrom(api.updateSettings({ default_reminder_lead_days: 3 })))).toBe(400);
  });
});
