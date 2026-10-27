import * as T from 'three';
import { CONFIG } from './config';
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
  car.add(box(1.62, 0.75, 1.9, color, 0, 1.35, -0.25));
  car.add(box(1.48, 0.48, 1.91, '#547278', 0, 1.42, -0.25));
  car.add(box(1.64, 0.13, 2.02, color, 0, 1.79, -0.25));
  car.add(
    box(1.68, 0.15, 0.2, '#d7c9b0', 0, 0.55, 2.06),
    box(1.68, 0.15, 0.2, '#d7c9b0', 0, 0.55, -2.06),
  );
  const wheels: T.Mesh[] = [];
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
    }
  for (const x of [-0.62, 0.62]) {
    car.add(box(0.38, 0.2, 0.06, '#fff0bd', x, 0.85, 2.08));
    car.add(box(0.35, 0.16, 0.06, '#be745a', x, 0.85, -2.08));
  }
  car.add(box(0.65, 0.16, 0.03, '#e7dfbf', 0, 0.67, -2.17));
  car.add(box(1.32, 0.09, 1.38, '#656e5d', 0, 1.91, -0.22));
  car.add(box(0.9, 0.28, 0.95, '#a77958', 0, 2.08, -0.22));
  // Put the model origin at tire contact, keeping the authored body/axle proportions.
  for (const part of car.children) part.position.y -= axleHeight - radius;
  car.userData.wheels = wheels;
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
