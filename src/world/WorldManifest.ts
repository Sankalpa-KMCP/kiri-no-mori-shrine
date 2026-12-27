import { WorldAreaKm2 } from '../types';
import { clamp, smoothstep } from '../utils/Noise';

export type RegionId =
  | 'kiri_no_mori'
  | 'take_no_sato'
  | 'momiji_pass'
  | 'hakurei_peaks'
  | 'yamabushi_gorge'
  | 'lake_kagami'
  | 'shio_no_ura';

export type DistrictKind =
  | 'core_sanctuary'
  | 'bamboo_village'
  | 'castle_ruins'
  | 'summit_shrine'
  | 'cliff_temple'
  | 'floating_torii'
  | 'harbor_town';

export interface RegionDefinition {
  id: RegionId;
  nameJp: string;
  nameEn: string;
  centerX: number;
  centerZ: number;
  radiusMeters: number;
  primaryBiome:
    | 'shrine_sanctuary'
    | 'bamboo_valley'
    | 'maple_grove'
    | 'cedar_forest'
    | 'alpine_peaks'
    | 'lake_basin'
    | 'coastal_shore';
}

export interface DistrictDefinition {
  id: string;
  regionId: RegionId;
  kind: DistrictKind;
  nameJp: string;
  nameEn: string;
  centerX: number;
  centerZ: number;
  terraceY: number;
  flatRadius: number;
  blendRadius: number;
  /** Stream activation distance in meters (0 = always mounted core sanctuary) */
  streamRadius: number;
}

export interface WorldManifest {
  playableAreaKm2: WorldAreaKm2;
  surroundingLandscapeKm2: 256 | 1024;
  cellSizeMeters: number;
  seaLevel: number;
  lakeWaterLevel: number;
  regions: readonly RegionDefinition[];
  districts: readonly DistrictDefinition[];
}

export const SEA_LEVEL = 0.0;
export const LAKE_WATER_LEVEL = 4.2;
export const LAKE_CENTER_X = -640;
export const LAKE_CENTER_Z = 2100;
export const LAKE_RADIUS = 520;
export const LAKE_ISLAND_RADIUS = 88;

export const SEVEN_REGION_MANIFEST: WorldManifest = {
  playableAreaKm2: 64,
  surroundingLandscapeKm2: 256,
  cellSizeMeters: 128,
  seaLevel: SEA_LEVEL,
  lakeWaterLevel: LAKE_WATER_LEVEL,
  regions: [
    {
      id: 'kiri_no_mori',
      nameJp: '霧の森神社',
      nameEn: 'Kiri-no-Mori Sanctuary',
      centerX: 0,
      centerZ: 0,
      radiusMeters: 320,
      primaryBiome: 'shrine_sanctuary',
    },
    {
      id: 'take_no_sato',
      nameJp: '竹の里',
      nameEn: 'Take-no-Sato Bamboo Valley',
      centerX: -1450,
      centerZ: -80,
      radiusMeters: 1300,
      primaryBiome: 'bamboo_valley',
    },
    {
      id: 'momiji_pass',
      nameJp: '紅葉峠',
      nameEn: 'Momiji Highland Pass',
      centerX: 1500,
      centerZ: -200,
      radiusMeters: 1350,
      primaryBiome: 'maple_grove',
    },
    {
      id: 'hakurei_peaks',
      nameJp: '白嶺連峰',
      nameEn: 'Hakurei Alpine Peaks',
      centerX: 160,
      centerZ: -2650,
      radiusMeters: 1600,
      primaryBiome: 'alpine_peaks',
    },
    {
      id: 'yamabushi_gorge',
      nameJp: '山伏峡',
      nameEn: 'Yamabushi Gorge',
      centerX: -1900,
      centerZ: -2150,
      radiusMeters: 1300,
      primaryBiome: 'cedar_forest',
    },
    {
      id: 'lake_kagami',
      nameJp: '鏡湖',
      nameEn: 'Lake Kagami Basin',
      centerX: LAKE_CENTER_X,
      centerZ: LAKE_CENTER_Z,
      radiusMeters: 1200,
      primaryBiome: 'lake_basin',
    },
    {
      id: 'shio_no_ura',
      nameJp: '潮の浦',
      nameEn: 'Shio-no-Ura Coastline',
      centerX: 1350,
      centerZ: 2950,
      radiusMeters: 1500,
      primaryBiome: 'coastal_shore',
    },
  ],
  districts: [
    {
      id: 'core_sanctuary',
      regionId: 'kiri_no_mori',
      kind: 'core_sanctuary',
      nameJp: '霧の森神社',
      nameEn: 'Kiri-no-Mori Sanctuary',
      centerX: 0,
      centerZ: 0,
      terraceY: 13.35,
      flatRadius: 110,
      blendRadius: 160,
      streamRadius: 0,
    },
    {
      id: 'kaze_no_mura',
      regionId: 'take_no_sato',
      kind: 'bamboo_village',
      nameJp: '風の村',
      nameEn: 'Kaze-no-Mura Bamboo Village',
      centerX: -1400,
      centerZ: -120,
      terraceY: 11.5,
      flatRadius: 48,
      blendRadius: 92,
      streamRadius: 440,
    },
    {
      id: 'kuroki_castle',
      regionId: 'momiji_pass',
      kind: 'castle_ruins',
      nameJp: '黒木城跡',
      nameEn: 'Kuroki Castle Ruins',
      centerX: 1480,
      centerZ: -240,
      terraceY: 28.0,
      flatRadius: 46,
      blendRadius: 90,
      streamRadius: 460,
    },
    {
      id: 'okumiya_summit',
      regionId: 'hakurei_peaks',
      kind: 'summit_shrine',
      nameJp: '白嶺奥宮',
      nameEn: 'Okumiya Summit Shrine',
      centerX: 120,
      centerZ: -2600,
      terraceY: 54.0,
      flatRadius: 36,
      blendRadius: 84,
      streamRadius: 480,
    },
    {
      id: 'kakezukuri_temple',
      regionId: 'yamabushi_gorge',
      kind: 'cliff_temple',
      nameJp: '懸造山寺',
      nameEn: 'Kakezukuri Cliff Temple',
      centerX: -1850,
      centerZ: -2100,
      terraceY: 34.0,
      flatRadius: 34,
      blendRadius: 76,
      streamRadius: 460,
    },
    {
      id: 'mizu_no_miya',
      regionId: 'lake_kagami',
      kind: 'floating_torii',
      nameJp: '水の宮',
      nameEn: 'Mizu-no-Miya Island Shrine',
      centerX: LAKE_CENTER_X,
      centerZ: LAKE_CENTER_Z,
      terraceY: LAKE_WATER_LEVEL + 3.2,
      flatRadius: 42,
      blendRadius: 80,
      streamRadius: 520,
    },
    {
      id: 'shio_no_ura_harbor',
      regionId: 'shio_no_ura',
      kind: 'harbor_town',
      nameJp: '潮の浦港',
      nameEn: 'Shio-no-Ura Harbor Town',
      centerX: 1350,
      centerZ: 2820,
      terraceY: 3.4,
      flatRadius: 56,
      blendRadius: 105,
      streamRadius: 480,
    },
  ],
};

export interface RegionalViewpoint {
  regionId: RegionId;
  labelJp: string;
  labelEn: string;
  position: { x: number; y: number; z: number };
  lookAt: { x: number; y: number; z: number };
  hiddenLandmark: { name: string; x: number; z: number };
}

export const REGIONAL_VIEWPOINTS: Record<RegionId, RegionalViewpoint> = {
  kiri_no_mori: {
    regionId: 'kiri_no_mori',
    labelJp: '霧の森神社',
    labelEn: 'Kiri-no-Mori Sanctuary',
    position: { x: 0, y: 3.1, z: 45.2 },
    lookAt: { x: 0, y: 4.2, z: 20.0 },
    hiddenLandmark: { name: 'Eastern Waterfall Grotto', x: 14.5, z: 22.8 },
  },
  take_no_sato: {
    regionId: 'take_no_sato',
    labelJp: '竹の里・風の村',
    labelEn: 'Take-no-Sato Bamboo Village',
    position: { x: -1400, y: 13.4, z: -96 },
    lookAt: { x: -1408, y: 13.8, z: -126 },
    hiddenLandmark: { name: 'Sunken Moss Zen Garden', x: -1440, z: -98 },
  },
  momiji_pass: {
    regionId: 'momiji_pass',
    labelJp: '紅葉峠・黒木城跡',
    labelEn: 'Kuroki Castle Ruins',
    position: { x: 1480, y: 31.2, z: -206 },
    lookAt: { x: 1480, y: 35.5, z: -240 },
    hiddenLandmark: { name: 'Kannon Cliff Cave Altar', x: 1448, z: -264 },
  },
  hakurei_peaks: {
    regionId: 'hakurei_peaks',
    labelJp: '白嶺連峰・奥宮',
    labelEn: 'Hakurei Summit Shrine',
    position: { x: 120, y: 56.2, z: -2572 },
    lookAt: { x: 120, y: 57.5, z: -2606 },
    hiddenLandmark: { name: 'Glacial Meteorite Cairn', x: 150, z: -2626 },
  },
  yamabushi_gorge: {
    regionId: 'yamabushi_gorge',
    labelJp: '山伏峡・懸造山寺',
    labelEn: 'Kakezukuri Cliff Temple',
    position: { x: -1850, y: 36.2, z: -2074 },
    lookAt: { x: -1850, y: 36.8, z: -2102 },
    hiddenLandmark: { name: 'Hermit Meditation Cave', x: -1820, z: -2078 },
  },
  lake_kagami: {
    regionId: 'lake_kagami',
    labelJp: '鏡湖・水の宮',
    labelEn: 'Lake Kagami Floating Torii',
    position: { x: -548, y: 6.66, z: 2100 },
    lookAt: { x: -512, y: 9.8, z: 2100 },
    hiddenLandmark: { name: 'Submerged Stone Torii Cove', x: -608, z: 2142 },
  },
  shio_no_ura: {
    regionId: 'shio_no_ura',
    labelJp: '潮の浦港',
    labelEn: 'Shio-no-Ura Harbor Town',
    position: { x: 1350, y: 7.2, z: 2852 },
    lookAt: { x: 1352, y: 8.5, z: 2816 },
    hiddenLandmark: { name: 'Tide-Pool Sea-Arch Shrine', x: 1396, z: 2856 },
  },
};

/**
 * Resolves the active geographical region for any world (x, z) coordinate.
 */
export function getRegionAt(wx: number, wz: number): RegionDefinition {
  const rOrigin = Math.hypot(wx, wz);
  if (rOrigin < 220) return SEVEN_REGION_MANIFEST.regions[0];

  // Coastal sea belt along far south / southeast
  if (wz > 2600 && wx > 200) return SEVEN_REGION_MANIFEST.regions[6];
  // Lake Kagami caldera basin
  if (Math.hypot(wx - LAKE_CENTER_X, wz - LAKE_CENTER_Z) < 880) return SEVEN_REGION_MANIFEST.regions[5];

  let best = SEVEN_REGION_MANIFEST.regions[1];
  let bestScore = Infinity;
  for (let i = 1; i < SEVEN_REGION_MANIFEST.regions.length; i++) {
    const reg = SEVEN_REGION_MANIFEST.regions[i];
    const normDist = Math.hypot(wx - reg.centerX, wz - reg.centerZ) / reg.radiusMeters;
    if (normDist < bestScore) {
      bestScore = normDist;
      best = reg;
    }
  }
  return best;
}

/**
 * Evaluates smooth district terrace flattening weight [0, 1] and target elevation
 * for outer streamed handcrafted districts (excluding core_sanctuary which uses its own math).
 */
export function sampleOuterDistrictTerrace(wx: number, wz: number): { mask: number; y: number; districtId: string | null } {
  for (let i = 1; i < SEVEN_REGION_MANIFEST.districts.length; i++) {
    const d = SEVEN_REGION_MANIFEST.districts[i];
    const dist = Math.hypot(wx - d.centerX, wz - d.centerZ);
    if (dist < d.blendRadius) {
      const mask = 1.0 - smoothstep(d.flatRadius, d.blendRadius, dist);
      return { mask: clamp(mask, 0, 1), y: d.terraceY, districtId: d.id };
    }
  }
  return { mask: 0, y: 0, districtId: null };
}
