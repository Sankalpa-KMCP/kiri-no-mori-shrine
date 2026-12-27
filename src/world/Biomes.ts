import { clamp, fbm2D, smoothstep } from '../utils/Noise';
import {
  LAKE_CENTER_X,
  LAKE_CENTER_Z,
  LAKE_ISLAND_RADIUS,
  LAKE_RADIUS,
  LAKE_WATER_LEVEL,
  RegionId,
  SEA_LEVEL,
  getRegionAt,
} from './WorldManifest';
import { getNetworkRiverMask, getNetworkRoadMask } from './RoadAndRiverNetwork';

export type BiomeType =
  | 'shrine_sanctuary'
  | 'cedar_forest'
  | 'bamboo_valley'
  | 'maple_grove'
  | 'alpine_peaks'
  | 'lake_basin'
  | 'coastal_shore';

export interface BiomeSample {
  biome: BiomeType;
  regionId: RegionId;
  moisture: number;
  temperature: number;
  trailMask: number;
  riverMask: number;
  pondMask: number;
  lakeMask: number;
  coastSeaMask: number;
}

export const OUTER_WATER_LEVEL = LAKE_WATER_LEVEL;

/**
 * Connected road + pilgrimage trail mask (delegates to the 7-region spline network).
 */
export function getMountainTrailMask(wx: number, wz: number): number {
  return getNetworkRoadMask(wx, wz);
}

/**
 * Connected river channel mask (delegates to Yamabushi & Momiji spline rivers).
 */
export function getOuterRiverMask(wx: number, wz: number): number {
  return getNetworkRiverMask(wx, wz);
}

/**
 * Lake Kagami volcanic caldera basin mask [0, 1] with central shrine island cutout.
 */
export function getLakeKagamiMask(wx: number, wz: number): number {
  const d = Math.hypot(wx - LAKE_CENTER_X, wz - LAKE_CENTER_Z);
  if (d > LAKE_RADIUS + 140) return 0;
  // Irregular volcanic shoreline wobble
  const wobble = (fbm2D(wx * 0.004 + 2.1, wz * 0.004 - 5.3, 3, 2.0, 0.5, 613) - 0.5) * 95;
  const effR = LAKE_RADIUS + wobble;
  const outer = 1.0 - smoothstep(effR - 70, effR + 75, d);
  // Central shrine islet (Mizu-no-Miya) rises cleanly above Lake Kagami
  const islandKeepOut = smoothstep(LAKE_ISLAND_RADIUS - 14, LAKE_ISLAND_RADIUS + 36, d);
  return clamp(outer * islandKeepOut, 0, 1);
}

/**
 * Southern / Southeastern Shio-no-Ura Inland Sea mask [0, 1].
 * Transitions smoothly from rocky/sandy coastline into open coastal sea beyond z > 2920.
 */
export function getCoastalSeaMask(wx: number, wz: number): number {
  const coastNoise =
    Math.sin(wx * 0.0014 + 0.5) * 260 +
    (fbm2D(wx * 0.0018 - 4.2, wz * 0.0018 + 3.1, 3, 2.0, 0.5, 811) - 0.5) * 240;
  // Coastline runs across the far south (z ~ 3050) and sweeps slightly north in the SE
  const coastLineZ = 3080 - smoothstep(400, 2800, wx) * 220 + coastNoise;
  if (wz < coastLineZ - 220) return 0;
  return smoothstep(coastLineZ - 140, coastLineZ + 220, wz);
}

/**
 * Deterministic scattered natural mountain ponds in sheltered outer basins.
 */
export function getOuterPondMask(wx: number, wz: number): number {
  const r = Math.hypot(wx, wz);
  if (r < 170) return 0;
  if (getLakeKagamiMask(wx, wz) > 0.05 || getCoastalSeaMask(wx, wz) > 0.05) return 0;
  const basin = fbm2D(wx * 0.0038 + 19.4, wz * 0.0038 - 11.2, 3, 2.0, 0.5, 907);
  if (basin < 0.73) return 0;
  return smoothstep(0.73, 0.83, basin) * smoothstep(170, 230, r);
}

/**
 * Coherent regional biome classifier combining the 7-region WorldManifest with
 * local elevation, moisture, lakes, rivers, and coastline.
 */
export function sampleBiome(wx: number, wz: number, elevation: number): BiomeSample {
  const r = Math.hypot(wx, wz);
  const region = getRegionAt(wx, wz);
  const trailMask = getMountainTrailMask(wx, wz);
  const riverMask = getOuterRiverMask(wx, wz);
  const lakeMask = getLakeKagamiMask(wx, wz);
  const coastSeaMask = getCoastalSeaMask(wx, wz);
  const pondMask = getOuterPondMask(wx, wz);

  if (r < 128) {
    return {
      biome: 'shrine_sanctuary',
      regionId: 'kiri_no_mori',
      moisture: 0.65,
      temperature: 0.5,
      trailMask: 0,
      riverMask: 0,
      pondMask: 0,
      lakeMask: 0,
      coastSeaMask: 0,
    };
  }

  const moisture = clamp(
    fbm2D(wx * 0.0014 + 5.7, wz * 0.0014 - 3.2, 3, 2.0, 0.5, 401) +
      riverMask * 0.35 +
      lakeMask * 0.4 +
      pondMask * 0.3,
    0,
    1
  );
  const temperature = clamp(
    fbm2D(wx * 0.0016 - 8.1, wz * 0.0016 + 6.4, 3, 2.0, 0.5, 523) -
      smoothstep(28, 56, elevation) * 0.45,
    0,
    1
  );

  let biome: BiomeType = region.primaryBiome;
  if (coastSeaMask > 0.08 || (region.id === 'shio_no_ura' && elevation < SEA_LEVEL + 5.0)) {
    biome = 'coastal_shore';
  } else if (lakeMask > 0.1 || (region.id === 'lake_kagami' && elevation < LAKE_WATER_LEVEL + 4.5)) {
    biome = 'lake_basin';
  } else if (elevation > 38.0) {
    biome = 'alpine_peaks';
  } else if (region.id === 'take_no_sato' || (elevation < 20.0 && moisture > 0.58)) {
    biome = 'bamboo_valley';
  } else if (region.id === 'momiji_pass' || (temperature > 0.56 && elevation < 34.0)) {
    biome = 'maple_grove';
  } else if (region.id === 'yamabushi_gorge') {
    biome = 'cedar_forest';
  }

  return {
    biome,
    regionId: region.id,
    moisture,
    temperature,
    trailMask,
    riverMask,
    pondMask,
    lakeMask,
    coastSeaMask,
  };
}
