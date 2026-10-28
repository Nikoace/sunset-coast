import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import { CONFIG, surfaceHeight } from '../config';
import { ROUTES, type RouteDefinition, type Region } from './routes';
import { LakeTerrain } from './lake-terrain';
export type { Region } from './routes';

export interface RoadSample {
  point: Vector3;
  tangent: Vector3;
  right: Vector3;
  distance: number;
  offset: number;
}
export function createRoadSample(): RoadSample {
  return {
    point: new Vector3(),
    tangent: new Vector3(),
    right: new Vector3(),
    distance: 0,
    offset: 0,
  };
}
export interface RoadSurface {
  height: number;
  offroad: number;
  sand: number;
  water: number;
  normal?: Vector3;
}
interface SegmentNode {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  segments?: number[];
  left?: SegmentNode;
  right?: SegmentNode;
}
function distanceToNode(x: number, z: number, node: SegmentNode) {
  const dx = Math.max(node.minX - x, 0, x - node.maxX);
  const dz = Math.max(node.minZ - z, 0, z - node.maxZ);
  return dx * dx + dz * dz;
}
export class Road {
  readonly lakeTerrain?: LakeTerrain;
  readonly curve: CatmullRomCurve3;
  readonly length: number;
  readonly points: Vector3[];
  readonly bays: number[];
  private readonly bayFrames: RoadSample[];
  private readonly cumulative: number[] = [0];
  private readonly tangents: Vector3[];
  private readonly index: SegmentNode;
  private readonly surfaceSample = createRoadSample();
  private readonly delta = new Vector3();
  private bestSquare = Infinity;
  private bestSegment = 0;
  private bestFraction = 0;
  constructor(readonly route: RouteDefinition = ROUTES.coast) {
    this.curve = new CatmullRomCurve3(
      route.points.map(([x, z]) => new Vector3(x, 0, z)),
      true,
      'centripetal',
    );
    this.curve.arcLengthDivisions = 2400;
    this.curve.updateArcLengths();
    this.points = this.curve.getSpacedPoints(CONFIG.road.samples).slice(0, -1);
    for (let i = 0; i < this.points.length; i++)
      this.cumulative.push(
        this.cumulative[i] + this.points[i].distanceTo(this.points[(i + 1) % this.points.length]),
      );
    this.length = this.cumulative.at(-1)!;
    this.tangents = this.points.map((_, i) =>
      new Vector3()
        .subVectors(
          this.points[(i + 1) % this.points.length],
          this.points[(i + this.points.length - 1) % this.points.length],
        )
        .normalize(),
    );
    this.index = this.buildIndex(this.points.map((_, i) => i));
    if (route.id === 'lake') {
      const p = new Vector3(),
        frame = createRoadSample();
      this.lakeTerrain = new LakeTerrain((x, z) => {
        this.nearest(p.set(x, 0, z), frame);
        return { fraction: frame.distance / this.length, offset: frame.offset };
      });
    }
    this.bays =
      route.id === 'lake'
        ? route.stops.map((s) => s.fraction * this.length)
        : Array.from({ length: 15 }, (_, i) => (this.length * (i + 0.55)) / 15);
    this.bayFrames = this.bays.map((d) =>
      this.sample(d, route.id === 'lake' ? -14 : CONFIG.surface.bay.offset),
    );
  }
  wrap(distance: number) {
    return ((distance % this.length) + this.length) % this.length;
  }
  ahead(from: number, to: number) {
    return this.wrap(to - from);
  }
  sample(distance: number, offset = 0, out = createRoadSample()): RoadSample {
    const d = this.wrap(distance);
    let low = 0,
      high = this.points.length;
    while (low + 1 < high) {
      const mid = (low + high) >>> 1;
      if (this.cumulative[mid] <= d) low = mid;
      else high = mid;
    }
    const fraction = (d - this.cumulative[low]) / (this.cumulative[low + 1] - this.cumulative[low]);
    this.frame(low, fraction, out);
    out.point.addScaledVector(out.right, offset);
    out.distance = d;
    out.offset = offset;
    if (this.lakeTerrain)
      out.point.y = this.lakeTerrain.sample(out.point.x, out.point.z).height + 0.04;
    return out;
  }
  nearest(position: Vector3, out = createRoadSample()): RoadSample {
    const x = position.x,
      z = position.z;
    this.bestSquare = Infinity;
    this.search(this.index, x, z);
    this.frame(this.bestSegment, this.bestFraction, out);
    out.distance = this.wrap(
      this.cumulative[this.bestSegment] +
        this.bestFraction *
          (this.cumulative[this.bestSegment + 1] - this.cumulative[this.bestSegment]),
    );
    out.offset = (x - out.point.x) * out.right.x + (z - out.point.z) * out.right.z;
    if (this.lakeTerrain)
      out.point.y = this.lakeTerrain.sample(out.point.x, out.point.z).height + 0.04;
    return out;
  }
  private frame(segment: number, fraction: number, out: RoadSample) {
    const next = (segment + 1) % this.points.length;
    out.point.lerpVectors(this.points[segment], this.points[next], fraction);
    out.tangent.lerpVectors(this.tangents[segment], this.tangents[next], fraction).normalize();
    out.right.set(out.tangent.z, 0, -out.tangent.x);
  }
  private buildIndex(segments: number[]): SegmentNode {
    const node: SegmentNode = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
    for (const i of segments)
      for (const point of [this.points[i], this.points[(i + 1) % this.points.length]]) {
        node.minX = Math.min(node.minX, point.x);
        node.maxX = Math.max(node.maxX, point.x);
        node.minZ = Math.min(node.minZ, point.z);
        node.maxZ = Math.max(node.maxZ, point.z);
      }
    if (segments.length <= 8) node.segments = segments;
    else {
      const axis = node.maxX - node.minX > node.maxZ - node.minZ ? 'x' : 'z';
      segments.sort((a, b) => this.points[a][axis] - this.points[b][axis]);
      const middle = segments.length >>> 1;
      node.left = this.buildIndex(segments.slice(0, middle));
      node.right = this.buildIndex(segments.slice(middle));
    }
    return node;
  }
  private search(node: SegmentNode, x: number, z: number) {
    if (distanceToNode(x, z, node) > this.bestSquare) return;
    if (node.segments)
      for (const i of node.segments) {
        const a = this.points[i],
          b = this.points[(i + 1) % this.points.length];
        const dx = b.x - a.x,
          dz = b.z - a.z;
        const u = MathUtils.clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
        const rx = x - a.x - u * dx,
          rz = z - a.z - u * dz;
        const square = rx * rx + rz * rz;
        if (square < this.bestSquare) {
          this.bestSquare = square;
          this.bestSegment = i;
          this.bestFraction = u;
        }
      }
    else {
      const left = node.left!,
        right = node.right!;
      if (distanceToNode(x, z, left) < distanceToNode(x, z, right)) {
        this.search(left, x, z);
        this.search(right, x, z);
      } else {
        this.search(right, x, z);
        this.search(left, x, z);
      }
    }
  }
  region(distance: number): Region {
    const t = this.wrap(distance) / this.length;
    return (
      this.route.regions.find((r) =>
        this.route.id === 'coast' ? t > r.start && t < r.end : t >= r.start && t < r.end,
      )?.kind ?? (this.route.id === 'lake' ? 'cabin' : 'coast')
    );
  }
  /** The same flat surface layers and bay rectangles used by World. */
  groundHeight(position: Vector3, near?: RoadSample): number {
    return this.surfaceAt(position, near, this.heightSurface).height;
  }
  private readonly heightSurface: RoadSurface = { height: 0, offroad: 0, sand: 0, water: 0 };
  surfaceAt(
    position: Vector3,
    nearest = this.nearest(position, this.surfaceSample),
    out: RoadSurface = { height: 0, offroad: 0, sand: 0, water: 0 },
  ): RoadSurface {
    const surface = CONFIG.surface;
    const offset = nearest.offset;
    let pavementDistance = Math.max(0, Math.abs(offset) - surface.shoulderHalfWidth);
    let inBay = false;
    const delta = this.delta;
    const transition = CONFIG.vehicle.terrain.transitionDistance;
    for (const bay of this.bayFrames) {
      delta.subVectors(position, bay.point);
      const across = Math.max(0, Math.abs(delta.dot(bay.right)) - surface.bay.width / 2);
      const along = Math.max(0, Math.abs(delta.dot(bay.tangent)) - surface.bay.length / 2);
      const distance = Math.hypot(across, along);
      if (distance < transition) pavementDistance = Math.min(pavementDistance, distance);
      if (distance === 0) inBay = true;
    }
    out.height = inBay ? surface.bay.height : surfaceHeight(offset);
    out.offroad = MathUtils.smoothstep(pavementDistance, 0, transition);
    out.sand = MathUtils.smoothstep(offset, surface.landEdge, surface.landEdge + transition);
    out.water = MathUtils.smoothstep(offset, surface.sandEdge, surface.shallowsEdge);
    out.normal ??= new Vector3();
    if (this.lakeTerrain) {
      const terrain = this.lakeTerrain.sample(position.x, position.z);
      out.normal.copy(terrain.normal);
      out.height =
        terrain.height +
        (inBay || Math.abs(offset) <= CONFIG.road.width / 2
          ? 0.04
          : Math.abs(offset) <= surface.shoulderHalfWidth
            ? 0.01
            : 0);
      out.sand = 0;
      out.water = 1 - MathUtils.smoothstep(terrain.height, -0.12, 0.03);
    } else out.normal.set(0, 1, 0);
    return out;
  }
}
