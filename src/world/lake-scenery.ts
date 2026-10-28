import * as T from 'three';
import seedrandom from 'seedrandom';
import { Road } from './road';
import { box, material } from './models';
import { vegetationInstances, type Planting } from './coastal-vegetation';
import { rippleNormals } from './ocean';
import { DrivingPhysics } from '../driving/physics';
import { GroundContacts, enableObjectShadows } from './shadows';
import { CoastLighting } from './lighting';
import { detailNormal } from './surface-textures';
import { CONFIG } from '../config';

function ribbon(road: Road, left: number, right: number, lift: number, color: string) {
  const vertices: number[] = [],
    indices: number[] = [];
  for (let i = 0; i <= 900; i++)
    for (const offset of [left, right]) {
      const p = road.sample((i * road.length) / 900, offset).point;
      vertices.push(p.x, p.y + lift, p.z);
    }
  for (let i = 0; i < 900; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  const mesh = new T.Mesh(g, material(color));
  mesh.receiveShadow = true;
  return mesh;
}
export function lakePaving(road: Road) {
  // sample() includes the road lift. Account for the lower shoulder explicitly,
  // avoiding nearest-point rounding at the exact edge between the two bands.
  return [
    ribbon(road, -6.3, 6.3, CONFIG.surface.shoulder - CONFIG.surface.road + 0.002, '#a8a68b'),
    ribbon(road, -5.5, 5.5, 0.002, '#697775'),
  ];
}
export class LakeScenery {
  readonly group = new T.Group();
  readonly waterMaterial = new T.MeshPhysicalMaterial({
    color: '#427e79',
    roughness: 0.32,
    ior: 1.333,
    envMapIntensity: 0.72,
    normalMap: rippleNormals(),
    normalScale: new T.Vector2(0.22, 0.22),
  });
  readonly windows: T.MeshStandardMaterial[] = [];
  readonly planting: Record<string, number> = {};
  readonly waveTime = { value: 0 };
  private water: T.Mesh;
  constructor(
    readonly road: Road,
    physics: DrivingPhysics,
    contacts: GroundContacts,
    lighting: CoastLighting,
  ) {
    this.group.name = 'Lakeside landscape';
    const ground = new T.Mesh(
      road.lakeTerrain!.geometry(),
      new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: 1,
        normalMap: detailNormal('grass'),
        normalScale: new T.Vector2(0.3, 0.3),
      }),
    );
    ground.name = 'Lake shared height field';
    ground.receiveShadow = true;
    this.group.add(ground);
    const beyond = new T.Shape();
    beyond.moveTo(-10000, -10000);
    beyond.lineTo(10000, -10000);
    beyond.lineTo(10000, 10000);
    beyond.lineTo(-10000, 10000);
    beyond.closePath();
    const hole = new T.Path();
    hole.moveTo(-1400, -1104);
    hole.lineTo(-1400, 1104);
    hole.lineTo(1400, 1104);
    hole.lineTo(1400, -1104);
    hole.closePath();
    beyond.holes.push(hole);
    const outside = new T.Mesh(new T.ShapeGeometry(beyond), material('#829774'));
    outside.rotation.x = -Math.PI / 2;
    outside.position.y = 1.5;
    outside.receiveShadow = true;
    this.group.add(outside);
    this.group.add(...lakePaving(road));
    for (const side of [-1, 1])
      this.group.add(ribbon(road, side * 5.02 - 0.06, side * 5.02 + 0.06, 0.008, '#e1dbbc'));
    const markingGeo = new T.BoxGeometry(0.12, 0.008, 4),
      markingMat = material('#eee0a9'),
      mark = new T.InstancedMesh(markingGeo, markingMat, Math.floor(road.length / 12));
    const dummy = new T.Object3D();
    for (let i = 0; i < mark.count; i++) {
      const p = road.sample(i * 12);
      dummy.position.copy(p.point);
      dummy.position.y += 0.017;
      dummy.rotation.set(0, Math.atan2(p.tangent.x, p.tangent.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mark.setMatrixAt(i, dummy.matrix);
    }
    mark.receiveShadow = true;
    this.group.add(mark);
    this.water = new T.Mesh(road.lakeTerrain!.waterGeometry(), this.waterMaterial);
    this.water.name = 'Inland lake';
    this.group.add(this.water);
    this.waterMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.lakeTime = this.waveTime;
      shader.vertexShader =
        'uniform float lakeTime; attribute float waterDepth; varying float vWaterDepth;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvWaterDepth=waterDepth; transformed.y += sin(position.x*.19+lakeTime*.6)*sin(position.z*.21-lakeTime*.4)*.025*smoothstep(0.,.12,waterDepth);',
        );
      shader.fragmentShader =
        'varying float vWaterDepth;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(1.3,1.25,1.08),vec3(.65,.85,.9),smoothstep(0.,.15,vWaterDepth));',
        );
    };
    this.waterMaterial.customProgramCacheKey = () => 'inland-lake-v2';
    const random = seedrandom('lake-landscape-v1'),
      plants: Planting[] = [];
    for (let i = 0; i < 1700; i++) {
      const d = random() * road.length,
        offset = (random() < 0.73 ? 1 : -1) * (13 + random() * 170);
      if (
        offset < 0 &&
        offset > -42 &&
        road.bays.some((b) => Math.min(road.ahead(b, d), road.ahead(d, b)) < 48)
      )
        continue;
      const p = road.sample(d, offset).point;
      if (offset < 0 && road.region(d) !== 'forest') continue;
      const h = road.groundHeight(p);
      if (h < 0.3) continue;
      p.y = h;
      const kind = random() < 0.7 ? 'fir' : 'almond',
        scale = 0.9 + random() * 1.3;
      plants.push({ kind, position: p, scale, rotation: random() * 6.28, distance: d, offset });
      physics.addTrunk(p, 0.4 * scale, 7 * scale);
      contacts.add(p, 5 * scale, 5 * scale);
      this.planting[kind] = (this.planting[kind] ?? 0) + 1;
    }
    this.group.add(vegetationInstances(plants));
    // Reeds are one inexpensive opaque instance batch, without rigid bodies.
    const reeds = new T.InstancedMesh(
      new T.CylinderGeometry(0.045, 0.065, 1.8, 4),
      material('#9eab75'),
      700,
    );
    for (let i = 0; i < reeds.count; i++) {
      const d = random() * road.length;
      let low = -160,
        high = -32;
      for (let j = 0; j < 9; j++) {
        const mid = (low + high) / 2,
          p = road.sample(d, mid).point;
        if (road.lakeTerrain!.sample(p.x, p.z).height > 0) high = mid;
        else low = mid;
      }
      const p = road.sample(d, (low + high) / 2 + random() * 2).point;
      p.y = road.lakeTerrain!.sample(p.x, p.z).height + 0.8;
      dummy.position.copy(p);
      dummy.rotation.set(0, random() * 6.28, (random() - 0.5) * 0.12);
      dummy.scale.setScalar(0.7 + random() * 0.5);
      dummy.updateMatrix();
      reeds.setMatrixAt(i, dummy.matrix);
    }
    this.group.add(reeds);
    for (const stop of road.route.stops) {
      const d = stop.fraction * road.length,
        frame = road.sample(d, stop.offset),
        bay = box(18, 0.06, 32, '#bcb79b');
      bay.position.copy(frame.point);
      bay.position.y = road.groundHeight(frame.point) - 0.03;
      bay.rotation.y = Math.atan2(frame.tangent.x, frame.tangent.z);
      bay.castShadow = false;
      const bayMat = bay.material.clone();
      bayMat.polygonOffset = true;
      bayMat.polygonOffsetFactor = bayMat.polygonOffsetUnits = 1;
      bay.material = bayMat;
      this.group.add(bay);
      const props = new T.Group();
      props.position.copy(road.sample(d, -29).point);
      props.position.y = road.groundHeight(props.position);
      props.rotation.y = bay.rotation.y;
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 128;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#52685b';
      context.fillRect(0, 0, 512, 128);
      context.fillStyle = '#eee3c6';
      context.font = '32px sans-serif';
      context.textAlign = 'center';
      context.fillText(stop.title, 256, 54);
      context.font = '16px sans-serif';
      context.fillText('停一会儿 · TAKE YOUR TIME', 256, 94);
      const label = new T.CanvasTexture(canvas);
      label.colorSpace = T.SRGBColorSpace;
      const signMaterial = new T.MeshStandardMaterial({ map: label, roughness: 1 });
      const sign = new T.Mesh(new T.BoxGeometry(4.8, 1.2, 0.12), [
        material('#52685b'),
        material('#52685b'),
        material('#52685b'),
        material('#52685b'),
        signMaterial,
        material('#52685b'),
      ]);
      sign.position.copy(road.sample(d + 10, -21).point);
      sign.position.y = road.groundHeight(sign.position) + 2.4;
      sign.rotation.y = bay.rotation.y + Math.PI / 2;
      const post = box(0.14, 2.4, 0.14, '#796d56');
      post.position.copy(sign.position);
      post.position.y -= 1.2;
      this.group.add(sign, post);
      physics.addTrunk(post.position.clone().add(new T.Vector3(0, -1.2, 0)), 0.1, 2.4);
      if (stop.kind === 'coffee') {
        props.add(box(9, 5, 9, '#9b8060', 0, 2.5), box(9.6, 0.3, 9.6, '#5d7169', 0, 5.2));
        const roof = new T.Mesh(new T.ConeGeometry(7, 3, 4), material('#526b62'));
        roof.rotation.y = Math.PI / 4;
        roof.position.y = 6.6;
        props.add(roof);
        const window = new T.MeshStandardMaterial({
          color: '#edd2a0',
          emissive: '#ffcb7b',
          emissiveIntensity: 0.3,
        });
        this.windows.push(window);
        for (const z of [-2.7, 2.7]) {
          const glass = box(0.05, 1.6, 1.9, '#edd2a0', 4.52, 3, z);
          glass.material = window;
          props.add(glass);
        }
        props.add(box(0.08, 3, 1.5, '#62746a', 4.56, 1.5));
        props.add(
          box(2, 0.12, 2, '#b69a72', 7, 0.9, 0),
          box(0.18, 0.9, 0.18, '#6f7761', 7, 0.45, 0),
        );
        const cup = new T.Mesh(new T.CylinderGeometry(0.16, 0.12, 0.28, 10), material('#e9dcc0'));
        cup.position.set(7, 1.1, 0);
        props.add(cup);
        const tablePosition = new T.Vector3(7, 0.5, 0)
          .applyAxisAngle(T.Object3D.DEFAULT_UP, props.rotation.y)
          .add(props.position);
        physics.addBox(tablePosition, new T.Vector3(2, 1, 2), props.rotation.y);
        physics.addBox(
          props.position.clone().add(new T.Vector3(0, 2.5, 0)),
          new T.Vector3(9, 5, 9),
          props.rotation.y,
        );
      } else {
        for (const x of [-2, 2]) props.add(box(0.18, 1.1, 2.4, '#667266', x, 0.55));
        props.add(box(5, 0.2, 2.2, '#a58d68', 0, 1.05), box(5, 1, 0.18, '#a58d68', 0, 1.65, -0.9));
        physics.addBox(
          props.position.clone().add(new T.Vector3(0, 0.9, 0)),
          new T.Vector3(5, 1.8, 2.2),
          props.rotation.y,
        );
        if (stop.kind === 'dock') {
          for (let j = 0; j < 32; j++) {
            const p = road.sample(d, -34 - j * 3).point;
            const plank = box(4, 0.13, 2.8, '#a58e6b');
            plank.position.copy(p);
            plank.position.y = Math.max(0.2, road.groundHeight(p) + 0.08);
            plank.rotation.y = props.rotation.y;
            this.group.add(plank);
          }
        }
      }
      enableObjectShadows(props);
      this.group.add(props);
      contacts.add(props.position, 12, 12, props.rotation.y);
    }
    const lampMaterial = new T.MeshStandardMaterial({
      color: '#e8d2a1',
      emissive: '#ffca7b',
      emissiveIntensity: 0.1,
    });
    this.windows.push(lampMaterial);
    for (let d = 25; d < road.length; d += 90) {
      const p = road.sample(d, 8).point;
      p.y = road.groundHeight(p);
      const pole = box(0.15, 6, 0.15, '#596d65');
      pole.position.copy(p);
      pole.position.y += 3;
      const top = box(0.9, 0.2, 0.6, '#e8d2a1');
      top.material = lampMaterial;
      top.position.copy(p);
      top.position.y += 6;
      this.group.add(pole, top);
      physics.addTrunk(p, 0.15, 6);
      lighting.addLamp(p.clone().add(new T.Vector3(0, 5.8, 0)));
    }
    for (let i = 0; i < 22; i++) {
      const angle = (i / 22) * Math.PI * 2,
        mountain = new T.Mesh(
          new T.IcosahedronGeometry(1, 1),
          material(i % 2 ? '#7c9281' : '#698577'),
        );
      mountain.position.set(Math.cos(angle) * 1180, 5, Math.sin(angle) * 940);
      mountain.scale.set(150 + random() * 90, 100 + random() * 120, 140 + random() * 100);
      this.group.add(mountain);
    }
  }
  update(dt: number) {
    this.waveTime.value += dt;
    this.waterMaterial.normalMap!.offset.set(
      this.waveTime.value * 0.002,
      this.waveTime.value * 0.001,
    );
  }
}
