import { describe, expect, it, vi } from 'vitest';
import { sessionRandom } from '../src/app/session-random';

describe('route event random streams', () => {
  const sequence = (random: () => number) => Array.from({ length: 12 }, random);
  it('captures fallback entropy once and namespaces routes independently of visit order', () => {
    const fallback = vi.fn().mockReturnValueOnce('session-a').mockReturnValue('later');
    const first = sessionRandom('', false, fallback);
    const coast = sequence(first('coast'));
    const lake = sequence(first('lake'));
    expect(fallback).toHaveBeenCalledTimes(1);
    const reverse = sessionRandom('', false, () => 'session-a');
    expect(sequence(reverse('lake'))).toEqual(lake);
    expect(sequence(reverse('coast'))).toEqual(coast);
    expect(coast).not.toEqual(lake);
  });
  it('honors an explicit seed, including an empty seed, without consulting the clock', () => {
    const fallback = vi.fn(() => 'unused');
    for (const search of ['?seed=review', '?seed=']) {
      const a = sessionRandom(search, false, fallback);
      const b = sessionRandom(search + '&route=lake', true, fallback);
      expect(sequence(a('lake'))).toEqual(sequence(b('lake')));
    }
    expect(fallback).not.toHaveBeenCalled();
  });
});
