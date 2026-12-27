import { SurfaceType, WalkableZone } from '../types';
import { clamp, fbm2D, lerp, smoothstep } from '../utils/Noise';
import {
  OUTER_WATER_LEVEL,
  getCoastalSeaMask,
  getLakeKagamiMask,
  getMountainTrailMask,
  getOuterPondMask,
  getOuterRiverMask,
} from './Biomes';
import { LAKE_WATER_LEVEL, SEA_LEVEL, sampleOuterDistrictTerrace } from './WorldManifest';

/**
 * Pure, engine-agnostic mountain sanctuary terrain mathematics.
 * Reused directly from the original Kiri-no-Mori Shrine design and isolated
 * from PlayCanvas so it can run in unit tests and future Web Workers.
 */

/** Core sanctuary terrain spans [-128, +128] = exact 2×2 128 m streaming cells */
export const CORE_WORLD_SIZE = 256;
export const WATER_LEVEL = 0.55;
export const BRIDGE_Z_SOUTH = 27.5;
export const BRIDGE_Z_NORTH = 16.5;
export const BRIDGE_HALF_WIDTH = 1.75;
export const STAIR_Z_START = 13.5;
export const STAIR_Z_END = -16.5;

export const VILLAGE_Y = 0.25;
export const LOWER_Y = 1.35;
export const COURTYARD_Y = 13.35;
export const SUMMIT_Y = 19.2;
export const TEAHOUSE_Y = 4.6;

interface TaggedWalkableZone {
  owner: string;
  zone: WalkableZone;
}

const walkableZones: TaggedWalkableZone[] = [];

export function clearWalkableZones(): void {
  walkableZones.length = 0;
}

export function registerWalkableZone(zone: WalkableZone, owner = 'core'): void {
  walkableZones.push({ owner, zone });
}

export function removeWalkableZones(owner: string): void {
  for (let i = walkableZones.length - 1; i >= 0; i--) {
    if (walkableZones[i].owner === owner) {
      walkableZones.splice(i, 1);
    }
  }
}

export function getWalkableZoneCount(): number {
  return walkableZones.length;
}

export function getPathCenterX(z: number): number {
  if (z >= STAIR_Z_START || z <= STAIR_Z_END) return 0;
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

export function getBridgeDeckHeight(x: number, z: number): number | null {
  if (z < BRIDGE_Z_NORTH - 0.5 || z > BRIDGE_Z_SOUTH + 0.5) return null;
  if (Math.abs(x) > BRIDGE_HALF_WIDTH + 0.15) return null;
  const u = clamp((BRIDGE_Z_SOUTH - z) / (BRIDGE_Z_SOUTH - BRIDGE_Z_NORTH), 0, 1);
  return LOWER_Y + Math.sin(u * Math.PI) * 1.55;
}

export function getPondMask(x: number, z: number): number {
  const dx = (x - 2.4) / 13.5;
  const dz = (z - 22.0) / 5.4;
  const angle = Math.atan2(dz, dx);
  const lobe = 1.0 + 0.12 * Math.sin(angle * 2.0 + 0.6) + 0.08 * Math.cos(angle * 3.0 - 0.4);
  const dist = Math.sqrt(dx * dx + dz * dz) / lobe;
  return 1.0 - smoothstep(0.62, 1.04, dist);
}

export function getCourtyardMask(x: number, z: number): number {
  const dx = Math.abs(x) / 16.5;
  const dz = Math.abs(z + 29.0) / 13.2;
  const boxDist = Math.max(dx, dz) * 0.72 + Math.sqrt(dx * dx + dz * dz) * 0.28;
  return 1.0 - smoothstep(0.76, 1.15, boxDist);
}

export function getTerrainHeight(x: number, z: number): number {
  const macroNoise = (fbm2D(x * 0.02 + 11.3, z * 0.02 - 7.1, 4, 2.0, 0.5, 42) - 0.5) * 7.2;
  const detailNoise = (fbm2D(x * 0.08 - 3.7, z * 0.08 + 5.2, 3, 2.0, 0.5, 99) - 0.5) * 1.05;

  // Core shrine valley elevation (identical within the 128 m sanctuary)
  const hillT = clamp((36 - z) / 72, 0, 2.8);
  const valleyDist = clamp((Math.abs(x) - 55) / 55, 0, 1.35);
  let coreH = VILLAGE_Y + Math.pow(Math.max(0, hillT), 1.15) * 16.0 + valleyDist * valleyDist * 22.0 + macroNoise + detailNoise;

  // Coherent mountain-to-sea geography beyond the core sanctuary (4–1,024 km²):
  // North: Hakurei Alpine Peaks & Yamabushi Gorge -> Center: Bamboo & Maple Valleys -> South: Lake Kagami & Shio-no-Ura Sea
  const distFromCore = Math.hypot(x, z);
  const outerBlend = smoothstep(105, 165, distFromCore);
  let h = coreH;
  if (outerBlend > 0) {
    // North-to-south regional elevation gradient (Alpine North -> Highland Center -> Coastal South)
    const northAlpine = smoothstep(-500, -2900, z);
    const southCoastSlope = smoothstep(1600, 3150, z);
    const eastHighland = smoothstep(500, 1800, x) * (1.0 - southCoastSlope) * 0.45;

    const ridge1 = fbm2D(x * 0.0018 + 3.1, z * 0.0018 - 4.7, 4, 2.0, 0.5, 311);
    const ridge2 = Math.abs(fbm2D(x * 0.0038 - 8.4, z * 0.0038 + 2.9, 3, 2.0, 0.5, 619) - 0.5) * 2.0;

    let outerH =
      8.0 +
      northAlpine * 42.0 +
      eastHighland * 16.0 -
      southCoastSlope * 10.5 +
      ridge1 * (22.0 + northAlpine * 24.0) +
      (1.0 - ridge2) * (10.0 + northAlpine * 16.0) +
      macroNoise * 0.65 +
      detailNoise;

    // Gentle flattening along connected Kaidō roads & mountain pilgrimage trails
    const trailM = getMountainTrailMask(x, z);
    if (trailM > 0.01) {
      const smoothRoadH = 9.5 + northAlpine * 38.0 - southCoastSlope * 8.0 + ridge1 * 16.0;
      outerH = lerp(outerH, smoothRoadH, trailM * 0.55);
    }

    // Carve Lake Kagami volcanic caldera below LAKE_WATER_LEVEL (keeping central shrine islet above water)
    const lakeM = getLakeKagamiMask(x, z);
    if (lakeM > 0.01) {
      outerH = lerp(outerH, LAKE_WATER_LEVEL - 4.5, lakeM);
    }

    // Carve Yamabushi & Momiji mountain rivers + natural ponds below water level
    const riverM = getOuterRiverMask(x, z);
    if (riverM > 0.01) {
      const riverBedY = lerp(OUTER_WATER_LEVEL - 1.9, SEA_LEVEL - 2.2, southCoastSlope);
      outerH = lerp(outerH, riverBedY, riverM);
    }
    const oPondM = getOuterPondMask(x, z);
    if (oPondM > 0.01) {
      outerH = lerp(outerH, OUTER_WATER_LEVEL - 1.55, oPondM);
    }

    // Blend smooth outer district terraces (Bamboo Village, Castle Ruins, Summit Shrine, Cliff Temple, Island Shrine, Harbor)
    const distTerrace = sampleOuterDistrictTerrace(x, z);
    if (distTerrace.mask > 0.001) {
      outerH = lerp(outerH, distTerrace.y, distTerrace.mask);
    }

    // Drop far southern Shio-no-Ura coastline smoothly beneath SEA_LEVEL = 0.0
    const seaM = getCoastalSeaMask(x, z);
    if (seaM > 0.01) {
      outerH = lerp(outerH, SEA_LEVEL - 5.5, seaM);
    }

    h = lerp(coreH, outerH, outerBlend);
  }

  // Summit Terrace Plateau behind Haiden for Three-Tier Pagoda, Sacred Cedar & Overlook
  const summitDx = Math.abs(x) / 19.5;
  const summitDz = Math.abs(z + 55.5) / 13.5;
  const summitMask = 1.0 - smoothstep(0.68, 1.15, Math.sqrt(summitDx * summitDx + summitDz * summitDz));
  if (summitMask > 0) {
    h = lerp(h, SUMMIT_Y, summitMask);
  }

  // Hillside Viewing Teahouse Terrace overlooking Koi Pond
  const teaDx = Math.abs(x + 21.5) / 6.8;
  const teaDz = Math.abs(z - 12.2) / 6.8;
  const teaMask = 1.0 - smoothstep(0.65, 1.18, Math.sqrt(teaDx * teaDx + teaDz * teaDz));
  if (teaMask > 0) {
    h = lerp(h, TEAHOUSE_Y, teaMask);
  }

  // South Monzen-machi Village Flat Terrace (z = 58..98)
  if (z > 54 && z < 104 && Math.abs(x) < 28) {
    const vx = 1.0 - smoothstep(18, 28, Math.abs(x));
    const vz = smoothstep(54, 61, z) * smoothstep(104, 95, z);
    h = lerp(h, VILLAGE_Y + 0.15, vx * vz * 0.92);
  }

  // Lower Forest Clearing around Grand Torii
  const clearingDx = Math.abs(x) / 14.0;
  const clearingDz = Math.abs(z - 39.0) / 11.5;
  const clearingMask = 1.0 - smoothstep(0.65, 1.15, Math.sqrt(clearingDx * clearingDx + clearingDz * clearingDz));
  if (clearingMask > 0) {
    const targetClearing = LOWER_Y - clamp((z - BRIDGE_Z_SOUTH) / 26, 0, 1) * 0.25 + detailNoise * 0.14;
    h = lerp(h, targetClearing, clearingMask);
  }

  // Main Pilgrimage Path
  if (z <= 58 && z >= STAIR_Z_END - 2) {
    const px = getPathCenterX(z);
    const distFromPath = Math.abs(x - px);
    const pathHalfW = z < STAIR_Z_START ? 3.2 : 3.6;
    const pathMask = 1.0 - smoothstep(pathHalfW, pathHalfW + 5.5, distFromPath);
    if (pathMask > 0) {
      const targetY = getPathElevation(z);
      const endFade = smoothstep(60, 52, z) * smoothstep(STAIR_Z_END - 3, STAIR_Z_END, z);
      h = lerp(h, targetY, pathMask * endFade);
    }
  }

  // Main Shrine Courtyard Plateau
  const courtMask = getCourtyardMask(x, z);
  if (courtMask > 0) {
    h = lerp(h, COURTYARD_Y, courtMask);
  }

  // Carve Koi Pond basin
  const pondMask = getPondMask(x, z);
  if (pondMask > 0) {
    const bedNoise = (fbm2D(x * 0.2, z * 0.2, 2, 2.0, 0.5, 777) - 0.5) * 0.22;
    h = lerp(h, -1.15 + bedNoise, pondMask);
  }

  return h;
}

export function getWalkHeight(x: number, z: number): number {
  const bridgeY = getBridgeDeckHeight(x, z);
  if (bridgeY !== null) {
    return bridgeY;
  }

  let bestY = getTerrainHeight(x, z);
  for (let i = 0; i < walkableZones.length; i++) {
    const zone = walkableZones[i].zone;
    if (x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ) {
      const zy = zone.getY(x, z);
      if (Number.isFinite(zy) && zy > bestY) {
        bestY = zy;
      }
    }
  }
  return bestY;
}

/**
 * Returns the active water surface elevation at (x, z) if the coordinate lies over
 * the Core Koi Pond, Lake Kagami, a carved mountain river/pond, or the Shio-no-Ura Sea,
 * or null if on dry land.
 */
export function getWaterSurfaceAt(x: number, z: number): number | null {
  if (getPondMask(x, z) > 0.12) return WATER_LEVEL;
  if (getLakeKagamiMask(x, z) > 0.08) return LAKE_WATER_LEVEL;
  if (getCoastalSeaMask(x, z) > 0.08) return SEA_LEVEL;
  if (getOuterRiverMask(x, z) > 0.14 || getOuterPondMask(x, z) > 0.14) return OUTER_WATER_LEVEL;
  return null;
}

export function getSurfaceType(x: number, z: number): SurfaceType {
  if (getBridgeDeckHeight(x, z) !== null) return 'wood';
  for (let i = 0; i < walkableZones.length; i++) {
    const zone = walkableZones[i].zone;
    if (x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ) {
      const zy = zone.getY(x, z);
      if (Number.isFinite(zy)) return zone.surface;
    }
  }
  if (getCourtyardMask(x, z) > 0.65) {
    if (Math.abs(x) < 2.6 && z > -28 && z < -15) return 'stone';
    return 'gravel';
  }
  if (z <= STAIR_Z_START + 2.5 && z >= STAIR_Z_END - 1 && Math.abs(x - getPathCenterX(z)) < 2.6) {
    return 'stone';
  }
  return 'earth';
}
