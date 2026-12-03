import { describe, expect, it } from 'vitest';
import { estimatePosition } from './estimate';
import { SwissStop, cleanBoard, cleanStations, kindOfCategory, lineLabel, parseSwissTime, swissDateTime } from './swiss-api';

/** Trimmed answer of /v1/stationboard?id=8503000, in the API's own shape. */
const BOARD = {
  station: { id: '8503000', name: 'Zürich HB', coordinate: { type: 'WGS84', x: 47.378176, y: 8.540212 } },
  stationboard: [
    {
      stop: {
        station: { id: '8503000', name: 'Zürich HB' },
        departure: '2026-12-03T16:26:00+0100',
        delay: 1,
        platform: '41/42',
        prognosis: { platform: null, arrival: '2026-12-03T16:24:38+0100', departure: '2026-12-03T16:27:00+0100', capacity1st: 1, capacity2nd: 2 }
      },
      name: '018355', category: 'S', number: '3', operator: 'SBB', to: 'Zürich Hardbrücke',
      passList: [
        {
          station: { id: '8503000', name: 'Zürich HB', coordinate: { x: 47.378176, y: 8.540212 } },
          arrival: null, departure: '2026-12-03T16:26:00+0100', delay: 1,
          prognosis: { arrival: '2026-12-03T16:24:38+0100', departure: '2026-12-03T16:27:00+0100' }
        },
        {
          station: { id: '8503020', name: 'Zürich Hardbrücke', coordinate: { x: 47.385, y: 8.517 } },
          arrival: '2026-12-03T16:29:00+0100', departure: null, delay: 1,
          prognosis: { arrival: '2026-12-03T16:30:00+0100', departure: null }
        }
      ]
    },
    {
      stop: { departure: '2026-12-03T16:29:00+0100', delay: null, platform: '14', prognosis: { platform: '15', departure: null, capacity1st: 7 } },
      category: 'IR', number: '55', to: 'Biel/Bienne<script>', passList: []
    },
    { stop: { departure: 'not a time' }, category: 'S', number: '9' },
    'garbage'
  ]
};

describe('parsing the Swiss API', () => {
  it('reads times with a colon-less offset', () => {
    expect(parseSwissTime('2026-12-03T16:26:00+0100')).toBe(Date.UTC(2026, 11, 3, 15, 26));
    expect(parseSwissTime(null)).toBeNull();
    expect(parseSwissTime('soon')).toBeNull();
  });

  it('formats request times in Swiss time, summer and winter', () => {
    expect(swissDateTime(Date.UTC(2026, 11, 3, 15, 5))).toBe('2026-12-03 16:05');
    expect(swissDateTime(Date.UTC(2026, 6, 1, 22, 30))).toBe('2026-07-02 00:30');
  });

  it('names lines as Swiss signs do', () => {
    expect(lineLabel('S', '3')).toBe('S3');
    expect(lineLabel('IR', '55')).toBe('IR55');
    expect(lineLabel('B', '70')).toBe('70');
    expect(lineLabel('T', '4')).toBe('4');
    expect(lineLabel('IC', '')).toBe('IC');
    expect(lineLabel('IR', '002567')).toBe('IR');
    expect(kindOfCategory('BAT')).toBe('boat');
    expect(kindOfCategory('XYZ')).toBe('other');
  });

  it('turns a station board into departures with live times', () => {
    const board = cleanBoard(BOARD);
    expect(board.station).toMatchObject({ id: '8503000', name: 'Zürich HB', lat: 47.378176, lon: 8.540212 });
    expect(board.departures).toHaveLength(2);

    const [s3, ir] = board.departures;
    expect(s3).toMatchObject({ line: 'S3', kind: 'train', to: 'Zürich Hardbrücke', delay: 1, platform: '41/42', newPlatform: null, occupancy1st: 1, occupancy2nd: 2 });
    expect(s3.expected - s3.planned).toBe(60_000);
    expect(s3.stops.map(s => s.name)).toEqual(['Zürich HB', 'Zürich Hardbrücke']);
    // The request time the API puts into the first stop's prognosis.arrival is not taken as an arrival.
    expect(s3.stops[0].expectedArrival).toBeNull();
    expect(s3.stops[1].expectedArrival).toBe(Date.UTC(2026, 11, 3, 15, 30));

    // No real-time data: expected = planned; a moved platform and out-of-range occupancy are handled.
    expect(ir).toMatchObject({ line: 'IR55', delay: null, platform: '14', newPlatform: '15', occupancy1st: null });
    expect(ir.expected).toBe(ir.planned);
    expect(ir.to).toBe('Biel/Bienne<script>'); // kept as text; Angular escapes it when rendering
  });

  it('copes with malformed answers', () => {
    expect(cleanBoard(null)).toEqual({ station: null, departures: [] });
    expect(cleanBoard({ stationboard: 'x' }).departures).toEqual([]);
    expect(cleanStations({ stations: [{ id: '1', name: 'Bern', coordinate: { x: 46.9, y: 7.4 }, icon: 'train' }, { name: 'no id' }, 5] })).toEqual([
      { id: '1', name: 'Bern', lat: 46.9, lon: 7.4, kind: 'train', distance: null }
    ]);
  });

  it('drops positions outside Switzerland and its border area', () => {
    const [far] = cleanStations({ stations: [{ id: '2', name: 'Elsewhere', coordinate: { x: 28.6, y: 77.2 } }] });
    expect(far.lat).toBeNull();
  });
});

describe('estimatePosition', () => {
  const t = (minutes: number) => Date.UTC(2026, 11, 3, 15, 0) + minutes * 60_000;
  const stop = (name: string, lat: number, lon: number, arrive: number | null, leave: number | null): SwissStop => ({
    id: name, name, lat, lon, plannedArrival: arrive, plannedDeparture: leave, expectedArrival: null, expectedDeparture: null
  });
  const trip = [stop('A', 47.0, 8.0, null, t(0)), stop('B', 47.1, 8.2, t(10), t(12)), stop('C', 47.2, 8.4, t(20), null)];

  it('is unknown before departure and after arrival', () => {
    expect(estimatePosition(trip, t(-1))).toBeNull();
    expect(estimatePosition(trip, t(20))).toBeNull();
  });

  it('interpolates between stops by time', () => {
    const p = estimatePosition(trip, t(5))!;
    expect(p.atStop).toBe(false);
    expect(p.from).toBe('A');
    expect(p.to).toBe('B');
    expect(p.lat).toBeCloseTo(47.05, 6);
    expect(p.lon).toBeCloseTo(8.1, 6);
  });

  it('stands at a stop while it dwells there', () => {
    expect(estimatePosition(trip, t(11))).toEqual({ lat: 47.1, lon: 8.2, atStop: true, from: 'B', to: null });
  });

  it('prefers live times over planned ones', () => {
    const late = trip.map(s => ({ ...s, expectedArrival: s.plannedArrival && s.plannedArrival + 5 * 60_000, expectedDeparture: s.plannedDeparture && s.plannedDeparture + 5 * 60_000 }));
    expect(estimatePosition(late, t(2))).toBeNull(); // still waiting at A
    expect(estimatePosition(late, t(10))!.to).toBe('B');
  });

  it('skips stops without coordinates', () => {
    const gap = [trip[0], { ...trip[1], lat: null, lon: null }, trip[2]];
    expect(estimatePosition(gap, t(10))!.to).toBe('C');
  });
});
