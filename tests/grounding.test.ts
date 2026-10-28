import { describe, expect, it } from 'vitest';
import { Box3, Mesh, Vector3 } from 'three';
import { Road } from '../src/world/road';
import { Vehicle, neutralInput } from '../src/driving/driving';
import { carModel } from '../src/world/models';

describe('vehicle ground contact', () => {
  it('places tire geometry at the same height as the road surface', () => {
    const vehicle = new Vehicle(new Road()),
      car = carModel();
    car.position.copy(vehicle.state.position);
    car.updateMatrixWorld(true);
    for (const wheel of car.userData.wheels as Mesh[]) {
      expect(new Box3().setFromObject(wheel).min.y).toBeCloseTo(0.04, 5);
    }
  });
  it('lets every tire cast its own contact shadow', () => {
    for (const wheel of carModel().userData.wheels as Mesh[]) expect(wheel.castShadow).toBe(true);
  });
  it('keeps rolling tire contact within the low-poly tread tolerance', () => {
    const car = carModel();
    car.position.y = 0.04;
    for (const phase of [0, Math.PI / 24, Math.PI / 3, Math.PI]) {
      for (const wheel of car.userData.wheels as Mesh[]) {
        wheel.rotation.x = phase;
        car.updateMatrixWorld(true);
        const gap = new Box3().setFromObject(wheel, true).min.y - 0.04;
        expect(gap).toBeGreaterThanOrEqual(-0.00001);
        expect(gap).toBeLessThan(0.0035);
      }
    }
  });
  it.each([
    [2.5, 0.04],
    [-12, -0.08],
    [25, -0.08],
    [34, -0.25],
  ])('follows the visible ground at lateral offset %s', (offset, height) => {
    const road = new Road(),
      vehicle = new Vehicle(road);
    vehicle.state.position.copy(road.sample(0, offset).point);
    vehicle.update(neutralInput(), 1 / 60);
    expect(vehicle.state.position.y).toBeCloseTo(height, 5);
  });
  it('uses the raised parking bay and returns to asphalt height on reset', () => {
    const road = new Road(),
      vehicle = new Vehicle(road);
    vehicle.state.position.copy(road.sample(road.bays[0], 14).point);
    vehicle.update(neutralInput(), 1 / 60);
    expect(vehicle.state.position.y).toBeCloseTo(0.04, 5);
    vehicle.state.position.add(new Vector3(0, 7, 0));
    vehicle.reset();
    expect(vehicle.state.position.y).toBeCloseTo(0.04, 5);
  });
});
