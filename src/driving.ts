import { MathUtils, Vector3 } from 'three';
import { CONFIG } from './config';
import { Road } from './road';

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
}
export const neutralInput = (): DriveInput => ({ throttle: 0, brake: 0, steer: 0 });
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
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
  }
  clear() {
    this.accumulator = 0;
  }
}
export class Vehicle {
  readonly state: VehicleState;
  constructor(readonly road: Road) {
    const initial = road.sample(0, CONFIG.road.lane);
    initial.point.y = road.groundHeight(initial.point);
    this.state = {
      position: initial.point,
      heading: Math.atan2(initial.tangent.x, initial.tangent.z),
      speed: 0,
      steering: 0,
      roadDistance: 0,
      distance: 0,
    };
  }
  update(input: DriveInput, dt: number) {
    const s = this.state,
      c = CONFIG.vehicle;
    const near = this.road.nearest(s.position);
    const surface = this.road.surfaceAt(s.position, near);
    const terrain = c.terrain;
    const blend = (key: keyof typeof terrain.grass) =>
      MathUtils.lerp(
        MathUtils.lerp(terrain.grass[key], terrain.sand[key], surface.sand),
        terrain.water[key],
        surface.water,
      );
    const power = MathUtils.lerp(1, blend('accelerationFactor'), surface.offroad);
    const acceleration =
      input.throttle * c.acceleration * power -
      input.brake * (s.speed > 0.15 ? c.brake : c.acceleration * 0.55 * power);
    s.speed += acceleration * dt;
    const resistance =
      Math.min(
        c.drag + surface.offroad * (blend('rollingDrag') + blend('speedDrag') * Math.abs(s.speed)),
        terrain.maxResistance,
      ) * dt;
    s.speed = Math.sign(s.speed) * Math.max(0, Math.abs(s.speed) - resistance);
    s.speed = MathUtils.clamp(s.speed, -c.reverseSpeed, c.maxSpeed);
    s.steering = MathUtils.damp(s.steering, input.steer, 7, dt);
    const maxSteer = c.steering / (1 + Math.abs(s.speed) * 0.07);
    s.heading -= (s.speed / c.wheelbase) * Math.tan(s.steering * maxSteer) * dt;
    s.position.x += Math.sin(s.heading) * s.speed * dt;
    s.position.z += Math.cos(s.heading) * s.speed * dt;
    s.distance += Math.abs(s.speed) * dt;
    s.roadDistance = near.distance;
    s.position.y = this.road.groundHeight(s.position);
  }
  reset() {
    const sample = this.road.sample(
      this.road.nearest(this.state.position).distance,
      CONFIG.road.lane,
    );
    this.state.position.copy(sample.point);
    this.state.position.y = this.road.groundHeight(sample.point);
    this.state.speed = 0;
    this.state.steering = 0;
    this.state.heading = Math.atan2(sample.tangent.x, sample.tangent.z);
    this.state.roadDistance = sample.distance;
  }
}
export function cruiseInput(s: VehicleState, road: Road): DriveInput {
  const near = road.nearest(s.position),
    look = CONFIG.cruise.lookAhead + Math.abs(s.speed) * 0.55;
  const target = road.sample(near.distance + look, CONFIG.road.lane);
  const delta = target.point.clone().sub(s.position);
  const angle = wrapAngle(Math.atan2(delta.x, delta.z) - s.heading);
  const maxSteer = CONFIG.vehicle.steering / (1 + Math.abs(s.speed) * 0.07);
  const steer = MathUtils.clamp(
    -Math.atan2(2 * CONFIG.vehicle.wheelbase * Math.sin(angle), Math.max(3, delta.length())) /
      maxSteer,
    -1,
    1,
  );
  const curve = Math.acos(MathUtils.clamp(near.tangent.dot(target.tangent), -1, 1));
  const wanted = Math.max(6, CONFIG.cruise.speed - curve * 15);
  const error = wanted - s.speed;
  return {
    steer,
    throttle: MathUtils.clamp(
      error * 0.6 + CONFIG.vehicle.drag / CONFIG.vehicle.acceleration,
      0,
      1,
    ),
    brake: MathUtils.clamp(-error * 0.3, 0, 1),
  };
}
