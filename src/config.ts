export interface TerrainProfile {
  accelerationFactor: number;
  rollingDrag: number;
  speedDrag: number;
}
export const CONFIG = {
  step: 1 / 60,
  road: { width: 11, samples: 900, lane: 2.5 },
  landscape: {
    beachAreas: [0.025, 0.59],
    boardwalkBays: [0, 5, 9],
    village: { start: 0.385, spacing: 0.011, houses: 15 },
  },
  surface: {
    road: 0.04,
    shoulder: 0.01,
    shoulderHalfWidth: 6.3,
    land: -0.08,
    landEdge: 28,
    sand: -0.25,
    sandEdge: 55,
    // Keep the tyre contact at most 0.15 m below the water surface.
    shallows: -0.8,
    shallowsEdge: 67,
    sea: -0.65,
    bay: { offset: 14, width: 18, length: 32, height: 0.04 },
  },
  vehicle: {
    maxSpeed: 25,
    reverseSpeed: 5,
    acceleration: 4.2,
    brake: 8,
    drag: 0.35,
    wheelbase: 3.1,
    steering: 0.49,
    wheelRadius: 0.38,
    terrain: {
      transitionDistance: 6,
      maxResistance: 5,
      grass: {
        accelerationFactor: 0.72,
        rollingDrag: 0.65,
        speedDrag: 0.1,
      } satisfies TerrainProfile,
      sand: {
        accelerationFactor: 0.62,
        rollingDrag: 0.8,
        speedDrag: 0.14,
      } satisfies TerrainProfile,
      // Low rolling resistance lets a stopped car reverse; speedDrag provides water drag.
      water: {
        accelerationFactor: 0.55,
        rollingDrag: 0.2,
        speedDrag: 0.85,
      } satisfies TerrainProfile,
    },
  },
  cruise: { speed: 12.5, lookAhead: 15 },
  physics: {
    mass: 1050,
    substeps: 2,
    // Dimensionless friction coefficients: lateral acceleration is capped at mu * g.
    mu: { asphalt: 1.1, grass: 0.55, sand: 0.35, water: 0.2 },
    yawResponse: 14,
    suspension: { stiffness: 95, damping: 14, pitch: 0.009, roll: 0.009, maxAngle: 0.09 },
  },
  lighting: { environment: 0.3, headlight: 110, streetlight: 105, streetlightSlots: 4 },
  ocean: {
    sunPosition: [2200, 520, 3000],
    deepColor: '#224e60',
    shallowColor: '#518e87',
    roughness: 0.28,
    normalScale: 0.4,
    reflectionIntensity: 0.72,
    sunRadiance: 35,
    waveStrength: 1,
    standardSegments: 1024,
    ecoSegments: 512,
  },
  shadows: { distance: 220, mapSize: 1024, intensity: 0.72, direction: [150, 250, 180] },
  events: { first: [20, 40], interval: [60, 120], retry: 5, ahead: [180, 300] },
  palette: {
    road: '#717b79',
    line: '#ebe4cb',
    land: '#909d7a',
    sand: '#d9c8a5',
    sea: '#6d9e9e',
    pine: '#53776c',
    trunk: '#837b65',
  },
} as const;
export type Quality = 'standard' | 'eco';
export type CameraMode = 'chase' | 'cockpit';

/** Ordered top to bottom. Both analytical grounding and visible terrain use these bands. */
export const SURFACE_BANDS = [
  {
    name: 'road',
    left: -CONFIG.road.width / 2,
    right: CONFIG.road.width / 2,
    height: CONFIG.surface.road,
    color: CONFIG.palette.road,
    shape: 'strip',
  },
  {
    name: 'shoulder',
    left: -CONFIG.surface.shoulderHalfWidth,
    right: CONFIG.surface.shoulderHalfWidth,
    height: CONFIG.surface.shoulder,
    color: '#c3bba2',
    shape: 'strip',
  },
  {
    name: 'land',
    left: -Infinity,
    right: CONFIG.surface.landEdge,
    height: CONFIG.surface.land,
    color: CONFIG.palette.land,
    shape: 'island',
  },
  {
    name: 'sand',
    left: CONFIG.surface.landEdge,
    right: CONFIG.surface.sandEdge,
    height: CONFIG.surface.sand,
    color: CONFIG.palette.sand,
    shape: 'island',
  },
  {
    name: 'beach',
    left: CONFIG.surface.sandEdge,
    right: CONFIG.surface.shallowsEdge,
    height: CONFIG.surface.sand,
    endHeight: CONFIG.surface.shallows,
    color: '#acb3a0',
    shape: 'strip',
  },
  {
    name: 'seabed',
    left: CONFIG.surface.shallowsEdge,
    right: Infinity,
    height: CONFIG.surface.shallows,
    color: '#9bbab1',
    shape: 'island',
  },
] as const;

export function surfaceHeight(offset: number): number {
  for (const band of SURFACE_BANDS) {
    if (offset < band.left || offset > band.right) continue;
    if ('endHeight' in band)
      return (
        band.height +
        ((band.endHeight - band.height) * (offset - band.left)) / (band.right - band.left)
      );
    return band.height;
  }
  return CONFIG.surface.shallows;
}
