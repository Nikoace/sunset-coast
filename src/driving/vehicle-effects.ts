import * as T from 'three';
import { CONFIG, type Quality } from '../config';
import { Road, createRoadSample } from '../world/road';
import type { VehicleState } from './driving';

/** One fixed particle buffer for dust, sand and spray; no growing trail geometry. */
export class VehicleEffects {
  readonly particles: T.Points<T.BufferGeometry, T.ShaderMaterial>;
  private readonly count = 256;
  private readonly positions = new Float32Array(this.count * 3);
  private readonly colors = new Float32Array(this.count * 3);
  private readonly alpha = new Float32Array(this.count);
  private readonly sizes = new Float32Array(this.count);
  private readonly life = new Float32Array(this.count);
  private readonly velocities = new Float32Array(this.count * 3);
  private cursor = 0;
  private emission = 0;
  private phase = 0;
  private budget = 1;
  private readonly wheelPoint = new T.Vector3();
  private readonly near = createRoadSample();
  private readonly wheelNear = createRoadSample();
  private readonly surface = { height: 0, offroad: 0, sand: 0, water: 0 };
  private resetWheels = true;
  constructor(
    private road: Road,
    scene: T.Scene,
  ) {
    const geometry = new T.BufferGeometry();
    for (const [name, array, size] of [
      ['position', this.positions, 3],
      ['color', this.colors, 3],
      ['particleAlpha', this.alpha, 1],
      ['particleSize', this.sizes, 1],
    ] as const)
      geometry.setAttribute(name, new T.BufferAttribute(array, size).setUsage(T.DynamicDrawUsage));
    this.particles = new T.Points(
      geometry,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: `attribute vec3 color; attribute float particleAlpha; attribute float particleSize;
        varying vec3 tint; varying float opacity;
        void main(){tint=color; opacity=particleAlpha; vec4 p=modelViewMatrix*vec4(position,1.);
          gl_PointSize=clamp(particleSize*650./max(1.,-p.z),1.,65.);gl_Position=projectionMatrix*p;}`,
        fragmentShader: `varying vec3 tint; varying float opacity;
        void main(){float r=length(gl_PointCoord-.5)*2.;float a=(1.-smoothstep(.1,1.,r))*opacity;
          if(a<.005)discard;gl_FragColor=vec4(tint,a);}`,
      }),
    );
    this.particles.name = 'Tyre dust and spray';
    this.particles.frustumCulled = false;
    scene.add(this.particles);
  }
  quality(quality: Quality) {
    this.budget = quality === 'eco' ? 0.45 : 1;
  }
  clear() {
    this.resetWheels = true;
    this.life.fill(0);
    this.alpha.fill(0);
    this.emission = 0;
    this.particles.geometry.getAttribute('particleAlpha').needsUpdate = true;
  }
  update(car: T.Group, state: VehicleState, dt: number) {
    const body = car.userData.body as T.Group;
    body.rotation.set(
      state.pitch + (state.groundPitch ?? 0),
      0,
      state.roll + (state.groundRoll ?? 0),
    );
    const sin = Math.sin(state.heading),
      cos = Math.cos(state.heading);
    const near = this.road.nearest(state.position, this.near);
    this.phase += (state.speed * dt) / CONFIG.vehicle.wheelRadius;
    for (const mount of car.userData.wheelMounts as T.Group[]) {
      const x = mount.position.x,
        z = mount.position.z;
      this.wheelPoint.set(
        state.position.x + x * cos + z * sin,
        state.position.y,
        state.position.z - x * sin + z * cos,
      );
      const wheelNear = this.wheelNear;
      wheelNear.point.copy(near.point);
      wheelNear.tangent.copy(near.tangent);
      wheelNear.right.copy(near.right);
      wheelNear.distance = near.distance;
      wheelNear.offset =
        near.offset +
        (this.wheelPoint.x - state.position.x) * near.right.x +
        (this.wheelPoint.z - state.position.z) * near.right.z;
      const targetHeight =
        CONFIG.vehicle.wheelRadius +
        this.road.surfaceAt(this.wheelPoint, wheelNear, this.surface).height -
        state.position.y;
      mount.position.y = this.resetWheels
        ? targetHeight
        : T.MathUtils.damp(mount.position.y, targetHeight, 32, dt);
      mount.rotation.y =
        z > 0
          ? (-state.steering * CONFIG.vehicle.steering) / (1 + Math.abs(state.speed) * 0.07)
          : 0;
      mount.rotation.x = state.groundPitch ?? 0;
      mount.rotation.z = state.groundRoll ?? 0;
    }
    this.resetWheels = false;
    for (const wheel of car.userData.wheels as T.Mesh[]) wheel.rotation.x = this.phase;
    for (const hub of car.userData.hubs as T.Mesh[]) hub.rotation.x = this.phase;
    (car.userData.taillamp as T.MeshStandardMaterial).emissiveIntensity = 0.6 + state.braking * 4;
    if (dt <= 0) return;
    const surface = this.road.surfaceAt(state.position, near, this.surface);
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] = Math.max(0, this.life[i] - dt);
      this.alpha[i] = Math.min(0.32, this.life[i] * 0.3);
      const j = i * 3;
      this.positions[j] += this.velocities[j] * dt;
      this.positions[j + 1] += this.velocities[j + 1] * dt;
      this.positions[j + 2] += this.velocities[j + 2] * dt;
      this.velocities[j + 1] -= (surface.water > 0.2 ? 2 : 0.2) * dt;
      this.sizes[i] += dt * 0.25;
    }
    const speed = state.velocity.length();
    this.emission += speed > 1 ? dt * Math.min(65, speed * 3) * surface.offroad * this.budget : 0;
    const tint =
      surface.water > 0.2
        ? [0.67, 0.84, 0.83]
        : surface.sand > 0.3
          ? [0.8, 0.68, 0.46]
          : [0.54, 0.56, 0.38];
    while (this.emission >= 1) {
      this.emission--;
      const i = this.cursor++ % this.count,
        j = i * 3;
      // Deterministic noise keeps particles independent from the encounter RNG.
      const noise = Math.sin(this.cursor * 127.1) * 43758.5453;
      const random = noise - Math.floor(noise),
        side = this.cursor % 2 ? -0.94 : 0.94;
      this.positions[j] = state.position.x + side * cos - 1.3 * sin;
      this.positions[j + 1] = surface.height + 0.12;
      this.positions[j + 2] = state.position.z - side * sin - 1.3 * cos;
      this.velocities[j] = -sin * speed * 0.12 + cos * (random - 0.5);
      this.velocities[j + 1] = 0.4 + random * (surface.water > 0.2 ? 1.8 : 0.6);
      this.velocities[j + 2] = -cos * speed * 0.12 - sin * (random - 0.5);
      this.life[i] = 0.6 + random * 0.8;
      this.alpha[i] = 0.25;
      this.sizes[i] = 0.18 + random * 0.35;
      this.colors.set(tint, j);
    }
    for (const attribute of Object.values(this.particles.geometry.attributes))
      attribute.needsUpdate = true;
  }
}
