export type RouteId = 'coast' | 'lake';
export type Region =
  'coast' | 'town' | 'forest' | 'lighthouse' | 'cabin' | 'reeds' | 'ridge' | 'dock';
export interface StopDefinition {
  id: string;
  title: string;
  fraction: number;
  offset: number;
  kind: 'coffee' | 'view' | 'dock';
}
export interface RouteDefinition {
  id: RouteId;
  name: string;
  code: string;
  description: string;
  points: readonly (readonly [number, number])[];
  regions: readonly { start: number; end: number; kind: Region }[];
  stops: readonly StopDefinition[];
  dynamicTime: boolean;
  initialHour: number;
}
export const REGION_LABELS: Record<Region, string> = {
  coast: '海岸公路',
  town: '海边小镇',
  forest: '林间公路',
  lighthouse: '灯塔海湾',
  cabin: '木屋咖啡',
  reeds: '芦苇湖岸',
  ridge: '高处望湖',
  dock: '湖畔码头',
};
export const ROUTES: Record<RouteId, RouteDefinition> = {
  coast: {
    id: 'coast',
    name: '黄昏海岸',
    code: 'COASTLINE 01',
    description: '沿着海岸，开一段没有目的地的旅程。把匆忙留在身后，让晚风陪你一会儿。',
    points: [
      [480, 0],
      [405, 260],
      [185, 440],
      [-100, 435],
      [-365, 270],
      [-470, 0],
      [-390, -270],
      [-160, -435],
      [140, -440],
      [400, -255],
    ],
    regions: [
      { start: 0.68, end: 0.86, kind: 'forest' },
      { start: 0.38, end: 0.55, kind: 'town' },
      { start: 0.12, end: 0.27, kind: 'lighthouse' },
    ],
    stops: [],
    dynamicTime: false,
    initialHour: 18.7,
  },
  lake: {
    id: 'lake',
    name: '湖畔林道',
    code: 'LAKESIDE 02',
    description: '穿过树林，沿着湖岸慢慢开。去高处看看水面，再到码头等一场日落。',
    points: [
      [850, 0],
      [720, 325],
      [330, 550],
      [-180, 544],
      [-650, 338],
      [-840, 0],
      [-695, -338],
      [-285, -544],
      [250, -550],
      [710, -319],
    ],
    regions: [
      { start: 0, end: 0.1, kind: 'cabin' },
      { start: 0.1, end: 0.25, kind: 'reeds' },
      { start: 0.25, end: 0.45, kind: 'forest' },
      { start: 0.45, end: 0.6, kind: 'ridge' },
      { start: 0.6, end: 0.8, kind: 'forest' },
      { start: 0.8, end: 1, kind: 'dock' },
    ],
    stops: [
      { id: 'cabin', title: '木屋咖啡', fraction: 0.035, offset: -14, kind: 'coffee' },
      { id: 'ridge', title: '望湖台', fraction: 0.52, offset: -14, kind: 'view' },
      { id: 'dock', title: '码头长椅', fraction: 0.88, offset: -14, kind: 'dock' },
    ],
    dynamicTime: true,
    initialHour: 8,
  },
};
export function routeFromSearch(search: string): RouteDefinition {
  return new URLSearchParams(search).get('route') === 'lake' ? ROUTES.lake : ROUTES.coast;
}
export function routeUrl(href: string, route: RouteId) {
  const url = new URL(href);
  url.searchParams.set('route', route);
  return url.href;
}
