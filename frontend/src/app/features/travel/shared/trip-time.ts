/**
 * Ortszeit und Zeitzonen in Reisen (Reisen V2 Stufe 2, docs/reisen/REISEN_PRODUCT_SPECIFICATION.md § 5) – nur Intl,
 * keine Bibliothek. Gegenstück zu backend reisen/timezones.py. Zeiten werden in der Zone des Ortes gezeigt, mit Kürzel,
 * wenn sie von der Zeit des Geräts abweicht; ein anderer Kalendertag erscheint als „+1“/„−1“.
 */

/** Zeitzone dieses Geräts, z. B. „Europe/Berlin“. */
export function deviceZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';
  } catch {
    return 'Europe/Berlin';
  }
}

function parts(instant: Date, zone: string): Record<string, string> {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  return Object.fromEntries(fmt.formatToParts(instant).map((p) => [p.type, p.value]));
}

/** Zeitpunkt → Ortszeit („YYYY-MM-DD“, „HH:MM“) in der Zone. */
export function localParts(iso: string, zone: string): { date: string; time: string } {
  const p = parts(new Date(iso), zone);
  return { date: `${p['year']}-${p['month']}-${p['day']}`, time: `${p['hour']}:${p['minute']}` };
}

/** Abstand der Zone zu UTC in Millisekunden an diesem Moment (minutengenau). */
function offsetAt(ts: number, zone: string): number {
  const p = parts(new Date(ts), zone);
  return Date.UTC(+p['year'], +p['month'] - 1, +p['day'], +p['hour'], +p['minute']) - Math.floor(ts / 60_000) * 60_000;
}

/**
 * Alle Zeitpunkte, an denen in der Zone diese Ortszeit gilt (wie backend timezones.classify, TRAVEL_FLIGHT_TIMEZONE_RULES.md):
 * keiner = gibt es nicht (Uhr springt vor), einer = eindeutig, zwei = doppelt (Uhr springt zurück; früherer zuerst).
 */
export function localCandidates(date: string, time: string, zone: string): number[] {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  const offsets = new Set([-26, 0, 26].map((h) => offsetAt(wall + h * 3_600_000, zone)));
  const out = [...offsets].map((o) => wall - o).filter((ts) => offsetAt(ts, zone) === wall - ts);
  return [...new Set(out)].sort((a, b) => a - b);
}

export type LocalTimeKind = { kind: 'ok' } | { kind: 'gap' } | { kind: 'ambiguous'; offsets: [string, string] };

/** „UTC+02:00“ */
export function offsetLabel(ts: number, zone: string): string {
  const minutes = Math.round(offsetAt(ts, zone) / 60_000);
  const abs = Math.abs(minutes);
  return `UTC${minutes >= 0 ? '+' : '−'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/** Gibt es die Ortszeit (einmal, keinmal, zweimal)? Ohne Uhrzeit oder Zone immer „ok“. */
export function localTimeKind(date: string, time: string | null | undefined, zone: string): LocalTimeKind {
  if (!date || !time || !zone) return { kind: 'ok' };
  try {
    const found = localCandidates(date, time, zone);
    if (found.length === 0) return { kind: 'gap' };
    if (found.length === 1) return { kind: 'ok' };
    return { kind: 'ambiguous', offsets: [offsetLabel(found[0], zone), offsetLabel(found[1], zone)] };
  } catch {
    return { kind: 'ok' };
  }
}

/** Ortszeit in einer Zone → Zeitpunkt (ISO, UTC). Ohne Uhrzeit 00:00; `fold` wählt bei doppelter Ortszeit die zweite.
 * Für die Demo; echt rechnet das Backend. */
export function zonedToIso(date: string, time: string | null, zone: string, fold = false): string {
  try {
    const found = localCandidates(date, time || '00:00', zone);
    if (found.length) return new Date(found[fold && found.length > 1 ? 1 : 0]).toISOString();
  } catch {
    /* unbekannte Zone: wie bisher schätzen */
  }
  return zonedGuess(date, time, zone);
}

function zonedGuess(date: string, time: string | null, zone: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = (time || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  // Abstand der Zone zu UTC an diesem Moment bestimmen (zweimal, wegen Sommerzeit-Grenzen)
  let ts = guess;
  for (let i = 0; i < 2; i++) {
    const p = parts(new Date(ts), zone);
    const asUtc = Date.UTC(+p['year'], +p['month'] - 1, +p['day'], +p['hour'], +p['minute']);
    ts = guess - (asUtc - ts);
  }
  return new Date(ts).toISOString();
}

/** Kurzes Kürzel der Zone zu diesem Zeitpunkt, z. B. „MEZ“, „GMT+9“. */
export function zoneAbbr(iso: string, zone: string): string {
  try {
    const name = new Intl.DateTimeFormat('de-DE', { timeZone: zone, timeZoneName: 'short' })
      .formatToParts(new Date(iso))
      .find((p) => p.type === 'timeZoneName')?.value;
    return name ?? zone;
  } catch {
    return zone;
  }
}

/** Unterschied in Kalendertagen zwischen zwei „YYYY-MM-DD“ (b − a). */
export function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** „13:25“ bzw. „13:25 MEZ“, wenn die Zone nicht die des Geräts ist. */
export function zonedClock(iso: string, zone: string, device = deviceZone()): string {
  const { time } = localParts(iso, zone);
  return zone && zone !== device && zoneAbbr(iso, zone) !== zoneAbbr(iso, device) ? `${time} ${zoneAbbr(iso, zone)}` : time;
}

/** Auswahl aller IANA-Zonen des Browsers, „Asia/Tokyo · GMT+9“; die Gerätezone zuerst. */
export function timezoneOptions(now = new Date()): { value: string; label: string }[] {
  let zones: string[] = [];
  try {
    zones = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    zones = [];
  }
  const device = deviceZone();
  if (!zones.includes(device)) zones = [device, ...zones];
  const iso = now.toISOString();
  const label = (z: string) => `${z.replace(/_/g, ' ')} · ${zoneAbbr(iso, z)}`;
  return [{ value: '', label: 'Keine Angabe' }, { value: device, label: `${label(device)} (dieses Gerät)` },
    ...zones.filter((z) => z !== device).map((z) => ({ value: z, label: label(z) }))];
}
