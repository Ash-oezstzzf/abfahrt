import { Page } from '@playwright/test';

/** Stations the fake API knows, in the API's own shape (x is latitude, y is longitude). */
const STATIONS: Record<string, { id: string; name: string; coordinate: { x: number; y: number }; icon: string }> = {
  '8503000': { id: '8503000', name: 'Zürich HB', coordinate: { x: 47.378176, y: 8.540212 }, icon: 'train' },
  '8507000': { id: '8507000', name: 'Bern', coordinate: { x: 46.948832, y: 7.439131 }, icon: 'train' },
  '8507100': { id: '8507100', name: 'Bern, Bahnhof', coordinate: { x: 46.94816, y: 7.43941 }, icon: 'bus' },
};

/** "2026-12-03T16:26:00+0100", as the API writes times. */
function apiTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  const offset = -d.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00${sign}${pad(Math.floor(Math.abs(offset) / 60))}${pad(Math.abs(offset) % 60)}`;
}

/** A departure board for a station: a train, a late train on a new platform, a tram and a bus, all in the next half hour. */
export function board(stationId: string) {
  const station = STATIONS[stationId] ?? STATIONS['8503000'];
  const now = Date.now();
  const minutes = (m: number) => apiTime(now + m * 60_000);
  const next = { id: '8503020', name: 'Zürich Hardbrücke', coordinate: { x: 47.385, y: 8.517 } };
  const row = (category: string, number: string, to: string, inMin: number, delay: number | null, platform: string, newPlatform: string | null = null) => ({
    stop: {
      station,
      departure: minutes(inMin),
      delay,
      platform,
      prognosis: { platform: newPlatform, departure: delay ? minutes(inMin + delay) : null, capacity1st: 1, capacity2nd: 2 },
    },
    name: `0${category}${number}${inMin}`,
    category,
    number,
    operator: 'SBB',
    to,
    passList: [
      { station, arrival: null, departure: minutes(inMin), delay },
      { station: next, arrival: minutes(inMin + 4), departure: null, delay },
    ],
  });
  return {
    station,
    stationboard: [
      row('S', '3', 'Zürich Hardbrücke', 3, 0, '41/42'),
      row('IR', '55', 'Biel/Bienne', 7, 4, '14', '15'),
      row('T', '11', 'Auzelg', 9, null, ''),
      row('B', '31', 'Hegibachplatz', 12, 1, ''),
    ],
  };
}

/**
 * Answers transport.opendata.ch from fixtures and serves blank map tiles.
 * failSearch makes /locations fail, to test the error message.
 */
export async function fakeApi(page: Page, options: { failSearch?: boolean } = {}): Promise<void> {
  await page.route('https://tile.openstreetmap.org/**', route =>
    route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }),
  );
  await page.route('https://transport.opendata.ch/v1/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/locations')) {
      if (options.failSearch) return route.fulfill({ status: 503, body: '' });
      const query = (url.searchParams.get('query') ?? '').toLowerCase();
      const stations = Object.values(STATIONS).filter(s => !query || s.name.toLowerCase().includes(query));
      return route.fulfill({ json: { stations } });
    }
    if (url.pathname.endsWith('/stationboard')) {
      const id = url.searchParams.get('id') ?? '';
      if (!STATIONS[id]) return route.fulfill({ json: { station: null, stationboard: [] } });
      return route.fulfill({ json: board(id) });
    }
    return route.fulfill({ status: 404, body: '' });
  });
}
