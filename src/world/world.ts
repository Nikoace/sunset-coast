import * as T from 'three';
import seedrandom from 'seedrandom';
import { Road } from './road';
import { CONFIG, SURFACE_BANDS, type Quality } from '../config';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, material } from './models';
import { SunShadows, GroundContacts, enableObjectShadows } from './shadows';
import { Ocean } from './ocean';
import { DrivingPhysics } from '../driving/physics';
import { CoastLighting } from './lighting';
import type { VehicleState } from '../driving/driving';
import { coastalPlanting, vegetationInstances, plantCollision } from './coastal-vegetation';
import {
  beachUmbrella,
  beachLounger,
  lifeguardHut,
  picnicPergola,
  beachWayfinder,
  seasideHouse,
  type PropCollider,
} from './coastal-props';
import { terrainMaterial } from './surface-textures';
import { LakeScenery } from './lake-scenery';
import { CycleSky, DayNightClock, daylight } from './day-night';

function strip(
  road: Road,
  left: number,
  right: number,
  height: number,
  color: string,
  endHeight = height,
) {
  const positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = [],
    segments = 900;
  for (let i = 0; i <= segments; i++)
    for (const offset of [left, right]) {
      const p = road.sample((road.length * i) / segments, offset).point;
      positions.push(p.x, offset === left ? height : endHeight, p.z);
      uvs.push((road.length * i) / segments / 4, offset / 4);
    }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new T.Mesh(geo, material(color));
  mesh.receiveShadow = true;
  return mesh;
}
function island(road: Road, edge: number, y: number, color: string) {
  const positions = [0, y, 0],
    uvs = [0, 0],
    indices: number[] = [],
    segments = CONFIG.road.samples;
  for (let i = 0; i <= segments; i++) {
    const p = road.sample((i / segments) * road.length, edge).point;
    positions.push(p.x, y, p.z);
    uvs.push(p.x / 6, p.z / 6);
  }
  for (let i = 1; i <= segments; i++) indices.push(0, i + 1, i);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  const m = new T.Mesh(g, material(color));
  m.receiveShadow = true;
  return m;
}
/** Ordered surface layers are shared with Road.surfaceAt; construction order is irrelevant to depth. */
export function surfaceMeshes(road: Road) {
  const terrain = SURFACE_BANDS.map((band) => {
    const mesh =
      band.shape === 'strip'
        ? strip(
            road,
            band.left,
            band.right,
            band.height,
            band.color,
            'endHeight' in band ? band.endHeight : band.height,
          )
        : island(
            road,
            Number.isFinite(band.right) ? band.right : CONFIG.surface.shallowsEdge + 8000,
            band.height,
            band.color,
          );
    mesh.name = `Terrain ${band.name}`;
    mesh.material = terrainMaterial(band.name, band.color);
    return mesh;
  });
  const bay = CONFIG.surface.bay;
  const bayMaterial = material('#c4baa0').clone();
  // Asphalt wins coplanar overlaps; the driving height remains exactly shared.
  bayMaterial.polygonOffset = true;
  bayMaterial.polygonOffsetFactor = bayMaterial.polygonOffsetUnits = 1;
  const bays = new T.InstancedMesh(
    new T.BoxGeometry(bay.width, 0.08, bay.length),
    bayMaterial,
    road.bays.length,
  );
  const transform = new T.Object3D();
  road.bays.forEach((distance, index) => {
    const sample = road.sample(distance, bay.offset);
    transform.position.copy(sample.point).setY(bay.height - 0.04);
    transform.rotation.y = Math.atan2(sample.tangent.x, sample.tangent.z);
    transform.updateMatrix();
    bays.setMatrixAt(index, transform.matrix);
  });
  bays.name = 'Parking bay surfaces';
  bays.receiveShadow = true;
  bays.computeBoundingSphere();
  return [...terrain, bays];
}
/** Merge only static, opaque geometry with the same material and shadow flags within a local cell. */
export function batchStaticMeshes(root: T.Group, cellSize = 180) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const buckets = new Map<string, T.Mesh[]>();
  const position = new T.Vector3();
  root.traverse((object) => {
    if (
      !(object instanceof T.Mesh) ||
      object instanceof T.InstancedMesh ||
      Array.isArray(object.material) ||
      object.material.transparent
    )
      return;
    object.getWorldPosition(position).applyMatrix4(inverse);
    const key = `${object.material.uuid}:${+object.castShadow}:${+object.receiveShadow}:${Math.floor(position.x / cellSize)}:${Math.floor(position.z / cellSize)}`;
    const meshes = buckets.get(key) ?? [];
    meshes.push(object);
    buckets.set(key, meshes);
  });
  let before = 0,
    after = 0;
  for (const meshes of buckets.values()) {
    before += meshes.length;
    if (meshes.length === 1) {
      after++;
      continue;
    }
    const geometries = meshes.map((mesh) =>
      mesh.geometry
        .clone()
        .applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)),
    );
    const geometry = mergeGeometries(geometries, false);
    for (const temporary of geometries) temporary.dispose();
    if (!geometry) {
      after += meshes.length;
      continue;
    }
    const merged = new T.Mesh(geometry, meshes[0].material);
    merged.castShadow = meshes[0].castShadow;
    merged.receiveShadow = meshes[0].receiveShadow;
    merged.name = 'Static scenery batch';
    geometry.computeBoundingSphere();
    for (const mesh of meshes) mesh.removeFromParent();
    root.add(merged);
    after++;
  }
  return { before, after };
}
export function sign(text: string, subtitle: string, width = 4) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#345952';
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = '#c9c9a8';
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, 492, 172);
  ctx.fillStyle = '#f2ead1';
  ctx.textAlign = 'center';
  ctx.font = '500 48px sans-serif';
  ctx.fillText(text, 256, 85);
  ctx.font = '24px sans-serif';
  ctx.fillText(subtitle, 256, 142);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const group = new T.Group();
  const board = new T.Mesh(
    new T.PlaneGeometry(width, (width * 192) / 512),
    new T.MeshBasicMaterial({ map: texture, side: T.DoubleSide }),
  );
  board.position.y = 3;
  group.add(board);
  group.add(
    box(0.15, 3, 0.15, '#6a7666', -width * 0.32, 1.5),
    box(0.15, 3, 0.15, '#6a7666', width * 0.32, 1.5),
  );
  enableObjectShadows(group);
  return group;
}
function lighthouse() {
  const group = new T.Group();
  const base = new T.Mesh(new T.CylinderGeometry(2.2, 3.6, 20, 12), material('#e2d8bc'));
  base.position.y = 10;
  group.add(base);
  for (const y of [6, 13]) {
    const stripe = new T.Mesh(
      new T.CylinderGeometry(3.3 - y * 0.055, 3.7 - y * 0.055, 2.7, 12),
      material('#b67660'),
    );
    stripe.position.y = y;
    group.add(stripe);
  }
  const top = new T.Mesh(new T.CylinderGeometry(3.4, 3.4, 0.6, 12), material('#6e7771'));
  top.position.y = 20;
  group.add(top);
  const lantern = new T.Mesh(
    new T.CylinderGeometry(1.9, 1.9, 3.1, 8),
    new T.MeshStandardMaterial({ color: '#ffe5a5', emissive: '#f2ba70', emissiveIntensity: 0.8 }),
  );
  lantern.position.y = 21.7;
  group.add(lantern);
  const roof = new T.Mesh(new T.ConeGeometry(3.5, 2, 12), material('#6b7773'));
  roof.position.y = 24;
  group.add(roof);
  for (const y of [20.3, 21.5]) {
    const gallery = new T.Mesh(new T.TorusGeometry(3.25, 0.065, 5, 24), material('#eee2c7'));
    gallery.rotation.x = Math.PI / 2;
    gallery.position.y = y;
    group.add(gallery);
  }
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI * 2) / 12;
    group.add(
      box(0.075, 1.25, 0.075, '#eee2c7', Math.cos(angle) * 3.25, 20.9, Math.sin(angle) * 3.25),
    );
  }
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI * 2) / 8;
    group.add(
      box(0.09, 3.05, 0.09, '#596c64', Math.cos(angle) * 1.83, 21.7, Math.sin(angle) * 1.83),
    );
  }
  group.add(box(1.5, 3.1, 0.08, '#58756e', 0, 1.55, 3.35));
  for (const y of [5, 10, 15]) group.add(box(0.65, 1.1, 0.08, '#647b78', 0, y, 3.25 - y * 0.06));
  enableObjectShadows(group);
  return group;
}
export class World {
  readonly scene = new T.Scene();
  readonly shadows: SunShadows;
  readonly physics = new DrivingPhysics();
  readonly lighting: CoastLighting;
  readonly staticBatches: { before: number; after: number };
  readonly landscape: {
    planting: Record<string, number>;
    beachAreas: number;
    boardwalks: number;
    houses: number;
  };
  private readonly contacts = new GroundContacts();
  private sea?: Ocean;
  readonly lake?: LakeScenery;
  readonly clock?: DayNightClock;
  private sky?: CycleSky;
  constructor(
    readonly road: Road,
    camera: T.PerspectiveCamera,
    sharedShadows?: SunShadows,
  ) {
    if (road.route.id === 'lake') {
      const s = this.scene;
      s.background = new T.Color('#b9d2ce');
      s.fog = new T.Fog('#bdcfbe', 250, 1400);
      const hemisphere = new T.HemisphereLight('#e6f1de', '#5a7264', 2.3);
      s.add(hemisphere);
      this.shadows = sharedShadows ?? new SunShadows(camera, s);
      this.lighting = new CoastLighting(s);
      this.lake = new LakeScenery(road, this.physics, this.contacts, this.lighting);
      this.clock = new DayNightClock(road.route.initialHour);
      this.sky = new CycleSky(this.clock, s, this.shadows, hemisphere, this.lake.waterMaterial);
      s.environment = this.lake.environment;
      s.environmentIntensity = 0.4;
      s.add(this.lake.group, this.contacts.build());
      this.landscape = { planting: this.lake.planting, beachAreas: 0, boardwalks: 1, houses: 1 };
      this.staticBatches = batchStaticMeshes(this.lake.group);
      const waterHook = this.lake.waterMaterial.onBeforeCompile;
      this.shadows.register(s);
      const csmHook = this.lake.waterMaterial.onBeforeCompile;
      this.lake.waterMaterial.onBeforeCompile = (shader, renderer) => {
        csmHook.call(this.lake!.waterMaterial, shader, renderer);
        waterHook.call(this.lake!.waterMaterial, shader, renderer);
      };
      return;
    }
    const surface = CONFIG.surface;
    const s = this.scene,
      rand = seedrandom('sunset-coast-landscape-v1');
    this.lighting = new CoastLighting(s);
    s.background = new T.Color('#d3b5a8');
    s.fog = new T.Fog('#cdb8a8', 220, 1050);
    s.add(new T.HemisphereLight('#fff0ce', '#657e7a', 2.5));
    this.shadows = sharedShadows ?? new SunShadows(camera, s);
    const sky = new T.Mesh(
      new T.SphereGeometry(5000, 24, 16),
      new T.ShaderMaterial({
        side: T.BackSide,
        depthWrite: false,
        vertexShader:
          'varying vec3 v; void main(){v=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader:
          'varying vec3 v; void main(){float h=normalize(v).y; vec3 low=vec3(.94,.70,.51); vec3 high=vec3(.36,.54,.60); gl_FragColor=vec4(mix(low,high,smoothstep(-.05,.85,h)),1.);}',
      }),
    );
    s.add(sky);
    const sunDisk = new T.Mesh(
      new T.SphereGeometry(170, 32, 16),
      new T.ShaderMaterial({
        vertexShader:
          'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: 'void main(){gl_FragColor=vec4(1.,.84,.58,1.);}',
      }),
    );
    sunDisk.position.set(...CONFIG.ocean.sunPosition);
    s.add(sunDisk);
    this.sea = new Ocean(road, camera, (root) => this.shadows.register(root));
    s.environment = this.sea.environment;
    s.environmentIntensity = CONFIG.lighting.environment;
    s.add(this.sea.group);
    s.add(...surfaceMeshes(road));
    s.add(strip(road, -5.05, -4.91, 0.055, '#e6dfc6'), strip(road, 4.91, 5.05, 0.055, '#e6dfc6'));
    const dummy = new T.Object3D();
    const batch = (
      geometry: T.BufferGeometry,
      color: string,
      transforms: { p: T.Vector3; scale?: T.Vector3; rotation?: number }[],
    ) => {
      const mesh = new T.InstancedMesh(geometry, material(color), transforms.length);
      transforms.forEach((t, i) => {
        dummy.position.copy(t.p);
        dummy.rotation.set(0, t.rotation ?? 0, 0);
        dummy.scale.copy(t.scale ?? new T.Vector3(1, 1, 1));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      s.add(mesh);
      return mesh;
    };
    const laneMarkings = batch(
      new T.BoxGeometry(0.13, 0.01, 4),
      '#ead9a5',
      Array.from({ length: Math.floor(road.length / 10) }, (_, i) => {
        const r = road.sample(i * 10);
        return { p: r.point.setY(0.06), rotation: Math.atan2(r.tangent.x, r.tangent.z) };
      }),
    );
    laneMarkings.castShadow = false;
    const rocks = [],
      railPosts = [],
      rails = [],
      lightPosts = [],
      lightHeads = [],
      lightArms = [],
      reflectors = [];
    const planting = coastalPlanting(road),
      counts: Record<string, number> = {};
    for (const plant of planting) {
      counts[plant.kind] = (counts[plant.kind] ?? 0) + 1;
      const collider = plantCollision(plant);
      if (collider) {
        this.physics.addTrunk(plant.position, collider.radius, collider.height);
        this.contacts.add(plant.position, 4.5 * plant.scale, 4.5 * plant.scale);
      }
    }
    s.add(vegetationInstances(planting));
    this.landscape = {
      planting: counts,
      beachAreas: CONFIG.landscape.beachAreas.length,
      boardwalks: CONFIG.landscape.boardwalkBays.length,
      houses: CONFIG.landscape.village.houses,
    };
    for (let i = 0; i < 180; i++) {
      const r = road.sample(rand() * road.length, 31 + rand() * 28);
      if (
        CONFIG.landscape.beachAreas.some(
          (fraction) =>
            Math.min(
              road.ahead(road.length * fraction, r.distance),
              road.ahead(r.distance, road.length * fraction),
            ) < 65,
        )
      )
        continue;
      if (
        CONFIG.landscape.boardwalkBays.some(
          (i) =>
            Math.min(road.ahead(road.bays[i], r.distance), road.ahead(r.distance, road.bays[i])) <
            3.2,
        )
      )
        continue;
      r.point.y = road.groundHeight(r.point);
      const scale = new T.Vector3(1 + rand() * 4, 1 + rand() * 2, 1 + rand() * 3);
      this.contacts.add(r.point, scale.x * 2.3, scale.z * 2.3);
      const rotation = rand() * 6;
      this.physics.addBox(r.point, scale.clone().multiplyScalar(1.35), rotation);
      rocks.push({
        p: r.point,
        scale,
        rotation,
      });
    }
    batch(new T.DodecahedronGeometry(1, 0), '#91968d', rocks);
    for (let d = 0; d < road.length; d += 7) {
      if (road.bays.some((b) => Math.min(road.ahead(b, d), road.ahead(d, b)) < 22)) continue;
      const r = road.sample(d, 7.8),
        rot = Math.atan2(r.tangent.x, r.tangent.z);
      r.point.y = road.groundHeight(r.point);
      this.physics.addBox(
        r.point.clone().add(new T.Vector3(0, 0.6, 0)),
        new T.Vector3(0.18, 1.2, 0.18),
      );
      this.physics.addBox(
        r.point.clone().add(new T.Vector3(0, 1.1, 0)),
        new T.Vector3(0.12, 0.14, 7.3),
        rot,
      );
      railPosts.push({ p: r.point.clone().setY(r.point.y + 0.6) });
      rails.push({ p: r.point.clone().setY(r.point.y + 1.1), rotation: rot });
      if (Math.round(d / 7) % 4 === 0) {
        const p = road.sample(d, 7.68).point;
        p.y = r.point.y + 0.83;
        reflectors.push({ p, rotation: rot });
      }
      this.contacts.add(r.point, 0.8, 0.8, 0, 0.8);
    }
    batch(new T.BoxGeometry(0.18, 1.2, 0.18), '#c0bca5', railPosts);
    batch(new T.BoxGeometry(0.12, 0.14, 7.3), '#d1c5ab', rails);
    batch(new T.BoxGeometry(0.04, 0.2, 0.09), '#e4a078', reflectors);
    for (let d = 20; d < road.length; d += 65) {
      const r = road.sample(d, -7.5);
      r.point.y = road.groundHeight(r.point);
      lightPosts.push({ p: r.point.clone().setY(r.point.y + 3.5) });
      this.contacts.add(r.point, 1.2, 1.2);
      lightHeads.push({
        p: road.sample(d, -5.9).point.setY(r.point.y + 7),
        rotation: Math.atan2(r.tangent.x, r.tangent.z),
      });
      lightArms.push({
        p: road.sample(d, -6.7).point.setY(r.point.y + 6.95),
        rotation: Math.atan2(r.tangent.x, r.tangent.z),
      });
      this.physics.addTrunk(r.point, 0.12, 7);
      this.lighting.addLamp(road.sample(d, -5.9).point.setY(r.point.y + 6.85));
    }
    batch(new T.CylinderGeometry(0.09, 0.15, 7, 6), '#586a60', lightPosts);
    batch(new T.BoxGeometry(1.8, 0.1, 0.1), '#586a60', lightArms);
    const lampHeads = batch(new T.BoxGeometry(0.8, 0.15, 0.4), '#f3dbb0', lightHeads);
    lampHeads.material = new T.MeshStandardMaterial({
      color: '#ffe2a9',
      emissive: '#ffcc7f',
      emissiveIntensity: 2,
    });
    const scenery = new T.Group();
    scenery.name = 'Static coastal scenery';
    const placeProp = (model: T.Group, distance: number, offset: number, rotation = 0) => {
      const frame = road.sample(distance, offset);
      model.position.copy(frame.point).setY(road.groundHeight(frame.point));
      model.rotation.y = Math.atan2(frame.right.x, frame.right.z) + rotation;
      enableObjectShadows(model);
      for (const collider of (model.userData.colliders ?? []) as PropCollider[]) {
        this.physics.addBox(
          collider.position
            .clone()
            .applyAxisAngle(T.Object3D.DEFAULT_UP, model.rotation.y)
            .add(model.position),
          collider.size,
          model.rotation.y,
        );
      }
      scenery.add(model);
      return model;
    };
    for (const d of road.bays) {
      const r = road.sample(d, surface.bay.offset);
      const bench = new T.Group();
      bench.add(
        box(3, 0.15, 0.7, '#9d8163', 0, 0.7),
        box(3, 0.5, 0.12, '#9d8163', 0, 1.1, -0.3),
        box(0.15, 0.7, 0.6, '#6f7865', -1, 0.35),
        box(0.15, 0.7, 0.6, '#6f7865', 1, 0.35),
      );
      bench.position.copy(road.sample(d, 23).point);
      bench.position.y = road.groundHeight(bench.position);
      bench.rotation.y = Math.atan2(r.right.x, r.right.z);
      this.physics.addBox(
        bench.position.clone().add(new T.Vector3(0, 0.65, 0)),
        new T.Vector3(3, 1.35, 0.75),
        bench.rotation.y,
      );
      scenery.add(bench);
      this.contacts.add(bench.position, 4.2, 1.7, bench.rotation.y);
    }
    for (let i = 0; i < road.bays.length; i += 3) {
      placeProp(picnicPergola(), road.bays[i], 24);
      this.contacts.add(road.sample(road.bays[i], 24).point.setY(surface.land), 7, 5);
    }
    for (const fraction of CONFIG.landscape.beachAreas) {
      const distance = road.length * fraction;
      placeProp(lifeguardHut(), distance + 32, 43);
      for (let i = 0; i < 6; i++) {
        const d = distance - 28 + i * 11,
          offset = 37 + (i % 2) * 8;
        placeProp(beachUmbrella(i % 2 ? '#789f96' : '#cb8b70'), d, offset);
        placeProp(beachLounger(), d - 2.3, offset - 0.4);
        placeProp(beachLounger('#b8c4b1'), d + 2.3, offset - 0.4);
        this.contacts.add(road.sample(d, offset).point.setY(surface.sand), 5.8, 5.8);
      }
    }
    // Flush timber strips follow the actual terrain; they do not introduce an elevated driving floor.
    for (const bayIndex of CONFIG.landscape.boardwalkBays) {
      const distance = road.bays[bayIndex],
        frame = road.sample(distance),
        heading = Math.atan2(frame.right.x, frame.right.z);
      for (let offset = 25; offset < 54; offset += 0.5) {
        const p = road.sample(distance, offset).point;
        p.y = road.groundHeight(p) + 0.017;
        const plank = box(2.4, 0.032, 0.44, Math.round(offset * 2) % 3 ? '#b49a74' : '#c2ad87');
        plank.position.copy(p);
        plank.rotation.y = heading;
        scenery.add(plank);
      }
      placeProp(beachWayfinder(), distance + 5, 25, Math.PI);
    }
    for (let i = 0; i < CONFIG.landscape.village.houses; i++) {
      const d =
          road.length * (CONFIG.landscape.village.start + i * CONFIG.landscape.village.spacing),
        r = road.sample(d, -25 - rand() * 14);
      const w = 8 + rand() * 5,
        h = 5 + rand() * 5;
      const house = placeProp(seasideHouse(w, h, i), d, r.offset);
      this.contacts.add(house.position, w + 4, 13, house.rotation.y);
    }
    const tower = lighthouse();
    tower.position.copy(road.sample(road.length * 0.2, 39).point);
    tower.position.y = road.groundHeight(tower.position);
    this.physics.addTrunk(tower.position, 3.45, 20);
    this.contacts.add(tower.position, 10, 10);
    scenery.add(tower);
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2,
        mountain = new T.Mesh(
          new T.IcosahedronGeometry(1, 1),
          material(i % 2 ? '#6d8770' : '#80917b'),
        );
      mountain.scale.set(100 + rand() * 75, 55 + rand() * 65, 90 + rand() * 55);
      mountain.position.set(Math.cos(angle) * 140, -8, Math.sin(angle) * 120);
      mountain.rotation.y = rand() * 6;
      scenery.add(mountain);
    }
    const welcome = sign('慢岸 · 沿海公路', 'TAKE THE LONG WAY HOME');
    const r = road.sample(36, -9);
    welcome.position.copy(r.point);
    welcome.position.y = road.groundHeight(welcome.position);
    welcome.rotation.y = Math.atan2(-r.tangent.x, -r.tangent.z);
    for (const side of [-1, 1]) {
      const position = new T.Vector3(side * 4 * 0.32, 1.5, 0)
        .applyAxisAngle(T.Object3D.DEFAULT_UP, welcome.rotation.y)
        .add(welcome.position);
      this.physics.addBox(position, new T.Vector3(0.15, 3, 0.15), welcome.rotation.y);
    }
    scenery.add(welcome);
    this.contacts.add(welcome.position, 5, 1.5, welcome.rotation.y);
    // Low-poly scenery shares materials; local batches retain useful view/shadow culling.
    const batches = batchStaticMeshes(scenery);
    this.staticBatches = { before: batches.before + road.bays.length, after: batches.after + 1 };
    s.add(scenery);
    s.add(this.contacts.build());
    this.shadows.register(s);
  }
  quality(quality: Quality) {
    this.sky?.quality(quality);
    this.contacts.quality(quality);
    this.sea?.quality(quality);
    this.lighting.quality(quality);
  }
  activate() {
    this.shadows.attach(this.scene);
    if (this.sky) this.sky.update(0);
    else {
      this.shadows.csm.lightDirection
        .set(...CONFIG.shadows.direction)
        .normalize()
        .negate();
      for (const light of this.shadows.csm.lights) {
        light.color.set('#ffe1ad');
        light.intensity = 2.3;
      }
    }
  }
  update(dt: number, state?: VehicleState) {
    this.sky?.update(dt);
    if (this.clock) {
      const night = 1 - daylight(this.clock.hour);
      this.lighting.night = 0.15 + 0.85 * night;
      for (const window of this.lake!.windows) window.emissiveIntensity = 0.08 + night * 1.8;
    }
    this.sea?.update(dt);
    this.lake?.update(dt);
    this.shadows.update();
    if (state) this.lighting.update(state, dt);
  }
  prepareEnvironment(renderer: T.WebGLRenderer) {
    this.sky?.renderEnvironment(renderer);
  }
}
