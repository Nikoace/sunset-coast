import { CatmullRomCurve3, Vector3 } from 'three';
import { CONFIG } from './config';

export interface RoadSample {
  point: Vector3;
  tangent: Vector3;
  right: Vector3;
  distance: number;
  offset: number;
}
export type Region = 'coast' | 'town' | 'forest' | 'lighthouse';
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
    const surface = CONFIG.surface;
    const delta = new Vector3();
    for (const bay of this.bayFrames) {
      delta.subVectors(position, bay.point);
      if (
        Math.abs(delta.dot(bay.right)) <= surface.bay.width / 2 &&
        Math.abs(delta.dot(bay.tangent)) <= surface.bay.length / 2
      )
        return surface.bay.height;
    }
    const offset = this.nearest(position).offset;
    if (Math.abs(offset) <= CONFIG.road.width / 2) return surface.road;
    if (Math.abs(offset) <= surface.shoulderHalfWidth) return surface.shoulder;
    if (offset <= surface.landEdge) return surface.land;
    if (offset <= surface.sandEdge) return surface.sand;
    if (offset <= surface.shallowsEdge) return surface.shallows;
    return surface.sea;
  }
}
