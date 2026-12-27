import * as THREE from 'three';
import { SurfaceType, WalkableZone } from '../types';
import { TextureLibrary } from '../textures/ProceduralTextures';
import { clamp, fbm2D, lerp, smoothstep } from '../utils/Noise';

/**
 * Vast, interconnected Japanese mountain sanctuary terrain (440m x 440m):
 * - South: Monzen-machi Mountain Village (Tea Inn, Omamori Shop, Cypress Bathhouse, Well Square)
 * - Center: Grand Entrance Torii -> Arched Koi Bridge -> Winding Senbon Torii Stairs -> Courtyard & Enterable Haiden
 * - West: Bamboo Corridor -> Waterfall & Teahouse -> Hot Spring Ravine (Rotenburo) -> Enterable Zen Hermitage (Sōan)
 * - East: Inari Fox Grove -> Enterable Treasure Hall (Hōmotsuden) -> Zen Rock Garden (Karesansui) -> Mountain Bell Tower (Shōrō)
 * - North: Rear Stairs -> Summit Pagoda & Sacred Cedar -> Alpine Sky-Staircase -> Cloud-Peak Enterable Inner Sanctuary (Honden)
 */

export const WORLD_SIZE = 440;
export const WATER_LEVEL = 0.55;
export const BRIDGE_Z_SOUTH = 27.5;
export const BRIDGE_Z_NORTH = 16.5;
export const BRIDGE_HALF_WIDTH = 1.75;
export const STAIR_Z_START = 13.5;
export const STAIR_Z_END = -16.5;

export const VILLAGE_Y = 0.25;
export const LOWER_Y = 1.35;
export const COURTYARD_Y = 13.35;
export const TEAHOUSE_Y = 2.65;
export const ONSEN_Y = 6.8;
export const HERMITAGE_Y = 8.4;
export const INARI_Y = 14.65;
export const TREASURE_Y = 16.4;
export const ZEN_Y = 14.2;
export const BELL_Y = 18.6;
export const SUMMIT_Y = 20.2;
export const PEAK_Y = 30.6;

export const REAR_STAIR_Z_START = -34.0;
export const REAR_STAIR_Z_END = -47.5;
export const SKY_STAIR_Z_START = -64.5;
export const SKY_STAIR_Z_END = -88.5;

// Registry for elevated enterable interior floors, verandas, and entrance stair ramps
const walkableZones: WalkableZone[] = [];

export function clearWalkableZones(): void {
  walkableZones.length = 0;
}

export function registerWalkableZone(zone: WalkableZone): void {
  walkableZones.push(zone);
}

export function getPathCenterX(z: number): number {
  if (z >= STAIR_Z_START) return 0;
  if (z <= STAIR_Z_END) return 0;
  const t = (STAIR_Z_START - z) / (STAIR_Z_START - STAIR_Z_END);
  return 4.2 * Math.sin(t * Math.PI * 2) * Math.sin(t * Math.PI);
}

export function getPathTangentAngle(z: number): number {
  const eps = 0.15;
  const x0 = getPathCenterX(z + eps);
  const x1 = getPathCenterX(z - eps);
  return Math.atan2(x1 - x0, -2 * eps);
}

export function getPathElevation(z: number): number {
  if (z >= 48) {
    const t = clamp((z - 48) / 14, 0, 1);
    return lerp(LOWER_Y - 0.22, VILLAGE_Y, smoothstep(0, 1, t));
  }
  if (z >= STAIR_Z_START) {
    const clearingT = clamp((z - BRIDGE_Z_SOUTH) / 26, 0, 1);
    return LOWER_Y - clearingT * 0.25;
  }
  if (z <= STAIR_Z_END) {
    return COURTYARD_Y;
  }
  const t = (STAIR_Z_START - z) / (STAIR_Z_START - STAIR_Z_END);
  const eased = lerp(t, smoothstep(0, 1, t), 0.28);
  return lerp(LOWER_Y, COURTYARD_Y, eased);
}

export function getRearStairCenterX(z: number): number {
  const t = clamp((REAR_STAIR_Z_START - z) / (REAR_STAIR_Z_START - REAR_STAIR_Z_END), 0, 1);
  return lerp(10.5, 5.2, smoothstep(0, 1, t));
}

export function getRearStairElevation(z: number): number {
  const t = clamp((REAR_STAIR_Z_START - z) / (REAR_STAIR_Z_START - REAR_STAIR_Z_END), 0, 1);
  const eased = lerp(t, smoothstep(0, 1, t), 0.25);
  return lerp(COURTYARD_Y, SUMMIT_Y, eased);
}

export function getSkyStairElevation(z: number): number {
  const t = clamp((SKY_STAIR_Z_START - z) / (SKY_STAIR_Z_START - SKY_STAIR_Z_END), 0, 1);
  const eased = lerp(t, smoothstep(0, 1, t), 0.22);
  return lerp(SUMMIT_Y, PEAK_Y, eased);
}

export function getWestTrailCenterZ(x: number): number {
  const t = clamp((-3.2 - x) / (-3.2 - -21.5), 0, 1);
  return lerp(14.6, 12.4, smoothstep(0, 1, t)) + Math.sin(t * Math.PI) * 1.1;
}

export function getWestTrailElevation(x: number): number {
  const t = clamp((-3.2 - x) / (-3.2 - -21.5), 0, 1);
  return lerp(LOWER_Y, TEAHOUSE_Y, smoothstep(0, 1, t));
}

export function getWestOnsenTrailCenterZ(x: number): number {
  const t = clamp((-23.0 - x) / (-23.0 - -54.0), 0, 1);
  return lerp(12.2, 20.0, smoothstep(0, 1, t)) - Math.sin(t * Math.PI) * 2.2;
}

export function getWestOnsenTrailElevation(x: number): number {
  const t = clamp((-23.0 - x) / (-23.0 - -54.0), 0, 1);
  return lerp(TEAHOUSE_Y, ONSEN_Y, smoothstep(0, 1, t));
}

export function getEastTrailCenterZ(x: number): number {
  const t = clamp((x - 13.5) / (26.5 - 13.5), 0, 1);
  return lerp(-22.5, -22.0, t) + Math.sin(t * Math.PI) * 1.4;
}

export function getEastTrailElevation(x: number): number {
  const t = clamp((x - 13.5) / (26.5 - 13.5), 0, 1);
  return lerp(COURTYARD_Y, INARI_Y, smoothstep(0, 1, t));
}

export function getEastTreasureTrailCenterZ(x: number): number {
  const t = clamp((x - 29.0) / (56.0 - 29.0), 0, 1);
  return -22.0 + Math.sin(t * Math.PI) * 2.2;
}

export function getEastTreasureTrailElevation(x: number): number {
  const t = clamp((x - 29.0) / (56.0 - 29.0), 0, 1);
  return lerp(INARI_Y, TREASURE_Y, smoothstep(0, 1, t));
}

export function getBridgeDeckHeight(x: number, z: number): number | null {
  if (z < BRIDGE_Z_NORTH - 0.5 || z > BRIDGE_Z_SOUTH + 0.5) return null;
  if (Math.abs(x) > BRIDGE_HALF_WIDTH + 0.15) return null;
  const u = clamp((BRIDGE_Z_SOUTH - z) / (BRIDGE_Z_SOUTH - BRIDGE_Z_NORTH), 0, 1);
  return LOWER_Y + Math.sin(u * Math.PI) * 1.55;
}

export function getPondMask(x: number, z: number): number {
  const cx = 2.4;
  const cz = 22.0;
  const dx = (x - cx) / 13.5;
  const dz = (z - cz) / 5.4;
  const angle = Math.atan2(dz, dx);
  const lobe = 1.0 + 0.12 * Math.sin(angle * 2.0 + 0.6) + 0.08 * Math.cos(angle * 3.0 - 0.4);
  const dist = Math.sqrt(dx * dx + dz * dz) / lobe;
  const mainPond = 1.0 - smoothstep(0.62, 1.04, dist);

  const pdx = (x + 24.5) / 5.2;
  const pdz = (z - 20.8) / 4.2;
  const plungePool = 1.0 - smoothstep(0.55, 1.05, Math.sqrt(pdx * pdx + pdz * pdz));

  let stream = 0;
  if (x >= -24.5 && x <= -8.0) {
    const streamZ = 21.0 + Math.sin(x * 0.28) * 1.25;
    stream = (1.0 - smoothstep(1.3, 2.8, Math.abs(z - streamZ))) * 0.85;
  }

  return Math.max(mainPond, plungePool, stream);
}

export function getVillageMask(x: number, z: number): number {
  const dx = Math.abs(x) / 26.5;
  const dz = Math.abs(z - 80.0) / 26.5;
  const d = Math.max(dx, dz) * 0.78 + Math.sqrt(dx * dx + dz * dz) * 0.22;
  return 1.0 - smoothstep(0.75, 1.15, d);
}

export function getCourtyardMask(x: number, z: number): number {
  const dx = Math.abs(x) / 16.5;
  const dz = Math.abs(z + 29.0) / 13.2;
  const boxDist = Math.max(dx, dz) * 0.72 + Math.sqrt(dx * dx + dz * dz) * 0.28;
  return 1.0 - smoothstep(0.76, 1.15, boxDist);
}

export function getTeahouseMask(x: number, z: number): number {
  const dx = (x + 21.5) / 6.2;
  const dz = (z - 12.0) / 5.4;
  return 1.0 - smoothstep(0.65, 1.15, Math.sqrt(dx * dx + dz * dz));
}

export function getOnsenMask(x: number, z: number): number {
  const dx = (x + 56.0) / 13.0;
  const dz = (z - 20.0) / 11.5;
  return 1.0 - smoothstep(0.68, 1.18, Math.sqrt(dx * dx + dz * dz));
}

export function getHermitageMask(x: number, z: number): number {
  const dx = (x + 60.0) / 11.0;
  const dz = (z + 2.0) / 10.5;
  return 1.0 - smoothstep(0.68, 1.18, Math.sqrt(dx * dx + dz * dz));
}

export function getInariMask(x: number, z: number): number {
  const dx = (x - 26.8) / 7.2;
  const dz = (z + 22.0) / 6.8;
  return 1.0 - smoothstep(0.68, 1.18, Math.sqrt(dx * dx + dz * dz));
}

export function getTreasureMask(x: number, z: number): number {
  const dx = (x - 58.0) / 11.5;
  const dz = (z + 22.0) / 10.5;
  return 1.0 - smoothstep(0.68, 1.18, Math.sqrt(dx * dx + dz * dz));
}

export function getZenGardenMask(x: number, z: number): number {
  const dx = (x - 56.0) / 11.5;
  const dz = (z - 4.0) / 10.5;
  return 1.0 - smoothstep(0.68, 1.18, Math.sqrt(dx * dx + dz * dz));
}

export function getBellTowerMask(x: number, z: number): number {
  const dx = (x - 52.0) / 9.0;
  const dz = (z + 46.0) / 9.0;
  return 1.0 - smoothstep(0.66, 1.16, Math.sqrt(dx * dx + dz * dz));
}

export function getSummitMask(x: number, z: number): number {
  const dx = Math.abs(x) / 17.5;
  const dz = Math.abs(z + 56.5) / 9.8;
  const boxDist = Math.max(dx, dz) * 0.72 + Math.sqrt(dx * dx + dz * dz) * 0.28;
  return 1.0 - smoothstep(0.74, 1.16, boxDist);
}

export function getPeakMask(x: number, z: number): number {
  const dx = Math.abs(x) / 21.0;
  const dz = Math.abs(z + 105.0) / 16.5;
  const boxDist = Math.max(dx, dz) * 0.72 + Math.sqrt(dx * dx + dz * dz) * 0.28;
  return 1.0 - smoothstep(0.74, 1.16, boxDist);
}

/**
 * Continuous terrain height at any world (x, z).
 */
export function getTerrainHeight(x: number, z: number): number {
  // Base grand mountain slope rising from south village (+Z) up to northern alpine peak (-Z)
  const hillT = clamp((36 - z) / 72, 0, 2.8);
  let h = VILLAGE_Y + Math.pow(Math.max(0, hillT), 1.15) * 16.0;

  // Outer valley mountain ridges framing far east/west flanks and behind the alpine peak
  const valleyDist = Math.max(0, Math.abs(x) - 72) / 68;
  h += valleyDist * valleyDist * 26.0;

  if (z < -122) {
    const backT = (-122 - z) / 55;
    h += backT * backT * 34.0;
  }

  // Dramatic rocky cliff behind the west waterfall (-32, 21)
  const cliffDx = (x + 33.5) / 7.5;
  const cliffDz = (z - 21.5) / 8.5;
  const cliffMask = 1.0 - smoothstep(0.45, 1.15, Math.sqrt(cliffDx * cliffDx + cliffDz * cliffDz));
  if (cliffMask > 0) {
    h = lerp(h, 11.8, cliffMask * 0.92);
  }

  // Multi-octave organic mountain undulation
  const macroNoise = (fbm2D(x * 0.02 + 11.3, z * 0.02 - 7.1, 4, 2.0, 0.5, 42) - 0.5) * 7.2;
  const detailNoise = (fbm2D(x * 0.08 - 3.7, z * 0.08 + 5.2, 3, 2.0, 0.5, 99) - 0.5) * 1.05;
  h += macroNoise + detailNoise;

  // 1. South Mountain Village Plateau (Monzen-machi)
  const villMask = getVillageMask(x, z);
  if (villMask > 0) {
    h = lerp(h, VILLAGE_Y + detailNoise * 0.1, villMask);
  }

  // 2. Lower Forest Clearing around Grand Torii
  const clearingDx = Math.abs(x) / 14.0;
  const clearingDz = Math.abs(z - 39.0) / 11.5;
  const clearingMask = 1.0 - smoothstep(0.65, 1.15, Math.sqrt(clearingDx * clearingDx + clearingDz * clearingDz));
  if (clearingMask > 0) {
    const targetClearing = LOWER_Y - clamp((z - BRIDGE_Z_SOUTH) / 26, 0, 1) * 0.25 + detailNoise * 0.14;
    h = lerp(h, targetClearing, clearingMask);
  }

  // 3. Main Pilgrimage Path (South Village Avenue -> Grand Torii -> Winding Stairs)
  if (z <= 106 && z >= STAIR_Z_END - 2) {
    const px = getPathCenterX(z);
    const distFromPath = Math.abs(x - px);
    const pathHalfW = z > 48 ? 4.2 : z < STAIR_Z_START ? 3.2 : 3.6;
    const pathMask = 1.0 - smoothstep(pathHalfW, pathHalfW + 5.5, distFromPath);
    if (pathMask > 0) {
      const targetY = getPathElevation(z);
      const endFade = smoothstep(108, 102, z) * smoothstep(STAIR_Z_END - 3, STAIR_Z_END, z);
      h = lerp(h, targetY, pathMask * endFade);
    }
  }

  // 4. West Bamboo Trail -> Teahouse -> Hot Spring Ravine -> Monk's Hermitage
  if (x <= -2.0 && x >= -23.0) {
    const dTrail = Math.abs(z - getWestTrailCenterZ(x));
    const tMask = 1.0 - smoothstep(1.9, 4.4, dTrail);
    if (tMask > 0) {
      const endFade = smoothstep(-1.5, -4.0, x) * smoothstep(-23.5, -20.5, x);
      h = lerp(h, getWestTrailElevation(x), tMask * endFade);
    }
  }
  const teaMask = getTeahouseMask(x, z);
  if (teaMask > 0) h = lerp(h, TEAHOUSE_Y, teaMask);

  if (x <= -22.5 && x >= -56.0) {
    const dOnsenT = Math.abs(z - getWestOnsenTrailCenterZ(x));
    const oMask = 1.0 - smoothstep(2.0, 5.2, dOnsenT);
    if (oMask > 0) {
      const endFade = smoothstep(-21.5, -25.0, x) * smoothstep(-57.0, -53.0, x);
      h = lerp(h, getWestOnsenTrailElevation(x), oMask * endFade);
    }
  }
  const onsenMask = getOnsenMask(x, z);
  if (onsenMask > 0) h = lerp(h, ONSEN_Y, onsenMask);

  // Trail from Hot Springs (-56, 20) north to Zen Monk's Hermitage (-60, -2)
  if (z <= 20.5 && z >= -2.5) {
    const t = clamp((20.0 - z) / 22.0, 0, 1);
    const tx = lerp(-56.0, -60.0, smoothstep(0, 1, t));
    const dH = Math.abs(x - tx);
    const hMask = 1.0 - smoothstep(2.0, 4.8, dH);
    if (hMask > 0) {
      h = lerp(h, lerp(ONSEN_Y, HERMITAGE_Y, smoothstep(0, 1, t)), hMask);
    }
  }
  const hermMask = getHermitageMask(x, z);
  if (hermMask > 0) h = lerp(h, HERMITAGE_Y, hermMask);

  // 5. Main Shrine Courtyard Plateau
  const courtMask = getCourtyardMask(x, z);
  if (courtMask > 0) h = lerp(h, COURTYARD_Y, courtMask);

  // 6. East Trails: Inari Grove -> Treasure Hall -> Zen Garden & Bell Tower
  if (x >= 12.5 && x <= 28.0) {
    const dTrail = Math.abs(z - getEastTrailCenterZ(x));
    const tMask = 1.0 - smoothstep(1.9, 4.4, dTrail);
    if (tMask > 0) {
      const endFade = smoothstep(12.0, 14.5, x) * smoothstep(28.5, 25.5, x);
      h = lerp(h, getEastTrailElevation(x), tMask * endFade);
    }
  }
  const inariMask = getInariMask(x, z);
  if (inariMask > 0) h = lerp(h, INARI_Y, inariMask);

  if (x >= 28.0 && x <= 57.5) {
    const dTr = Math.abs(z - getEastTreasureTrailCenterZ(x));
    const trMask = 1.0 - smoothstep(2.0, 5.2, dTr);
    if (trMask > 0) {
      const endFade = smoothstep(27.0, 30.5, x) * smoothstep(58.5, 55.0, x);
      h = lerp(h, getEastTreasureTrailElevation(x), trMask * endFade);
    }
  }
  const treasMask = getTreasureMask(x, z);
  if (treasMask > 0) h = lerp(h, TREASURE_Y, treasMask);

  // South branch from Treasure Hall (58, -22) -> Zen Rock Garden (56, 4)
  if (z >= -22.5 && z <= 4.5) {
    const t = clamp((z + 22.0) / 26.0, 0, 1);
    const tx = lerp(58.0, 56.0, smoothstep(0, 1, t));
    const dZ = Math.abs(x - tx);
    const zMask = 1.0 - smoothstep(2.0, 4.8, dZ);
    if (zMask > 0) {
      h = lerp(h, lerp(TREASURE_Y, ZEN_Y, smoothstep(0, 1, t)), zMask);
    }
  }
  const zenMask = getZenGardenMask(x, z);
  if (zenMask > 0) h = lerp(h, ZEN_Y, zenMask);

  // North branch from Treasure Hall (58, -22) -> Mountain Bell Tower (52, -46)
  if (z <= -21.5 && z >= -46.5) {
    const t = clamp((-22.0 - z) / 24.0, 0, 1);
    const tx = lerp(58.0, 52.0, smoothstep(0, 1, t));
    const dB = Math.abs(x - tx);
    const bMask = 1.0 - smoothstep(2.0, 4.8, dB);
    if (bMask > 0) {
      h = lerp(h, lerp(TREASURE_Y, BELL_Y, smoothstep(0, 1, t)), bMask);
    }
  }
  const bellMask = getBellTowerMask(x, z);
  if (bellMask > 0) h = lerp(h, BELL_Y, bellMask);

  // 7. Rear Staircase -> North Summit Pagoda Plateau
  if (z <= REAR_STAIR_Z_START + 2 && z >= REAR_STAIR_Z_END - 2) {
    const dRear = Math.abs(x - getRearStairCenterX(z));
    const rMask = 1.0 - smoothstep(2.2, 5.2, dRear);
    if (rMask > 0) {
      const endFade =
        smoothstep(REAR_STAIR_Z_START + 2.5, REAR_STAIR_Z_START - 0.5, z) *
        smoothstep(REAR_STAIR_Z_END - 2.5, REAR_STAIR_Z_END + 0.5, z);
      h = lerp(h, getRearStairElevation(z), rMask * endFade);
    }
  }
  const summitMask = getSummitMask(x, z);
  if (summitMask > 0) h = lerp(h, SUMMIT_Y, summitMask);

  // 8. Alpine Sky-Staircase -> Cloud-Peak Inner Sanctuary (Honden)
  if (z <= SKY_STAIR_Z_START + 2 && z >= SKY_STAIR_Z_END - 2) {
    const dSky = Math.abs(x);
    const sMask = 1.0 - smoothstep(2.6, 6.2, dSky);
    if (sMask > 0) {
      const endFade =
        smoothstep(SKY_STAIR_Z_START + 2.5, SKY_STAIR_Z_START - 0.5, z) *
        smoothstep(SKY_STAIR_Z_END - 2.5, SKY_STAIR_Z_END + 0.5, z);
      h = lerp(h, getSkyStairElevation(z), sMask * endFade);
    }
  }
  const peakMask = getPeakMask(x, z);
  if (peakMask > 0) h = lerp(h, PEAK_Y, peakMask);

  // 9. Carve Koi Pond, Mountain Stream & Waterfall Plunge Pool basin
  const pondMask = getPondMask(x, z);
  if (pondMask > 0) {
    const bedNoise = (fbm2D(x * 0.2, z * 0.2, 2, 2.0, 0.5, 777) - 0.5) * 0.22;
    h = lerp(h, -1.15 + bedNoise, pondMask);
  }

  return h;
}

/**
 * Exact walkable height including arched bridge, elevated enterable building floors,
 * entrance stair ramps, and continuous mountain terrain.
 */
export function getWalkHeight(x: number, z: number): number {
  const bridgeY = getBridgeDeckHeight(x, z);
  if (bridgeY !== null) {
    return bridgeY;
  }

  let bestY = getTerrainHeight(x, z);
  for (const zone of walkableZones) {
    if (x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ) {
      const zy = zone.getY(x, z);
      if (zy > bestY) {
        bestY = zy;
      }
    }
  }
  return bestY;
}

export function getSurfaceType(x: number, z: number): SurfaceType {
  if (getBridgeDeckHeight(x, z) !== null) return 'wood';
  for (const zone of walkableZones) {
    if (x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ) {
      return zone.surface;
    }
  }
  if (getTeahouseMask(x, z) > 0.72) return 'wood';
  if (
    getCourtyardMask(x, z) > 0.65 ||
    getSummitMask(x, z) > 0.68 ||
    getPeakMask(x, z) > 0.68 ||
    getInariMask(x, z) > 0.68 ||
    getZenGardenMask(x, z) > 0.68 ||
    getVillageMask(x, z) > 0.65
  ) {
    if (Math.abs(x) < 2.6 && z > -28 && z < -15) return 'stone';
    return 'gravel';
  }
  if (z <= STAIR_Z_START + 2.5 && z >= STAIR_Z_END - 1 && Math.abs(x - getPathCenterX(z)) < 2.6) {
    return 'stone';
  }
  if (z <= REAR_STAIR_Z_START + 1 && z >= REAR_STAIR_Z_END - 1 && Math.abs(x - getRearStairCenterX(z)) < 2.3) {
    return 'stone';
  }
  if (z <= SKY_STAIR_Z_START + 1 && z >= SKY_STAIR_Z_END - 1 && Math.abs(x) < 2.6) {
    return 'stone';
  }
  return 'earth';
}

export class MountainTerrain {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;

  constructor(textures: TextureLibrary) {
    this.mesh = this.buildMainTerrain(textures);
    this.group.add(this.mesh);
    this.group.add(this.buildDistantMountainRing());
  }

  private buildMainTerrain(textures: TextureLibrary): THREE.Mesh {
    const segments = 144;
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    const mossColor = new THREE.Color('#395229');
    const pineFloorColor = new THREE.Color('#453726');
    const autumnFloorColor = new THREE.Color('#6b3822');
    const gravelColor = new THREE.Color('#9e978a');
    const zenSandColor = new THREE.Color('#c8c1b2');
    const rockColor = new THREE.Color('#494e4b');
    const wetBedColor = new THREE.Color('#222e22');
    const tmpColor = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, getTerrainHeight(x, z));
    }

    geo.computeVertexNormals();
    const normals = geo.attributes.normal as THREE.BufferAttribute;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const ny = normals.getY(i);

      const n1 = fbm2D(x * 0.08 + 4.1, z * 0.08 - 2.3, 3, 2.0, 0.5, 55);
      const n2 = fbm2D(x * 0.05 - 9.2, z * 0.05 + 6.4, 3, 2.0, 0.5, 173);

      tmpColor.copy(pineFloorColor).lerp(mossColor, smoothstep(0.3, 0.68, n1));
      tmpColor.lerp(autumnFloorColor, smoothstep(0.62, 0.85, n2) * 0.38);

      const slopeRock = smoothstep(0.84, 0.58, ny);
      tmpColor.lerp(rockColor, slopeRock * 0.86);

      // Main pilgrimage path & village avenue
      if (z <= 106 && z >= STAIR_Z_END - 1) {
        const dist = Math.abs(x - getPathCenterX(z));
        tmpColor.lerp(gravelColor, (1.0 - smoothstep(2.0, 3.8, dist)) * 0.72);
      }

      // Sky-staircase
      if (z <= SKY_STAIR_Z_START + 1 && z >= SKY_STAIR_Z_END - 1) {
        tmpColor.lerp(gravelColor, (1.0 - smoothstep(2.0, 3.6, Math.abs(x))) * 0.7);
      }

      // Terraced plateaus
      const terraceMask = Math.max(
        getVillageMask(x, z) * 0.72,
        getCourtyardMask(x, z),
        getSummitMask(x, z) * 0.92,
        getPeakMask(x, z) * 0.92,
        getInariMask(x, z) * 0.78,
        getTreasureMask(x, z) * 0.78,
        getBellTowerMask(x, z) * 0.72,
        getHermitageMask(x, z) * 0.65
      );
      if (terraceMask > 0.05) {
        tmpColor.lerp(gravelColor, smoothstep(0.25, 0.75, terraceMask) * 0.82);
      }

      // Pale raked sand in East Zen Rock Garden
      const zenMask = getZenGardenMask(x, z);
      if (zenMask > 0.08) {
        tmpColor.lerp(zenSandColor, smoothstep(0.3, 0.75, zenMask) * 0.9);
      }

      // Wet dark mossy pond bed, stream, and waterfall plunge pool
      const pondMask = getPondMask(x, z);
      if (pondMask > 0.01 || y < WATER_LEVEL + 0.35) {
        const wet = Math.max(pondMask, 1.0 - smoothstep(WATER_LEVEL - 0.1, WATER_LEVEL + 0.4, y));
        tmpColor.lerp(wetBedColor, clamp(wet * 0.88, 0, 1));
      }

      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.MeshStandardMaterial({
      map: textures.forestGround.map,
      normalMap: textures.forestGround.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: textures.forestGround.roughnessMap,
      roughness: 0.94,
      metalness: 0.02,
      vertexColors: true,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.name = 'MountainTerrain';
    return mesh;
  }

  private buildDistantMountainRing(): THREE.Mesh {
    const radialSegs = 96;
    const heightSegs = 12;
    const innerR = 205;
    const outerR = 420;

    const geo = new THREE.RingGeometry(innerR, outerR, radialSegs, heightSegs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const r = Math.sqrt(x * x + z * z);
      const t = clamp((r - innerR) / (outerR - innerR), 0, 1);
      const angle = Math.atan2(z, x);

      const northBias = 0.72 + 0.65 * clamp(-Math.sin(angle), -0.25, 1.0);
      const ridge1 = Math.sin(angle * 5.0 + 0.8) * 0.5 + 0.5;
      const ridge2 = Math.cos(angle * 11.0 - 1.2) * 0.5 + 0.5;
      const noise = fbm2D(x * 0.008, z * 0.008, 4, 2.0, 0.5, 808);

      const peakProfile = Math.sin(t * Math.PI * 0.85);
      const y =
        -6.0 +
        peakProfile * (42.0 + ridge1 * 38.0 + ridge2 * 16.0 + noise * 45.0) * northBias;
      pos.setY(i, y);
    }

    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#23322e'),
      roughness: 0.96,
      metalness: 0.0,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    mesh.name = 'DistantMountains';
    return mesh;
  }
}
