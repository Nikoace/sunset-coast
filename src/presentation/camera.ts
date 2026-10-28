import * as T from 'three';
import { type CameraMode } from '../config';
import { type VehicleState } from '../driving/driving';
import { Cockpit } from './cockpit';
export class CameraRig {
  readonly camera = new T.PerspectiveCamera(57, 1, 0.1, 10000);
  readonly cockpit = new Cockpit();
  readonly dashboard = this.cockpit.root;
  private look = new T.Vector3();
  private readonly forward = new T.Vector3();
  private readonly targetPosition = new T.Vector3();
  private readonly targetLook = new T.Vector3();
  private readonly position = new T.Vector3();
  private shakeTime = 0;
  private shakeStrength = 0;
  private initialized = false;
  constructor() {
    this.camera.add(this.dashboard);
  }
  snap() {
    this.initialized = false;
    this.shakeTime = this.shakeStrength = 0;
  }
  impact(strength: number) {
    if (strength < 0.08) return;
    this.shakeStrength = Math.max(this.shakeStrength, Math.min(1, strength));
    this.shakeTime = 0.16;
  }
  update(
    state: VehicleState,
    mode: CameraMode,
    dt: number,
    rest: { position: T.Vector3; target: T.Vector3 } | null = null,
  ) {
    const forward = this.forward.set(
        Math.sin(state.heading),
        -Math.tan(state.groundPitch ?? 0),
        Math.cos(state.heading),
      ),
      p = state.position;
    const targetPosition = this.targetPosition.copy(p),
      targetLook = this.targetLook.copy(p);
    this.dashboard.visible = mode === 'cockpit' && !rest;
    if (rest) {
      targetPosition.copy(rest.position);
      targetLook.copy(rest.target);
    } else if (mode === 'cockpit') {
      targetPosition.addScaledVector(forward, 0.25).setY(p.y + 1.62);
      targetLook
        .addScaledVector(forward, 35)
        .setY(p.y + 1.7 - state.pitch * 10 - Math.tan(state.groundPitch ?? 0) * 35);
    } else {
      targetPosition.addScaledVector(forward, -10.8).setY(p.y + 4.6);
      targetLook
        .addScaledVector(forward, 11)
        .setY(p.y + 1.35 - Math.tan(state.groundPitch ?? 0) * 11);
    }
    const alpha = this.initialized ? 1 - Math.exp(-dt * (mode === 'cockpit' ? 20 : 9)) : 1;
    this.position.lerp(targetPosition, alpha);
    this.camera.position.copy(this.position);
    this.shakeTime = Math.max(0, this.shakeTime - dt);
    if (this.shakeTime > 0 && !rest) {
      const envelope = (this.shakeTime / 0.16) ** 2 * this.shakeStrength;
      this.camera.position.x +=
        Math.cos(state.heading) * Math.sin(this.shakeTime * 165) * envelope * 0.055;
      this.camera.position.z -=
        Math.sin(state.heading) * Math.sin(this.shakeTime * 165) * envelope * 0.055;
      this.camera.position.y += Math.sin(this.shakeTime * 210) * envelope * 0.035;
    } else this.shakeStrength = 0;
    this.look.lerp(targetLook, alpha);
    this.camera.lookAt(this.look);
    if (mode === 'cockpit' && !rest) this.camera.rotateZ(-state.roll * 0.18);
    this.initialized = true;
  }
}
