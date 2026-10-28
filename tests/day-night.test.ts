import { describe, expect, it, vi } from 'vitest';
import { DayNightClock, daylight, CycleSky } from '../src/world/day-night';
import {
  Scene,
  Fog,
  PerspectiveCamera,
  HemisphereLight,
  MeshPhysicalMaterial,
  Mesh,
  PMREMGenerator,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { SunShadows } from '../src/world/shadows';

describe('lake daylight', () => {
  it('coalesces slider reflection updates and still applies the last value while paused', () => {
    const target = new WebGLRenderTarget(16, 16);
    const generate = vi
      .spyOn(PMREMGenerator.prototype, 'fromEquirectangular')
      .mockReturnValue(target);
    try {
      const scene = new Scene();
      scene.fog = new Fog('#ffffff', 250, 1400);
      const clock = new DayNightClock();
      const sky = new CycleSky(
        clock,
        scene,
        new SunShadows(new PerspectiveCamera(), scene),
        new HemisphereLight(),
        new MeshPhysicalMaterial(),
      );
      const renderer = { compile: vi.fn() } as unknown as WebGLRenderer;
      sky.renderEnvironment(renderer, 0);
      for (let i = 1; i < 100; i++) {
        clock.setHour(i / 10);
        sky.update(0);
        sky.renderEnvironment(renderer, i);
      }
      expect(generate).toHaveBeenCalledTimes(1);
      sky.renderEnvironment(renderer, 100);
      expect(generate).toHaveBeenCalledTimes(2);
      sky.renderEnvironment(renderer, 500);
      expect(generate).toHaveBeenCalledTimes(2);
      expect(scene.environment).toBe(target.texture);
    } finally {
      generate.mockRestore();
      target.dispose();
    }
  });
  it('shows one celestial disc and fades direct light before changing shadow direction', () => {
    const scene = new Scene();
    scene.fog = new Fog('#ffffff', 250, 1400);
    const clock = new DayNightClock();
    const shadows = new SunShadows(new PerspectiveCamera(), scene);
    const sky = new CycleSky(
      clock,
      scene,
      shadows,
      new HemisphereLight(),
      new MeshPhysicalMaterial(),
    );
    for (const hour of [5.99, 6.01, 17.99, 18.01]) {
      clock.setHour(hour);
      sky.update(0);
      const discs = scene.children.filter(
        (n) =>
          n instanceof Mesh &&
          n.geometry.type === 'SphereGeometry' &&
          n.material.type === 'MeshBasicMaterial',
      );
      expect(discs.filter((n) => n.visible)).toHaveLength(1);
      expect(shadows.csm.lights[0].intensity).toBeLessThan(0.02);
    }
    expect(Math.abs(daylight(18) - daylight(18.05))).toBeLessThan(0.025);
  });
  it('takes thirty active minutes per day and wraps midnight', () => {
    const clock = new DayNightClock(8);
    clock.advance(1800, true);
    expect(clock.hour).toBeCloseTo(8);
    clock.setHour(23.9);
    clock.advance(15, true);
    expect(clock.hour).toBeCloseTo(0.1);
  });
  it('freezes when inactive and continues after selecting a time', () => {
    const clock = new DayNightClock(8);
    clock.advance(45, false);
    expect(clock.hour).toBe(8);
    clock.setHour(18);
    clock.advance(75, true);
    expect(clock.hour).toBeCloseTo(19);
  });
  it('keeps dawn/dusk continuous and moonlit nights readable', () => {
    expect(daylight(12)).toBe(1);
    expect(daylight(0)).toBe(0);
    expect(Math.abs(daylight(6 - 0.001) - daylight(6 + 0.001))).toBeLessThan(0.002);
    expect(daylight(24)).toBe(daylight(0));
  });
});
