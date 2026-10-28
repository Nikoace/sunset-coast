import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector4,
} from 'three';
import { prepareGraphics } from '../src/app/warmup';
import { EventVisuals } from '../src/encounters/event-visuals';
import { Road } from '../src/world/road';
import { EventScheduler } from '../src/encounters/events';
import { Vehicle } from '../src/driving/driving';

afterEach(() => vi.unstubAllGlobals());

describe('prepare graphics before driving', () => {
  it('uploads hidden and distant objects, then restores scene visibility and viewport', async () => {
    const scene = new Scene(),
      hidden = new Group(),
      mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    hidden.visible = false;
    hidden.add(mesh);
    scene.add(hidden);
    let viewport = new Vector4(0, 0, 1440, 900),
      compiled = false,
      draws = 0;
    const renderer = {
      compileAsync: async () => {
        compiled = true;
        return scene;
      },
      getViewport: (target: Vector4) => target.copy(viewport),
      setViewport: (value: Vector4) => {
        viewport.copy(value);
      },
      render: () => {
        expect(compiled).toBe(true);
        expect(hidden.visible).toBe(true);
        expect(mesh.frustumCulled).toBe(false);
        expect(viewport.z).toBe(1);
        expect(viewport.w).toBe(1);
        draws++;
      },
    };
    await prepareGraphics(renderer, scene, new PerspectiveCamera());
    expect(draws).toBe(1);
    expect(hidden.visible).toBe(false);
    expect(mesh.frustumCulled).toBe(true);
    expect(viewport.toArray()).toEqual([0, 0, 1440, 900]);
  });

  it('prepares all encounters without starting one and reuses them when triggered', () => {
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ fillRect() {}, strokeRect() {}, fillText() {} }),
      }),
    });
    const scene = new Scene(),
      road = new Road(),
      visuals = new EventVisuals(scene, road),
      scheduler = new EventScheduler(road, () => 0.5),
      vehicle = new Vehicle(road);
    const remaining = scheduler.remaining;
    visuals.prepare();
    const prepared = [...scene.children];
    expect(prepared).toHaveLength(5);
    expect(prepared.every((group) => !group.visible)).toBe(true);
    expect(scheduler.active).toBeNull();
    expect(scheduler.remaining).toBe(remaining);
    for (const kind of ['dolphins', 'birds', 'sailboat', 'coffee', 'lookout'] as const) {
      scheduler.force(kind, vehicle.state);
      visuals.sync(scheduler.active);
      expect(scene.children).toEqual(prepared);
      expect(prepared.filter((group) => group.visible)).toHaveLength(1);
      visuals.sync(null);
    }
    visuals.prepare();
    expect(scene.children).toEqual(prepared);
  });
});
