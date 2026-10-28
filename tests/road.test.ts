import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Road } from '../src/world/road';
import { CONFIG } from '../src/config';

describe('indexed road distances', () => {
  const road = new Road();
  it('uses the same cumulative polyline length for samples and projections', () => {
    const sum = road.points.reduce(
      (length, point, i) => length + point.distanceTo(road.points[(i + 1) % road.points.length]),
      0,
    );
    expect(road.length).toBeCloseTo(sum, 8);
    expect(road.length).toBeCloseTo(2935.58445, 2);
    for (const distance of [0.017, 123.456, 701.23, road.length - 0.017]) {
      const point = road.sample(distance).point;
      const near = road.nearest(point);
      expect(
        Math.min(road.ahead(distance, near.distance), road.ahead(near.distance, distance)),
      ).toBeLessThan(1e-7);
      expect(near.point.distanceTo(point)).toBeLessThan(1e-7);
    }
  });
  it('keeps position and heading continuous at the closing segment', () => {
    const before = road.sample(-0.0001),
      after = road.sample(0.0001);
    expect(before.point.distanceTo(after.point)).toBeLessThan(0.00021);
    expect(before.tangent.dot(after.tangent)).toBeGreaterThan(0.999999);
    expect(road.wrap(-0.1)).toBeCloseTo(road.length - 0.1, 8);
  });
  it('keeps deep water shallow enough to avoid swallowing the whole car', () => {
    const ground = road.groundHeight(road.sample(0, 95).point);
    expect(CONFIG.surface.sea - ground).toBeLessThanOrEqual(0.2);
  });
  it('matches a brute force projection even for distant positions and the seam', () => {
    for (let i = 0; i < 50; i++) {
      const point = new Vector3(
        Math.cos(i * 1.87) * (i % 3 ? 600 : 6000),
        5,
        Math.sin(i * 1.87) * 450,
      );
      let best = Infinity;
      for (let j = 0; j < road.points.length; j++) {
        const a = road.points[j],
          b = road.points[(j + 1) % road.points.length];
        const dx = b.x - a.x,
          dz = b.z - a.z;
        const u = Math.max(
          0,
          Math.min(1, ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz)),
        );
        best = Math.min(best, Math.hypot(point.x - a.x - u * dx, point.z - a.z - u * dz));
      }
      const near = road.nearest(point);
      expect(Math.hypot(point.x - near.point.x, point.z - near.point.z)).toBeCloseTo(best, 7);
    }
  });
  it('keeps bay blending local and recognises both rectangle edges', () => {
    const bay = road.sample(road.bays[0], CONFIG.surface.bay.offset);
    const point = bay.point.clone();
    expect(road.surfaceAt(point).offroad).toBe(0);
    point.copy(bay.point).addScaledVector(bay.right, CONFIG.surface.bay.width / 2 + 3);
    expect(road.surfaceAt(point).offroad).toBeCloseTo(0.5, 4);
    point.copy(bay.point).addScaledVector(bay.right, CONFIG.surface.bay.width / 2 + 30);
    expect(road.surfaceAt(point).offroad).toBe(1);
    point.copy(bay.point).addScaledVector(bay.tangent, CONFIG.surface.bay.length / 2 - 0.1);
    expect(road.groundHeight(point)).toBe(CONFIG.surface.bay.height);
    point.copy(bay.point).addScaledVector(bay.tangent, CONFIG.surface.bay.length / 2 + 0.1);
    expect(road.groundHeight(point)).toBe(CONFIG.surface.land);
  });
});
