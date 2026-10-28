import { afterEach, describe, expect, it, vi } from 'vitest';
import { MeshPhysicalMaterial, PerspectiveCamera, Scene, Texture } from 'three';
import { CameraRig } from '../src/presentation/camera';
import { Ocean } from '../src/world/ocean';
import { EventVisuals } from '../src/encounters/event-visuals';
import { EventScheduler } from '../src/encounters/events';
import { Vehicle } from '../src/driving/driving';
import { Road } from '../src/world/road';

afterEach(() => vi.unstubAllGlobals());
function canvasStub() {
  const context = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {},
    },
  );
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  });
}
describe('visual feedback integration', () => {
  it('gives a bounded impact shake and settles without camera drift', () => {
    canvasStub();
    const rig = new CameraRig(),
      car = new Vehicle(new Road());
    rig.update(car.state, 'chase', 0);
    const original = rig.camera.position.clone();
    rig.impact(1);
    rig.update(car.state, 'chase', 1 / 144);
    expect(rig.camera.position.distanceTo(original)).toBeGreaterThan(0.005);
    expect(rig.camera.position.distanceTo(original)).toBeLessThan(0.08);
    for (let i = 0; i < 60; i++) rig.update(car.state, 'chase', 1 / 144);
    expect(rig.camera.position.distanceTo(original)).toBeLessThan(1e-8);
    rig.impact(1);
    rig.snap();
    rig.update(car.state, 'chase', 0);
    expect(rig.camera.position.distanceTo(original)).toBeLessThan(1e-8);
  });
  it('keeps the HDR sun fixed while the camera moves around the island', () => {
    const camera = new PerspectiveCamera(),
      material = new MeshPhysicalMaterial();
    const ocean = Object.assign(Object.create(Ocean.prototype), {
      camera,
      time: { value: 0 },
      normals: new Texture(),
      material,
    }) as Ocean;
    ocean.update(1 / 60);
    const rotation = material.envMapRotation.y;
    camera.position.set(450, 10, -400);
    camera.rotation.y = 2;
    ocean.update(1 / 60);
    expect(material.envMapRotation.y).toBe(rotation);
  });
  it('bases the rest camera on the actual event ground height and reuses view vectors', () => {
    canvasStub();
    const road = new Road(),
      visuals = new EventVisuals(new Scene(), road),
      car = new Vehicle(road),
      scheduler = new EventScheduler(road, () => 0);
    scheduler.force('coffee', car.state);
    vi.spyOn(road, 'surfaceAt').mockReturnValue({ height: 1.4, offroad: 0, sand: 0, water: 0 });
    visuals.sync(scheduler.active);
    const view = visuals.restView(0)!;
    expect(view.position.y).toBeCloseTo(3.45);
    expect(view.target.y).toBeCloseTo(2.95);
    expect(visuals.restView(1)).toBe(view);
  });
});
