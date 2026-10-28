import { describe, expect, it } from 'vitest';
import { DayNightClock, daylight } from '../src/world/day-night';

describe('lake daylight', () => {
  it('takes thirty active minutes per day and wraps midnight', () => {
    const clock = new DayNightClock(8);
    clock.advance(1800, true);
    expect(clock.hour).toBeCloseTo(8);
    clock.setHour(23.9);
    clock.advance(15, true);
    expect(clock.hour).toBeCloseTo(0.1);
  });
  it('freezes when inactive and continues after selecting a time', () => {
    const clock = new DayNightClock(8);
    clock.advance(45, false);
    expect(clock.hour).toBe(8);
    clock.setHour(18);
    clock.advance(75, true);
    expect(clock.hour).toBeCloseTo(19);
  });
  it('keeps dawn/dusk continuous and moonlit nights readable', () => {
    expect(daylight(12)).toBe(1);
    expect(daylight(0)).toBe(0);
    expect(Math.abs(daylight(6 - 0.001) - daylight(6 + 0.001))).toBeLessThan(0.002);
    expect(daylight(24)).toBe(daylight(0));
  });
});
