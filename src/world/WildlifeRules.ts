import { ActiveWeatherType, SeasonType } from '../types';
import { RegionId } from './WorldManifest';

export type WildlifeSpecies =
  | 'deer'
  | 'fox'
  | 'macaque'
  | 'rabbit'
  | 'bird'
  | 'fish'
  | 'butterfly'
  | 'firefly';

export type WildlifeBehavior =
  | 'grazing'
  | 'resting'
  | 'foraging'
  | 'flocking'
  | 'fleeing'
  | 'sheltering';

export interface SpeciesInfo {
  id: WildlifeSpecies;
  name: string;
  nameJp: string;
  habitats: readonly RegionId[];
  fleeRadius: number;
  baseSpeed: number;
  fleeSpeed: number;
}

export const WILDLIFE_SPECIES_CATALOG: Record<WildlifeSpecies, SpeciesInfo> = {
  deer: {
    id: 'deer',
    name: 'Sika Deer',
    nameJp: 'ニホンジカ',
    habitats: ['kiri_no_mori', 'momiji_pass', 'take_no_sato', 'lake_kagami'],
    fleeRadius: 10.5,
    baseSpeed: 2.1,
    fleeSpeed: 7.4,
  },
  fox: {
    id: 'fox',
    name: 'Red Kitsune Fox',
    nameJp: 'キツネ',
    habitats: ['kiri_no_mori', 'yamabushi_gorge', 'momiji_pass'],
    fleeRadius: 8.5,
    baseSpeed: 2.8,
    fleeSpeed: 8.2,
  },
  macaque: {
    id: 'macaque',
    name: 'Japanese Macaque',
    nameJp: 'ニホンザル',
    habitats: ['hakurei_peaks', 'yamabushi_gorge', 'momiji_pass'],
    fleeRadius: 7.5,
    baseSpeed: 2.4,
    fleeSpeed: 6.5,
  },
  rabbit: {
    id: 'rabbit',
    name: 'Mountain Hare',
    nameJp: 'ノウサギ',
    habitats: ['take_no_sato', 'kiri_no_mori', 'hakurei_peaks', 'shio_no_ura'],
    fleeRadius: 7.0,
    baseSpeed: 2.6,
    fleeSpeed: 7.8,
  },
  bird: {
    id: 'bird',
    name: 'Mountain Warbler & Seabirds',
    nameJp: '野鳥の群れ',
    habitats: ['kiri_no_mori', 'take_no_sato', 'momiji_pass', 'hakurei_peaks', 'yamabushi_gorge', 'lake_kagami', 'shio_no_ura'],
    fleeRadius: 0,
    baseSpeed: 9.5,
    fleeSpeed: 13.0,
  },
  fish: {
    id: 'fish',
    name: 'Mountain Trout & Sea Bream',
    nameJp: '魚群',
    habitats: ['lake_kagami', 'shio_no_ura', 'kiri_no_mori'],
    fleeRadius: 0,
    baseSpeed: 2.2,
    fleeSpeed: 4.5,
  },
  butterfly: {
    id: 'butterfly',
    name: 'Swallowtail Butterfly',
    nameJp: 'アゲハチョウ',
    habitats: ['kiri_no_mori', 'take_no_sato', 'momiji_pass', 'lake_kagami'],
    fleeRadius: 0,
    baseSpeed: 1.8,
    fleeSpeed: 3.5,
  },
  firefly: {
    id: 'firefly',
    name: 'Genji Firefly',
    nameJp: 'ゲンジボタル',
    habitats: ['kiri_no_mori', 'take_no_sato', 'lake_kagami', 'yamabushi_gorge'],
    fleeRadius: 0,
    baseSpeed: 1.1,
    fleeSpeed: 1.8,
  },
};

export const ALL_WILDLIFE_SPECIES: readonly WildlifeSpecies[] = Object.keys(
  WILDLIFE_SPECIES_CATALOG
) as WildlifeSpecies[];

/**
 * Pure deterministic ground-species habitat selector for a given region & season.
 */
export function pickGroundSpeciesForHabitat(
  regionId: RegionId,
  season: SeasonType,
  seedIdx: number
): 'deer' | 'fox' | 'macaque' | 'rabbit' {
  if (regionId === 'hakurei_peaks') {
    return seedIdx % 3 === 0 ? 'rabbit' : 'macaque';
  }
  if (regionId === 'yamabushi_gorge') {
    return seedIdx % 2 === 0 ? 'fox' : 'macaque';
  }
  if (regionId === 'take_no_sato') {
    return seedIdx % 2 === 0 ? 'rabbit' : 'deer';
  }
  if (regionId === 'shio_no_ura') {
    return seedIdx % 2 === 0 ? 'rabbit' : 'fox';
  }
  if (season === 'winter' && seedIdx % 4 === 0) return 'macaque';
  const cycle: Array<'deer' | 'fox' | 'rabbit'> = ['deer', 'fox', 'deer', 'rabbit'];
  return cycle[seedIdx % cycle.length];
}

/**
 * Evaluates whether butterflies or fireflies should be active for the current
 * time of day, weather, and season.
 */
export function resolveActiveInsectMode(
  season: SeasonType,
  weather: ActiveWeatherType,
  timeHours: number
): 'butterfly' | 'firefly' | 'none' {
  if (weather === 'storm' || weather === 'rain' || weather === 'snow') return 'none';
  if (season === 'winter') return 'none';
  const isNightOrTwilight = timeHours < 5.5 || timeHours >= 18.5;
  if (isNightOrTwilight) return 'firefly';
  return 'butterfly';
}

/**
 * Determines the next ground-animal behavior state based on player distance,
 * weather, time of day, and an internal phase timer.
 */
export function evaluateGroundBehavior(
  species: 'deer' | 'fox' | 'macaque' | 'rabbit',
  distToPlayer: number,
  weather: ActiveWeatherType,
  timeHours: number,
  phaseVal: number
): WildlifeBehavior {
  const info = WILDLIFE_SPECIES_CATALOG[species];
  if (distToPlayer < info.fleeRadius) return 'fleeing';
  if (weather === 'storm' || weather === 'rain') return 'sheltering';
  const isNight = timeHours < 5.0 || timeHours > 21.0;
  if (isNight && species !== 'fox') return 'resting';
  if (phaseVal < 0.35) return species === 'deer' ? 'grazing' : 'foraging';
  if (phaseVal < 0.6) return 'resting';
  return 'foraging';
}
