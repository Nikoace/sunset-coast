import * as T from 'three';
import { CONFIG, type Quality } from '../config';
import type { VehicleState } from '../driving/driving';
type Lamp = { position: T.Vector3; distance: number };

/** Fixed light counts avoid shader recompilation as street lamps enter the view. */
export class CoastLighting {
  night = 1;
  readonly headlights = new T.Group();
  readonly streetlights: T.PointLight[] = [];
  readonly lamps: T.Vector3[] = [];
  private activeSlots = CONFIG.lighting.streetlightSlots as number;
  private ranked: Lamp[] = [];
  private readonly selected: Lamp[] = [];
  private readonly assigned: (Lamp | undefined)[] = [];
  constructor(scene: T.Scene) {
    this.headlights.name = 'Vehicle headlights';
    for (const x of [-0.62, 0.62]) {
      const light = new T.SpotLight('#ffe4ad', CONFIG.lighting.headlight, 42, 0.42, 0.65, 1.4);
      light.position.set(x, 0.81, 2.12);
      light.target.position.set(x * 1.5, 0.05, 24);
      // The sun already provides three shadow passes; beams use ordinary scene lighting.
      this.headlights.add(light, light.target);
    }
    scene.add(this.headlights);
    for (let i = 0; i < CONFIG.lighting.streetlightSlots; i++) {
      const light = new T.PointLight('#ffd08a', 0, 22, 1.65);
      this.streetlights.push(light);
      scene.add(light);
    }
  }
  addLamp(position: T.Vector3) {
    this.lamps.push(position.clone());
    this.ranked.push({ position: this.lamps.at(-1)!, distance: 0 });
  }
  quality(quality: Quality) {
    this.activeSlots = quality === 'eco' ? 2 : CONFIG.lighting.streetlightSlots;
  }
  update(state: VehicleState, dt = 1 / 60) {
    for (const beam of this.headlights.children)
      if (beam instanceof T.SpotLight) beam.intensity = CONFIG.lighting.headlight * this.night;
    this.headlights.position.copy(state.position);
    this.headlights.rotation.set(
      (state.groundPitch ?? 0) + state.pitch * 0.35,
      state.heading,
      state.groundRoll ?? 0,
      'YXZ',
    );
    this.selected.length = 0;
    for (const item of this.ranked) {
      item.distance = item.position.distanceToSquared(state.position);
      let index = 0;
      while (index < this.selected.length && this.selected[index].distance <= item.distance)
        index++;
      if (index >= this.activeSlots) continue;
      this.selected.splice(index, 0, item);
      if (this.selected.length > this.activeSlots) this.selected.pop();
    }
    // Keep a lamp in its slot while ranks cross. Reassign only after the old lamp fades out.
    this.streetlights.forEach((light, i) => {
      let lamp = this.assigned[i];
      if (
        (i >= this.activeSlots || !lamp || !this.selected.includes(lamp)) &&
        light.intensity < 0.05
      ) {
        light.intensity = 0;
        lamp =
          i < this.activeSlots
            ? this.selected.find((candidate) => !this.assigned.includes(candidate))
            : undefined;
        this.assigned[i] = lamp;
        if (lamp) light.position.copy(lamp.position);
      }
      if (!lamp) {
        light.intensity = 0;
        return;
      }
      const target =
        i < this.activeSlots && this.selected.includes(lamp)
          ? CONFIG.lighting.streetlight *
            (1 - T.MathUtils.smoothstep(Math.sqrt(lamp.distance), 32, 65)) *
            this.night
          : 0;
      light.intensity = T.MathUtils.damp(light.intensity, target, 10, dt);
      if (target === 0 && light.intensity < 0.05) light.intensity = 0;
    });
  }
}
