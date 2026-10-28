import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene, Vector3, Vector4 } from 'three';
import { Cockpit, cockpitReadings } from '../src/presentation/cockpit';
import { CameraRig } from '../src/presentation/camera';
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

describe('cockpit instruments and view', () => {
  it('uses actual signed speed for D/N/R, absolute km/h and journey distance', () => {
    const state = new Vehicle(new Road()).state;
    state.speed = -5;
    state.distance = 1234;
    const reverse = cockpitReadings(state, false);
    expect(reverse.gear).toBe('R');
    expect(reverse.speed).toBe(18);
    expect(reverse.kilometres).toBe('1.23');
    state.speed = 0;
    expect(cockpitReadings(state, false).gear).toBe('N');
    state.speed = 12.5;
    expect(cockpitReadings(state, true)).toMatchObject({ gear: 'D', speed: 45, cruise: true });
  });
  it('moves the wheel and needles with driving while keeping materials and textures stable', () => {
    canvasStub();
    const cabin = new Cockpit(),
      state = new Vehicle(new Road()).state;
    cabin.update(state, false, 1 / 60);
    const idle = cabin.speedNeedle.rotation.z;
    const face = cabin.instrumentTexture;
    state.speed = 20;
    state.steering = 1;
    state.braking = 1;
    for (let i = 0; i < 60; i++) cabin.update(state, true, 1 / 60);
    expect(cabin.speedNeedle.rotation.z).toBeLessThan(idle);
    expect(cabin.steeringWheel.rotation.z).toBeLessThan(-0.5);
    expect(cabin.readings).toMatchObject({ gear: 'D', speed: 72, cruise: true });
    expect(cabin.instrumentTexture).toBe(face);
  });
  it('keeps the digital texture stable across a one-km/h rounding boundary', () => {
    canvasStub();
    const cabin = new Cockpit(),
      state = new Vehicle(new Road()).state;
    const texture = (cabin as unknown as { readout: { version: number } }).readout;
    state.speed = 44.4 / 3.6;
    cabin.update(state, true, 0.1);
    const version = texture.version;
    state.speed = 44.6 / 3.6;
    cabin.update(state, true, 0.1);
    expect(cabin.readings.speed).toBe(45);
    expect(texture.version).toBe(version);
    state.speed = 46 / 3.6;
    cabin.update(state, true, 0.1);
    expect(texture.version).toBe(version + 1);
  });
  it('shows the full cabin only in cockpit view, and hides it for a rest view', () => {
    canvasStub();
    const rig = new CameraRig(),
      state = new Vehicle(new Road()).state;
    rig.update(state, 'cockpit', 0);
    expect(rig.dashboard.visible).toBe(true);
    expect(rig.dashboard.getObjectByName('Centre console')).toBeDefined();
    expect(rig.dashboard.getObjectByName('Rear view mirror')).toBeDefined();
    rig.update(state, 'chase', 0);
    expect(rig.dashboard.visible).toBe(false);
    rig.update(state, 'cockpit', 0, {
      position: state.position.clone(),
      target: state.position.clone().addScalar(10),
    });
    expect(rig.dashboard.visible).toBe(false);
  });
  it('restores the renderer target and cabin visibility even when the mirror pass fails', () => {
    canvasStub();
    const cabin = new Cockpit(),
      scene = new Scene(),
      state = new Vehicle(new Road()).state;
    const original = { name: 'original' };
    let target: unknown = original;
    let autoUpdate = true;
    const viewport = new Vector4(0, 0, 1440, 900);
    const renderer = {
      getRenderTarget: () => target,
      setRenderTarget: (value: unknown) => {
        target = value;
      },
      getViewport: (out: Vector4) => out.copy(viewport),
      setViewport: vi.fn(),
      shadowMap: {
        get autoUpdate() {
          return autoUpdate;
        },
        set autoUpdate(v: boolean) {
          autoUpdate = v;
        },
      },
      render: () => {
        expect(cabin.root.visible).toBe(false);
        throw new Error('mirror failure');
      },
    };
    cabin.root.visible = true;
    expect(() => cabin.renderMirror(renderer as never, scene, state, 0.2)).toThrow(
      'mirror failure',
    );
    expect(target).toBe(original);
    expect(cabin.root.visible).toBe(true);
    expect(autoUpdate).toBe(true);
  });
  it('reuses mirror targets across quality changes and skips rendering in chase view', () => {
    canvasStub();
    const cabin = new Cockpit(),
      state = new Vehicle(new Road()).state;
    const standard = cabin.mirrorTarget;
    cabin.quality('eco');
    expect(cabin.mirrorTarget.width).toBeLessThan(standard.width);
    cabin.quality('standard');
    expect(cabin.mirrorTarget).toBe(standard);
    cabin.root.visible = false;
    const render = vi.fn();
    cabin.renderMirror({ render } as never, new Scene(), state, 1);
    expect(render).not.toHaveBeenCalled();
  });
  it.each([1440 / 900, 844 / 390, 390 / 844])(
    'keeps the instrument centres inside the view at aspect %s',
    (aspect) => {
      canvasStub();
      const cabin = new Cockpit(),
        camera = new PerspectiveCamera(57, aspect, 0.1, 10000);
      camera.add(cabin.root);
      cabin.resize(aspect);
      camera.updateMatrixWorld(true);
      const centre = cabin.speedNeedle.getWorldPosition(new Vector3()).project(camera);
      expect(Math.abs(centre.x)).toBeLessThan(0.85);
      expect(centre.y).toBeGreaterThan(-0.9);
      expect(centre.y).toBeLessThan(-0.25);
    },
  );
  it('prepares both mirror buffers, points behind the car and throttles later mirror draws', () => {
    canvasStub();
    const cabin = new Cockpit(),
      state = new Vehicle(new Road()).state,
      scene = new Scene();
    let target: unknown = null;
    const targets: unknown[] = [];
    const renderer = {
      shadowMap: { autoUpdate: true },
      getRenderTarget: () => target,
      setRenderTarget: (value: unknown) => {
        target = value;
      },
      getViewport: (out: Vector4) => out.set(0, 0, 1440, 900),
      setViewport: vi.fn(),
      render: (_scene: Scene, camera: PerspectiveCamera) => {
        expect(cabin.root.visible).toBe(false);
        expect(renderer.shadowMap.autoUpdate).toBe(false);
        const forward = new Vector3(Math.sin(state.heading), 0, Math.cos(state.heading));
        expect(camera.getWorldDirection(new Vector3()).dot(forward)).toBeLessThan(-0.99);
        targets.push(target);
      },
    };
    const standard = cabin.mirrorTarget;
    cabin.prepareMirrors(renderer as never, scene, state);
    expect(targets).toHaveLength(2);
    expect(targets[0]).not.toBe(targets[1]);
    expect(cabin.root.visible).toBe(false);
    expect(cabin.mirrorTarget).toBe(standard);
    expect(target).toBeNull();
    expect(renderer.shadowMap.autoUpdate).toBe(true);
    cabin.root.visible = true;
    cabin.renderMirror(renderer as never, scene, state, 0.01);
    cabin.renderMirror(renderer as never, scene, state, 0.01);
    expect(targets).toHaveLength(3);
    cabin.renderMirror(renderer as never, scene, state, 0.1);
    expect(targets).toHaveLength(4);
  });
});
