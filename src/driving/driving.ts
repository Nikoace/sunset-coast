import { MathUtils, Vector3 } from 'three';
import { CONFIG, type TerrainProfile } from '../config';
import { Road, createRoadSample, type RoadSurface } from '../world/road';
import { DrivingPhysics, SuspensionSpring } from './physics';
import type { Body, ContactEquation } from 'cannon-es';
import { Vec3 } from 'cannon-es';

export interface DriveInput {
  throttle: number;
  brake: number;
  steer: number;
}
export interface VehicleState {
  position: Vector3;
  heading: number;
  speed: number;
  steering: number;
  roadDistance: number;
  distance: number;
  velocity: Vector3;
  slip: number;
  pitch: number;
  roll: number;
  impact: number;
  braking: number;
  /** Cosmetic body displacement; tyre contact and collision bodies stay on analytical ground. */
  verticalOffset?: number;
  groundPitch?: number;
  groundRoll?: number;
}
export const neutralInput = (): DriveInput => ({ throttle: 0, brake: 0, steer: 0 });
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const stateNumbers = [
  'heading',
  'speed',
  'steering',
  'roadDistance',
  'distance',
  'slip',
  'pitch',
  'roll',
  'impact',
  'braking',
] as const;
function blendTerrain(key: keyof TerrainProfile, surface: RoadSurface) {
  const terrain = CONFIG.vehicle.terrain;
  return MathUtils.lerp(
    MathUtils.lerp(terrain.grass[key], terrain.sand[key], surface.sand),
    terrain.water[key],
    surface.water,
  );
}
export function chooseInput(manual: DriveInput, cruise: boolean, automatic: DriveInput) {
  const active = manual.throttle > 0 || manual.brake > 0 || Math.abs(manual.steer) > 0.01;
  return { cruise: cruise && !active, input: cruise && !active ? automatic : manual };
}
export class FixedStepper {
  private accumulator = 0;
  advance(elapsed: number, update: (dt: number) => void) {
    this.accumulator += Math.min(Math.max(0, elapsed), 0.1);
    while (this.accumulator + 1e-9 >= CONFIG.step) {
      update(CONFIG.step);
      this.accumulator -= CONFIG.step;
    }
    this.accumulator = Math.max(0, this.accumulator);
    return this.accumulator / CONFIG.step;
  }
  clear() {
    this.accumulator = 0;
  }
}
export class Vehicle {
  readonly state: VehicleState;
  private readonly body: Body;
  private readonly pitch = new SuspensionSpring();
  private readonly roll = new SuspensionSpring();
  private readonly height = new SuspensionSpring();
  private readonly near = createRoadSample();
  private readonly surface: RoadSurface = { height: 0, offroad: 0, sand: 0, water: 0 };
  private readonly lastPosition = new Vector3();
  private readonly forward = new Vec3();
  private lastSpeed = 0;
  private lastHeading = 0;
  private pendingImpact = 0;
  private readonly previous: VehicleState;
  private readonly rendered: VehicleState;
  constructor(
    readonly road: Road,
    readonly physics = new DrivingPhysics(),
  ) {
    const initial = road.sample(0, CONFIG.road.lane);
    initial.point.y = road.groundHeight(initial.point);
    this.state = {
      position: initial.point,
      heading: Math.atan2(initial.tangent.x, initial.tangent.z),
      speed: 0,
      steering: 0,
      roadDistance: 0,
      distance: 0,
      velocity: new Vector3(),
      slip: 0,
      pitch: 0,
      roll: 0,
      impact: 0,
      braking: 0,
      verticalOffset: 0,
    };
    this.previous = { ...this.state, position: new Vector3(), velocity: new Vector3() };
    this.rendered = { ...this.state, position: new Vector3(), velocity: new Vector3() };
    this.body = physics.chassis();
    this.body.addEventListener('collide', (event: { contact: ContactEquation }) => {
      const impact = Math.min(1, Math.abs(event.contact.getImpactVelocityAlongNormal()) / 12);
      this.state.impact = Math.max(this.state.impact, impact);
      this.pendingImpact = Math.max(this.pendingImpact, impact);
    });
    this.synchronize();
  }
  private remember() {
    this.lastPosition.copy(this.state.position);
    this.lastSpeed = this.state.speed;
    this.lastHeading = this.state.heading;
  }
  private copyPrevious() {
    for (const key of stateNumbers) this.previous[key] = this.state[key];
    this.previous.verticalOffset = this.state.verticalOffset;
    this.previous.groundPitch = this.state.groundPitch;
    this.previous.groundRoll = this.state.groundRoll;
    this.previous.position.copy(this.state.position);
    this.previous.velocity.copy(this.state.velocity);
  }
  /** Explicit state edits also clear rigid-body momentum and interpolation history. */
  setState(change: Partial<Pick<VehicleState, 'position' | 'heading' | 'speed'>>) {
    if (change.position) this.state.position.copy(change.position);
    if (change.heading !== undefined) this.state.heading = change.heading;
    if (change.speed !== undefined) this.state.speed = change.speed;
    this.synchronize();
  }
  consumeImpact() {
    const impact = this.pendingImpact;
    this.pendingImpact = 0;
    return impact;
  }
  /** Reused output, valid until the next renderState call; simulation remains untouched. */
  renderState(alpha: number): VehicleState {
    const t = MathUtils.clamp(alpha, 0, 1),
      a = this.previous,
      b = this.state,
      out = this.rendered;
    out.position.lerpVectors(a.position, b.position, t);
    out.velocity.lerpVectors(a.velocity, b.velocity, t);
    out.heading = wrapAngle(a.heading + wrapAngle(b.heading - a.heading) * t);
    out.speed = MathUtils.lerp(a.speed, b.speed, t);
    out.steering = MathUtils.lerp(a.steering, b.steering, t);
    out.pitch = MathUtils.lerp(a.pitch, b.pitch, t);
    out.roll = MathUtils.lerp(a.roll, b.roll, t);
    out.groundPitch = MathUtils.lerp(a.groundPitch ?? 0, b.groundPitch ?? 0, t);
    out.groundRoll = MathUtils.lerp(a.groundRoll ?? 0, b.groundRoll ?? 0, t);
    out.distance = MathUtils.lerp(a.distance, b.distance, t);
    const roadDelta =
      ((b.roadDistance - a.roadDistance + this.road.length * 1.5) % this.road.length) -
      this.road.length / 2;
    out.roadDistance = this.road.wrap(a.roadDistance + roadDelta * t);
    out.verticalOffset = MathUtils.lerp(a.verticalOffset ?? 0, b.verticalOffset ?? 0, t);
    out.position.y += out.verticalOffset;
    out.slip = b.slip;
    out.impact = b.impact;
    out.braking = b.braking;
    return out;
  }
  private synchronize(clearImpact = true) {
    const s = this.state;
    s.position.y = this.road.groundHeight(s.position);
    this.groundPose();
    this.body.position.set(s.position.x, s.position.y + 0.85, s.position.z);
    this.body.quaternion.setFromEuler(0, s.heading, 0);
    this.body.velocity.set(Math.sin(s.heading) * s.speed, 0, Math.cos(s.heading) * s.speed);
    this.body.angularVelocity.setZero();
    this.body.force.setZero();
    this.body.torque.setZero();
    this.body.aabbNeedsUpdate = true;
    s.velocity.set(this.body.velocity.x, 0, this.body.velocity.z);
    s.pitch = s.roll = s.slip = s.braking = 0;
    if (clearImpact) s.impact = this.pendingImpact = 0;
    s.verticalOffset = 0;
    this.pitch.reset();
    this.roll.reset();
    this.height.reset();
    this.height.value = s.position.y;
    this.physics.refresh(this.body.position);
    this.copyPrevious();
    this.remember();
  }
  update(input: DriveInput, dt: number) {
    if (dt <= 0) return;
    const s = this.state,
      c = CONFIG.vehicle;
    // Legacy direct edits remain supported; new callers should use setState().
    if (
      !s.position.equals(this.lastPosition) ||
      s.speed !== this.lastSpeed ||
      s.heading !== this.lastHeading
    )
      this.synchronize(false);
    this.copyPrevious();
    s.impact *= Math.exp(-dt * 5);
    const previousSpeed = s.speed;
    const near = this.road.nearest(s.position, this.near);
    const surface = this.road.surfaceAt(s.position, near, this.surface);
    const terrain = c.terrain;
    const power = MathUtils.lerp(1, blendTerrain('accelerationFactor', surface), surface.offroad);
    const acceleration =
      input.throttle * c.acceleration * power -
      input.brake * (s.speed > 0.15 ? c.brake : c.acceleration * 0.55 * power);
    const normal = surface.normal!;
    const grade = -(normal.x * Math.sin(s.heading) + normal.z * Math.cos(s.heading)) / normal.y;
    s.speed += (acceleration - 9.81 * grade) * dt;
    const resistance =
      Math.min(
        c.drag +
          surface.offroad *
            (blendTerrain('rollingDrag', surface) +
              blendTerrain('speedDrag', surface) * Math.abs(s.speed)),
        terrain.maxResistance,
      ) * dt;
    s.speed = Math.sign(s.speed) * Math.max(0, Math.abs(s.speed) - resistance);
    s.speed = MathUtils.clamp(s.speed, -c.reverseSpeed, c.maxSpeed);
    s.steering = MathUtils.damp(s.steering, input.steer, 7, dt);
    const maxSteer = c.steering / (1 + Math.abs(s.speed) * 0.07);
    const yaw = -(s.speed / c.wheelbase) * Math.tan(s.steering * maxSteer);
    this.body.angularVelocity.y = MathUtils.damp(
      this.body.angularVelocity.y,
      yaw,
      CONFIG.physics.yawResponse,
      dt,
    );
    const sin = Math.sin(s.heading),
      cos = Math.cos(s.heading);
    const grip = CONFIG.physics.mu;
    const terrainGrip = MathUtils.lerp(
      MathUtils.lerp(grip.grass, grip.sand, surface.sand),
      grip.water,
      surface.water,
    );
    const lateralSpeed = this.body.velocity.x * cos - this.body.velocity.z * sin;
    // Friction supplies at most mu * g of lateral acceleration, so hard turns retain slip.
    const lateral =
      Math.sign(lateralSpeed) *
      Math.max(
        0,
        Math.abs(lateralSpeed) -
          MathUtils.lerp(grip.asphalt, terrainGrip, surface.offroad) * 9.81 * dt,
      );
    this.body.velocity.set(sin * s.speed + cos * lateral, 0, cos * s.speed - sin * lateral);
    this.body.position.y = surface.height + 0.85;
    this.physics.step(dt);
    const direction = this.body.quaternion.vmult(Vec3.UNIT_Z, this.forward);
    s.heading = Math.atan2(direction.x, direction.z);
    s.position.set(this.body.position.x, surface.height, this.body.position.z);
    s.velocity.set(this.body.velocity.x, 0, this.body.velocity.z);
    s.speed = s.velocity.x * Math.sin(s.heading) + s.velocity.z * Math.cos(s.heading);
    s.slip = Math.abs(s.velocity.x * Math.cos(s.heading) - s.velocity.z * Math.sin(s.heading));
    const suspension = CONFIG.physics.suspension;
    s.pitch = this.pitch.update(
      MathUtils.clamp(
        (-(s.speed - previousSpeed) / dt) * suspension.pitch,
        -suspension.maxAngle,
        suspension.maxAngle,
      ),
      dt,
    );
    s.roll = this.roll.update(
      MathUtils.clamp(
        this.body.angularVelocity.y * s.speed * suspension.roll,
        -suspension.maxAngle,
        suspension.maxAngle,
      ),
      dt,
    );
    s.braking = input.brake > 0 && previousSpeed > 0.15 ? input.brake : 0;
    s.distance += s.velocity.length() * dt;
    this.road.nearest(s.position, near);
    this.road.surfaceAt(s.position, near, surface);
    s.roadDistance = near.distance;
    s.position.y = surface.height;
    this.groundPose();
    s.verticalOffset = this.height.update(surface.height, dt) - surface.height;
    this.remember();
  }
  private groundPose() {
    const s = this.state,
      n = this.road.surfaceAt(s.position, undefined, this.surface).normal!;
    s.groundPitch = Math.atan2(n.x * Math.sin(s.heading) + n.z * Math.cos(s.heading), n.y);
    s.groundRoll = Math.atan2(-(n.x * Math.cos(s.heading) - n.z * Math.sin(s.heading)), n.y);
  }
  stop() {
    this.state.speed = this.state.steering = 0;
    this.synchronize();
  }
  teleport(distance: number, offset: number = CONFIG.road.lane) {
    const sample = this.road.sample(distance, offset);
    this.state.position.copy(sample.point);
    this.state.heading = Math.atan2(sample.tangent.x, sample.tangent.z);
    this.state.speed = this.state.steering = 0;
    this.state.roadDistance = sample.distance;
    this.synchronize();
  }
  reset() {
    const sample = this.road.sample(
      this.road.nearest(this.state.position).distance,
      CONFIG.road.lane,
    );
    this.teleport(sample.distance, CONFIG.road.lane);
  }
  restart() {
    this.state.distance = 0;
    this.teleport(0);
  }
}
const cruiseFrames = new WeakMap<
  Road,
  {
    near: ReturnType<typeof createRoadSample>;
    samples: ReturnType<typeof createRoadSample>[];
    input: DriveInput;
  }
>();

/** Reuses per-road query frames and the returned input; consume it before calling again. */
export function cruiseInput(s: VehicleState, road: Road): DriveInput {
  let frames = cruiseFrames.get(road);
  if (!frames) {
    frames = {
      near: createRoadSample(),
      samples: Array.from({ length: 5 }, () => createRoadSample()),
      input: neutralInput(),
    };
    cruiseFrames.set(road, frames);
  }
  const near = road.nearest(s.position, frames.near),
    look = CONFIG.cruise.lookAhead + Math.abs(s.speed) * 0.55;
  for (let i = 0; i < frames.samples.length; i++)
    road.sample(near.distance + (look * i) / 2, CONFIG.road.lane, frames.samples[i]);
  const target = frames.samples[2];
  const dx = target.point.x - s.position.x,
    dz = target.point.z - s.position.z;
  const angle = wrapAngle(Math.atan2(dx, dz) - s.heading);
  const maxSteer = CONFIG.vehicle.steering / (1 + Math.abs(s.speed) * 0.07);
  const steer = MathUtils.clamp(
    -Math.atan2(2 * CONFIG.vehicle.wheelbase * Math.sin(angle), Math.max(3, Math.hypot(dx, dz))) /
      maxSteer,
    -1,
    1,
  );
  // Three-point circumcircle curvature detects both halves of an S bend. Looking across
  // the whole window prevents speed oscillation from a single tangent-angle sample.
  let curvature = 0;
  for (let i = 0; i < frames.samples.length - 2; i++) {
    const a = frames.samples[i].point,
      b = frames.samples[i + 1].point,
      c = frames.samples[i + 2].point;
    const abx = b.x - a.x,
      abz = b.z - a.z,
      bcx = c.x - b.x,
      bcz = c.z - b.z;
    const denominator =
      Math.hypot(abx, abz) * Math.hypot(bcx, bcz) * Math.hypot(c.x - a.x, c.z - a.z);
    if (denominator > 1e-6)
      curvature = Math.max(curvature, (2 * Math.abs(abx * bcz - abz * bcx)) / denominator);
  }
  const wanted = Math.max(
    6,
    Math.min(CONFIG.cruise.speed, Math.sqrt(0.4 / Math.max(curvature, 1e-6))),
  );
  const error = wanted - s.speed;
  frames.input.steer = steer;
  frames.input.throttle = MathUtils.clamp(
    error * 0.6 +
      (CONFIG.vehicle.drag - 9.81 * Math.sin(s.groundPitch ?? 0)) / CONFIG.vehicle.acceleration,
    0,
    1,
  );
  frames.input.brake = MathUtils.clamp(-error * 0.3, 0, 1);
  return frames.input;
}
