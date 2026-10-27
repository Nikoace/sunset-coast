import * as T from 'three';
import { type CameraMode } from './config';
import { type VehicleState } from './driving';
import { box, material } from './models';
export class CameraRig {
  readonly camera = new T.PerspectiveCamera(57, 1, 0.1, 10000);
  readonly dashboard = new T.Group();
  private wheel: T.Mesh;
  private look = new T.Vector3();
  private initialized = false;
  constructor() {
    this.dashboard.add(
      box(2.4, 0.34, 0.62, '#4a5951', 0, -0.64, -0.8),
      box(2.4, 0.06, 0.66, '#a59070', 0, -0.46, -0.8),
    );
    this.wheel = new T.Mesh(new T.TorusGeometry(0.22, 0.025, 8, 24), material('#bca384'));
    this.wheel.position.set(-0.46, -0.43, -0.62);
    this.dashboard.add(this.wheel);
    const spoke = box(0.41, 0.018, 0.022, '#bca384');
    this.wheel.add(spoke);
    this.camera.add(this.dashboard);
  }
  snap() {
    this.initialized = false;
  }
  update(
    state: VehicleState,
    mode: CameraMode,
    dt: number,
    rest: { position: T.Vector3; target: T.Vector3 } | null = null,
  ) {
    const forward = new T.Vector3(Math.sin(state.heading), 0, Math.cos(state.heading)),
      p = state.position;
    const targetPosition = p.clone(),
      targetLook = p.clone();
    this.dashboard.visible = mode === 'cockpit' && !rest;
    if (rest) {
      targetPosition.copy(rest.position);
      targetLook.copy(rest.target);
    } else if (mode === 'cockpit') {
      targetPosition.addScaledVector(forward, 0.25).setY(p.y + 1.62);
      targetLook.addScaledVector(forward, 35).setY(p.y + 1.7);
    } else {
      targetPosition.addScaledVector(forward, -10.8).setY(p.y + 4.6);
      targetLook.addScaledVector(forward, 11).setY(p.y + 1.35);
    }
    const alpha = this.initialized ? 1 - Math.exp(-dt * (mode === 'cockpit' ? 14 : 5)) : 1;
    this.camera.position.lerp(targetPosition, alpha);
    this.look.lerp(targetLook, alpha);
    this.camera.lookAt(this.look);
    this.initialized = true;
    this.wheel.rotation.z = -state.steering * 0.6;
  }
}
