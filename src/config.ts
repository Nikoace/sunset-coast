export const CONFIG = {
  step: 1 / 60,
  road: { width: 11, samples: 900, lane: 2.5 },
  vehicle: {
    maxSpeed: 25,
    reverseSpeed: 5,
    acceleration: 4.2,
    brake: 8,
    drag: 0.35,
    wheelbase: 3.1,
    steering: 0.49,
  },
  cruise: { speed: 12.5, lookAhead: 15 },
  events: { first: [20, 40], interval: [60, 120], retry: 5, ahead: [180, 300] },
  palette: {
    road: '#777b79',
    line: '#ebe4cb',
    land: '#909d7a',
    sand: '#cbb795',
    sea: '#6d9e9e',
    pine: '#53776c',
    trunk: '#837b65',
  },
} as const;
export type Quality = 'standard' | 'eco';
export type CameraMode = 'chase' | 'cockpit';
