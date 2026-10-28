import { afterEach, describe, expect, it, vi } from 'vitest';
import { SceneTransition } from '../src/app/scene-transition';

afterEach(() => vi.unstubAllGlobals());

describe('transition capture failures', () => {
  it.each(['unavailable', 'copy failure'])(
    'keeps the overlay hidden after %s and allows a retry',
    async (failure) => {
      let broken = true;
      const frame = {
        hidden: true,
        style: {},
        setAttribute: vi.fn(),
        getContext: () => {
          if (broken && failure === 'unavailable') return null;
          return {
            drawImage: () => {
              if (broken) throw new Error('copy failure');
            },
          };
        },
      };
      vi.stubGlobal('document', { createElement: () => frame });
      const canvas = { width: 800, height: 600, after: vi.fn() } as unknown as HTMLCanvasElement;
      const transition = new SceneTransition(canvas);
      expect(() => transition.capture(canvas)).toThrow();
      expect(frame.hidden).toBe(true);
      await transition.reveal();
      broken = false;
      transition.capture(canvas);
      expect(frame.hidden).toBe(false);
    },
  );
});
