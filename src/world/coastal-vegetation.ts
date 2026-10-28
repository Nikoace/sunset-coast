import * as T from 'three';
import seedrandom from 'seedrandom';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { material } from './models';
import { Road } from './road';
import { CONFIG } from '../config';

export type VegetationKind = 'coconut' | 'almond' | 'pine' | 'fir' | 'pandanus' | 'grass' | 'shrub';
export interface Planting {
  kind: VegetationKind;
  position: T.Vector3;
  scale: number;
  rotation: number;
  distance: number;
  offset: number;
}
const foliage = new T.MeshStandardMaterial({
  vertexColors: true,
  side: T.DoubleSide,
  roughness: 0.92,
  flatShading: true,
});
const bark = material('#8e7659');

function painted(geometry: T.BufferGeometry, colors: readonly string[]) {
  const palette = colors.map((color) => new T.Color(color));
  const count = geometry.getAttribute('position').count,
    data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) palette[Math.floor(i / 3) % palette.length].toArray(data, i * 3);
  geometry.setAttribute('color', new T.BufferAttribute(data, 3));
  return geometry;
}
function branch(group: T.Group, a: T.Vector3, b: T.Vector3, bottom: number, top: number) {
  const mesh = new T.Mesh(new T.CylinderGeometry(top, bottom, a.distanceTo(b), 7), bark);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(T.Object3D.DEFAULT_UP, b.clone().sub(a).normalize());
  group.add(mesh);
}
function crown(
  group: T.Group,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  colors: readonly string[],
) {
  const mesh = new T.Mesh(painted(new T.DodecahedronGeometry(1, 0), colors), foliage);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  group.add(mesh);
}

/** Folded leaf ribbons keep the silhouette readable without alpha cards or downloaded textures. */
function leaves(count: number, length: number, feathered: boolean) {
  const positions: number[] = [],
    colors: number[] = [];
  const palette = ['#416e4a', '#5f8550', '#7d9856'].map((c) => new T.Color(c));
  const triangle = (a: T.Vector3, b: T.Vector3, c: T.Vector3, tint: number) => {
    for (const p of [a, b, c]) {
      positions.push(p.x, p.y, p.z);
      palette[tint % palette.length].toArray(colors, colors.length);
    }
  };
  for (let leaf = 0; leaf < count; leaf++) {
    const angle = (leaf * Math.PI * 2) / count + (leaf % 2) * 0.14;
    const radial = new T.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const side = new T.Vector3(-radial.z, 0, radial.x);
    const size = length * (0.85 + (leaf % 3) * 0.075);
    const point = (t: number) =>
      radial
        .clone()
        .multiplyScalar(t * size)
        .setY(Math.sin(t * Math.PI) * 1.4 - t * t * 2.5 + (leaf % 2) * 0.25);
    for (let segment = 0; segment < 9; segment++) {
      const t = segment / 9,
        u = (segment + 1) / 9;
      const a = point(t),
        b = point(u);
      const width = feathered
        ? Math.sin(t * Math.PI) * 0.25 + 0.025
        : Math.sin(t * Math.PI) * 0.21 + 0.018;
      const left = a.clone().addScaledVector(side, -width),
        right = a.clone().addScaledVector(side, width);
      const nextWidth = feathered
        ? Math.sin(u * Math.PI) * 0.25 + 0.005
        : Math.sin(u * Math.PI) * 0.21 + 0.005;
      const leftEnd = b.clone().addScaledVector(side, -nextWidth),
        rightEnd = b.clone().addScaledVector(side, nextWidth);
      triangle(left, leftEnd, a, leaf);
      triangle(a, leftEnd, b, leaf);
      triangle(a, b, rightEnd, leaf + 1);
      triangle(a, rightEnd, right, leaf + 1);
      if (!feathered || segment < 1) continue;
      const spread = Math.sin(t * Math.PI) ** 0.8 * 1.05;
      for (const sign of [-1, 1]) {
        const root = a.clone().addScaledVector(radial, -0.07);
        const ridge = a
          .clone()
          .addScaledVector(side, sign * spread * 0.5)
          .addScaledVector(radial, 0.12)
          .add(new T.Vector3(0, 0.09, 0));
        const tip = a
          .clone()
          .addScaledVector(side, sign * spread)
          .addScaledVector(radial, 0.55)
          .add(new T.Vector3(0, -0.24, 0));
        const trailing = a.clone().addScaledVector(radial, 0.35);
        triangle(root, ridge, tip, leaf + segment);
        triangle(root, tip, trailing, leaf + segment + 1);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return new T.Mesh(geometry, foliage);
}

export function vegetationModel(kind: VegetationKind) {
  const root = new T.Group();
  root.name = `Coastal ${kind}`;
  if (kind === 'fir') {
    branch(root, new T.Vector3(), new T.Vector3(0, 9, 0), 0.36, 0.12);
    for (let i = 0; i < 4; i++) {
      const crown = new T.Mesh(
        new T.ConeGeometry(2.4 - i * 0.4, 3.8 - i * 0.25, 7),
        material(i % 2 ? '#476d5d' : '#517963'),
      );
      crown.position.y = 3.1 + i * 1.65;
      crown.rotation.y = i * 0.7;
      root.add(crown);
    }
  } else if (kind === 'coconut') {
    const center = (t: number) => new T.Vector3(0.95 * t * t, t * 9, 0.32 * Math.sin(t * Math.PI));
    for (let i = 0; i < 9; i++)
      branch(root, center(i / 9), center((i + 1) / 9), 0.25 - i * 0.008, 0.24 - i * 0.008);
    for (let i = 1; i < 15; i++) {
      const ring = new T.Mesh(
        new T.TorusGeometry(0.25 - i * 0.004, 0.025, 3, 7),
        material('#b49a72'),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.copy(center(i / 16));
      root.add(ring);
    }
    const fronds = leaves(10, 4.25, true);
    fronds.position.copy(center(1));
    root.add(fronds);
    for (let i = 0; i < 3; i++) {
      const fruit = new T.Mesh(new T.DodecahedronGeometry(0.23), material('#a18d4f'));
      fruit.position
        .copy(center(1))
        .add(new T.Vector3(Math.cos(i * 2.1) * 0.35, -0.25, Math.sin(i * 2.1) * 0.35));
      root.add(fruit);
    }
  } else if (kind === 'almond') {
    branch(root, new T.Vector3(), new T.Vector3(0.2, 5.8, 0), 0.4, 0.13);
    for (let tier = 0; tier < 3; tier++)
      for (let i = 0; i < 3; i++) {
        const angle = (i * Math.PI * 2) / 3 + tier * 0.8,
          radius = 1.8 - tier * 0.35;
        const end = new T.Vector3(
          Math.cos(angle) * radius,
          4.25 + tier * 1.45,
          Math.sin(angle) * radius,
        );
        branch(root, new T.Vector3(0.1, end.y - 1, 0), end, 0.14, 0.055);
        crown(root, end.x, end.y, end.z, 2.4 - tier * 0.3, 0.95, 2.25 - tier * 0.28, [
          '#4f7753',
          '#67875b',
          '#81955b',
        ]);
      }
  } else if (kind === 'pine') {
    branch(root, new T.Vector3(), new T.Vector3(-0.65, 4, 0), 0.38, 0.22);
    branch(root, new T.Vector3(-0.65, 4, 0), new T.Vector3(0.15, 7, 0.3), 0.22, 0.075);
    for (let i = 0; i < 5; i++) {
      const angle = i * 2.4,
        end = new T.Vector3(Math.cos(angle) * 2.1, 4.8 + i * 0.55, Math.sin(angle) * 1.65);
      branch(root, new T.Vector3(-0.3, end.y - 1.3, 0), end, 0.18, 0.045);
      crown(root, end.x, end.y + 0.4, end.z, 2.5, 0.85, 1.9, ['#345e50', '#456f55', '#5e7f5d']);
    }
  } else if (kind === 'pandanus') {
    branch(root, new T.Vector3(0.1, 0.6, 0), new T.Vector3(-0.2, 2.7, 0), 0.19, 0.12);
    for (let i = 0; i < 5; i++) {
      const angle = (i * Math.PI * 2) / 5;
      branch(
        root,
        new T.Vector3(Math.cos(angle) * 0.8, 0, Math.sin(angle) * 0.8),
        new T.Vector3(0.1, 1.4, 0),
        0.055,
        0.08,
      );
    }
    const rosette = leaves(17, 2, false);
    rosette.position.set(-0.2, 2.7, 0);
    root.add(rosette);
  } else if (kind === 'shrub') {
    for (let i = 0; i < 4; i++)
      crown(
        root,
        Math.cos(i * 2.4) * 0.5,
        0.45 + (i % 2) * 0.25,
        Math.sin(i * 2.4) * 0.5,
        0.8,
        0.65,
        0.75,
        ['#647c51', '#81945d', '#a3aa6b'],
      );
  } else {
    const positions: number[] = [],
      colors: number[] = [];
    const tints = ['#9da56a', '#b6b67c', '#7d945f'].map((c) => new T.Color(c));
    for (let i = 0; i < 11; i++) {
      const angle = i * 2.4,
        x = Math.cos(angle),
        z = Math.sin(angle),
        h = 0.45 + (i % 4) * 0.17;
      for (const p of [
        [x * 0.13 - z * 0.045, 0, z * 0.13 + x * 0.045],
        [x * 0.52, h, z * 0.52],
        [x * 0.13 + z * 0.045, 0, z * 0.13 - x * 0.045],
      ]) {
        positions.push(...p);
        tints[i % 3].toArray(colors, colors.length);
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    root.add(new T.Mesh(geometry, foliage));
  }
  root.traverse((node) => {
    if (node instanceof T.Mesh) {
      node.castShadow = kind !== 'grass';
      node.receiveShadow = true;
    }
  });
  return root;
}

/** Planting stays outside the carriageway, bay entrances and the lighthouse footprint. */
export function coastalPlanting(road: Road, seed = 'coastal-botany-v2') {
  const random = seedrandom(seed),
    plan: Planting[] = [];
  const add = (kind: VegetationKind, distance: number, offset: number, scale: number) => {
    const sample = road.sample(distance, offset);
    if (offset < 0 && offset > -22 && kind !== 'grass' && kind !== 'shrub') {
      const village = CONFIG.landscape.village;
      for (let i = 0; i < village.houses; i++) {
        const house = road.length * (village.start + i * village.spacing);
        if (Math.min(road.ahead(house, distance), road.ahead(distance, house)) < 9) return;
      }
    }
    if (
      offset > 32 &&
      offset < 50 &&
      CONFIG.landscape.beachAreas.some((fraction) => {
        const ahead = road.ahead(road.length * fraction, distance);
        return ahead <= 55 || ahead >= road.length - 38;
      })
    )
      return;
    if (
      offset > 24 &&
      offset < 55 &&
      CONFIG.landscape.boardwalkBays.some(
        (i) =>
          Math.min(road.ahead(road.bays[i], distance), road.ahead(distance, road.bays[i])) < 2.8,
      )
    )
      return;
    if (
      offset > 0 &&
      offset < 29 &&
      road.bays.some((bay) => Math.min(road.ahead(bay, distance), road.ahead(distance, bay)) < 28)
    )
      return;
    if (
      offset > 29 &&
      offset < 48 &&
      Math.min(road.ahead(road.length * 0.2, distance), road.ahead(distance, road.length * 0.2)) <
        16
    )
      return;
    sample.point.y = road.groundHeight(sample.point);
    plan.push({
      kind,
      position: sample.point,
      scale,
      rotation: random() * Math.PI * 2,
      distance: sample.distance,
      offset,
    });
  };
  for (let i = 0; i < 390; i++) {
    const distance = random() * road.length,
      region = road.region(distance),
      chance = random();
    const kind =
      region === 'forest'
        ? chance < 0.78
          ? 'pine'
          : 'almond'
        : chance < 0.58
          ? 'coconut'
          : chance < 0.9
            ? 'almond'
            : 'pine';
    const offset = -(12 + random() * (region === 'forest' ? 88 : region === 'town' ? 7 : 52));
    add(kind, distance, offset, 0.72 + random() * 0.5);
  }
  for (let d = 8; d < 210; d += 30) add('coconut', d, -11.5, 0.95 + random() * 0.18);
  for (let i = 0; i < 85; i++)
    add(
      'pine',
      road.length * (0.685 + random() * 0.17),
      -(16 + random() * 62),
      0.95 + random() * 0.45,
    );
  for (let i = 0; i < 64; i++)
    add('coconut', (i * road.length) / 64 + 24, 18 + random() * 5, 0.86 + random() * 0.32);
  for (let i = 0; i < 65; i++)
    add('pandanus', random() * road.length, 30 + random() * 15, 0.65 + random() * 0.45);
  for (let i = 0; i < 420; i++)
    add(
      'grass',
      random() * road.length,
      i % 3 ? 28 + random() * 24 : -(9 + random() * 8),
      0.55 + random() * 1.15,
    );
  for (let i = 0; i < 130; i++)
    add(
      'shrub',
      random() * road.length,
      i % 3 ? -(9 + random() * 12) : 28 + random() * 12,
      0.6 + random() * 0.75,
    );
  return plan;
}

/** Reuse a few detailed prototypes in local cells, retaining useful shadow/view culling. */
export function vegetationInstances(plan: Planting[], cellSize = 220) {
  const root = new T.Group();
  root.name = 'Coastal planting';
  const kinds: VegetationKind[] = [
    'coconut',
    'almond',
    'pine',
    'fir',
    'pandanus',
    'grass',
    'shrub',
  ];
  const dummy = new T.Object3D();
  for (const kind of kinds) {
    const model = vegetationModel(kind);
    model.updateMatrixWorld(true);
    const parts: T.BufferGeometry[] = [];
    model.traverse((node) => {
      if (!(node instanceof T.Mesh)) return;
      let geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
      if (geometry.index) {
        const flat = geometry.toNonIndexed();
        geometry.dispose();
        geometry = flat;
      }
      geometry.deleteAttribute('uv');
      if (!geometry.hasAttribute('color')) {
        const data = new Float32Array(geometry.getAttribute('position').count * 3);
        const color = (node.material as T.MeshStandardMaterial).color;
        for (let i = 0; i < data.length; i += 3) color.toArray(data, i);
        geometry.setAttribute('color', new T.BufferAttribute(data, 3));
      }
      parts.push(geometry);
    });
    const cells = new Map<string, Planting[]>();
    for (const plant of plan)
      if (plant.kind === kind) {
        const key = `${Math.floor(plant.position.x / cellSize)},${Math.floor(plant.position.z / cellSize)}`;
        const list = cells.get(key) ?? [];
        list.push(plant);
        cells.set(key, list);
      }
    {
      const geometry = mergeGeometries(parts, false)!;
      for (const part of parts) part.dispose();
      for (const plants of cells.values()) {
        const instances = new T.InstancedMesh(geometry, foliage, plants.length);
        instances.name = `Plant ${kind}`;
        plants.forEach((plant, i) => {
          dummy.position.copy(plant.position);
          dummy.rotation.set(0, plant.rotation, 0);
          dummy.scale.setScalar(plant.scale);
          dummy.updateMatrix();
          instances.setMatrixAt(i, dummy.matrix);
        });
        instances.castShadow = kind !== 'grass';
        instances.receiveShadow = true;
        instances.computeBoundingSphere();
        root.add(instances);
      }
    }
    model.traverse((node) => {
      if (node instanceof T.Mesh) node.geometry.dispose();
    });
  }
  return root;
}

export function plantCollision(plant: Planting) {
  if (plant.kind === 'grass' || plant.kind === 'shrub') return null;
  return {
    radius:
      (plant.kind === 'pandanus' ? 0.35 : plant.kind === 'coconut' ? 0.28 : 0.42) * plant.scale,
    height: (plant.kind === 'pandanus' ? 2.6 : plant.kind === 'coconut' ? 9 : 6) * plant.scale,
  };
}
