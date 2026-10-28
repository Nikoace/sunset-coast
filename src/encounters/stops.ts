import { Vector3 } from 'three';
import { Road } from '../world/road';
import type { VehicleState } from '../driving/driving';
import type { StopDefinition } from '../world/routes';

export class FixedStops {
  active: StopDefinition | null = null;
  private placed: { stop: StopDefinition; position: Vector3 }[];
  private view = { position: new Vector3(), target: new Vector3() };
  constructor(readonly road: Road) {
    this.placed = road.route.stops.map((stop) => ({
      stop,
      position: road.sample(stop.fraction * road.length, stop.offset).point,
    }));
  }
  nearby(state: VehicleState, radius = 110) {
    return (
      this.placed.find((p) => p.position.distanceToSquared(state.position) < radius * radius)
        ?.stop ?? null
    );
  }
  canInteract(state: VehicleState) {
    return Math.abs(state.speed) < 5 / 3.6 && this.nearby(state, 8) !== null;
  }
  enter(state: VehicleState) {
    if (this.canInteract(state)) this.active = this.nearby(state, 8);
    return this.active;
  }
  leave() {
    this.active = null;
  }
  restore(id: string | null) {
    this.active = this.road.route.stops.find((stop) => stop.id === id) ?? null;
  }
  restView() {
    if (!this.active) return null;
    const stop = this.active,
      d = stop.fraction * this.road.length;
    const from = stop.kind === 'coffee' ? -13 : stop.kind === 'dock' ? -105 : -40;
    const toward = stop.kind === 'coffee' ? -29 : stop.kind === 'dock' ? -190 : -155;
    this.view.position.copy(this.road.sample(d + (stop.kind === 'coffee' ? 12 : 3), from).point);
    this.view.position.y =
      this.road.groundHeight(this.view.position) + (stop.kind === 'coffee' ? 3.2 : 2.2);
    this.view.target.copy(this.road.sample(d, toward).point);
    this.view.target.y =
      stop.kind === 'coffee' ? this.road.groundHeight(this.view.target) + 2 : 1.2;
    return this.view;
  }
}
