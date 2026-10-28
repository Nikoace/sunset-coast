import * as T from 'three';
import { eventDefinitions, type Encounter, type EventKind } from './events';
import { Road, createRoadSample } from '../world/road';
import { box, carModel, material } from '../world/models';
import { sign } from '../world/world';
import { GroundContacts, enableObjectShadows } from '../world/shadows';
import { CONFIG } from '../config';
import type { DrivingPhysics } from '../driving/physics';
import type { Body } from 'cannon-es';

function makeBird() {
  const bird = new T.Group();
  const body = new T.Mesh(new T.SphereGeometry(0.3, 6, 4), material('#e6ddc5'));
  body.scale.set(0.65, 0.6, 2);
  bird.add(body);
  for (const side of [-1, 1]) {
    const wing = box(1.5, 0.08, 0.4, '#ede5cd', side * 0.8, 0, 0);
    wing.userData.side = side;
    bird.add(wing);
  }
  return bird;
}
function makeDolphin() {
  const dolphin = new T.Group();
  const body = new T.Mesh(new T.SphereGeometry(1, 10, 6), material('#789895'));
  body.scale.set(0.55, 0.6, 1.8);
  dolphin.add(body);
  const fin = new T.Mesh(new T.ConeGeometry(0.45, 0.9, 3), material('#648a8a'));
  fin.position.y = 0.6;
  dolphin.add(fin);
  dolphin.add(box(1.6, 0.1, 0.45, '#648a8a', 0, -0.1, -1.6));
  return dolphin;
}
function makeBoat() {
  const boat = new T.Group();
  const hull = new T.Mesh(new T.CylinderGeometry(2, 1.2, 1.1, 6), material('#cfaa7f'));
  hull.scale.z = 2.7;
  hull.position.y = 0.15;
  boat.add(hull);
  boat.add(box(0.15, 13, 0.15, '#a58c6d', 0, 6));
  const sailGeo = new T.BufferGeometry();
  sailGeo.setAttribute(
    'position',
    new T.Float32BufferAttribute([0, 12, 0, 0, 1.8, 0, 0, 1.8, 6.5], 3),
  );
  sailGeo.computeVertexNormals();
  boat.add(
    new T.Mesh(
      sailGeo,
      new T.MeshStandardMaterial({ color: '#f0dfb3', side: T.DoubleSide, roughness: 1 }),
    ),
  );
  return boat;
}
function makeCoffee() {
  const group = new T.Group(),
    van = carModel('#b9c7a8');
  van.scale.set(1.4, 1.3, 1.4);
  group.add(van);
  group.add(box(0.1, 0.2, 4, '#685e50', 1.5, 1.4), box(2.2, 0.12, 4.2, '#c69669', 2.1, 2.9));
  const board = sign('海风咖啡', 'SLOW BREW · NO RUSH', 3);
  board.position.set(-3, 0, 0);
  board.rotation.y = Math.PI;
  group.add(board);
  const table = new T.Mesh(new T.CylinderGeometry(0.8, 0.8, 0.12, 12), material('#bda581'));
  table.position.set(4, 1, 1);
  group.add(table);
  group.add(box(0.12, 1, 0.12, '#6c7764', 4, 0.5, 1));
  const cup = new T.Mesh(new T.CylinderGeometry(0.16, 0.12, 0.3, 12), material('#f0dfbf'));
  cup.position.set(4, 1.2, 1);
  group.add(cup);
  for (let i = 0; i < 5; i++) {
    const steam = new T.Mesh(
      new T.SphereGeometry(0.1, 6, 4),
      new T.MeshBasicMaterial({
        color: '#f9ecce',
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      }),
    );
    steam.name = 'steam';
    steam.userData.phase = i;
    group.add(steam);
  }
  return group;
}
export class EventVisuals {
  private pool = new Map<EventKind, T.Group>();
  private current: Encounter | null = null;
  private group?: T.Group;
  private colliders: Body[] = [];
  private readonly projected = new T.Vector3();
  private readonly frame = createRoadSample();
  private readonly rest = { position: new T.Vector3(), target: new T.Vector3() };
  constructor(
    private scene: T.Scene,
    private road: Road,
    private registerShadows: (root: T.Object3D) => void = () => {},
    private physics?: DrivingPhysics,
  ) {}
  prepare() {
    for (const definition of eventDefinitions(this.road)) this.model(definition);
  }
  private model(event: Pick<Encounter, 'kind' | 'interactive'>) {
    if (!this.pool.has(event.kind)) {
      const group = new T.Group();
      if (event.kind === 'fireflies') {
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.BufferAttribute(new Float32Array(64 * 3), 3));
        const points = new T.Points(
          geo,
          new T.PointsMaterial({
            color: '#f0edaa',
            size: 0.22,
            sizeAttenuation: true,
            transparent: true,
            opacity: 0.85,
            depthWrite: false,
          }),
        );
        group.add(points);
      }
      if (event.kind === 'birds')
        for (let i = 0; i < 9; i++) {
          const bird = makeBird();
          bird.userData.index = i;
          group.add(bird);
        }
      if (event.kind === 'dolphins')
        for (let i = 0; i < 3; i++) {
          const dolphin = makeDolphin();
          dolphin.userData.index = i;
          group.add(dolphin);
        }
      if (event.kind === 'sailboat') group.add(makeBoat());
      if (event.kind === 'coffee') {
        const coffee = makeCoffee();
        coffee.position.x = 4;
        group.add(coffee);
      }
      if (event.kind === 'lookout') {
        const board = sign('灯塔观景位', 'LET THE SEA KEEP YOU COMPANY', 3.5);
        board.rotation.y = Math.PI;
        board.position.x = 5;
        group.add(board);
        group.add(box(5, 0.15, 5, '#b9a88a', 4, 0.1, 0));
      }
      enableObjectShadows(group);
      if (event.interactive) {
        const contacts = new GroundContacts();
        contacts.quality('eco');
        if (event.kind === 'coffee') {
          contacts.add(new T.Vector3(4, 0, 0), 4, 7);
          contacts.add(new T.Vector3(8, 0, 1), 2.2, 2.2);
        } else contacts.add(new T.Vector3(5, 0, 0), 4, 1.5);
        group.add(contacts.build());
      }
      this.registerShadows(group);
      group.visible = false;
      this.pool.set(event.kind, group);
      this.scene.add(group);
    }
    return this.pool.get(event.kind)!;
  }
  sync(event: Encounter | null) {
    if (event === this.current) return;
    for (const collider of this.colliders) this.physics?.remove(collider);
    this.colliders = [];
    if (this.group) this.group.visible = false;
    this.current = event;
    this.group = undefined;
    if (!event) return;
    this.group = this.model(event);
    this.group.visible = true;
    this.group.position.copy(event.position);
    if (event.interactive) this.group.position.y = this.road.surfaceAt(event.position).height;
    const sample = this.road.sample(event.anchorDistance);
    this.group.rotation.y = Math.atan2(sample.tangent.x, sample.tangent.z);
    if (this.physics && event.interactive) {
      const heading = this.group.rotation.y;
      const add = (local: T.Vector3, size: T.Vector3) => {
        const position = local
          .applyAxisAngle(T.Object3D.DEFAULT_UP, heading)
          .add(this.group!.position);
        this.colliders.push(this.physics!.addBox(position, size, heading));
      };
      if (event.kind === 'coffee') {
        add(new T.Vector3(4, 1.15, 0), new T.Vector3(2.65, 2.3, 6));
        add(new T.Vector3(8, 0.6, 1), new T.Vector3(1.6, 1.2, 1.6));
        for (const x of [0.04, 1.96]) add(new T.Vector3(x, 1.5, 0), new T.Vector3(0.15, 3, 0.15));
      } else {
        for (const x of [3.88, 6.12]) add(new T.Vector3(x, 1.5, 0), new T.Vector3(0.15, 3, 0.15));
      }
    }
  }
  update(time: number) {
    if (!this.group || !this.current) return;
    const kind = this.current.kind,
      age = this.current.age;
    if (kind === 'fireflies') {
      const points = this.group.children[0] as T.Points<T.BufferGeometry, T.PointsMaterial>;
      const attribute = points.geometry.getAttribute('position');
      for (let i = 0; i < attribute.count; i++)
        attribute.setXYZ(
          i,
          Math.sin(i * 2.39 + time * 0.13) * 15,
          1.2 + (Math.sin(i * 1.17 + time * 0.7) + 1) * 1.8,
          Math.cos(i * 2.76 + time * 0.1) * 12,
        );
      attribute.needsUpdate = true;
      points.material.opacity = 0.6 + Math.sin(time * 0.9) * 0.25;
    }
    if (kind === 'birds')
      this.group.children.forEach((bird, i) => {
        bird.position.set(
          Math.sin(age * 0.13) * 16 + i * 2.8 - 12,
          11 + Math.sin(i) * 2,
          age * 2 - 40 + Math.abs(i - 4) * 2,
        );
        for (let j = 1; j < bird.children.length; j++) {
          const wing = bird.children[j];
          wing.rotation.z = Math.sin(time * 4 + i) * 0.4 * wing.userData.side;
        }
      });
    if (kind === 'dolphins')
      this.group.children.forEach((dolphin, i) => {
        const phase = age * 1.3 + i * 1.8;
        dolphin.position.set(i * 6, Math.sin(phase) * 2 - 0.4, Math.cos(age * 0.2) * 9 + i * 3);
        dolphin.rotation.x = Math.cos(phase) * 0.8;
      });
    if (kind === 'sailboat') {
      this.group.children[0].position.z = age * 0.5;
      this.group.children[0].position.y = CONFIG.surface.sea + Math.sin(time * 0.6) * 0.08;
      this.group.children[0].rotation.z = Math.sin(time * 0.6) * 0.06;
    }
    if (kind === 'coffee')
      this.group.traverse((obj) => {
        if (obj.name === 'steam') {
          const phase = (time * 0.4 + obj.userData.phase * 0.2) % 1;
          obj.position.set(4 + Math.sin(phase * 5) * 0.1, 1.4 + phase * 0.8, 1);
          obj.scale.setScalar(0.6 + phase * 1.2);
          (obj as T.Mesh<T.SphereGeometry, T.MeshBasicMaterial>).material.opacity =
            (1 - phase) * 0.3;
        }
      });
  }
  visible(camera: T.Camera) {
    if (!this.group) return false;
    const point = this.projected.copy(this.group.position);
    point.y += this.current?.kind === 'birds' ? 12 : 2;
    const distance = point.distanceTo(camera.position);
    point.project(camera);
    return (
      distance < 500 &&
      point.z > -1 &&
      point.z < 1 &&
      Math.abs(point.x) < 1.35 &&
      Math.abs(point.y) < 1.35
    );
  }
  restView(time: number) {
    if (!this.current) return null;
    const road = this.road.sample(this.current.anchorDistance, 0, this.frame),
      p = this.current.position,
      base = this.group!.position.y;
    if (this.current.kind === 'coffee') {
      this.rest.target
        .copy(p)
        .addScaledVector(road.right, 8)
        .addScaledVector(road.tangent, 1)
        .setY(base + 1.25);
      this.rest.position
        .copy(this.rest.target)
        .addScaledVector(road.right, -2.2)
        .addScaledVector(road.tangent, 1.1 + Math.sin(time * 0.12) * 0.08)
        .setY(base + 2.05);
      this.rest.target.addScaledVector(road.right, 0.3).setY(base + 1.55);
      return this.rest;
    }
    this.rest.position
      .copy(p)
      .addScaledVector(road.right, 8)
      .addScaledVector(road.tangent, Math.sin(time * 0.08) * 2)
      .setY(base + 2.4);
    this.rest.target
      .copy(p)
      .addScaledVector(road.right, 100)
      .setY(base + 2);
    return this.rest;
  }
}
