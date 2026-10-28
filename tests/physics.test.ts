import { describe, expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import { Road } from '../src/world/road';
import { Vehicle, neutralInput } from '../src/driving/driving';
import { DrivingPhysics } from '../src/driving/physics';
import { CONFIG } from '../src/config';

const road = new Road();
const idle = neutralInput();
function setup() {
  const physics = new DrivingPhysics();
  const car = new Vehicle(road, physics);
  return { physics, car };
}

describe('rigid body driving', () => {
  it.each([8, 25])('stops against a visible obstacle at %s m/s without tunnelling', (speed) => {
    const { physics, car } = setup();
    const start = car.state.position.clone();
    const forward = new Vector3(Math.sin(car.state.heading), 0, Math.cos(car.state.heading));
    physics.addBox(
      start
        .clone()
        .addScaledVector(forward, 9)
        .add(new Vector3(0, 1, 0)),
      new Vector3(8, 2, 0.18),
      car.state.heading,
    );
    car.state.speed = speed;
    let impact = 0;
    for (let i = 0; i < 120; i++) {
      car.update(idle, 1 / 60);
      impact = Math.max(impact, car.state.impact);
    }
    expect(car.state.position.clone().sub(start).dot(forward)).toBeLessThan(7.2);
    expect(Math.abs(car.state.speed)).toBeLessThan(1);
    expect(impact).toBeGreaterThan(0.1);
  });
  it('retains lateral inertia and lets tyre grip settle it', () => {
    const { car } = setup();
    car.state.speed = 15;
    for (let i = 0; i < 40; i++) car.update({ ...idle, steer: 1 }, 1 / 60);
    expect(car.state.slip).toBeGreaterThan(0.05);
    expect(Math.abs(car.state.roll)).toBeGreaterThan(0.005);
    expect(car.state.roll).toBeLessThan(0); // Right turn: the body leans towards the outside.
    expect(Number.isFinite(car.state.velocity.length())).toBe(true);
  });
  it('keeps collision feedback alive for five steps and consumes each impact once', () => {
    const { physics, car } = setup();
    const start = car.state.position.clone();
    const forward = new Vector3(Math.sin(car.state.heading), 0, Math.cos(car.state.heading));
    physics.addBox(
      start.addScaledVector(forward, 9).add(new Vector3(0, 1, 0)),
      new Vector3(8, 2, 0.18),
      car.state.heading,
    );
    car.setState({ speed: 15 });
    for (let i = 0; i < 120 && car.state.impact <= 0.2; i++) car.update(idle, CONFIG.step);
    expect(car.state.impact).toBeGreaterThan(0.2);
    expect(car.consumeImpact()).toBeGreaterThan(0.2);
    expect(car.consumeImpact()).toBe(0);
    for (let i = 0; i < 5; i++) {
      car.update(idle, CONFIG.step);
      expect(car.state.impact).toBeGreaterThan(0.1);
    }
  });
  it('uses two explicit collision substeps even for a changed simulation interval', () => {
    const physics = new DrivingPhysics();
    const step = vi.spyOn(physics.world, 'step');
    physics.step(1 / 50);
    expect(step).toHaveBeenCalledTimes(2);
    expect(step).toHaveBeenNthCalledWith(1, 1 / 100);
  });
  it('allows more cornering slip on grass than on asphalt with finite tyre friction', () => {
    const run = (offset: number) => {
      const car = new Vehicle(road);
      car.teleport(0, offset);
      car.setState({ speed: 25 });
      for (let i = 0; i < 60; i++) car.update({ throttle: 1, brake: 0, steer: 1 }, CONFIG.step);
      return car.state.slip;
    };
    expect(run(-20)).toBeGreaterThan(run(2.5) + 0.5);
  });
  it('smooths a shoulder drop in the rendered body while retaining analytical tyre contact', () => {
    const car = new Vehicle(road),
      sample = road.sample(0, 6.25);
    car.teleport(0, 6.25);
    car.setState({ heading: Math.atan2(sample.right.x, sample.right.z), speed: 2 });
    let last = car.renderState(1).position.y,
      transition = false;
    for (let i = 0; i < 30; i++) {
      car.update(idle, CONFIG.step);
      const render = car.renderState(1);
      expect(Math.abs(render.position.y - last)).toBeLessThan(0.025);
      if (Math.abs(render.position.y - car.state.position.y) > 0.01) transition = true;
      last = render.position.y;
    }
    expect(transition).toBe(true);
  });
  it('leans under acceleration and braking, then settles at rest', () => {
    const { car } = setup();
    for (let i = 0; i < 60; i++) car.update({ ...idle, throttle: 1 }, 1 / 60);
    expect(car.state.pitch).toBeLessThan(-0.005);
    for (let i = 0; i < 15; i++) car.update({ ...idle, brake: 1 }, 1 / 60);
    expect(car.state.pitch).toBeGreaterThan(0.005);
    car.reset();
    for (let i = 0; i < 180; i++) car.update(idle, 1 / 60);
    expect(Math.abs(car.state.pitch) + Math.abs(car.state.roll)).toBeLessThan(0.001);
    expect(car.state.velocity.length()).toBeLessThan(0.001);
  });
  it('clears body momentum on reset and teleport', () => {
    const { car } = setup();
    car.state.speed = 15;
    for (let i = 0; i < 30; i++) car.update({ ...idle, steer: 1 }, 1 / 60);
    car.reset();
    car.update(idle, 1 / 60);
    expect(car.state.speed).toBe(0);
    expect(car.state.velocity.length()).toBeLessThan(0.001);
    const destination = road.sample(800, 14);
    car.teleport(destination.distance, 14);
    car.update(idle, 1 / 60);
    expect(
      car.state.position.distanceTo(destination.point.setY(road.groundHeight(destination.point))),
    ).toBeLessThan(0.001);
  });
  it('removes event colliders instead of leaving invisible obstacles', () => {
    const { physics } = setup();
    const body = physics.addBox(new Vector3(), new Vector3(2, 2, 2));
    const count = physics.obstacleCount;
    physics.remove(body);
    expect(physics.obstacleCount).toBe(count - 1);
  });
  it('activates nearby scenery after a teleport without adding the whole island to the solver', () => {
    const { physics, car } = setup();
    for (let i = 0; i < 200; i++) {
      const p = road.sample((i * road.length) / 200, 10).point;
      physics.addTrunk(p, 0.3, 7);
    }
    car.update(idle, 1 / 60);
    expect(physics.obstacleCount).toBe(200);
    expect(physics.activeCount).toBeGreaterThan(0);
    expect(physics.activeCount).toBeLessThan(10);
    const previous = [...physics.world.bodies].filter((b) => b.mass === 0);
    car.teleport(road.length / 2);
    expect(physics.activeCount).toBeGreaterThan(0);
    expect(previous.every((b) => !physics.world.bodies.includes(b))).toBe(true);
  });
});
