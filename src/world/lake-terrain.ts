import { BufferGeometry, Float32BufferAttribute, MathUtils, Vector3 } from 'three';

/** A periodic elevation profile with level places to stop and continuous crest transitions. */
export function lakeElevation(fraction: number) {
  const t = ((fraction % 1) + 1) % 1;
  return 1.5 + 20 * (MathUtils.smoothstep(t, 0.22, 0.46) - MathUtils.smoothstep(t, 0.58, 0.82));
}

/** One triangulated height field is the authority for both the visible ground and driving. */
export class LakeTerrain {
  readonly step = 8;
  readonly minX = -1400;
  readonly minZ = -1104;
  readonly columns = 351;
  readonly rows = 277;
  private heights = new Float32Array(this.columns * this.rows);
  private normal = new Vector3(0, 1, 0);
  private result = { height: 0, normal: this.normal };
  constructor(project: (x: number, z: number) => { fraction: number; offset: number }) {
    for (let z = 0; z < this.rows; z++)
      for (let x = 0; x < this.columns; x++) {
        const p = project(this.minX + x * this.step, this.minZ + z * this.step);
        const land = lakeElevation(p.fraction);
        // Keep the high bank within 64 m so the lookout still opens onto water.
        const width = Math.min(64, 36 + (land - 1.5) * 4.1);
        const shore = MathUtils.smoothstep(p.offset, -32 - width, -32);
        const distant = MathUtils.smoothstep(p.offset, 130, 300);
        this.heights[z * this.columns + x] = MathUtils.lerp(
          -0.15,
          MathUtils.lerp(land, 1.5, distant),
          shore,
        );
      }
  }
  sample(x: number, z: number) {
    const gx = MathUtils.clamp((x - this.minX) / this.step, 0, this.columns - 1.000001);
    const gz = MathUtils.clamp((z - this.minZ) / this.step, 0, this.rows - 1.000001);
    const ix = Math.floor(gx),
      iz = Math.floor(gz),
      fx = gx - ix,
      fz = gz - iz,
      i = iz * this.columns + ix;
    const a = this.heights[i],
      b = this.heights[i + 1],
      c = this.heights[i + this.columns],
      d = this.heights[i + this.columns + 1];
    let dx: number, dz: number;
    if (fx + fz <= 1) {
      this.result.height = a + (b - a) * fx + (c - a) * fz;
      dx = b - a;
      dz = c - a;
    } else {
      this.result.height = d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
      dx = d - c;
      dz = d - b;
    }
    this.normal.set(-dx / this.step, 1, -dz / this.step).normalize();
    return this.result;
  }
  /** Clip each height-field triangle at water level, preserving its exact shoreline. */
  waterGeometry(level = 0) {
    const positions: number[] = [],
      depths: number[] = [];
    type Vertex = { x: number; z: number; depth: number };
    const vertex = (x: number, z: number): Vertex => ({
      x: this.minX + x * this.step,
      z: this.minZ + z * this.step,
      depth: level - this.heights[z * this.columns + x],
    });
    const clip = (triangle: Vertex[]) => {
      const polygon: Vertex[] = [];
      for (let i = 0; i < 3; i++) {
        const a = triangle[i],
          b = triangle[(i + 1) % 3];
        if (a.depth >= 0) polygon.push(a);
        if (a.depth >= 0 !== b.depth >= 0) {
          const t = a.depth / (a.depth - b.depth);
          polygon.push({
            x: MathUtils.lerp(a.x, b.x, t),
            z: MathUtils.lerp(a.z, b.z, t),
            depth: 0,
          });
        }
      }
      for (let i = 1; i + 1 < polygon.length; i++)
        for (const p of [polygon[0], polygon[i], polygon[i + 1]]) {
          positions.push(p.x, level, p.z);
          depths.push(p.depth);
        }
    };
    for (let z = 0; z < this.rows - 1; z++)
      for (let x = 0; x < this.columns - 1; x++) {
        const a = vertex(x, z),
          b = vertex(x + 1, z),
          c = vertex(x, z + 1),
          d = vertex(x + 1, z + 1);
        clip([a, c, b]);
        clip([b, c, d]);
      }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('waterDepth', new Float32BufferAttribute(depths, 1));
    geometry.computeVertexNormals();
    return geometry;
  }
  geometry() {
    const positions = new Float32Array(this.heights.length * 3),
      colors = new Float32Array(positions.length),
      uvs = new Float32Array((positions.length / 3) * 2),
      indices: number[] = [];
    for (let z = 0; z < this.rows; z++)
      for (let x = 0; x < this.columns; x++) {
        const i = z * this.columns + x,
          j = i * 3,
          h = this.heights[i];
        positions[j] = this.minX + x * this.step;
        positions[j + 1] = h;
        positions[j + 2] = this.minZ + z * this.step;
        // Tiled detail UVs (≈6 m per repeat) so the terrain can carry a normal map.
        uvs[(i * 2)] = positions[j] / 6;
        uvs[(i * 2) + 1] = positions[j + 2] / 6;
        const tint = 0.95 + Math.sin(x * 1.3 + z * 2.7) * 0.035;
        colors[j] = (0.3 + (h < 0.3 ? 0.12 : 0)) * tint;
        colors[j + 1] = 0.42 * tint;
        colors[j + 2] = 0.29 * tint;
        if (x < this.columns - 1 && z < this.rows - 1)
          indices.push(i, i + this.columns, i + 1, i + 1, i + this.columns, i + this.columns + 1);
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new Float32BufferAttribute(colors, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }
}
