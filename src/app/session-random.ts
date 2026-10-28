import seedrandom from 'seedrandom';
import type { RouteId } from '../world/routes';

/** Capture one session seed before any route is built; visit order cannot change a route's stream. */
export function sessionRandom(search: string, debug: boolean, fallback = () => String(Date.now())) {
  const seed = new URLSearchParams(search).get('seed') ?? (debug ? 'coast-debug' : fallback());
  return (route: RouteId) => seedrandom(JSON.stringify([seed, route, 'encounters']));
}
