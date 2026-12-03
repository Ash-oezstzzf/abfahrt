import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, InjectionToken, inject } from '@angular/core';
import { Observable, catchError, exhaustMap, filter, fromEvent, map, merge, of, scan, throttleTime, timer } from 'rxjs';

/**
 * Swiss public transport through transport.opendata.ch: free, no key, CORS enabled.
 * Its real-time data changes every 30 seconds and it throttles clients that ask more often,
 * so the board refreshes at that rate and pauses while the tab is hidden.
 */
export const SWISS_API_URL = new InjectionToken<string>('SWISS_API_URL', { factory: () => 'https://transport.opendata.ch/v1' });
export const SWISS_REFRESH_MS = new InjectionToken<number>('SWISS_REFRESH_MS', { factory: () => 30_000 });
export const SWISS_TIME_ZONE = 'Europe/Zurich';

export type SwissKind = 'train' | 'tram' | 'bus' | 'boat' | 'cableway' | 'other';

export interface SwissStation {
  id: string;
  name: string;
  lat: number | null;
  lon: number | null;
  kind: SwissKind;
  /** Metres from the searched position, for "near me" results. */
  distance: number | null;
}

/** One stop of a journey. Times are milliseconds since 1970; "expected" includes the live delay. */
export interface SwissStop {
  id: string;
  name: string;
  lat: number | null;
  lon: number | null;
  plannedArrival: number | null;
  plannedDeparture: number | null;
  expectedArrival: number | null;
  expectedDeparture: number | null;
}

export interface SwissDeparture {
  /** Stable for one journey, for tracking rows between refreshes. */
  key: string;
  line: string;
  kind: SwissKind;
  to: string;
  operator: string;
  planned: number;
  expected: number;
  /** Minutes late; null when the vehicle has no real-time data. */
  delay: number | null;
  platform: string;
  /** Set when the live feed moved the departure to another platform. */
  newPlatform: string | null;
  /** 1 low, 2 medium, 3 high; null when unknown. */
  occupancy1st: number | null;
  occupancy2nd: number | null;
  /** This stop and the following ones, up to the terminus. */
  stops: SwissStop[];
}

export interface SwissBoard {
  station: SwissStation | null;
  departures: SwissDeparture[];
}

const KIND_BY_CATEGORY: Record<string, SwissKind> = {
  T: 'tram', TRAM: 'tram', NFT: 'tram',
  B: 'bus', BUS: 'bus', NFB: 'bus', KB: 'bus', EXB: 'bus', BN: 'bus', BP: 'bus', EV: 'bus', TX: 'bus',
  BAT: 'boat', FAE: 'boat', BAV: 'boat', SHIP: 'boat',
  GB: 'cableway', PB: 'cableway', SL: 'cableway', FUN: 'cableway', ASC: 'cableway', CC: 'cableway', LB: 'cableway',
  S: 'train', SN: 'train', R: 'train', RE: 'train', IR: 'train', IC: 'train', ICN: 'train', ICE: 'train', EC: 'train',
  EN: 'train', NJ: 'train', TGV: 'train', RJX: 'train', RJ: 'train', PE: 'train', EXT: 'train', IRE: 'train', D: 'train', M: 'train'
};

const KIND_BY_ICON: Record<string, SwissKind> = { train: 'train', tram: 'tram', bus: 'bus', ship: 'boat', boat: 'boat', cableway: 'cableway' };

export function kindOfCategory(category: string): SwissKind {
  return KIND_BY_CATEGORY[category.toUpperCase()] ?? 'other';
}

/** "S9", "IR55", or just "70" for bus and tram lines, as on Swiss stop signs. */
export function lineLabel(category: string, number: string): string {
  const kind = kindOfCategory(category);
  // Without a line number the API sends the zero-padded train number ("002567"), which no sign shows.
  if (!number || /^0\d{3,}$/.test(number)) return category;
  if (kind === 'bus' || kind === 'tram' || number.toUpperCase().startsWith(category.toUpperCase())) return number;
  return `${category}${number}`;
}

/** "2026-12-03T16:28:00+0100" to milliseconds; the offset is written without a colon, which not every engine parses. */
export function parseSwissTime(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isFinite(ms) ? ms : null;
}

/** "YYYY-MM-DD HH:mm" in Swiss time, the format the API expects for datetime. */
export function swissDateTime(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SWISS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(ms));
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? '00';
  return `${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}`;
}

// The API's answers are checked field by field: nothing from it is used without a type check or a length cap.
type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const text = (v: unknown, max = 120): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const level = (v: unknown): number | null => (v === 1 || v === 2 || v === 3 ? v : null);

function coordinates(station: Json): { lat: number | null; lon: number | null } {
  // The API names latitude x and longitude y. Positions outside a box around Switzerland and its border towns are dropped.
  const c = obj(station['coordinate']);
  const lat = num(c['x']), lon = num(c['y']);
  return lat !== null && lon !== null && lat > 44 && lat < 49.5 && lon > 4.5 && lon < 12 ? { lat, lon } : { lat: null, lon: null };
}

export function cleanStation(raw: unknown): SwissStation | null {
  const s = obj(raw);
  const id = text(s['id'], 32), name = text(s['name']);
  if (!id || !name) return null;
  return { id, name, ...coordinates(s), kind: KIND_BY_ICON[text(s['icon'], 20)] ?? 'other', distance: num(s['distance']) };
}

export function cleanStations(raw: unknown): SwissStation[] {
  const list = obj(raw)['stations'];
  return (Array.isArray(list) ? list : []).map(cleanStation).filter((s): s is SwissStation => s !== null);
}

/** Expected time: the live prognosis, else the planned time plus the delay, else the planned time. */
function expected(planned: number | null, prognosis: unknown, delay: number | null): number | null {
  return parseSwissTime(prognosis) ?? (planned !== null && delay !== null ? planned + delay * 60_000 : planned);
}

function cleanStop(raw: unknown, first: boolean): SwissStop | null {
  const p = obj(raw);
  const station = obj(p['station']);
  const id = text(station['id'], 32), name = text(station['name']);
  if (!id) return null;
  const prognosis = obj(p['prognosis']);
  const delay = num(p['delay']);
  const plannedArrival = first ? null : parseSwissTime(p['arrival']);
  const plannedDeparture = parseSwissTime(p['departure']);
  return {
    id,
    name,
    ...coordinates(station),
    plannedArrival,
    plannedDeparture,
    // At the first stop the API puts the time of the request in prognosis.arrival, so it is ignored there.
    expectedArrival: first ? null : expected(plannedArrival, prognosis['arrival'], delay),
    expectedDeparture: expected(plannedDeparture, prognosis['departure'], delay)
  };
}

export function cleanDeparture(raw: unknown): SwissDeparture | null {
  const j = obj(raw);
  const stop = obj(j['stop']);
  const planned = parseSwissTime(stop['departure']);
  if (planned === null) return null;
  const category = text(j['category'], 12), number = text(j['number'], 12);
  const prognosis = obj(stop['prognosis']);
  const delay = num(stop['delay']);
  const platform = text(stop['platform'], 12);
  const livePlatform = text(prognosis['platform'], 12);
  const passList = Array.isArray(j['passList']) ? (j['passList'] as unknown[]) : [];
  return {
    key: `${text(j['name'], 40)}|${category}${number}|${planned}`,
    line: lineLabel(category, number),
    kind: kindOfCategory(category),
    to: text(j['to']),
    operator: text(j['operator'], 40),
    planned,
    expected: expected(planned, prognosis['departure'], delay) ?? planned,
    delay,
    platform,
    newPlatform: livePlatform && livePlatform !== platform ? livePlatform : null,
    occupancy1st: level(prognosis['capacity1st']),
    occupancy2nd: level(prognosis['capacity2nd']),
    stops: passList.slice(0, 200).map((s, i) => cleanStop(s, i === 0)).filter((s): s is SwissStop => s !== null)
  };
}

export function cleanBoard(raw: unknown): SwissBoard {
  const b = obj(raw);
  const list = Array.isArray(b['stationboard']) ? (b['stationboard'] as unknown[]) : [];
  return {
    station: cleanStation(b['station']),
    departures: list.map(cleanDeparture).filter((d): d is SwissDeparture => d !== null)
  };
}

export type PollState<T> =
  | { status: 'loading'; value: null; at: 0 }
  | { status: 'ok'; value: T; at: number }
  | { status: 'error'; value: T | null; at: number };

/**
 * Calls fetch now and then every periodMs while the page is visible, and again when it becomes visible.
 * A failed refresh keeps the last good value, marked as an error, and the next tick tries again.
 */
export function pollWhileVisible<T>(doc: Document, periodMs: number, fetch: () => Observable<T>): Observable<PollState<T>> {
  const becameVisible = fromEvent(doc, 'visibilitychange').pipe(filter(() => !doc.hidden));
  return merge(timer(0, periodMs), becameVisible).pipe(
    filter(() => !doc.hidden),
    throttleTime(Math.min(5_000, periodMs)),
    exhaustMap(() =>
      fetch().pipe(
        map(value => ({ ok: true as const, value })),
        catchError(() => of({ ok: false as const }))
      )
    ),
    scan<{ ok: true; value: T } | { ok: false }, PollState<T>>(
      (state, result) => (result.ok ? { status: 'ok', value: result.value, at: Date.now() } : { status: 'error', value: state.value, at: state.at }),
      { status: 'loading', value: null, at: 0 }
    )
  );
}

@Injectable({ providedIn: 'root' })
export class SwissTransport {
  private readonly http = inject(HttpClient);
  private readonly base = inject(SWISS_API_URL);
  private readonly refreshMs = inject(SWISS_REFRESH_MS);
  private readonly document = inject(DOCUMENT);

  search(query: string): Observable<SwissStation[]> {
    const params = new HttpParams().set('query', query.trim().slice(0, 80)).set('type', 'station');
    return this.http.get<unknown>(`${this.base}/locations`, { params }).pipe(map(cleanStations));
  }

  nearby(lat: number, lon: number): Observable<SwissStation[]> {
    const params = new HttpParams().set('x', lat.toFixed(5)).set('y', lon.toFixed(5)).set('type', 'station');
    return this.http.get<unknown>(`${this.base}/locations`, { params }).pipe(map(cleanStations));
  }

  /** Departures from a station, starting now or at `from` (milliseconds). */
  board(stationId: string, limit: number, from?: number): Observable<SwissBoard> {
    let params = new HttpParams().set('id', stationId).set('limit', String(limit));
    if (from !== undefined) params = params.set('datetime', swissDateTime(from));
    return this.http.get<unknown>(`${this.base}/stationboard`, { params }).pipe(map(cleanBoard));
  }

  /** The live board, refreshed every 30 seconds while the page is visible. */
  liveBoard(stationId: string, limit = 30): Observable<PollState<SwissBoard>> {
    return pollWhileVisible(this.document, this.refreshMs, () => this.board(stationId, limit));
  }

  /** Journeys that left the station in the last `minutes`, for the position map; refreshed half as often. */
  recentJourneys(stationId: string, minutes = 30, limit = 60): Observable<PollState<SwissBoard>> {
    return pollWhileVisible(this.document, this.refreshMs * 2, () => this.board(stationId, limit, Date.now() - minutes * 60_000));
  }
}
