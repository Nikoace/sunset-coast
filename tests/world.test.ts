import { describe, expect, it } from 'vitest';
import { Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial, Raycaster, Vector3 } from 'three';
import { batchStaticMeshes, surfaceMeshes } from '../src/world/world';
import { Road } from '../src/world/road';
import { createRoadSample } from '../src/world/road';

describe('visible surface grounding', () => {
  it('matches actual visible triangles across every band and the coastal ramp', () => {
    const road = new Road(),
      meshes = surfaceMeshes(road);
    for (const mesh of meshes) mesh.updateMatrixWorld(true);
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
    // Probe both sides of steps; a ray exactly on a Float32 mesh edge has no unique top face.
    const offsets = Array.from({ length: 161 }, (_, i) => i - 80)
      .filter((offset) => offset !== 28)
      .concat([
        -6.32, -6.28, -5.52, -5.48, 5.48, 5.52, 6.28, 6.32, 27.95, 28.05, 54.95, 55.05, 66.95,
        67.05,
      ]);
    for (const fraction of [0.01, 0.32, 0.61, 0.9])
      for (const offset of offsets) {
        const point = road.sample(road.length * fraction, offset).point;
        ray.ray.origin.copy(point).setY(10);
        const hit = ray.intersectObjects(meshes, false)[0];
        expect(hit, `missing terrain ${fraction}/${offset}`).toBeDefined();
        expect(
          Math.abs(hit.point.y - road.groundHeight(point)),
          `${fraction}/${offset}`,
        ).toBeLessThan(0.02);
      }
  });
  it('reuses outputs without changing the caller-owned sample', () => {
    const road = new Road(),
      sample = createRoadSample(),
      near = createRoadSample();
    expect(road.sample(250, 42, sample)).toBe(sample);
    const point = sample.point.clone();
    expect(road.nearest(point, near)).toBe(near);
    road.groundHeight(point, near);
    expect(sample.point.equals(point)).toBe(true);
  });
});

describe('static scenery batching', () => {
  it('reduces local meshes while preserving world bounds, shadows and materials', () => {
    const root = new Group(),
      nested = new Group(),
      material = new MeshStandardMaterial();
    root.position.set(15, 2, 3);
    nested.position.set(3, 1, -5);
    root.add(nested);
    for (let i = 0; i < 6; i++) {
      const mesh = new Mesh(new BoxGeometry(2, 3, 4), material);
      mesh.position.set(i * 3, 0, 0);
      mesh.rotation.y = i * 0.1;
      mesh.castShadow = mesh.receiveShadow = true;
      nested.add(mesh);
    }
    root.updateMatrixWorld(true);
    const before = new Box3().setFromObject(root);
    const stats = batchStaticMeshes(root);
    root.updateMatrixWorld(true);
    const after = new Box3().setFromObject(root);
    expect(stats).toEqual({ before: 6, after: 1 });
    expect(before.min.distanceTo(after.min)).toBeLessThan(1e-5);
    expect(before.max.distanceTo(after.max)).toBeLessThan(1e-5);
    const merged = root.children.find((node) => node instanceof Mesh) as Mesh;
    expect(merged.material).toBe(material);
    expect(merged.castShadow && merged.receiveShadow).toBe(true);
  });
  it('keeps distant cells and different shadow flags separate for culling', () => {
    const root = new Group(),
      material = new MeshStandardMaterial();
    for (const [x, shadow] of [
      [0, true],
      [1, true],
      [2, false],
      [400, true],
    ] as const) {
      const mesh = new Mesh(new BoxGeometry(), material);
      mesh.position.x = x;
      mesh.castShadow = shadow;
      root.add(mesh);
    }
    expect(batchStaticMeshes(root)).toEqual({ before: 4, after: 3 });
  });
});
