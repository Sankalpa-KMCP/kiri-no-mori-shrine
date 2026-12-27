import { clamp, fbm2D, smoothstep } from '../utils/Noise';

export type BiomeType =
  | 'shrine_sanctuary'
  | 'cedar_forest'
  | 'bamboo_valley'
  | 'maple_grove'
  | 'alpine_peaks';

export interface BiomeSample {
  biome: BiomeType;
  moisture: number;
  temperature: number;
  trailMask: number;
  riverMask: number;
  pondMask: number;
}

export const OUTER_WATER_LEVEL = 5.2;

/**
 * Deterministic sinuous mountain pilgrimage trails radiating outward from the
 * core sanctuary along cardinal & diagonal mountain ridges.
 * Returns [0, 1] mask (1 = trail center).
 */
export function getMountainTrailMask(wx: number, wz: number): number {
  const r = Math.hypot(wx, wz);
  if (r < 95) return 0;

  // North-South winding mountain trail (x oscillates gently with z)
  const nsCenter = Math.sin(wz * 0.0045) * 65 + Math.cos(wz * 0.011) * 18;
  const dNS = Math.abs(wx - nsCenter);

  // East-West winding mountain trail (z oscillates gently with x)
  const ewCenter = Math.sin(wx * 0.0042 + 1.1) * 58 + Math.cos(wx * 0.0105) * 16;
  const dEW = Math.abs(wz - ewCenter);

  const minDist = Math.min(dNS, dEW);
  const fadeIn = smoothstep(95, 135, r);
  return (1.0 - smoothstep(2.0, 4.8, minDist)) * fadeIn;
}

/**
 * Deterministic winding mountain river channels carved through the outer 64 km² world.
 * Returns [0, 1] mask (1 = deepest channel center).
 */
export function getOuterRiverMask(wx: number, wz: number): number {
  const r = Math.hypot(wx, wz);
  if (r < 145) return 0;

  // Primary East-side alpine river flowing north-to-south
  const river1X = 310 + Math.sin(wz * 0.0028) * 160 + Math.cos(wz * 0.0072) * 42;
  const d1 = Math.abs(wx - river1X);

  // Secondary West-side valley stream flowing east-to-west
  const river2Z = -340 + Math.sin(wx * 0.0025 + 0.8) * 150 + Math.cos(wx * 0.0068) * 38;
  const d2 = Math.abs(wz - river2Z);

  const dMin = Math.min(d1, d2);
  const fadeIn = smoothstep(145, 210, r);
  return (1.0 - smoothstep(7.5, 38.0, dMin)) * fadeIn;
}

/**
 * Deterministic scattered natural mountain ponds in sheltered outer basins.
 */
export function getOuterPondMask(wx: number, wz: number): number {
  const r = Math.hypot(wx, wz);
  if (r < 170) return 0;
  const basin = fbm2D(wx * 0.0038 + 19.4, wz * 0.0038 - 11.2, 3, 2.0, 0.5, 907);
  if (basin < 0.72) return 0;
  return smoothstep(0.72, 0.82, basin) * smoothstep(170, 230, r);
}

/**
 * Classifies the deterministic biome at any world (x, z, elevation) coordinate.
 */
export function sampleBiome(wx: number, wz: number, elevation: number): BiomeSample {
  const r = Math.hypot(wx, wz);
  const trailMask = getMountainTrailMask(wx, wz);
  const riverMask = getOuterRiverMask(wx, wz);
  const pondMask = getOuterPondMask(wx, wz);

  if (r < 128) {
    return {
      biome: 'shrine_sanctuary',
      moisture: 0.65,
      temperature: 0.5,
      trailMask: 0,
      riverMask: 0,
      pondMask: 0,
    };
  }

  const moisture = clamp(
    fbm2D(wx * 0.0014 + 5.7, wz * 0.0014 - 3.2, 3, 2.0, 0.5, 401) + riverMask * 0.35 + pondMask * 0.3,
    0,
    1
  );
  const temperature = clamp(
    fbm2D(wx * 0.0016 - 8.1, wz * 0.0016 + 6.4, 3, 2.0, 0.5, 523) - smoothstep(26, 48, elevation) * 0.45,
    0,
    1
  );

  let biome: BiomeType = 'cedar_forest';
  if (elevation > 33.5) {
    biome = 'alpine_peaks';
  } else if (elevation < 19.5 && moisture > 0.54) {
    biome = 'bamboo_valley';
  } else if (temperature > 0.52) {
    biome = 'maple_grove';
  }

  return { biome, moisture, temperature, trailMask, riverMask, pondMask };
}
