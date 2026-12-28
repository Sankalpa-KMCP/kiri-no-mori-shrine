import { QualityPreset, SeasonType, WeatherType } from '../types';

export interface CustomMapMarker {
  id: string;
  x: number;
  z: number;
  label: string;
}

export interface SaveDataV1 {
  version: 1;
  savedAt: string;
  playerPos: [number, number, number];
  playerYaw: number;
  discoveredIds: string[];
  observedWildlife?: string[];
  metNpcIds?: string[];
  customMarkers: CustomMapMarker[];
  settings: {
    season: SeasonType;
    weather: WeatherType;
    timeHours: number;
    dayCycleEnabled: boolean;
    quality: QualityPreset;
    bloom: boolean;
    adaptive: boolean;
  };
}

export const SAVE_STORAGE_KEY = 'kiri_no_mori_save_v1';

/**
 * Safe localStorage persistence for player progress, discovered landmarks,
 * custom map markers, and graphics/environment settings (guards Safari private mode).
 */
export function saveGameState(data: SaveDataV1, storage: Pick<Storage, 'setItem'> | null = getSafeStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function loadGameState(storage: Pick<Storage, 'getItem'> | null = getSafeStorage()): SaveDataV1 | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SaveDataV1>;
    if (parsed.version !== 1 || !Array.isArray(parsed.playerPos) || parsed.playerPos.length !== 3) {
      return null;
    }
    return {
      version: 1,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      playerPos: [
        Number(parsed.playerPos[0]) || 0,
        Number(parsed.playerPos[1]) || 3,
        Number(parsed.playerPos[2]) || 45.2,
      ],
      playerYaw: Number(parsed.playerYaw) || 0,
      discoveredIds: Array.isArray(parsed.discoveredIds) ? parsed.discoveredIds.filter((s) => typeof s === 'string') : [],
      observedWildlife: Array.isArray(parsed.observedWildlife)
        ? parsed.observedWildlife.filter((s) => typeof s === 'string')
        : [],
      metNpcIds: Array.isArray(parsed.metNpcIds)
        ? parsed.metNpcIds.filter((s) => typeof s === 'string')
        : [],
      customMarkers: Array.isArray(parsed.customMarkers)
        ? parsed.customMarkers.filter(
            (m): m is CustomMapMarker =>
              Boolean(m) && typeof m.id === 'string' && Number.isFinite(m.x) && Number.isFinite(m.z)
          )
        : [],
      settings: {
        season: parsed.settings?.season ?? 'autumn',
        weather: parsed.settings?.weather ?? 'auto',
        timeHours: Number.isFinite(parsed.settings?.timeHours) ? Number(parsed.settings!.timeHours) : 17.2,
        dayCycleEnabled: Boolean(parsed.settings?.dayCycleEnabled),
        quality: parsed.settings?.quality ?? 'high',
        bloom: parsed.settings?.bloom ?? true,
        adaptive: parsed.settings?.adaptive ?? true,
      },
    };
  } catch {
    return null;
  }
}

export function clearGameState(storage: Pick<Storage, 'removeItem'> | null = getSafeStorage()): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(SAVE_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

function getSafeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}
