import { describe, expect, it } from 'vitest';
import seedrandom from 'seedrandom';
import { Road } from '../src/world/road';
import { Vehicle } from '../src/driving/driving';
import { EventScheduler, EVENT_DEFINITIONS } from '../src/encounters/events';

describe('coastal encounters', () => {
  it('replays the same random event sequence and skips the previous two types', () => {
    const run = () => {
      const road = new Road(),
        car = new Vehicle(road),
        scheduler = new EventScheduler(road, seedrandom('repeat'));
      const kinds: string[] = [];
      for (let i = 0; i < 12000 && kinds.length < 15; i++) {
        const d = i * 2.5;
        car.state.position.copy(road.sample(d, 2.5).point);
        car.state.roadDistance = road.wrap(d);
        const before = scheduler.active;
        scheduler.update(0.2, car.state, false, false);
        if (scheduler.active && scheduler.active !== before) kinds.push(scheduler.active.kind);
      }
      return kinds;
    };
    const a = run();
    expect(a.length).toBeGreaterThan(8);
    expect(a).toEqual(run());
    a.forEach((kind, i) => expect(a.slice(Math.max(0, i - 2), i)).not.toContain(kind));
  });
  it('respects first delay, pauses its clock, and keeps one active event', () => {
    const road = new Road(),
      car = new Vehicle(road),
      s = new EventScheduler(road, () => 0);
    s.update(19, car.state, false, false);
    expect(s.active).toBeNull();
    const before = s.remaining;
    s.update(100, car.state, true, false);
    expect(s.remaining).toBe(before);
    s.update(2, car.state, false, false);
    expect(s.active).not.toBeNull();
    const active = s.active;
    s.update(1, car.state, false, true);
    expect(s.active).toBe(active);
  });
  it('only places encounters in compatible regions and off the roadway', () => {
    const road = new Road(),
      car = new Vehicle(road),
      s = new EventScheduler(road, seedrandom('anchors'));
    for (const definition of EVENT_DEFINITIONS) {
      s.force(definition.kind, car.state);
      expect(s.active).not.toBeNull();
      expect(definition.regions.includes(road.region(s.active!.anchorDistance))).toBe(true);
      if (s.active!.interactive) expect(road.nearest(s.active!.position).offset).toBeGreaterThan(8);
    }
  });
  it('requires a slow vehicle inside the bay, freezes rest, and clears when disabled', () => {
    const road = new Road(),
      car = new Vehicle(road),
      s = new EventScheduler(road, seedrandom('rest'));
    s.force('coffee', car.state);
    expect(s.canInteract(car.state)).toBe(false);
    car.state.position.copy(s.active!.position);
    car.state.speed = 4;
    expect(s.canInteract(car.state)).toBe(false);
    car.state.speed = 0;
    expect(s.canInteract(car.state)).toBe(true);
    s.update(100, car.state, true, false);
    expect(s.active!.age).toBe(0);
    s.setEnabled(false);
    expect(s.active).toBeNull();
    s.update(1000, car.state, false, false);
    expect(s.active).toBeNull();
  });
  it('keeps a visible natural event until it can be removed unobtrusively', () => {
    const road = new Road(),
      car = new Vehicle(road),
      s = new EventScheduler(road, () => 0.5);
    s.force('dolphins', car.state);
    s.update(40, car.state, false, true);
    expect(s.active).not.toBeNull();
    s.update(1, car.state, false, false);
    expect(s.active).toBeNull();
    expect(s.remaining).toBeGreaterThanOrEqual(60);
  });
  it('clears a distant encounter after reversing even when its projection remains visible', () => {
    const road = new Road(),
      car = new Vehicle(road),
      s = new EventScheduler(road, () => 0.5);
    s.force('birds', car.state);
    car.teleport(s.active!.anchorDistance - 700);
    s.update(1 / 60, car.state, false, true);
    expect(s.active).toBeNull();
  });
  it('places natural encounters 180–300 m ahead across the closed-road seam', () => {
    const road = new Road(),
      car = new Vehicle(road);
    for (const distance of [0, 500, road.length - 100, road.length - 1]) {
      car.teleport(distance);
      const scheduler = new EventScheduler(road, () => 0);
      scheduler.update(21, car.state, false, false);
      expect(scheduler.active).not.toBeNull();
      const ahead = road.ahead(distance, scheduler.active!.anchorDistance);
      expect(ahead).toBeGreaterThanOrEqual(180);
      expect(ahead).toBeLessThanOrEqual(300);
    }
  });
  it('scales only the waiting clock and preserves real encounter duration', () => {
    const road = new Road(),
      car = new Vehicle(road),
      s = new EventScheduler(road, () => 0, 12);
    s.update(1, car.state, false, false);
    expect(s.remaining).toBe(8);
    s.update(1, car.state, false, false);
    expect(s.active).not.toBeNull();
    s.update(2, car.state, false, true);
    expect(s.active!.age).toBe(2);
  });
});
