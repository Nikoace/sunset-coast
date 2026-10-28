import { afterEach, describe, expect, it, vi } from 'vitest';
import { UI, preferences } from '../src/presentation/ui';
import { Road } from '../src/world/road';
import { Vector3 } from 'three';
import type { VehicleState } from '../src/driving/driving';

afterEach(() => vi.unstubAllGlobals());

function documentStub() {
  const doc = { activeElement: null as ElementStub | null };
  class ElementStub {
    hidden = false;
    disabled = false;
    inert = false;
    isConnected = true;
    tabIndex = 0;
    innerHTML = '';
    value = '';
    checked = false;
    width = 0;
    height = 0;
    dataset: Record<string, string> = {};
    children: ElementStub[] = [];
    attributes = new Map<string, string>();
    classList = { toggle: vi.fn() };
    textWrites = vi.fn();
    private text = '';
    listeners = new Map<string, ((event: unknown) => void)[]>();
    context = {
      clearRect: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      drawImage: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
    };
    get textContent() {
      return this.text;
    }
    set textContent(value: string) {
      this.text = value;
      this.textWrites(value);
    }
    addEventListener(name: string, callback: (event: unknown) => void) {
      this.listeners.set(name, [...(this.listeners.get(name) ?? []), callback]);
    }
    dispatch(name: string, event: unknown) {
      this.listeners.get(name)?.forEach((callback) => callback(event));
    }
    setAttribute(name: string, value: string) {
      this.attributes.set(name, value);
    }
    getAttribute(name: string) {
      return this.attributes.get(name) ?? null;
    }
    hasAttribute(name: string) {
      return this.attributes.has(name);
    }
    removeAttribute(name: string) {
      this.attributes.delete(name);
    }
    append(child: ElementStub) {
      this.children.push(child);
    }
    focus() {
      doc.activeElement = this;
    }
    blur() {
      doc.activeElement = null;
    }
    contains(child: ElementStub) {
      return child === this || this.children.includes(child);
    }
    querySelectorAll() {
      return this.children;
    }
    querySelector() {
      return this.children[0];
    }
    getContext() {
      return this.context;
    }
  }
  const ids = [
    'app',
    'world',
    'quality',
    'environment',
    'engine',
    'events',
    'route-map',
    'speed',
    'gear',
    'drive-label',
    'distance',
    'cruise-btn',
    'camera-btn',
    'region',
    'welcome',
    'pause-panel',
    'rest-panel',
    'settings-panel',
    'event-hint',
    'event-label',
    'interact',
    'toast',
  ];
  const nodes = Object.fromEntries(ids.map((id) => [id, new ElementStub()]));
  const opener = new ElementStub(),
    close = new ElementStub(),
    brand = new ElementStub();
  opener.dataset.action = 'settings';
  close.dataset.action = 'close-settings';
  nodes['settings-panel'].hidden = true;
  nodes['settings-panel'].children = [
    close,
    nodes.environment,
    nodes.engine,
    nodes.quality,
    nodes.events,
  ];
  nodes.app.children = [opener, nodes['settings-panel'], nodes['pause-panel']];
  const document = Object.assign(doc, {
    body: new ElementStub(),
    createElement: () => new ElementStub(),
    querySelector: (selector: string) => (selector === '.brand' ? brand : nodes[selector.slice(1)]),
    querySelectorAll: () => [opener, close],
  });
  vi.stubGlobal('document', document);
  vi.stubGlobal('HTMLElement', ElementStub);
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo() {}
      lineTo() {}
      closePath() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('localStorage', { getItem: () => null });
  return { document, nodes, opener, close };
}

describe('preferences and HUD', () => {
  it.each(['null', '[]', '"broken"', 'true'])(
    'accepts only a saved settings object: %s',
    (saved) => {
      vi.stubGlobal('matchMedia', () => ({ matches: false }));
      vi.stubGlobal('localStorage', { getItem: () => saved });
      expect(preferences()).toEqual({
        environment: 0.45,
        engine: 0.25,
        quality: 'standard',
        camera: 'chase',
        events: true,
      });
    },
  );
  it('keeps valid individual settings and clamps volume ranges', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('localStorage', {
      getItem: () =>
        '{"environment":-1,"engine":3,"quality":"eco","camera":"cockpit","events":false}',
    });
    expect(preferences()).toEqual({
      environment: 0,
      engine: 1,
      quality: 'eco',
      camera: 'cockpit',
      events: false,
    });
  });
  it('avoids HUD writes and minimap painting while the displayed state stays still', () => {
    const { nodes } = documentStub();
    const road = new Road(),
      ui = new UI(road, preferences(), vi.fn(), vi.fn());
    const state: VehicleState = {
      position: road.sample(0).point,
      velocity: new Vector3(),
      heading: 0,
      speed: 0,
      steering: 0,
      roadDistance: 0,
      distance: 0,
      slip: 0,
      pitch: 0,
      roll: 0,
      impact: 0,
      braking: 0,
    };
    ui.update(state, true, 'chase');
    const ctx = ui.map.getContext('2d')!;
    const writes = nodes.speed.textWrites.mock.calls.length;
    ui.update(state, true, 'chase');
    expect(nodes.speed.textWrites).toHaveBeenCalledTimes(writes);
    expect(nodes['cruise-btn'].classList.toggle).toHaveBeenCalledTimes(1);
    expect(ctx.clearRect).toHaveBeenCalledTimes(1);
    expect(ctx.drawImage).toHaveBeenCalledTimes(1);
    expect(ctx.stroke).not.toHaveBeenCalled();
    state.position.x += 4;
    ui.update(state, true, 'chase');
    expect(ctx.drawImage).toHaveBeenCalledTimes(2);
  });
  it('contains keyboard focus inside settings and restores the opener on close', () => {
    const { document, nodes, opener, close } = documentStub();
    const ui = new UI(new Road(), preferences(), vi.fn(), vi.fn());
    opener.focus();
    ui.settings(true);
    expect(nodes['settings-panel'].getAttribute('role')).toBe('dialog');
    expect(nodes['settings-panel'].getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(close);
    expect(opener.inert).toBe(true);
    expect(nodes.world.inert).toBe(true);
    const back = { key: 'Tab', shiftKey: true, preventDefault: vi.fn() };
    nodes['settings-panel'].dispatch('keydown', back);
    expect(back.preventDefault).toHaveBeenCalled();
    expect(document.activeElement).toBe(nodes.events);
    const forward = { key: 'Tab', shiftKey: false, preventDefault: vi.fn() };
    nodes['settings-panel'].dispatch('keydown', forward);
    expect(document.activeElement).toBe(close);
    ui.settings(false);
    expect(nodes['settings-panel'].hidden).toBe(true);
    expect(opener.inert).toBe(false);
    expect(nodes.world.inert).toBe(false);
    expect(document.activeElement).toBe(opener);
  });
  it('preserves restored focus after the close click and previous inert state', () => {
    const { document, nodes, opener, close } = documentStub();
    nodes.world.inert = true;
    const ui = new UI(
      new Road(),
      preferences(),
      (name) => {
        ui.settings(name === 'settings');
      },
      vi.fn(),
    );
    opener.focus();
    opener.dispatch('click', {});
    expect(document.activeElement).toBe(close);
    close.dispatch('click', {});
    expect(document.activeElement).toBe(opener);
    expect(nodes.world.inert).toBe(true);
  });
});
