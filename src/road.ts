import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import { CONFIG } from './config';

export interface RoadSample {
  point: Vector3;
  tangent: Vector3;
  right: Vector3;
  distance: number;
  offset: number;
}
export type Region = 'coast' | 'town' | 'forest' | 'lighthouse';
export interface RoadSurface {
  height: number;
  offroad: number;
  sand: number;
  water: number;
}
export class Road {
  readonly curve = new CatmullRomCurve3(
    [
      new Vector3(480, 0, 0),
      new Vector3(405, 0, 260),
      new Vector3(185, 0, 440),
      new Vector3(-100, 0, 435),
      new Vector3(-365, 0, 270),
      new Vector3(-470, 0, 0),
      new Vector3(-390, 0, -270),
      new Vector3(-160, 0, -435),
      new Vector3(140, 0, -440),
      new Vector3(400, 0, -255),
    ],
    true,
    'centripetal',
  );
  readonly length: number;
  readonly points: Vector3[];
  readonly bays: number[];
  private readonly bayFrames: RoadSample[];
  constructor() {
    this.curve.arcLengthDivisions = 2400;
    this.curve.updateArcLengths();
    this.length = this.curve.getLength();
    this.points = this.curve.getSpacedPoints(CONFIG.road.samples).slice(0, -1);
    this.bays = Array.from({ length: 15 }, (_, i) => (this.length * (i + 0.55)) / 15);
    this.bayFrames = this.bays.map((d) => this.sample(d, CONFIG.surface.bay.offset));
  }
  wrap(distance: number) {
    return ((distance % this.length) + this.length) % this.length;
  }
  ahead(from: number, to: number) {
    return this.wrap(to - from);
  }
  sample(distance: number, offset = 0): RoadSample {
    const d = this.wrap(distance),
      t = d / this.length;
    const tangent = this.curve.getTangentAt(t).normalize();
    const right = new Vector3(tangent.z, 0, -tangent.x);
    return {
      point: this.curve.getPointAt(t).addScaledVector(right, offset),
      tangent,
      right,
      distance: d,
      offset,
    };
  }
  nearest(position: Vector3): RoadSample {
    let best = Infinity,
      distance = 0;
    const delta = new Vector3(),
      relative = new Vector3();
    for (let i = 0; i < this.points.length; i++) {
      const a = this.points[i],
        b = this.points[(i + 1) % this.points.length];
      delta.subVectors(b, a);
      relative.subVectors(position, a);
      const u = Math.max(0, Math.min(1, relative.dot(delta) / delta.lengthSq()));
      const square = relative.addScaledVector(delta, -u).lengthSq();
      if (square < best) {
        best = square;
        distance = ((i + u) * this.length) / this.points.length;
      }
    }
    const result = this.sample(distance);
    result.offset = relative.subVectors(position, result.point).dot(result.right);
    return result;
  }
  region(distance: number): Region {
    const t = this.wrap(distance) / this.length;
    if (t > 0.68 && t < 0.86) return 'forest';
    if (t > 0.38 && t < 0.55) return 'town';
    if (t > 0.12 && t < 0.27) return 'lighthouse';
    return 'coast';
  }
  /** The same flat surface layers and bay rectangles used by World. */
  groundHeight(position: Vector3): number {
    return this.surfaceAt(position).height;
  }
  surfaceAt(position: Vector3, nearest = this.nearest(position)): RoadSurface {
    const surface = CONFIG.surface;
    const offset = nearest.offset;
    let pavementDistance = Math.max(0, Math.abs(offset) - surface.shoulderHalfWidth);
    let inBay = false;
    const delta = new Vector3();
    for (const bay of this.bayFrames) {
      delta.subVectors(position, bay.point);
      const across = Math.max(0, Math.abs(delta.dot(bay.right)) - surface.bay.width / 2);
      const along = Math.max(0, Math.abs(delta.dot(bay.tangent)) - surface.bay.length / 2);
      const distance = Math.hypot(across, along);
      pavementDistance = Math.min(pavementDistance, distance);
      if (distance === 0) inBay = true;
    }
    let height: number = surface.shallows;
    if (inBay) height = surface.bay.height;
    else if (Math.abs(offset) <= CONFIG.road.width / 2) height = surface.road;
    else if (Math.abs(offset) <= surface.shoulderHalfWidth) height = surface.shoulder;
    else if (offset <= surface.landEdge) height = surface.land;
    else if (offset <= surface.sandEdge) height = surface.sand;
    else if (offset <= surface.shallowsEdge)
      height = MathUtils.lerp(
        surface.sand,
        surface.shallows,
        (offset - surface.sandEdge) / (surface.shallowsEdge - surface.sandEdge),
      );
    const transition = CONFIG.vehicle.terrain.transitionDistance;
    return {
      height,
      offroad: MathUtils.smoothstep(pavementDistance, 0, transition),
      sand: MathUtils.smoothstep(offset, surface.landEdge, surface.landEdge + transition),
      water: MathUtils.smoothstep(offset, surface.sandEdge, surface.shallowsEdge),
    };
  }
}
