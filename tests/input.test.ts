import { afterEach, describe, expect, it, vi } from 'vitest';
import { Input } from '../src/driving/input';

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const listeners = new Map<string, (event: KeyboardEvent) => void>();
  vi.stubGlobal('window', {
    addEventListener: (name: string, listener: (event: KeyboardEvent) => void) =>
      listeners.set(name, listener),
  });
  vi.stubGlobal('document', { querySelectorAll: () => [] });
  const action = vi.fn(),
    input = new Input(action);
  const key = (name: string, tag = 'button', type = 'keydown', repeat = false) => {
    const event = {
      key: name,
      repeat,
      preventDefault: vi.fn(),
      target: { matches: (selectors: string) => selectors.split(',').includes(tag) },
    };
    listeners.get(type)?.(event as unknown as KeyboardEvent);
    return event;
  };
  return { input, action, key };
}

describe('keyboard control after toolbar clicks', () => {
  it('accepts driving keys and shortcuts while a toolbar button keeps keyboard focus', () => {
    const { input, action, key } = setup();
    key('w');
    key('a');
    expect(input.read()).toEqual({ throttle: 1, brake: 0, steer: -1 });
    key('w', 'button', 'keyup');
    key('a', 'button', 'keyup');
    key('s');
    const arrow = key('ArrowRight');
    expect(input.read()).toEqual({ throttle: 0, brake: 1, steer: 1 });
    expect(arrow.preventDefault).toHaveBeenCalled();
    for (const shortcut of ['c', 'p', 'r', 'e']) {
      key(shortcut);
      expect(action).toHaveBeenLastCalledWith(shortcut);
    }
    action.mockClear();
    key('p', 'button', 'keydown', true);
    expect(action).not.toHaveBeenCalled();
  });
  it.each(['input', 'select', 'textarea'])('leaves editing keys alone inside %s', (tag) => {
    const { input, action, key } = setup();
    for (const value of ['w', 's', 'ArrowRight', 'c', 'p', 'r', 'e'])
      expect(key(value, tag).preventDefault).not.toHaveBeenCalled();
    expect(input.read()).toEqual({ throttle: 0, brake: 0, steer: 0 });
    expect(action).not.toHaveBeenCalled();
  });
  it.each(['Enter', ' '])('preserves native button activation with %j', (name) => {
    const { input, action, key } = setup();
    const event = key(name);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(action).not.toHaveBeenCalled();
    expect(input.read()).toEqual({ throttle: 0, brake: 0, steer: 0 });
  });
  it('handles Escape before editable controls and ignores repeated activation', () => {
    const { action, key } = setup();
    expect(key('Escape', 'input').preventDefault).toHaveBeenCalled();
    expect(key('Escape', 'input', 'keydown', true).preventDefault).toHaveBeenCalled();
    expect(action).toHaveBeenCalledExactlyOnceWith('escape');
  });
});
