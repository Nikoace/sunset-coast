import { Vector3 } from 'three';
import { Road, type Region } from '../world/road';
import type { VehicleState } from '../driving/driving';
import { CONFIG } from '../config';

export type EventKind = 'dolphins' | 'birds' | 'sailboat' | 'coffee' | 'lookout' | 'fireflies';
export interface EventDefinition {
  kind: EventKind;
  title: string;
  weight: number;
  regions: Region[];
  interactive: boolean;
  hours?: readonly [number, number];
}
export const EVENT_DEFINITIONS: EventDefinition[] = [
  {
    kind: 'dolphins',
    title: '海面上，有几位老朋友',
    weight: 2,
    regions: ['coast', 'lighthouse'],
    interactive: false,
  },
  {
    kind: 'birds',
    title: '海鸟也在慢慢回家',
    weight: 2,
    regions: ['coast', 'lighthouse', 'town', 'forest'],
    interactive: false,
  },
  {
    kind: 'sailboat',
    title: '一片帆，借着晚风远行',
    weight: 2,
    regions: ['coast', 'lighthouse'],
    interactive: false,
  },
  {
    kind: 'coffee',
    title: '前方咖啡餐车 · 可以歇一会儿',
    weight: 1,
    regions: ['coast', 'town'],
    interactive: true,
  },
  {
    kind: 'lookout',
    title: '前方灯塔观景位 · 把时间交给海风',
    weight: 1,
    regions: ['lighthouse'],
    interactive: true,
  },
];
const LAKE_EVENTS: EventDefinition[] = [
  {
    kind: 'birds',
    title: '湖上的鸟群，正迎着光飞过',
    weight: 1,
    regions: ['cabin', 'reeds', 'forest', 'ridge', 'dock'],
    interactive: false,
    hours: [6, 19],
  },
  {
    kind: 'fireflies',
    title: '林间有几点萤火，慢慢亮起来',
    weight: 1,
    regions: ['cabin', 'reeds', 'forest', 'ridge', 'dock'],
    interactive: false,
    hours: [19, 6],
  },
];
export function eventDefinitions(road: Road) {
  return road.route.id === 'lake' ? LAKE_EVENTS : EVENT_DEFINITIONS;
}
export function eventAllowed(definition: EventDefinition, hour: number) {
  if (!definition.hours) return true;
  const [start, end] = definition.hours;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}
export interface Encounter {
  kind: EventKind;
  title: string;
  interactive: boolean;
  anchorDistance: number;
  position: Vector3;
  age: number;
  duration: number;
}
export class EventScheduler {
  active: Encounter | null = null;
  remaining: number;
  enabled = true;
  private history: EventKind[] = [];
  private readonly candidates = new Map<
    EventKind,
    { definition: EventDefinition; anchors: number[]; available: number[] }
  >();
  constructor(
    readonly road: Road,
    private random: () => number,
    readonly timeScale = 1,
    private definitions = eventDefinitions(road),
    private hour: () => number = () => 8,
  ) {
    const count = Math.ceil(road.length / 5);
    for (const definition of this.definitions) {
      const anchors = definition.interactive
        ? [...road.bays]
        : Array.from({ length: count }, (_, i) => (i * road.length) / count);
      this.candidates.set(definition.kind, {
        definition,
        anchors: anchors.filter((d) => definition.regions.includes(road.region(d))),
        available: [],
      });
    }
    this.remaining = this.range(CONFIG.events.first);
  }
  private range(bounds: readonly number[]) {
    return bounds[0] + this.random() * (bounds[1] - bounds[0]);
  }
  private anchors(definition: EventDefinition, from: number, forced: boolean) {
    const cached = this.candidates.get(definition.kind)!;
    const result = cached.available;
    result.length = 0;
    let closest = Infinity,
      anchor = 0;
    for (const d of cached.anchors) {
      const ahead = this.road.ahead(from, d);
      if (forced) {
        if (ahead >= (definition.interactive ? 0 : 75) && ahead < closest) {
          closest = ahead;
          anchor = d;
        }
      } else if (ahead >= CONFIG.events.ahead[0] && ahead <= CONFIG.events.ahead[1]) result.push(d);
    }
    if (forced && closest < Infinity) result.push(anchor);
    return result;
  }
  private create(definition: EventDefinition, anchor: number) {
    const offset = definition.interactive
      ? 14
      : definition.kind === 'fireflies'
        ? -75
        : definition.kind === 'birds'
          ? 10
          : 95;
    this.active = {
      kind: definition.kind,
      title: definition.title,
      interactive: definition.interactive,
      anchorDistance: anchor,
      position: this.road.sample(anchor, offset).point,
      age: 0,
      duration: definition.interactive ? 180 : this.range([15, 35]),
    };
    this.history.push(definition.kind);
    this.history = this.history.slice(-2);
  }
  update(dt: number, state: VehicleState, paused: boolean, visible: boolean) {
    if (!this.enabled || paused) return;
    if (
      this.active &&
      !eventAllowed(
        this.definitions.find((d) => d.kind === this.active!.kind)!,
        this.hour(),
      )
    ) {
      this.finish();
      return;
    }
    if (this.active) {
      this.active.age += dt;
      const passed = this.road.ahead(this.active.anchorDistance, state.roadDistance);
      if (
        this.active.position.distanceToSquared(state.position) > 400 * 400 ||
        (passed > 85 && passed < this.road.length / 2 && !visible) ||
        (this.active.age > this.active.duration && !visible)
      )
        this.finish();
      return;
    }
    this.remaining -= dt * this.timeScale;
    if (this.remaining > 0) return;
    const eligible = this.definitions.filter((def) => eventAllowed(def, this.hour()));
    const fresh = eligible.filter((def) => !this.history.includes(def.kind));
    const candidates = (fresh.length ? fresh : eligible)
      .map((def) => ({ def, anchors: this.anchors(def, state.roadDistance, false) }))
      .filter((c) => c.anchors.length);
    if (!candidates.length) {
      this.remaining = CONFIG.events.retry;
      return;
    }
    let selection = this.random() * candidates.reduce((sum, c) => sum + c.def.weight, 0);
    const chosen =
      candidates.find((c) => {
        selection -= c.def.weight;
        return selection < 0;
      }) ?? candidates[0];
    this.create(chosen.def, chosen.anchors[Math.floor(this.random() * chosen.anchors.length)]);
  }
  canInteract(state: VehicleState) {
    return (
      !!this.active?.interactive &&
      Math.abs(state.speed) < 5 / 3.6 &&
      state.position.distanceTo(this.active.position) < 8
    );
  }
  force(kind: EventKind, state: VehicleState) {
    const definition = this.definitions.find((e) => e.kind === kind);
    if (!definition) return;
    const anchors = this.anchors(definition, state.roadDistance, true);
    if (anchors.length) this.create(definition, anchors[0]);
  }
  finish() {
    this.active = null;
    this.remaining = this.range(CONFIG.events.interval);
  }
  restart() {
    this.active = null;
    this.history = [];
    this.remaining = this.range(CONFIG.events.first);
  }
  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.finish();
  }
}
