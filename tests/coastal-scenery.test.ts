import { afterEach, describe, expect, it, vi } from 'vitest';
import { Box3, InstancedMesh, Mesh, Vector3 } from 'three';
import {
  coastalPlanting,
  plantCollision,
  vegetationInstances,
  vegetationModel,
  type VegetationKind,
} from '../src/world/coastal-vegetation';
import { beachUmbrella, seasideHouse, type PropCollider } from '../src/world/coastal-props';
import { Road } from '../src/world/road';
import { carModel } from '../src/world/models';

afterEach(() => vi.unstubAllGlobals());
describe('coastal landscape placement and geometry', () => {
  const road = new Road();
  it('keeps hard planting out of the carriageway, every parking bay and lighthouse', () => {
    const plan = coastalPlanting(road);
    const tower = road.sample(road.length * 0.2, 39).point;
    for (const plant of plan) {
      const collider = plantCollision(plant);
      if (!collider) continue;
      expect(Math.abs(road.nearest(plant.position).offset) - collider.radius).toBeGreaterThan(8);
      for (const d of road.bays) {
        const bay = road.sample(d, 14),
          relative = plant.position.clone().sub(bay.point);
        const dx = Math.max(0, Math.abs(relative.dot(bay.right)) - 9);
        const dz = Math.max(0, Math.abs(relative.dot(bay.tangent)) - 16);
        expect(Math.hypot(dx, dz)).toBeGreaterThan(collider.radius + 0.5);
      }
      expect(plant.position.distanceTo(tower)).toBeGreaterThan(collider.radius + 4);
    }
  });
  it('replays the planting layout and uses distinct coastal silhouettes across regions', () => {
    const a = coastalPlanting(road),
      b = coastalPlanting(road);
    expect(a.map((p) => [p.kind, p.position.toArray(), p.scale])).toEqual(
      b.map((p) => [p.kind, p.position.toArray(), p.scale]),
    );
    expect(new Set(a.map((p) => p.kind))).toEqual(
      new Set(['coconut', 'almond', 'pine', 'pandanus', 'grass', 'shrub']),
    );
    const forest = a.filter((p) => road.region(p.distance) === 'forest' && plantCollision(p));
    expect(forest.filter((p) => p.kind === 'pine').length).toBeGreaterThan(forest.length * 0.6);
  });
  it('leaves the beach furniture areas clear of randomly placed vegetation', () => {
    for (const plant of coastalPlanting(road)) {
      if (plant.offset <= 32 || plant.offset >= 50) continue;
      for (const fraction of [0.025, 0.59]) {
        const center = road.length * fraction;
        const along = road.ahead(center, plant.distance);
        expect(along > 55 && along < road.length - 38).toBe(true);
      }
    }
  });
  it('builds finite, grounded tree prototypes and shares instance geometry between cells', () => {
    for (const kind of ['coconut', 'almond', 'pine', 'pandanus'] as VegetationKind[]) {
      const model = vegetationModel(kind),
        bounds = new Box3().setFromObject(model);
      expect(bounds.min.y).toBeGreaterThan(-0.1);
      expect(bounds.max.y).toBeGreaterThan(2);
      model.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        expect([...node.geometry.getAttribute('position').array].every(Number.isFinite)).toBe(true);
        expect([...node.geometry.getAttribute('normal').array].every(Number.isFinite)).toBe(true);
      });
    }
    const instances = vegetationInstances(coastalPlanting(road));
    const meshes = instances.children as InstancedMesh[];
    expect(meshes.every((mesh) => mesh instanceof InstancedMesh)).toBe(true);
    const geometries = new Set(meshes.map((mesh) => mesh.geometry));
    expect(geometries.size).toBeLessThan(20);
    expect(geometries.size).toBeLessThan(meshes.length / 3);
  });
  it('keeps tourist props colliders local and the vehicle wheels at ground contact', () => {
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({ fillRect() {}, strokeRect() {}, fillText() {} }),
      }),
    });
    const umbrella = beachUmbrella(),
      house = seasideHouse(11, 7, 0);
    expect(umbrella.userData.colliders as PropCollider[]).toHaveLength(1);
    expect(
      (house.userData.colliders as PropCollider[]).some((c) =>
        c.size.equals(new Vector3(11, 7, 9)),
      ),
    ).toBe(true);
    const car = carModel();
    expect(new Box3().setFromObject(car).min.y).toBeCloseTo(0, 4);
    expect(car.userData.wheelMounts).toHaveLength(4);
    expect(new Box3().setFromObject(car).max.y).toBeGreaterThan(2.3);
  });
});
