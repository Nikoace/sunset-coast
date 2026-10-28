import { Body, Box, Cylinder, SAPBroadphase, Vec3, World } from 'cannon-es';
import { Vector3 } from 'three';
import { CONFIG } from '../config';

/** Planar rigid bodies keep the relaxed driving controls and use real contact impulses. */
export class DrivingPhysics {
  readonly world = new World({ gravity: new Vec3(0, 0, 0) });
  private obstacles = new Set<Body>();
  private active = new Set<Body>();
  private readonly cells = new Map<string, Set<Body>>();
  private readonly obstacleCells = new Map<Body, string[]>();
  private readonly cellSize = 64;
  private vehicle?: Body;
  constructor() {
    this.world.broadphase = new SAPBroadphase(this.world);
    this.world.defaultContactMaterial.friction = 0.18;
    this.world.defaultContactMaterial.restitution = 0;
    this.world.defaultContactMaterial.contactEquationStiffness = 1e7;
    this.world.defaultContactMaterial.contactEquationRelaxation = 30;
  }
  get obstacleCount() {
    return this.obstacles.size;
  }
  get activeCount() {
    return this.active.size;
  }
  addBox(position: Vector3, size: Vector3, heading = 0) {
    const body = new Body({
      mass: 0,
      shape: new Box(new Vec3(size.x / 2, size.y / 2, size.z / 2)),
    });
    body.position.set(position.x, position.y, position.z);
    body.quaternion.setFromAxisAngle(Vec3.UNIT_Y, heading);
    return this.add(body);
  }
  addTrunk(position: Vector3, radius: number, height: number) {
    const body = new Body({ mass: 0, shape: new Cylinder(radius, radius, height, 8) });
    body.position.set(position.x, position.y + height / 2, position.z);
    return this.add(body);
  }
  private add(body: Body) {
    this.obstacles.add(body);
    const reach = 24 + body.boundingRadius;
    const keys: string[] = [];
    for (
      let x = Math.floor((body.position.x - reach) / this.cellSize);
      x <= Math.floor((body.position.x + reach) / this.cellSize);
      x++
    )
      for (
        let z = Math.floor((body.position.z - reach) / this.cellSize);
        z <= Math.floor((body.position.z + reach) / this.cellSize);
        z++
      ) {
        const key = `${x},${z}`;
        let cell = this.cells.get(key);
        if (!cell) this.cells.set(key, (cell = new Set()));
        cell.add(body);
        keys.push(key);
      }
    this.obstacleCells.set(body, keys);
    if (this.vehicle) this.refresh();
    return body;
  }
  remove(body: Body) {
    if (this.active.delete(body)) this.world.removeBody(body);
    this.obstacles.delete(body);
    for (const key of this.obstacleCells.get(body) ?? []) {
      const cell = this.cells.get(key)!;
      cell.delete(body);
      if (!cell.size) this.cells.delete(key);
    }
    this.obstacleCells.delete(body);
  }
  chassis() {
    const body = new Body({
      mass: CONFIG.physics.mass,
      shape: new Box(new Vec3(0.9, 0.55, 2.1)),
      linearDamping: 0,
      angularDamping: 0,
    });
    // Terrain height is analytical; pitch/roll use damped suspension instead of rollovers.
    body.linearFactor.set(1, 0, 1);
    body.angularFactor.set(0, 1, 0);
    // The contact solver must see the same locked axes as the integrator.
    body.invInertia.x = body.invInertia.z = 0;
    body.updateInertiaWorld(true);
    this.world.addBody(body);
    this.vehicle = body;
    return body;
  }
  refresh(position: { x: number; y: number; z: number } | undefined = this.vehicle?.position) {
    if (!position) return;
    // Cannon's SAP also scans static pairs; keep distant island scenery outside the solver.
    for (const obstacle of this.active) {
      const reach = 24 + obstacle.boundingRadius;
      const dx = obstacle.position.x - position.x,
        dz = obstacle.position.z - position.z;
      if (dx * dx + dz * dz >= reach * reach) {
        this.active.delete(obstacle);
        this.world.removeBody(obstacle);
      }
    }
    const cell = this.cells.get(
      `${Math.floor(position.x / this.cellSize)},${Math.floor(position.z / this.cellSize)}`,
    );
    if (cell)
      for (const obstacle of cell) {
        const reach = 24 + obstacle.boundingRadius;
        const dx = obstacle.position.x - position.x,
          dz = obstacle.position.z - position.z;
        if (dx * dx + dz * dz < reach * reach && !this.active.has(obstacle)) {
          this.active.add(obstacle);
          this.world.addBody(obstacle);
        }
      }
  }
  step(dt: number) {
    if (dt <= 0) return;
    this.refresh();
    const steps = CONFIG.physics.substeps;
    for (let i = 0; i < steps; i++) this.world.step(dt / steps);
  }
}

/** Stable, damped spring used for acceleration pitch and cornering roll. */
export class SuspensionSpring {
  value = 0;
  velocity = 0;
  update(target: number, dt: number) {
    const { stiffness, damping } = CONFIG.physics.suspension;
    this.velocity += ((target - this.value) * stiffness - this.velocity * damping) * dt;
    this.value += this.velocity * dt;
    return this.value;
  }
  reset() {
    this.value = this.velocity = 0;
  }
}
