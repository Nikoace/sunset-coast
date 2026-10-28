import { describe, expect, it } from 'vitest';
import { Scene, PerspectiveCamera, Mesh, BoxGeometry, MeshStandardMaterial } from 'three';
import { SunShadows } from '../src/world/shadows';
import { Road } from '../src/world/road';
import { Vehicle } from '../src/driving/driving';
import { EventScheduler } from '../src/encounters/events';

describe('in-page route lifecycle', () => {
  it('moves the same shadow lights and targets without duplicating them or material bindings', () => {
    const a = new Scene(),
      b = new Scene(),
      shadows = new SunShadows(new PerspectiveCamera(60, 1, 0.1, 10000), a);
    const material = new MeshStandardMaterial();
    const first = new Mesh(new BoxGeometry(), material),
      second = new Mesh(new BoxGeometry(), material);
    a.add(first);
    b.add(second);
    shadows.register(a);
    const hook = material.onBeforeCompile;
    const lights = [...shadows.csm.lights],
      targets = lights.map((l) => l.target);
    for (let i = 0; i < 6; i++) {
      const current = i % 2 ? a : b,
        other = i % 2 ? b : a;
      shadows.attach(current);
      shadows.register(current);
      expect(
        lights.every((light) => light.parent === current && light.target.parent === current),
      ).toBe(true);
      expect(
        other.children.every(
          (child) => !lights.includes(child as (typeof lights)[number]) && !targets.includes(child),
        ),
      ).toBe(true);
      expect(material.onBeforeCompile).toBe(hook);
      expect(shadows.csm.lights).toEqual(lights);
    }
  });
  it('restarts a cached vehicle and scheduler without retaining travel, encounters or momentum', () => {
    const car = new Vehicle(new Road()),
      scheduler = new EventScheduler(car.road, () => 0.5);
    car.teleport(500);
    car.setState({ speed: 15 });
    car.update({ throttle: 0, brake: 0, steer: 1 }, 1 / 60);
    scheduler.force('coffee', car.state);
    car.restart();
    scheduler.restart();
    expect(car.state.distance).toBe(0);
    expect(car.state.roadDistance).toBe(0);
    expect(car.state.speed).toBe(0);
    expect(car.renderState(0.5).distance).toBe(0);
    expect(scheduler.active).toBeNull();
    expect(scheduler.remaining).toBe(30);
  });
});
