import { describe, expect, it } from 'vitest';
import { Road } from '../src/road';
import { Vehicle, FixedStepper, cruiseInput, chooseInput } from '../src/driving';

describe('driving contracts', () => {
  it('a right steering command turns right relative to the forward camera', () => {
    const car = new Vehicle(new Road());
    const heading = car.state.heading;
    car.state.speed = 8;
    car.update({ throttle: 0, brake: 0, steer: 1 }, 1 / 60);
    expect(car.state.heading).toBeLessThan(heading);
  });
  it('joins the closed road without a position or tangent jump', () => {
    const road = new Road();
    expect(road.sample(0).point.distanceTo(road.sample(road.length).point)).toBeLessThan(0.001);
    expect(road.sample(0).tangent.dot(road.sample(road.length - 0.01).tangent)).toBeGreaterThan(
      0.999,
    );
    expect(road.length).toBeGreaterThan(2700);
    expect(road.length).toBeLessThan(3400);
  });
  it('produces the same trajectory at 30 and 144 render FPS', () => {
    const run = (fps: number) => {
      const road = new Road(),
        car = new Vehicle(road),
        clock = new FixedStepper();
      for (let i = 0; i < fps * 10; i++)
        clock.advance(1 / fps, (dt) => car.update({ throttle: 1, brake: 0, steer: 0.15 }, dt));
      return car.state;
    };
    const a = run(30),
      b = run(144);
    expect(a.position.distanceTo(b.position)).toBeLessThan(0.01);
    expect(a.speed).toBeCloseTo(b.speed, 6);
  });
  it('manual input takes cruise control without changing vehicle state', () => {
    expect(
      chooseInput({ throttle: 0, brake: 0, steer: 0.3 }, true, { throttle: 1, brake: 0, steer: 0 }),
    ).toEqual({ cruise: false, input: { throttle: 0, brake: 0, steer: 0.3 } });
  });
  it('brakes before reversing and resets to the nearest road at rest', () => {
    const car = new Vehicle(new Road());
    car.state.speed = 10;
    car.update({ throttle: 0, brake: 1, steer: 0 }, 1 / 60);
    expect(car.state.speed).toBeGreaterThan(0);
    car.state.position.x += 25;
    car.reset();
    expect(car.state.speed).toBe(0);
    expect(Math.abs(car.road.nearest(car.state.position).offset)).toBeCloseTo(2.5, 1);
  });
  it('cruises a full lap without leaving the road', () => {
    const road = new Road(),
      car = new Vehicle(road);
    let travel = 0,
      maxOffset = 0;
    for (let i = 0; i < 24000 && travel < road.length + 30; i++) {
      car.update(cruiseInput(car.state, road), 1 / 60);
      travel += car.state.speed / 60;
      maxOffset = Math.max(maxOffset, Math.abs(road.nearest(car.state.position).offset));
    }
    expect(travel).toBeGreaterThan(road.length);
    expect(maxOffset).toBeLessThan(5.5);
  });
});
