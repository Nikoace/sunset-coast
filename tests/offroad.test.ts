import { describe, expect, it } from 'vitest';
import { Road } from '../src/world/road';
import { Vehicle, neutralInput } from '../src/driving/driving';

const road = new Road();
function carAt(offset: number, speed = 25, distance = 0) {
  const car = new Vehicle(road),
    sample = road.sample(distance, offset);
  car.state.position.copy(sample.point);
  car.state.heading = Math.atan2(sample.tangent.x, sample.tangent.z);
  car.state.speed = speed;
  return car;
}

describe('gentle offroad driving', () => {
  it('keeps momentum when leaving the asphalt at 90 km/h', () => {
    const car = carAt(6.5);
    car.update(neutralInput(), 1 / 60);
    expect(car.state.speed).toBeGreaterThan(24.8);
    expect(car.state.speed).toBeLessThan(25);
  });
  it('does not introduce a speed cliff at the shoulder edge', () => {
    const inside = carAt(6.25, 20),
      outside = carAt(6.35, 20);
    inside.update(neutralInput(), 1 / 60);
    outside.update(neutralInput(), 1 / 60);
    expect(Math.abs(inside.state.speed - outside.state.speed)).toBeLessThan(0.01);
  });
  it.each([-55, 45])('continues driving beyond the old invisible boundary at %s m', (offset) => {
    const car = carAt(offset, 10),
      start = car.state.position.clone();
    car.update(neutralInput(), 1 / 60);
    start.y = car.state.position.y;
    expect(start.distanceTo(car.state.position)).toBeGreaterThan(0.15);
    expect(start.distanceTo(car.state.position)).toBeLessThan(0.18);
    expect(car.state.speed).toBeGreaterThan(9.8);
  });
  it('loses speed gradually on grass, with more resistance on sand', () => {
    const asphalt = carAt(2.5),
      grass = carAt(-20),
      sand = carAt(36);
    for (let i = 0; i < 180; i++)
      for (const car of [asphalt, grass, sand]) car.update(neutralInput(), 1 / 60);
    expect(grass.state.speed).toBeLessThan(asphalt.state.speed);
    expect(grass.state.speed).toBeGreaterThan(12);
    expect(sand.state.speed).toBeLessThan(grass.state.speed);
    expect(sand.state.speed).toBeGreaterThan(8);
  });
  it('treats the paved parking bay as pavement even when away from the main road', () => {
    const car = carAt(14, 20, road.bays[0]);
    car.update(neutralInput(), 1 / 60);
    expect(car.state.speed).toBeCloseTo(20 - 0.35 / 60, 5);
    expect(car.state.position.y).toBeCloseTo(0.04, 5);
  });
  it('slows progressively in water and can reverse back toward shore', () => {
    const car = carAt(72, 15),
      sample = road.sample(0, 72);
    car.state.heading = Math.atan2(sample.right.x, sample.right.z);
    car.update(neutralInput(), 1 / 60);
    expect(car.state.speed).toBeGreaterThan(14.8);
    expect(car.state.speed).toBeLessThan(15);
    car.state.speed = 0;
    const start = car.state.position.clone();
    for (let i = 0; i < 240; i++) car.update({ throttle: 0, brake: 1, steer: 0 }, 1 / 60);
    expect(car.state.speed).toBeLessThan(-0.5);
    expect(car.state.position.clone().sub(start).dot(sample.right)).toBeLessThan(-1);
    car.reset();
    expect(car.state.speed).toBe(0);
    expect(road.nearest(car.state.position).offset).toBeCloseTo(2.5, 1);
  });
});
