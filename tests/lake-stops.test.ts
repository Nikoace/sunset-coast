import { describe, expect, it } from 'vitest';
import { Road } from '../src/world/road';
import { ROUTES } from '../src/world/routes';
import { Vehicle } from '../src/driving/driving';
import { FixedStops } from '../src/encounters/stops';
import { EventScheduler, eventAllowed, eventDefinitions } from '../src/encounters/events';

describe('permanent lake stops and timed encounters', () => {
  const road = new Road(ROUTES.lake);
  it('restores a fixed stop by id after clearing a scene session', () => {
    const stops = new FixedStops(road);
    stops.restore('ridge');
    const view = stops.restView()!.position.clone();
    stops.leave();
    expect(stops.restView()).toBeNull();
    stops.restore('ridge');
    expect(stops.restView()!.position).toEqual(view);
    stops.restore(null);
    expect(stops.active).toBeNull();
  });
  it('places fireflies on the wooded outer bank rather than over the lake', () => {
    const car = new Vehicle(road);
    const scheduler = new EventScheduler(
      road,
      () => 0.4,
      1,
      undefined,
      () => 22,
    );
    scheduler.force('fireflies', car.state);
    const encounter = scheduler.active!;
    const offset = road.nearest(encounter.position).offset;
    expect(offset).toBeGreaterThanOrEqual(18);
    expect(offset).toBeLessThanOrEqual(40);
    expect(road.surfaceAt(encounter.position).water).toBe(0);
  });
  it('keeps all three stops usable with random events disabled', () => {
    const car = new Vehicle(road),
      stops = new FixedStops(road),
      scheduler = new EventScheduler(road, () => 0.4);
    scheduler.setEnabled(false);
    for (const stop of road.route.stops) {
      car.teleport(stop.fraction * road.length, stop.offset);
      expect(stops.canInteract(car.state)).toBe(true);
      expect(stops.enter(car.state)?.id).toBe(stop.id);
      expect(stops.restView()).not.toBeNull();
      stops.leave();
      car.setState({ speed: 2 });
      expect(stops.canInteract(car.state)).toBe(false);
    }
  });
  it('limits nature encounters to the lake and the correct time', () => {
    const definitions = eventDefinitions(road);
    expect(definitions.map((d) => d.kind)).toEqual(['birds', 'fireflies']);
    expect(eventAllowed(definitions[0], 12)).toBe(true);
    expect(eventAllowed(definitions[0], 22)).toBe(false);
    expect(eventAllowed(definitions[1], 12)).toBe(false);
    expect(eventAllowed(definitions[1], 22)).toBe(true);
    const car = new Vehicle(road);
    let hour = 12;
    const scheduler = new EventScheduler(
      road,
      () => 0.4,
      1,
      definitions,
      () => hour,
    );
    for (let i = 0; i < 3; i++) {
      scheduler.remaining = 0;
      scheduler.update(0.1, car.state, false, false);
      expect(scheduler.active?.kind).toBe('birds');
      scheduler.finish();
    }
    hour = 22;
    scheduler.remaining = 0;
    scheduler.update(0.1, car.state, false, false);
    expect(scheduler.active?.kind).toBe('fireflies');
    hour = 12;
    scheduler.update(0, car.state, false, false);
    expect(scheduler.active).toBeNull();
  });
});
