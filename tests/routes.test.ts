import { describe, expect, it } from 'vitest';
import { ROUTES, routeFromSearch, routeUrl } from '../src/world/routes';
import { Road } from '../src/world/road';

describe('route selection', () => {
  it('defaults safely and preserves development parameters when switching', () => {
    expect(routeFromSearch('?route=lake').id).toBe('lake');
    expect(routeFromSearch('?route=unknown').id).toBe('coast');
    const next = new URL(routeUrl('http://localhost/?debug=1&seed=trip&events=fast', 'lake'));
    expect(next.searchParams.get('seed')).toBe('trip');
    expect(next.searchParams.get('debug')).toBe('1');
    expect(next.searchParams.get('route')).toBe('lake');
  });
  it('keeps the coastal baseline and gives lake its own shape and labels', () => {
    expect(new Road().length).toBeCloseTo(2935.58445, 2);
    const lake = new Road(ROUTES.lake);
    expect(lake.length).toBeGreaterThan(4400);
    expect(lake.length).toBeLessThan(4700);
    expect(lake.region(0)).toBe('cabin');
    expect(lake.sample(0).point.distanceTo(lake.sample(lake.length).point)).toBeLessThan(1e-8);
  });
});
