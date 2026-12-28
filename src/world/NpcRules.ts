import { ActiveWeatherType, SeasonType } from '../types';
import { RegionId } from './WorldManifest';

export type NpcRole = 'shrine_attendant' | 'merchant' | 'fisherman' | 'villager' | 'pilgrim';
export type NpcActivity = 'working' | 'strolling' | 'socializing' | 'sheltering' | 'resting';

export interface NpcWaypoint {
  x: number;
  z: number;
  label: string;
}

export interface NpcDefinition {
  id: string;
  name: string;
  titleJp: string;
  role: NpcRole;
  regionId: RegionId;
  settlementName: string;
  /** Waypoint indices: 0 = work, 1 = patrol/stroll, 2 = social plaza, 3 = shelter/building access */
  waypoints: [NpcWaypoint, NpcWaypoint, NpcWaypoint, NpcWaypoint];
  coatColor: [number, number, number];
  trimColor: [number, number, number];
  hasHat: boolean;
  hasStaff: boolean;
}

export interface NpcScheduleState {
  activity: NpcActivity;
  waypointIndex: 0 | 1 | 2 | 3;
  speed: number;
}

export interface NpcDialogueContext {
  season: SeasonType;
  weather: ActiveWeatherType;
  timeHours: number;
  activity: NpcActivity;
  discoveredLandmarks: number;
  observedWildlife: number;
}

/**
 * 12 Named Regional Inhabitants distributed across all 7 regions of Kiri-no-Mori.
 * Each NPC has 4 curated waypoints: [work, stroll, social plaza, shelter/building entrance].
 */
export const REGIONAL_NPCS: readonly NpcDefinition[] = [
  {
    id: 'miko_hana',
    name: 'Hana',
    titleJp: '巫女',
    role: 'shrine_attendant',
    regionId: 'kiri_no_mori',
    settlementName: 'Haiden Courtyard',
    waypoints: [
      { x: 3.5, z: -23.5, label: 'Haiden Courtyard' },
      { x: -3.2, z: -18.5, label: 'Chozuya Pavilion' },
      { x: 0.0, z: 34.0, label: 'Grand Torii Plaza' },
      { x: 2.2, z: -31.2, label: 'Haiden Sanctuary' },
    ],
    coatColor: [0.95, 0.94, 0.92],
    trimColor: [0.78, 0.14, 0.12],
    hasHat: false,
    hasStaff: true,
  },
  {
    id: 'merchant_kenji',
    name: 'Kenji',
    titleJp: '茶屋主人',
    role: 'merchant',
    regionId: 'kiri_no_mori',
    settlementName: 'Monzen-machi Village',
    waypoints: [
      { x: -9.5, z: 68.0, label: 'Matcha Teahouse' },
      { x: 7.5, z: 64.0, label: 'Omamori Stall' },
      { x: 0.0, z: 72.5, label: 'Village Well Square' },
      { x: -11.5, z: 68.5, label: 'Teahouse Eaves' },
    ],
    coatColor: [0.18, 0.28, 0.42],
    trimColor: [0.76, 0.56, 0.24],
    hasHat: false,
    hasStaff: false,
  },
  {
    id: 'villager_yumi',
    name: 'Yumi',
    titleJp: '村人',
    role: 'villager',
    regionId: 'kiri_no_mori',
    settlementName: 'Monzen-machi Village',
    waypoints: [
      { x: 9.0, z: 76.0, label: 'Mountain Onsen' },
      { x: -4.0, z: 54.0, label: 'Torii Approach' },
      { x: 2.2, z: 72.0, label: 'Village Well Square' },
      { x: 10.5, z: 74.5, label: 'Onsen Veranda' },
    ],
    coatColor: [0.36, 0.46, 0.34],
    trimColor: [0.74, 0.38, 0.34],
    hasHat: false,
    hasStaff: false,
  },
  {
    id: 'pilgrim_ren',
    name: 'Ren',
    titleJp: '巡礼者',
    role: 'pilgrim',
    regionId: 'kiri_no_mori',
    settlementName: 'Senbon Torii',
    waypoints: [
      { x: 0.5, z: 24.0, label: 'Koi Pond Bridge' },
      { x: -1.5, z: 42.0, label: 'Grand Entrance Torii' },
      { x: -2.0, z: 71.0, label: 'Monzen-machi Square' },
      { x: -8.0, z: 67.0, label: 'Teahouse Shelter' },
    ],
    coatColor: [0.24, 0.27, 0.34],
    trimColor: [0.68, 0.62, 0.48],
    hasHat: true,
    hasStaff: true,
  },
  {
    id: 'villager_sora',
    name: 'Sora',
    titleJp: '竹職人',
    role: 'villager',
    regionId: 'take_no_sato',
    settlementName: 'Kaze-no-Mura Bamboo Village',
    waypoints: [
      { x: -1192, z: -195, label: 'Bamboo Workshop' },
      { x: -1210, z: -172, label: 'Grove Path' },
      { x: -1200, z: -200, label: 'Village Square' },
      { x: -1195, z: -204, label: 'Workshop Eaves' },
    ],
    coatColor: [0.28, 0.44, 0.30],
    trimColor: [0.62, 0.52, 0.32],
    hasHat: true,
    hasStaff: false,
  },
  {
    id: 'merchant_haru',
    name: 'Haru',
    titleJp: '商人',
    role: 'merchant',
    regionId: 'take_no_sato',
    settlementName: 'Kaze-no-Mura Bamboo Village',
    waypoints: [
      { x: -1208, z: -202, label: 'Bamboo Market Stall' },
      { x: -1188, z: -212, label: 'Lantern Lane' },
      { x: -1198, z: -198, label: 'Village Square' },
      { x: -1212, z: -206, label: 'Market Roof' },
    ],
    coatColor: [0.48, 0.32, 0.20],
    trimColor: [0.82, 0.68, 0.36],
    hasHat: false,
    hasStaff: false,
  },
  {
    id: 'pilgrim_daichi',
    name: 'Daichi',
    titleJp: '旅人',
    role: 'pilgrim',
    regionId: 'momiji_pass',
    settlementName: 'Kuroki Castle Ruins',
    waypoints: [
      { x: 1392, z: -1588, label: 'Castle Keep Terrace' },
      { x: 1412, z: -1610, label: 'Maple Ridge Trail' },
      { x: 1400, z: -1596, label: 'Ruin Courtyard' },
      { x: 1396, z: -1592, label: 'Stone Gatehouse' },
    ],
    coatColor: [0.34, 0.22, 0.20],
    trimColor: [0.76, 0.42, 0.18],
    hasHat: true,
    hasStaff: true,
  },
  {
    id: 'miko_yuki',
    name: 'Yuki',
    titleJp: '奥宮神職',
    role: 'shrine_attendant',
    regionId: 'hakurei_peaks',
    settlementName: 'Okumiya Summit Shrine',
    waypoints: [
      { x: 116, z: -2525, label: 'Okumiya Sanctuary' },
      { x: 124, z: -2542, label: 'Ropeway Summit Deck' },
      { x: 119, z: -2532, label: 'Summit Brazier' },
      { x: 114, z: -2522, label: 'Summit Shrine Hall' },
    ],
    coatColor: [0.94, 0.96, 0.98],
    trimColor: [0.72, 0.16, 0.18],
    hasHat: false,
    hasStaff: true,
  },
  {
    id: 'pilgrim_akira',
    name: 'Akira',
    titleJp: '山伏',
    role: 'pilgrim',
    regionId: 'yamabushi_gorge',
    settlementName: 'Kakezukuri Cliff Temple',
    waypoints: [
      { x: -1392, z: -1490, label: 'Cliff Temple Deck' },
      { x: -1410, z: -1512, label: 'Gorge Overlook' },
      { x: -1398, z: -1498, label: 'Temple Courtyard' },
      { x: -1394, z: -1494, label: 'Temple Hall' },
    ],
    coatColor: [0.26, 0.24, 0.22],
    trimColor: [0.80, 0.56, 0.20],
    hasHat: true,
    hasStaff: true,
  },
  {
    id: 'fisherman_taro',
    name: 'Taro',
    titleJp: '漁師',
    role: 'fisherman',
    regionId: 'lake_kagami',
    settlementName: 'Lake Kagami Pier',
    waypoints: [
      { x: -454, z: 2068, label: 'Lakeside Pier' },
      { x: -472, z: 2052, label: 'Shoreline Reeds' },
      { x: -460, z: 2060, label: 'Boathouse Landing' },
      { x: -466, z: 2056, label: 'Lakeside Pavilion' },
    ],
    coatColor: [0.16, 0.30, 0.44],
    trimColor: [0.72, 0.64, 0.44],
    hasHat: true,
    hasStaff: true,
  },
  {
    id: 'fisherman_kaito',
    name: 'Kaito',
    titleJp: '海漁師',
    role: 'fisherman',
    regionId: 'shio_no_ura',
    settlementName: 'Shio-no-Ura Harbor',
    waypoints: [
      { x: 1356, z: 2864, label: 'Harbor Pier' },
      { x: 1378, z: 2848, label: 'Lighthouse Walk' },
      { x: 1364, z: 2852, label: 'Harbor Market' },
      { x: 1360, z: 2844, label: 'Harbor Warehouse' },
    ],
    coatColor: [0.14, 0.26, 0.40],
    trimColor: [0.82, 0.72, 0.52],
    hasHat: true,
    hasStaff: false,
  },
  {
    id: 'merchant_mei',
    name: 'Mei',
    titleJp: '港商人',
    role: 'merchant',
    regionId: 'shio_no_ura',
    settlementName: 'Shio-no-Ura Harbor',
    waypoints: [
      { x: 1368, z: 2854, label: 'Harbor Tea Stall' },
      { x: 1352, z: 2846, label: 'Ferry Ticket Pier' },
      { x: 1362, z: 2850, label: 'Harbor Market' },
      { x: 1366, z: 2842, label: 'Harbor Inn Eaves' },
    ],
    coatColor: [0.56, 0.24, 0.26],
    trimColor: [0.88, 0.74, 0.44],
    hasHat: false,
    hasStaff: false,
  },
];

/**
 * Pure deterministic daily schedule & weather/season behavior evaluator.
 * Guarantees persistent, coherent settlement activity whenever a player
 * streams away from a region and returns later.
 */
export function evaluateNpcSchedule(
  role: NpcRole,
  timeHours: number,
  weather: ActiveWeatherType,
  season: SeasonType,
  cyclePhase: number
): NpcScheduleState {
  const h = ((timeHours % 24) + 24) % 24;

  // Severe weather sends outdoor NPCs to shelter / building entrances
  if (weather === 'storm' || weather === 'rain') {
    return { activity: 'sheltering', waypointIndex: 3, speed: 2.1 };
  }
  if (weather === 'snow' && season === 'winter' && role !== 'shrine_attendant') {
    return { activity: 'sheltering', waypointIndex: 3, speed: 1.8 };
  }

  // Nighttime rest (shrine attendants tend evening lanterns slightly later)
  const sleepStart = role === 'shrine_attendant' ? 22.0 : 20.5;
  if (h >= sleepStart || h < 5.5) {
    return { activity: 'resting', waypointIndex: 3, speed: 1.4 };
  }

  // Evening social gathering at village plazas & courtyards
  if (h >= 17.0 && h < sleepStart) {
    return { activity: 'socializing', waypointIndex: 2, speed: 1.5 };
  }

  // Morning occupation / active duty
  if (h >= 5.5 && h < 12.0) {
    return { activity: 'working', waypointIndex: 0, speed: 1.6 };
  }

  // Afternoon alternates occupation & patrolling/strolling through the settlement
  if (cyclePhase > 0.48) {
    return { activity: 'strolling', waypointIndex: 1, speed: 1.75 };
  }
  return { activity: 'working', waypointIndex: 0, speed: 1.55 };
}

/**
 * Builds contextual dialogue reflecting the NPC's occupation, settlement,
 * live weather, season, time of day, and player exploration progress.
 */
export function buildNpcDialogue(npc: NpcDefinition, ctx: NpcDialogueContext): string {
  const h = ((ctx.timeHours % 24) + 24) % 24;
  const greeting =
    h < 10.5 ? 'Ohayō gozaimasu' : h < 17.5 ? 'Konnichiwa' : 'Konbanwa';

  let roleLine = '';
  if (npc.role === 'shrine_attendant') {
    roleLine = `Welcome to ${npc.settlementName}. I tend the sacred lanterns and pray for safe passage across the mountains.`;
  } else if (npc.role === 'merchant') {
    roleLine = `Fresh roasted tea and hand-carved charms here at ${npc.settlementName}—rest your feet before the next trail.`;
  } else if (npc.role === 'fisherman') {
    roleLine = `The waters around ${npc.settlementName} run deep and clear; trout and sea bream gather near the piers.`;
  } else if (npc.role === 'pilgrim') {
    roleLine = `I have walked the Kaidō from the coastal harbor to ${npc.settlementName}; every ridge reveals a new shrine.`;
  } else {
    roleLine = `Life moves peacefully in ${npc.settlementName} between the cedar ridges and lantern-lit lanes.`;
  }

  let envLine = '';
  if (ctx.weather === 'storm' || ctx.weather === 'rain') {
    envLine = 'Stay under the eaves until this downpour eases—the stone steps grow slick in the rain.';
  } else if (ctx.weather === 'snow' || ctx.season === 'winter') {
    envLine = 'Winter frost clings to the peaks; the mountain ropeway offers a fine view over the snow.';
  } else if (ctx.season === 'spring') {
    envLine = 'The spring sakura petals are drifting across the valley, and butterflies follow the warm breeze.';
  } else if (ctx.season === 'autumn') {
    envLine = 'Crimson maple leaves carpet the shrine paths this season—deer often graze near the torii at dusk.';
  } else if (h >= 19.0 || h < 5.0) {
    envLine = 'Listen closely at twilight—fireflies drift above the bamboo groves and ponds.';
  } else {
    envLine = 'Clear skies today! You can see all the way from Hakurei Peaks to Shio-no-Ura Bay.';
  }

  const progressNote =
    ctx.discoveredLandmarks >= 4 || ctx.observedWildlife >= 3
      ? ` Word travels fast—you have already discovered ${ctx.discoveredLandmarks} landmarks and observed ${ctx.observedWildlife} wildlife species.`
      : '';

  return `${greeting}! ${roleLine} ${envLine}${progressNote}`;
}
