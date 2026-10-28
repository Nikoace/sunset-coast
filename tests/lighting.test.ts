import { describe, expect, it } from 'vitest';
import { Group, MeshStandardMaterial, Scene, Vector3 } from 'three';
import { CoastLighting } from '../src/world/lighting';
import { Vehicle } from '../src/driving/driving';
import { Road } from '../src/world/road';
import { carModel } from '../src/world/models';
import { VehicleEffects } from '../src/driving/vehicle-effects';

describe('vehicle and coastal lighting', () => {
  it('keeps headlights outside the hidden cockpit model and follows the vehicle heading', () => {
    const scene = new Scene(),
      lights = new CoastLighting(scene),
      car = new Vehicle(new Road());
    lights.update(car.state);
    expect(lights.headlights.parent).toBe(scene);
    expect(lights.headlights.position.distanceTo(car.state.position)).toBe(0);
    expect(lights.headlights.rotation.y).toBe(car.state.heading);
  });
  it('fades distant lamps and reuses the same light objects across quality changes', () => {
    const lights = new CoastLighting(new Scene()),
      car = new Vehicle(new Road());
    const slots = [...lights.streetlights];
    for (let i = 0; i < 5; i++)
      lights.addLamp(car.state.position.clone().add(new Vector3(i * 3, 7, 0)));
    lights.update(car.state);
    expect(lights.streetlights.filter((l) => l.intensity > 0)).toHaveLength(4);
    lights.quality('eco');
    for (let i = 0; i < 90; i++) lights.update(car.state);
    expect(lights.streetlights.filter((l) => l.intensity > 0)).toHaveLength(2);
    car.state.position.addScalar(500);
    for (let i = 0; i < 90; i++) lights.update(car.state);
    expect(lights.streetlights.every((l) => l.intensity === 0)).toBe(true);
    expect(lights.streetlights).toEqual(slots);
  });
  it('keeps light positions stable when two nearby lamps exchange distance rank', () => {
    const lights = new CoastLighting(new Scene()),
      car = new Vehicle(new Road());
    for (const x of [-1, 1, 5, 8])
      lights.addLamp(car.state.position.clone().add(new Vector3(x, 7, 0)));
    car.state.position.x -= 0.1;
    for (let i = 0; i < 30; i++) lights.update(car.state);
    const positions = lights.streetlights.map((light) => light.position.clone());
    car.state.position.x += 0.2;
    lights.update(car.state);
    lights.streetlights.forEach((light, i) =>
      expect(light.position.distanceTo(positions[i])).toBe(0),
    );
  });
  it('moves the nearest lamps out of disabled slots when switching to eco', () => {
    const lights = new CoastLighting(new Scene()),
      car = new Vehicle(new Road());
    car.state.position.set(0, 0, 0);
    for (const x of [0, 10, 20, 30]) lights.addLamp(new Vector3(x, 7, 0));
    for (let i = 0; i < 90; i++) lights.update(car.state);
    car.state.position.x = 30;
    lights.update(car.state);
    lights.quality('eco');
    for (let i = 0; i < 180; i++) lights.update(car.state);
    expect(lights.streetlights.filter((light) => light.intensity > 0)).toHaveLength(2);
    expect(
      lights.streetlights
        .slice(0, 2)
        .map((light) => light.position.x)
        .sort((a, b) => a - b),
    ).toEqual([20, 30]);
  });
  it('tilts only the chassis, steers front wheels, and brightens brake lights', () => {
    const road = new Road(),
      car = carModel(),
      vehicle = new Vehicle(road);
    const effects = new VehicleEffects(road, new Scene());
    Object.assign(vehicle.state, { pitch: 0.05, roll: -0.05, steering: 1, braking: 1 });
    effects.update(car, vehicle.state, 0);
    expect((car.userData.body as Group).rotation.x).toBe(0.05);
    const mounts = car.userData.wheelMounts as Group[];
    for (const mount of mounts) {
      expect(mount.rotation.y).toBe(mount.position.z > 0 ? -0.49 : 0);
      expect(mount.parent).toBe(car);
    }
    expect((car.userData.taillamp as MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(4);
  });
  it('rolls each hub with its tire through forward and reverse driving', () => {
    const road = new Road(),
      car = carModel(),
      vehicle = new Vehicle(road),
      effects = new VehicleEffects(road, new Scene());
    const mounts = car.userData.wheelMounts as Group[];
    let previousPhase = 0;
    for (const speed of [8, -4]) {
      vehicle.state.speed = speed;
      effects.update(car, vehicle.state, 0.25);
      for (const mount of mounts) {
        const [tire, hub] = mount.children;
        expect(Math.sign(tire.rotation.x - previousPhase)).toBe(Math.sign(speed));
        expect(hub.rotation.x).toBeCloseTo(tire.rotation.x);
      }
      previousPhase = mounts[0].children[0].rotation.x;
    }
  });
  it('bounds particle resources, freezes them when paused, and clears old trails on teleport', () => {
    const road = new Road(),
      car = carModel(),
      vehicle = new Vehicle(road);
    const effects = new VehicleEffects(road, new Scene());
    vehicle.teleport(0, 40);
    vehicle.state.speed = 15;
    vehicle.state.velocity.set(0, 0, 15);
    const geometry = effects.particles.geometry;
    for (let i = 0; i < 400; i++) effects.update(car, vehicle.state, 1 / 60);
    expect(geometry.getAttribute('position').count).toBe(256);
    const alpha = geometry.getAttribute('particleAlpha');
    expect([...alpha.array].some((a) => a > 0)).toBe(true);
    const before = [...geometry.getAttribute('position').array];
    effects.update(car, vehicle.state, 0);
    expect([...geometry.getAttribute('position').array]).toEqual(before);
    effects.clear();
    expect([...alpha.array].every((a) => a === 0)).toBe(true);
    effects.quality('eco');
    expect(effects.particles.geometry).toBe(geometry);
  });
});
