import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { oceanGeometry } from '../src/world/ocean';
import { Road } from '../src/world/road';

describe('coastline and water joins', () => {
  const road = new Road();
  it('closes the water rings without a position, texture or shore-distance seam', () => {
    const rings = [-12, 0, 12, 80, 8000],
      segments = 64;
    const geometry = oceanGeometry(road, segments, rings);
    for (const name of ['position', 'uv', 'shoreDistance']) {
      const attribute = geometry.getAttribute(name);
      for (let ring = 0; ring < rings.length; ring++)
        for (let component = 0; component < attribute.itemSize; component++) {
          expect(attribute.array[ring * attribute.itemSize + component]).toBeCloseTo(
            attribute.array[(segments * rings.length + ring) * attribute.itemSize + component],
            5,
          );
        }
    }
    expect([...geometry.getAttribute('normal').array].every(Number.isFinite)).toBe(true);
  });
  it.each([0, 0.27, 0.72])(
    'matches the beach ramp at road fraction %s without a step into water',
    (fraction) => {
      const { sandEdge, shallowsEdge, sand, shallows } = CONFIG.surface;
      for (let offset = sandEdge; offset <= shallowsEdge; offset++) {
        const height = road.groundHeight(road.sample(road.length * fraction, offset).point);
        expect(height).toBeCloseTo(
          sand + ((shallows - sand) * (offset - sandEdge)) / (shallowsEdge - sandEdge),
          3,
        );
      }
      expect(
        road.groundHeight(road.sample(road.length * fraction, shallowsEdge + 0.1).point),
      ).toBeCloseTo(shallows, 3);
    },
  );
});
