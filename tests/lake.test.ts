import { describe, expect, it, vi } from 'vitest';
import { Vector3, Mesh, Raycaster } from 'three';
import { ROUTES } from '../src/world/routes';
import { Road } from '../src/world/road';
import { lakeElevation } from '../src/world/lake-terrain';
import { Vehicle, cruiseInput } from '../src/driving/driving';
import { lakePaving } from '../src/world/lake-scenery';

describe('lake terrain and slopes', () => {
  const road = new Road(ROUTES.lake);
  it('reuses the final ground normal without querying the road again', () => {
    const car = new Vehicle(road);
    const nearest = vi.spyOn(road, 'nearest');
    car.update({ throttle: 0, brake: 0, steer: 0 }, 1 / 60);
    expect(nearest).toHaveBeenCalledTimes(2);
    nearest.mockRestore();
  });
  it('clips the water to submerged terrain triangles and brings water into the ridge view', () => {
    const geometry = road.lakeTerrain!.waterGeometry();
    const position = geometry.getAttribute('position');
    let highestGround = -Infinity,
      waterLevelError = 0;
    for (let i = 0; i < position.count; i += 3) {
      let x = 0,
        z = 0;
      for (let j = 0; j < 3; j++) {
        waterLevelError = Math.max(waterLevelError, Math.abs(position.getY(i + j)));
        x += position.getX(i + j) / 3;
        z += position.getZ(i + j) / 3;
      }
      highestGround = Math.max(highestGround, road.lakeTerrain!.sample(x, z).height);
    }
    expect(position.count).toBeGreaterThan(0);
    expect(waterLevelError).toBe(0);
    expect(highestGround).toBeLessThan(0.0001);
    const water = new Mesh(geometry);
    water.updateMatrixWorld();
    const point = road.sample(road.length * 0.52, -110).point;
    const ray = new Raycaster(point.clone().setY(100), new Vector3(0, -1, 0));
    expect(ray.intersectObject(water)).toHaveLength(1);
    geometry.dispose();
  });
  it('has continuous gentle slopes and flat fixed stops', () => {
    let maximum = 0;
    for (let d = 0; d < road.length; d += 2) {
      const a = road.sample(d).point,
        b = road.sample(d + 1).point;
      maximum = Math.max(maximum, Math.abs(b.y - a.y));
    }
    expect(maximum).toBeLessThanOrEqual(0.04);
    expect(lakeElevation(0.52) - lakeElevation(0.035)).toBeCloseTo(20);
    for (const stop of ROUTES.lake.stops) {
      const d = stop.fraction * road.length;
      expect(Math.abs(road.sample(d + 18).point.y - road.sample(d - 18).point.y)).toBeLessThan(
        0.02,
      );
    }
    expect(road.sample(-0.001).point.distanceTo(road.sample(0.001).point)).toBeLessThan(0.003);
  });
  it('queries the same terrain triangles that are rendered, including the lake bed', () => {
    const mesh = new Mesh(road.lakeTerrain!.geometry());
    mesh.updateMatrixWorld();
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
    for (const [x, z] of [
      [0, 0],
      [650, 370],
      [-830, 50],
      [-1000, -600],
      [400, -650],
    ]) {
      ray.ray.origin.set(x, 100, z);
      expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(
        road.lakeTerrain!.sample(x, z).height,
        4,
      );
    }
    expect(road.surfaceAt(new Vector3(0, 0, 0)).water).toBe(1);
  });
  it('keeps paved slope triangles and nearest projections on the driving surface', () => {
    const meshes = lakePaving(road);
    for (const mesh of meshes) mesh.updateMatrixWorld();
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
    for (const f of [0.28, 0.35, 0.43, 0.63, 0.7, 0.78])
      for (const offset of [-6, -5, -2, 0, 2, 5, 6]) {
        const point = road.sample(f * road.length, offset).point;
        ray.ray.origin.copy(point).setY(100);
        const hit = ray.intersectObjects(meshes)[0];
        expect(Math.abs(hit.point.y - road.groundHeight(point))).toBeLessThan(0.02);
        if (offset === 0) expect(road.nearest(point).point.distanceTo(point)).toBeLessThan(1e-6);
      }
  });
  it.each(['coast', 'lake'] as const)(
    'cruises three full %s laps without leaving its lane',
    (id) => {
      const r = new Road(ROUTES[id]),
        car = new Vehicle(r);
      let maximum = 0;
      for (let i = 0; i < 120000 && car.state.distance < r.length * 3 + 20; i++) {
        car.update(cruiseInput(car.state, r), 1 / 60);
        maximum = Math.max(maximum, Math.abs(r.nearest(car.state.position).offset - 2.5));
      }
      expect(car.state.distance).toBeGreaterThan(r.length * 3);
      expect(maximum).toBeLessThan(1.2);
    },
  );
  it('changes speed with grade and resets to the actual slope', () => {
    const car = new Vehicle(road);
    const d = road.length * 0.35;
    car.teleport(d);
    car.setState({ speed: 10 });
    const uphill = car.state.speed;
    for (let i = 0; i < 60; i++) car.update({ throttle: 0, brake: 0, steer: 0 }, 1 / 60);
    expect(car.state.speed).toBeLessThan(uphill - 0.4);
    car.reset();
    expect(car.state.position.y).toBeCloseTo(road.groundHeight(car.state.position), 6);
    expect(Math.abs(car.state.groundPitch!)).toBeGreaterThan(0.01);
  });
});
