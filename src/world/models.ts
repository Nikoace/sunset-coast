import * as T from 'three';
import { CONFIG } from '../config';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
const materials = new Map<string, T.MeshStandardMaterial>();
export function material(color: string, roughness = 0.85) {
  const key = `${color}:${roughness}`;
  if (!materials.has(key))
    materials.set(key, new T.MeshStandardMaterial({ color, roughness, flatShading: true }));
  return materials.get(key)!;
}
export function box(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0) {
  const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), material(color));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
export function carModel(color = '#d7b278') {
  const car = new T.Group();
  const radius = CONFIG.vehicle.wheelRadius,
    axleHeight = 0.43;
  car.add(box(1.85, 0.55, 4.1, color, 0, 0.75, 0));
  car.add(box(1.62, 0.2, 1.9, color, 0, 1.08, -0.25));
  const glass = box(1.6, 0.55, 1.91, '#547278', 0, 1.44, -0.25);
  glass.material = new T.MeshPhysicalMaterial({
    color: '#45656a',
    roughness: 0.17,
    metalness: 0.12,
    clearcoat: 0.45,
  });
  car.add(glass);
  car.add(box(1.64, 0.13, 2.02, color, 0, 1.79, -0.25));
  for (const x of [-0.8, 0.8]) {
    for (const z of [-1.19, 0.69]) car.add(box(0.075, 0.62, 0.08, color, x, 1.45, z));
    car.add(box(0.055, 0.57, 0.07, color, x, 1.45, -0.34));
  }
  for (const z of [-1.22, 0.72])
    for (const y of [1.17, 1.72]) car.add(box(1.63, 0.025, 0.035, '#c8c3ab', 0, y, z));
  car.add(box(0.035, 0.53, 0.025, '#c8c3ab', 0, 1.44, -1.22));
  for (const side of [-1, 1]) {
    car.add(box(0.035, 0.035, 1.75, '#c8c3ab', side * 0.935, 1.01, -0.15));
    car.add(box(0.04, 0.045, 0.23, '#c8c3ab', side * 0.945, 0.95, -0.37));
    car.add(box(0.2, 0.035, 0.045, '#c8c3ab', side * 0.98, 1.26, 0.53));
    car.add(box(0.13, 0.19, 0.24, color, side * 1.12, 1.3, 0.53));
    car.add(box(0.015, 0.14, 0.18, '#547278', side * 1.19, 1.3, 0.53));
  }
  car.add(box(0.85, 0.2, 0.045, '#344948', 0, 0.79, 2.09));
  for (let i = 0; i < 7; i++)
    car.add(box(0.025, 0.16, 0.025, '#c8c3ab', -0.36 + i * 0.12, 0.79, 2.12));
  car.add(
    box(1.68, 0.15, 0.2, '#d7c9b0', 0, 0.55, 2.06),
    box(1.68, 0.15, 0.2, '#d7c9b0', 0, 0.55, -2.06),
  );
  const wheels: T.Mesh[] = [];
  const hubs: T.Mesh[] = [];
  for (const x of [-0.94, 0.94])
    for (const z of [-1.27, 1.3]) {
      const wheel = new T.Mesh(
        new T.CylinderGeometry(radius, radius, 0.24, 24),
        material('#303d3b'),
      );
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, axleHeight, z);
      wheel.castShadow = true;
      wheel.receiveShadow = true;
      car.add(wheel);
      wheels.push(wheel);
      const hub = new T.Mesh(new T.CylinderGeometry(0.18, 0.18, 0.25, 10), material('#baa990'));
      hub.rotation.z = Math.PI / 2;
      hub.position.copy(wheel.position);
      hub.castShadow = true;
      car.add(hub);
      hubs.push(hub);
    }
  const headlamp = new T.MeshStandardMaterial({
    color: '#fff1cd',
    emissive: '#ffe2a1',
    emissiveIntensity: 3,
  });
  const taillamp = new T.MeshStandardMaterial({
    color: '#ac3830',
    emissive: '#ff3822',
    emissiveIntensity: 0.6,
  });
  for (const x of [-0.62, 0.62]) {
    const front = box(0.38, 0.2, 0.06, '#fff0bd', x, 0.85, 2.08);
    const rear = box(0.35, 0.16, 0.06, '#be745a', x, 0.85, -2.08);
    front.material = headlamp;
    rear.material = taillamp;
    car.add(front, rear);
  }
  car.add(box(0.65, 0.16, 0.03, '#e7dfbf', 0, 0.67, -2.17));
  car.add(box(1.32, 0.09, 1.38, '#656e5d', 0, 1.91, -0.22));
  car.add(box(0.68, 0.28, 0.95, '#a77958', 0.3, 2.08, -0.22));
  for (const z of [-0.6, 0.2]) car.add(box(0.7, 0.025, 0.04, '#6a6652', 0.3, 2.23, z));
  const board = new T.Mesh(new T.SphereGeometry(1, 16, 8), material('#b9d2c4', 0.42));
  board.scale.set(0.28, 0.075, 2);
  board.position.set(-0.42, 2.26, -0.15);
  car.add(board);
  car.add(box(0.035, 0.012, 3.3, '#eee2c7', -0.42, 2.335, -0.15));
  for (const z of [-0.65, 0.5]) car.add(box(0.57, 0.025, 0.045, '#6a6652', -0.42, 2.34, z));
  // Put the model origin at tire contact, keeping the authored body/axle proportions.
  for (const part of car.children) part.position.y -= axleHeight - radius;
  const paint = new T.MeshPhysicalMaterial({
    color,
    roughness: 0.34,
    metalness: 0.18,
    clearcoat: 0.55,
    clearcoatRoughness: 0.26,
  });
  const body = new T.Group();
  body.name = 'Suspended body';
  // Rotate around the lower chassis, while the tyres stay on the driving surface.
  body.position.y = 0.65;
  for (const part of [...car.children]) {
    if (wheels.includes(part as T.Mesh) || hubs.includes(part as T.Mesh)) continue;
    if (part instanceof T.Mesh && part.material === material(color)) part.material = paint;
    part.position.y -= body.position.y;
    body.add(part);
  }
  car.add(body);
  // These parts all move together. Keep the finer trim inexpensive in both views.
  const parts = new Map<T.Material, T.Mesh[]>();
  for (const part of body.children)
    if (part instanceof T.Mesh) {
      const mat = part.material as T.Material,
        list = parts.get(mat) ?? [];
      list.push(part);
      parts.set(mat, list);
    }
  for (const [mat, meshes] of parts) {
    if (meshes.length < 2) continue;
    const geometries = meshes.map((mesh) => {
      mesh.updateMatrix();
      return mesh.geometry.clone().applyMatrix4(mesh.matrix);
    });
    const merged = mergeGeometries(geometries, false)!;
    for (const geometry of geometries) geometry.dispose();
    const mesh = new T.Mesh(merged, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    for (const original of meshes) {
      original.removeFromParent();
      original.geometry.dispose();
    }
    body.add(mesh);
  }
  const mounts = wheels.map((wheel, i) => {
    const mount = new T.Group();
    mount.position.copy(wheel.position);
    wheel.position.set(0, 0, 0);
    hubs[i].position.set(0, 0, 0);
    mount.add(wheel, hubs[i]);
    car.add(mount);
    return mount;
  });
  car.userData.wheels = wheels;
  car.userData.wheelMounts = mounts;
  car.userData.body = body;
  car.userData.taillamp = taillamp;
  return car;
}

/** One inexpensive quad preserves tire contact even when dynamic shadows are disabled. */
export function carContactShadow() {
  const mesh = new T.Mesh(
    new T.PlaneGeometry(2.8, 5.4),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader:
        'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 vUv;
      void main(){
        vec2 p=(vUv-.5)*vec2(2.8,5.4);
        float body=exp(-pow(p.x/.9,4.)-pow(p.y/1.65,4.))*.19;
        vec2 tire=(abs(p)-vec2(.94,1.285))/vec2(.2,.38);
        float contact=exp(-dot(tire,tire)*1.8)*.48;
        float alpha=body+contact;
        if(alpha<.002)discard;
        gl_FragColor=vec4(.08,.12,.1,alpha);
      }`,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}
