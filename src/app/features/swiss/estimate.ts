import { SwissStop } from './swiss-api';

export interface EstimatedPosition {
  lat: number;
  lon: number;
  /** The vehicle is standing at `from` (between its arrival and departure there). */
  atStop: boolean;
  from: string;
  /** Next stop; null while standing at a stop. */
  to: string | null;
}

interface Point {
  name: string;
  lat: number;
  lon: number;
  arrive: number;
  leave: number;
}

/**
 * Where a vehicle probably is at `now`, from its stop times (live where known, planned otherwise).
 * Switzerland publishes no open GPS positions, so this is an estimate: between two stops the vehicle
 * is placed on the straight line between them, in proportion to the time elapsed.
 * Returns null before the vehicle leaves its first stop, after it reaches its last one, or when the
 * times are unusable.
 */
export function estimatePosition(stops: readonly SwissStop[], now: number): EstimatedPosition | null {
  const points: Point[] = [];
  for (const s of stops) {
    if (s.lat === null || s.lon === null) continue;
    const arrive = s.expectedArrival ?? s.plannedArrival ?? s.expectedDeparture ?? s.plannedDeparture;
    const leave = s.expectedDeparture ?? s.plannedDeparture ?? arrive;
    if (arrive === null || leave === null) continue;
    points.push({ name: s.name, lat: s.lat, lon: s.lon, arrive, leave: Math.max(arrive, leave) });
  }
  if (points.length < 2) return null;
  // The first stop counts from its departure, the last one until its arrival.
  points[0].arrive = points[0].leave;
  const last = points[points.length - 1];
  if (now < points[0].leave || now >= last.arrive) return null;

  for (let i = 0; i < points.length - 1; i++) {
    const here = points[i], next = points[i + 1];
    if (now >= here.arrive && now < here.leave) return { lat: here.lat, lon: here.lon, atStop: true, from: here.name, to: null };
    if (now >= here.leave && now < next.arrive) {
      const f = (now - here.leave) / (next.arrive - here.leave);
      return { lat: here.lat + (next.lat - here.lat) * f, lon: here.lon + (next.lon - here.lon) * f, atStop: false, from: here.name, to: next.name };
    }
  }
  return null;
}
