import * as T from 'three';
import seedrandom from 'seedrandom';
import { Road } from './road';
import { CONFIG, type Quality } from './config';
import { box, material } from './models';

function strip(road: Road, left: number, right: number, height: number, color: string) {
  const positions: number[] = [],
    indices: number[] = [],
    segments = 900;
  for (let i = 0; i <= segments; i++)
    for (const offset of [left, right]) {
      const p = road.sample((road.length * i) / segments, offset).point;
      positions.push(p.x, height, p.z);
    }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new T.Mesh(geo, material(color));
  mesh.receiveShadow = true;
  return mesh;
}
function island(road: Road, edge: number, y: number, color: string) {
  const positions = [0, y, 0],
    indices: number[] = [];
  for (let i = 0; i <= 300; i++) {
    const p = road.sample((i / 300) * road.length, edge).point;
    positions.push(p.x, y, p.z);
  }
  for (let i = 1; i <= 300; i++) indices.push(0, i + 1, i);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  const m = new T.Mesh(g, material(color));
  m.receiveShadow = true;
  return m;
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
  return group;
}
export class World {
  readonly scene = new T.Scene();
  readonly sun: T.DirectionalLight;
  private sea: T.ShaderMaterial;
  private clock = 0;
  constructor(readonly road: Road) {
    const surface = CONFIG.surface;
    const s = this.scene,
      rand = seedrandom('sunset-coast-landscape-v1');
    s.background = new T.Color('#d3b5a8');
    s.fog = new T.Fog('#cdb8a8', 220, 1050);
    s.add(new T.HemisphereLight('#fff0ce', '#657e7a', 2.5));
    this.sun = new T.DirectionalLight('#ffe1ad', 2.3);
    this.sun.position.set(450, 600, 650);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.left = -40;
    this.sun.shadow.camera.right = 40;
    this.sun.shadow.camera.top = 40;
    this.sun.shadow.camera.bottom = -40;
    // The following light is ~343 m from the car; avoid meter-scale depth bias.
    this.sun.shadow.camera.near = 200;
    this.sun.shadow.camera.far = 500;
    this.sun.shadow.bias = -0.00005;
    this.sun.shadow.normalBias = 0.01;
    s.add(this.sun, this.sun.target);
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
    sunDisk.position.set(2200, 520, 3000);
    s.add(sunDisk);
    this.sea = new T.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      vertexShader:
        'varying vec3 v; uniform float time; void main(){vec3 p=position; p.z+=sin(p.x*.025+time*.3)*.12; vec4 world=modelMatrix*vec4(p,1.);v=world.xyz;gl_Position=projectionMatrix*viewMatrix*world;}',
      fragmentShader:
        'varying vec3 v;uniform float time;void main(){float wave=sin(v.x*.15+v.z*.24+time*.5)*sin(v.z*.07-time*.3);float stripe=smoothstep(.90,1.,wave);float reflection=pow(max(0.,1.-abs(v.x-900.)/950.),5.)*.2;vec3 c=mix(vec3(.34,.54,.56),vec3(.62,.72,.68),stripe*.35);c+=vec3(.25,.12,.01)*reflection;float haze=smoothstep(700.,3500.,length(v.xz));gl_FragColor=vec4(mix(c,vec3(.81,.70,.61),haze),1.);}',
    });
    const ocean = new T.Mesh(new T.PlaneGeometry(14000, 14000, 8, 8), this.sea);
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.y = surface.sea;
    s.add(ocean);
    s.add(
      island(road, surface.shallowsEdge, surface.shallows, '#9bbab1'),
      island(road, surface.sandEdge, surface.sand, CONFIG.palette.sand),
      island(road, surface.landEdge, surface.land, CONFIG.palette.land),
    );
    s.add(
      strip(
        road,
        -surface.shoulderHalfWidth,
        surface.shoulderHalfWidth,
        surface.shoulder,
        '#c3bba2',
      ),
      strip(road, -CONFIG.road.width / 2, CONFIG.road.width / 2, surface.road, CONFIG.palette.road),
      strip(road, -5.05, -4.91, 0.055, '#e6dfc6'),
      strip(road, 4.91, 5.05, 0.055, '#e6dfc6'),
    );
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
    batch(
      new T.BoxGeometry(0.13, 0.01, 4),
      '#ead9a5',
      Array.from({ length: Math.floor(road.length / 10) }, (_, i) => {
        const r = road.sample(i * 10);
        return { p: r.point.setY(0.06), rotation: Math.atan2(r.tangent.x, r.tangent.z) };
      }),
    );
    const trunks = [],
      crowns = [],
      rocks = [],
      railPosts = [],
      rails = [],
      lightPosts = [],
      lightHeads = [];
    for (let i = 0; i < 570; i++) {
      const distance = rand() * road.length,
        region = road.region(distance),
        r = road.sample(distance, -(11 + rand() * (region === 'forest' ? 100 : 55))),
        height = 6 + rand() * 10;
      trunks.push({
        p: r.point.clone().setY(height * 0.3),
        scale: new T.Vector3(0.6, height * 0.6, 0.6),
      });
      crowns.push({
        p: r.point.clone().setY(height * 0.72),
        scale: new T.Vector3(height * 0.31, height, height * 0.31),
        rotation: rand() * 6,
      });
    }
    batch(new T.CylinderGeometry(0.5, 0.7, 1, 5), CONFIG.palette.trunk, trunks);
    batch(new T.ConeGeometry(1, 1, 6), CONFIG.palette.pine, crowns);
    for (let i = 0; i < 180; i++) {
      const r = road.sample(rand() * road.length, 31 + rand() * 28);
      rocks.push({
        p: r.point,
        scale: new T.Vector3(1 + rand() * 4, 1 + rand() * 2, 1 + rand() * 3),
        rotation: rand() * 6,
      });
    }
    batch(new T.DodecahedronGeometry(1, 0), '#91968d', rocks);
    for (let d = 0; d < road.length; d += 7) {
      if (road.bays.some((b) => Math.min(road.ahead(b, d), road.ahead(d, b)) < 22)) continue;
      const r = road.sample(d, 7.8),
        rot = Math.atan2(r.tangent.x, r.tangent.z);
      railPosts.push({ p: r.point.clone().setY(0.62) });
      rails.push({ p: r.point.clone().setY(1.1), rotation: rot });
    }
    batch(new T.BoxGeometry(0.18, 1.2, 0.18), '#c0bca5', railPosts);
    batch(new T.BoxGeometry(0.12, 0.14, 7.3), '#d1c5ab', rails);
    for (let d = 20; d < road.length; d += 65) {
      const r = road.sample(d, -7.5);
      lightPosts.push({ p: r.point.clone().setY(3.5) });
      lightHeads.push({
        p: r.point.clone().setY(7),
        rotation: Math.atan2(r.tangent.x, r.tangent.z),
      });
    }
    batch(new T.CylinderGeometry(0.09, 0.15, 7, 6), '#586a60', lightPosts);
    batch(new T.BoxGeometry(0.8, 0.15, 0.4), '#f3dbb0', lightHeads);
    for (const d of road.bays) {
      const r = road.sample(d, surface.bay.offset),
        bay = box(surface.bay.width, 0.08, surface.bay.length, '#c4baa0');
      bay.position.copy(r.point);
      bay.position.y = surface.bay.height - 0.04;
      bay.rotation.y = Math.atan2(r.tangent.x, r.tangent.z);
      s.add(bay);
      const bench = new T.Group();
      bench.add(
        box(3, 0.15, 0.7, '#9d8163', 0, 0.7),
        box(3, 0.5, 0.12, '#9d8163', 0, 1.1, -0.3),
        box(0.15, 0.7, 0.6, '#6f7865', -1, 0.35),
        box(0.15, 0.7, 0.6, '#6f7865', 1, 0.35),
      );
      bench.position.copy(road.sample(d, 23).point);
      bench.rotation.y = Math.atan2(r.right.x, r.right.z);
      s.add(bench);
    }
    for (let i = 0; i < 15; i++) {
      const d = road.length * (0.385 + i * 0.011),
        r = road.sample(d, -25 - rand() * 14),
        house = new T.Group();
      const w = 8 + rand() * 5,
        h = 5 + rand() * 5;
      house.add(box(w, h, 9, ['#d6bda0', '#b6bd9d', '#b3a89c'][i % 3], 0, h / 2));
      const roof = new T.Mesh(new T.ConeGeometry(w * 0.78, 4, 4), material('#8c796a'));
      roof.position.y = h + 1.5;
      roof.rotation.y = Math.PI / 4;
      house.add(roof);
      for (const x of [-w * 0.28, w * 0.28])
        house.add(box(1.5, 1.8, 0.05, '#eedbb0', x, h * 0.6, 4.53));
      house.position.copy(r.point);
      house.rotation.y = Math.atan2(r.right.x, r.right.z);
      s.add(house);
    }
    const tower = lighthouse();
    tower.position.copy(road.sample(road.length * 0.2, 39).point);
    s.add(tower);
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2,
        mountain = new T.Mesh(
          new T.ConeGeometry(90 + rand() * 80, 100 + rand() * 150, 5),
          material(i % 2 ? '#8d9991' : '#82948b'),
        );
      mountain.position.set(Math.cos(angle) * 170, 25, Math.sin(angle) * 140);
      mountain.rotation.y = rand() * 6;
      s.add(mountain);
    }
    const welcome = sign('慢岸 · 沿海公路', 'TAKE THE LONG WAY HOME');
    const r = road.sample(36, -9);
    welcome.position.copy(r.point);
    welcome.rotation.y = Math.atan2(-r.tangent.x, -r.tangent.z);
    s.add(welcome);
  }
  quality(quality: Quality) {
    this.sun.castShadow = quality === 'standard';
  }
  update(dt: number, player: T.Vector3) {
    this.clock += dt;
    this.sea.uniforms.time.value = this.clock;
    this.sun.position.copy(player).add(new T.Vector3(150, 250, 180));
    this.sun.target.position.copy(player);
  }
}
