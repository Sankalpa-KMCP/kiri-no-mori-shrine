import { clamp, smoothstep } from '../utils/Noise';

export interface SplinePoint {
  x: number;
  z: number;
}

export interface WorldSpline {
  id: string;
  kind: 'road' | 'trail' | 'river';
  halfWidth: number;
  blendWidth: number;
  points: readonly SplinePoint[];
}

export interface BridgeCrossing {
  id: string;
  x: number;
  z: number;
  yawRad: number;
  length: number;
  width: number;
  roadId: string;
  riverId: string;
}

/**
 * Connected 7-region road, mountain trail, and river spline network.
 * Pure deterministic geometry shared between TerrainMath, ChunkWorker, and Bridge placement.
 */
export const WORLD_SPLINES: readonly WorldSpline[] = [
  // 1. Old Kaidō Highway: Harbor Town -> Lake Kagami -> Kiri-no-Mori -> Kuroki Castle
  {
    id: 'kaido_highway',
    kind: 'road',
    halfWidth: 3.4,
    blendWidth: 7.5,
    points: [
      { x: 1350, z: 2820 },
      { x: 820, z: 2480 },
      { x: 180, z: 2100 },
      { x: -120, z: 1420 },
      { x: 40, z: 680 },
      { x: 0, z: 110 },
      { x: 260, z: -40 },
      { x: 860, z: -180 },
      { x: 1480, z: -240 },
    ],
  },
  // 2. West Pilgrimage Road: Kiri-no-Mori -> Kaze-no-Mura Bamboo Village -> Yamabushi Gorge
  {
    id: 'west_pilgrimage',
    kind: 'road',
    halfWidth: 2.8,
    blendWidth: 6.5,
    points: [
      { x: -110, z: 30 },
      { x: -620, z: -40 },
      { x: -1400, z: -120 },
      { x: -1720, z: -1020 },
      { x: -1850, z: -2100 },
    ],
  },
  // 3. Northern Alpine Trail: Kiri-no-Mori Summit -> Okumiya Summit Shrine
  {
    id: 'alpine_trail',
    kind: 'trail',
    halfWidth: 2.2,
    blendWidth: 5.5,
    points: [
      { x: 0, z: -115 },
      { x: -160, z: -720 },
      { x: 140, z: -1450 },
      { x: -40, z: -2080 },
      { x: 120, z: -2600 },
    ],
  },
  // 4. Lake Kagami Causeway Trail: Lake Shore -> Mizu-no-Miya Island Shrine
  {
    id: 'lake_causeway',
    kind: 'trail',
    halfWidth: 2.4,
    blendWidth: 5.0,
    points: [
      { x: 180, z: 2100 },
      { x: -240, z: 2100 },
      { x: -640, z: 2100 },
    ],
  },
  // 5. Yamabushi River (NW Alpine Gorge -> Bamboo Valley -> Lake Kagami -> Sea)
  {
    id: 'yamabushi_river',
    kind: 'river',
    halfWidth: 10.5,
    blendWidth: 34.0,
    points: [
      { x: -2150, z: -3400 },
      { x: -1620, z: -2200 },
      { x: -1050, z: -980 },
      { x: -820, z: 120 },
      { x: -720, z: 1280 },
      { x: -640, z: 2100 },
      { x: -340, z: 3050 },
      { x: -120, z: 3980 },
    ],
  },
  // 6. Momiji Alpine River (NE Peaks -> Momiji Pass -> East Coast)
  {
    id: 'momiji_river',
    kind: 'river',
    halfWidth: 9.5,
    blendWidth: 32.0,
    points: [
      { x: 1220, z: -3400 },
      { x: 880, z: -1950 },
      { x: 520, z: -640 },
      { x: 580, z: 620 },
      { x: 760, z: 1920 },
      { x: 960, z: 3250 },
      { x: 1080, z: 3980 },
    ],
  },
];

function distToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function sampleSplinesOfKind(wx: number, wz: number, kind: 'road' | 'trail' | 'river'): number {
  let maxMask = 0;
  for (let s = 0; s < WORLD_SPLINES.length; s++) {
    const sp = WORLD_SPLINES[s];
    if (sp.kind !== kind) continue;
    let minD = Infinity;
    const pts = sp.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = distToSegment(wx, wz, pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z);
      if (d < minD) minD = d;
    }
    if (minD < sp.blendWidth) {
      const m = 1.0 - smoothstep(sp.halfWidth, sp.blendWidth, minD);
      if (m > maxMask) maxMask = m;
    }
  }
  return maxMask;
}

/** Returns [0, 1] combined road + pilgrimage trail mask outside the core sanctuary */
export function getNetworkRoadMask(wx: number, wz: number): number {
  const r = Math.hypot(wx, wz);
  if (r < 95) return 0;
  const fade = smoothstep(95, 130, r);
  const road = sampleSplinesOfKind(wx, wz, 'road');
  const trail = sampleSplinesOfKind(wx, wz, 'trail');
  return Math.max(road, trail) * fade;
}

/** Returns [0, 1] carved river valley mask outside the core sanctuary */
export function getNetworkRiverMask(wx: number, wz: number): number {
  const r = Math.hypot(wx, wz);
  if (r < 145) return 0;
  const fade = smoothstep(145, 210, r);
  return sampleSplinesOfKind(wx, wz, 'river') * fade;
}

function segmentIntersection(
  a1: SplinePoint,
  a2: SplinePoint,
  b1: SplinePoint,
  b2: SplinePoint
): { x: number; z: number } | null {
  const dax = a2.x - a1.x;
  const daz = a2.z - a1.z;
  const dbx = b2.x - b1.x;
  const dbz = b2.z - b1.z;
  const denom = dax * dbz - daz * dbx;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((b1.x - a1.x) * dbz - (b1.z - a1.z) * dbx) / denom;
  const u = ((b1.x - a1.x) * daz - (b1.z - a1.z) * dax) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return { x: a1.x + t * dax, z: a1.z + t * daz };
  }
  return null;
}

let cachedBridges: BridgeCrossing[] | null = null;

/**
 * Deterministically computes every road/trail × river bridge crossing across the 7-region network.
 */
export function getBridgeCrossings(): readonly BridgeCrossing[] {
  if (cachedBridges) return cachedBridges;
  const out: BridgeCrossing[] = [];
  const roads = WORLD_SPLINES.filter((s) => s.kind === 'road' || s.kind === 'trail');
  const rivers = WORLD_SPLINES.filter((s) => s.kind === 'river');

  let idx = 1;
  for (const rd of roads) {
    for (const rv of rivers) {
      for (let i = 0; i < rd.points.length - 1; i++) {
        for (let j = 0; j < rv.points.length - 1; j++) {
          const hit = segmentIntersection(rd.points[i], rd.points[i + 1], rv.points[j], rv.points[j + 1]);
          if (hit && Math.hypot(hit.x, hit.z) > 160) {
            const dx = rd.points[i + 1].x - rd.points[i].x;
            const dz = rd.points[i + 1].z - rd.points[i].z;
            const yawRad = Math.atan2(dx, dz);
            out.push({
              id: `bridge_${idx++}`,
              x: hit.x,
              z: hit.z,
              yawRad,
              length: rv.halfWidth * 2.6,
              width: rd.halfWidth * 1.9,
              roadId: rd.id,
              riverId: rv.id,
            });
          }
        }
      }
    }
  }
  cachedBridges = out;
  return out;
}
