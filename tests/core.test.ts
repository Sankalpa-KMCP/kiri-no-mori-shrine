import { describe, expect, it, beforeEach } from 'vitest';
import { clamp, fbm2D, lerp, mulberry32, smoothstep, tileableFbm2D } from '../src/utils/Noise';
import {
  BRIDGE_Z_NORTH,
  BRIDGE_Z_SOUTH,
  COURTYARD_Y,
  LOWER_Y,
  WATER_LEVEL,
  clearWalkableZones,
  getBridgeDeckHeight,
  getPathCenterX,
  getPondMask,
  getSurfaceType,
  getTerrainHeight,
  getWalkHeight,
  getWalkableZoneCount,
  getWaterSurfaceAt,
  registerWalkableZone,
  removeWalkableZones,
} from '../src/world/TerrainMath';
import { SpatialHashGrid } from '../src/world/SpatialHash';
import {
  DEFAULT_64KM2_STREAMING_CONFIG,
  WorldStreamingPlanner,
  createStreamingConfig,
} from '../src/world/StreamingPlanner';
import {
  CHUNK_MAX_BAMBOO,
  CHUNK_MAX_BOULDERS,
  CHUNK_MAX_CEDARS,
  CHUNK_MAX_MAPLES,
  generateChunkData,
} from '../src/world/ChunkGenerator';
import {
  OUTER_WATER_LEVEL,
  getCoastalSeaMask,
  getLakeKagamiMask,
  getMountainTrailMask,
  getOuterRiverMask,
  sampleBiome,
} from '../src/world/Biomes';
import {
  LAKE_CENTER_X,
  LAKE_CENTER_Z,
  LAKE_WATER_LEVEL,
  REGIONAL_VIEWPOINTS,
  SEA_LEVEL,
  SEVEN_REGION_MANIFEST,
  getRegionAt,
} from '../src/world/WorldManifest';
import { getBridgeCrossings } from '../src/world/RoadAndRiverNetwork';
import { resolveRegionalWeather } from '../src/scene/WeatherSystem';
import { ExplorationTracker } from '../src/world/ExplorationTracker';
import {
  ALL_WILDLIFE_SPECIES,
  evaluateGroundBehavior,
  pickGroundSpeciesForHabitat,
  resolveActiveInsectMode,
} from '../src/world/WildlifeRules';
import {
  REGIONAL_NPCS,
  buildNpcDialogue,
  evaluateNpcSchedule,
} from '../src/world/NpcRules';
import { detectIsMobileDevice } from '../src/utils/Device';
import { clearGameState, loadGameState, saveGameState } from '../src/utils/SaveSystem';
import { AdaptiveQualityGovernor } from '../src/graphics/AdaptiveQuality';
import { ALL_QUALITY_PRESETS, GRAPHICS_PRESETS, resolveQualityPreset } from '../src/graphics/QualityPresets';
import { parseRadianceHdr } from '../src/graphics/HdrLoader';

describe('Noise utilities', () => {
  it('produces deterministic PRNG sequences', () => {
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    for (let i = 0; i < 20; i++) {
      expect(a()).toBe(b());
    }
  });

  it('keeps fbm2D and tileableFbm2D bounded in [0, 1]', () => {
    for (let i = 0; i < 50; i++) {
      const v = fbm2D(i * 0.31, i * -0.17);
      const tv = tileableFbm2D((i % 10) / 10, (i % 7) / 7, 8);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      expect(tv).toBeGreaterThanOrEqual(0);
      expect(tv).toBeLessThanOrEqual(1);
    }
    expect(clamp(5, 0, 1)).toBe(1);
    expect(lerp(10, 20, 0.25)).toBe(12.5);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
  });
});

describe('TerrainMath', () => {
  beforeEach(() => clearWalkableZones());

  it('models the arched bridge cleanly above water level', () => {
    const midZ = (BRIDGE_Z_NORTH + BRIDGE_Z_SOUTH) * 0.5;
    const deckY = getBridgeDeckHeight(0, midZ);
    expect(deckY).not.toBeNull();
    expect(deckY!).toBeGreaterThan(LOWER_Y + 1.4);
    expect(getSurfaceType(0, midZ)).toBe('wood');
    expect(getBridgeDeckHeight(10, midZ)).toBeNull();
  });

  it('carves the koi pond below water level and flattens the courtyard', () => {
    expect(getPondMask(2.4, 22.0)).toBeGreaterThan(0.8);
    expect(getTerrainHeight(2.4, 22.0)).toBeLessThan(WATER_LEVEL);
    expect(Math.abs(getTerrainHeight(0, -28) - COURTYARD_Y)).toBeLessThan(0.25);
    expect(getPathCenterX(40)).toBe(0);
  });

  it('keeps outer wilderness terrain bounded across the entire 64 km² world', () => {
    const sampleCoords = [-3990, -2000, -960, -256, 0, 256, 960, 2000, 3990];
    for (const x of sampleCoords) {
      for (const z of sampleCoords) {
        const y = getTerrainHeight(x, z);
        expect(Number.isFinite(y)).toBe(true);
        expect(y).toBeGreaterThan(-10);
        expect(y).toBeLessThan(120);
      }
    }
  });

  it('honors owner-keyed elevated walkable zones and evicts them cleanly on unmount', () => {
    registerWalkableZone(
      {
        minX: -5,
        maxX: 5,
        minZ: -35,
        maxZ: -28,
        getY: () => COURTYARD_Y + 1.2,
        surface: 'wood',
      },
      'district:test_shrine'
    );
    expect(getWalkableZoneCount()).toBe(1);
    expect(getWalkHeight(0, -31)).toBeCloseTo(COURTYARD_Y + 1.2, 4);
    expect(getSurfaceType(0, -31)).toBe('wood');

    removeWalkableZones('district:test_shrine');
    expect(getWalkableZoneCount()).toBe(0);
    expect(getWalkHeight(0, -31)).toBeCloseTo(getTerrainHeight(0, -31), 4);
  });
});

describe('SpatialHashGrid', () => {
  it('resolves circle and dynamic box collisions accurately', () => {
    const grid = new SpatialHashGrid(16);
    grid.addCircle({ x: 0, z: 0, radius: 1.0 }, 'c0');
    const pushed = grid.resolveHorizontal(0.8, 0, 0.5);
    expect(pushed.x).toBeGreaterThanOrEqual(1.49);

    const door = { minX: 4, maxX: 6, minZ: -0.2, maxZ: 0.2, active: true };
    grid.addBox(door, 'c0');
    const blocked = grid.resolveHorizontal(5, 0.4, 0.45);
    expect(blocked.z).toBeGreaterThanOrEqual(0.64);

    // Disabling dynamic door collider lets player pass freely
    door.active = false;
    const open = grid.resolveHorizontal(5, 0.4, 0.45);
    expect(open.z).toBeCloseTo(0.4, 4);

    grid.removeCell('c0');
    expect(grid.totalColliders).toBe(0);
  });
});

describe('WorldStreamingPlanner (4 / 16 / 64 km² boundaries & predictive streaming)', () => {
  it('computes exact symmetric cell boundaries for 4, 16, 64, 256, and 1,024 km² worlds', () => {
    const cases = [
      { area: 4 as const, side: 2000, half: 1000, minCell: -8, maxCell: 7, cellsPerAxis: 16, totalCells: 256 },
      { area: 16 as const, side: 4000, half: 2000, minCell: -16, maxCell: 15, cellsPerAxis: 32, totalCells: 1024 },
      { area: 64 as const, side: 8000, half: 4000, minCell: -32, maxCell: 31, cellsPerAxis: 64, totalCells: 4096 },
      { area: 256 as const, side: 16000, half: 8000, minCell: -63, maxCell: 62, cellsPerAxis: 126, totalCells: 15876 },
      { area: 1024 as const, side: 32000, half: 16000, minCell: -125, maxCell: 124, cellsPerAxis: 250, totalCells: 62500 },
    ];
    for (const c of cases) {
      const planner = new WorldStreamingPlanner(createStreamingConfig(c.area));
      const b = planner.getBounds();
      expect(b.sideMeters).toBe(c.side);
      expect(b.halfMeters).toBe(c.half);
      expect(b.minCell).toBe(c.minCell);
      expect(b.maxCell).toBe(c.maxCell);
      expect(b.cellsPerAxis).toBe(c.cellsPerAxis);
      expect(b.totalCells).toBe(c.totalCells);
      expect(planner.isCellInBounds(c.minCell, c.minCell)).toBe(true);
      expect(planner.isCellInBounds(c.maxCell, c.maxCell)).toBe(true);
      expect(planner.isCellInBounds(c.minCell - 1, 0)).toBe(false);
      expect(planner.isCellInBounds(0, c.maxCell + 1)).toBe(false);

      // Verify clamping keeps player safely inside world bounds
      const clamped = planner.clampWorldPosition(c.half + 500, -c.half - 500, 8);
      expect(clamped.x).toBe(c.half - 8);
      expect(clamped.z).toBe(-(c.half - 8));

      // Corner cell query returns valid bounded subset (16 cells at corner for lod2Radius=3)
      const cornerDesired = planner.computeDesiredCells(-c.half + 1, -c.half + 1);
      expect(cornerDesired.size).toBe(16);
      for (const spec of cornerDesired.values()) {
        expect(planner.isCellInBounds(spec.cx, spec.cz)).toBe(true);
      }
    }
  });

  it('maintains bounded 49 active cells across a 64 km² world and shifts floating origin', () => {
    const planner = new WorldStreamingPlanner(DEFAULT_64KM2_STREAMING_CONFIG);
    expect(planner.sideMeters).toBe(8000);
    expect(planner.totalCells).toBe(4096);

    const desired = planner.computeDesiredCells(0, 0);
    expect(desired.size).toBe(49);

    // Mount all 49 initial cells
    planner.step(0, 0, 100);
    expect(planner.getActiveCount()).toBe(49);

    // Move > 512 m to trigger floating-origin shift
    const diff = planner.step(640, -640, 100);
    expect(diff.originShifted).toBe(true);
    expect(diff.originX).toBe(640);
    expect(diff.originZ).toBe(-640);
    expect(planner.getOriginRebaseCount()).toBe(1);
    expect(planner.worldToLocal(645, -638)).toEqual({ x: 5, z: 2 });
    expect(planner.getActiveCount()).toBe(49);
  });

  it('prioritizes predictive chunks ahead of player velocity', () => {
    const planner = new WorldStreamingPlanner(createStreamingConfig(64));
    // Moving strongly in +X direction (40 m/s): first mounted cell should be in +X half
    const diff = planner.step(0, 0, 1, 40, 0);
    expect(diff.toMount.length).toBe(1);
    expect(diff.toMount[0].cx).toBeGreaterThanOrEqual(0);
    expect(diff.toMount[0].lod).toBe(0);
  });
});

describe('ChunkGenerator (deterministic LOD terrain, stitching & colliders)', () => {
  it('stitches adjacent chunk boundaries seamlessly with zero height crack', () => {
    const left = generateChunkData({ reqId: 1, key: '2,2', cx: 2, cz: 2, lod: 0, cellSizeMeters: 128 });
    const right = generateChunkData({ reqId: 2, key: '3,2', cx: 3, cz: 2, lod: 0, cellSizeMeters: 128 });
    const segs = 24;
    const row = segs + 1;
    for (let iz = 0; iz <= segs; iz++) {
      const leftEastY = left.positions[(iz * row + segs) * 3 + 1];
      const rightWestY = right.positions[(iz * row + 0) * 3 + 1];
      expect(leftEastY).toBeCloseTo(rightWestY, 5);
    }
  });

  it('scales terrain tessellation, vegetation counts, and colliders cleanly by LOD', () => {
    const lod0 = generateChunkData({ reqId: 1, key: '4,-3', cx: 4, cz: -3, lod: 0, cellSizeMeters: 128 });
    const lod1 = generateChunkData({ reqId: 2, key: '4,-3', cx: 4, cz: -3, lod: 1, cellSizeMeters: 128 });
    const lod2 = generateChunkData({ reqId: 3, key: '4,-3', cx: 4, cz: -3, lod: 2, cellSizeMeters: 128 });

    // Grid indices + 4 extruded perimeter skirts (segs * 4 * 6) for seamless cross-LOD stitching
    expect(lod0.indices.length).toBe(24 * 24 * 6 + 24 * 4 * 6);
    expect(lod1.indices.length).toBe(12 * 12 * 6 + 12 * 4 * 6);
    expect(lod2.indices.length).toBe(6 * 6 * 6 + 6 * 4 * 6);

    expect(lod0.cedarCount).toBeLessThanOrEqual(CHUNK_MAX_CEDARS);
    expect(lod0.mapleCount).toBeLessThanOrEqual(CHUNK_MAX_MAPLES);
    expect(lod0.bambooCount).toBeLessThanOrEqual(CHUNK_MAX_BAMBOO);
    expect(lod0.boulderCount).toBeLessThanOrEqual(CHUNK_MAX_BOULDERS);
    expect(lod0.colliderCount).toBeGreaterThan(0);
    expect(lod1.colliderCount).toBe(0);
    expect(lod2.colliderCount).toBe(0);
    expect(lod2.mapleCount).toBe(0);
    expect(lod2.boulderCount).toBe(0);
  });

  it('produces diverse mountain and forest biomes, trails, and carved rivers across 64 km²', () => {
    const foundBiomes = new Set<string>();
    let foundTrail = false;
    let foundRiver = false;

    for (let x = -2800; x <= 2800; x += 140) {
      for (let z = -2800; z <= 2800; z += 140) {
        const y = getTerrainHeight(x, z);
        const b = sampleBiome(x, z, y);
        foundBiomes.add(b.biome);
        if (getMountainTrailMask(x, z) > 0.5) foundTrail = true;
        if (getOuterRiverMask(x, z) > 0.5 && y < OUTER_WATER_LEVEL) foundRiver = true;
      }
    }

    // Explicitly verify carved river channel along Momiji Alpine River (x ~ 580, z ~ 620)
    const riverY = getTerrainHeight(580, 620);
    if (getOuterRiverMask(580, 620) > 0.8 && riverY < OUTER_WATER_LEVEL) {
      foundRiver = true;
    }

    expect(foundBiomes.has('shrine_sanctuary')).toBe(true);
    expect(foundBiomes.has('cedar_forest')).toBe(true);
    expect(foundBiomes.has('bamboo_valley')).toBe(true);
    expect(foundBiomes.has('maple_grove')).toBe(true);
    expect(foundBiomes.has('alpine_peaks')).toBe(true);
    expect(foundTrail).toBe(true);
    expect(foundRiver).toBe(true);
  });

  it('models coherent 7-region mountain-to-sea geography, Lake Kagami, coastline, and bridge crossings', () => {
    expect(SEVEN_REGION_MANIFEST.regions.length).toBe(7);
    expect(SEVEN_REGION_MANIFEST.districts.length).toBe(7);

    // Every declared region resolves to itself at its center
    for (const reg of SEVEN_REGION_MANIFEST.regions) {
      expect(getRegionAt(reg.centerX, reg.centerZ).id).toBe(reg.id);
    }

    // Northern Hakurei Alpine Peaks rise well above southern coastal sea
    const northPeakY = getTerrainHeight(120, -2600);
    const southSeaY = getTerrainHeight(1400, 3600);
    expect(northPeakY).toBeGreaterThan(45);
    expect(getCoastalSeaMask(1400, 3600)).toBeGreaterThan(0.8);
    expect(southSeaY).toBeLessThan(SEA_LEVEL);

    // Lake Kagami water basin sits below LAKE_WATER_LEVEL while central islet rises above it
    const lakeWaterY = getTerrainHeight(LAKE_CENTER_X + 260, LAKE_CENTER_Z);
    const isletY = getTerrainHeight(LAKE_CENTER_X, LAKE_CENTER_Z);
    expect(getLakeKagamiMask(LAKE_CENTER_X + 260, LAKE_CENTER_Z)).toBeGreaterThan(0.8);
    expect(lakeWaterY).toBeLessThan(LAKE_WATER_LEVEL);
    expect(isletY).toBeGreaterThan(LAKE_WATER_LEVEL + 2.0);

    // Connected road/river network yields deterministic bridge crossings & 7 regional viewpoints
    const bridges = getBridgeCrossings();
    expect(bridges.length).toBeGreaterThanOrEqual(3);
    expect(Object.keys(REGIONAL_VIEWPOINTS).length).toBe(7);

    // Water surface detection works across Koi Pond, Lake Kagami, rivers, and Shio-no-Ura Sea
    expect(getWaterSurfaceAt(2.4, 22.0)).toBeCloseTo(WATER_LEVEL, 3);
    expect(getWaterSurfaceAt(LAKE_CENTER_X + 260, LAKE_CENTER_Z)).toBeCloseTo(LAKE_WATER_LEVEL, 3);
    expect(getWaterSurfaceAt(1400, 3600)).toBeCloseTo(SEA_LEVEL, 3);
    expect(getWaterSurfaceAt(0, -28)).toBeNull();
  });

  it('resolves regional auto-weather and explicit weather overrides accurately across seasons', () => {
    expect(resolveRegionalWeather('auto', 'winter', 'kiri_no_mori', 15)).toBe('snow');
    expect(resolveRegionalWeather('auto', 'autumn', 'hakurei_peaks', 54)).toBe('snow');
    expect(resolveRegionalWeather('auto', 'spring', 'hakurei_peaks', 54)).toBe('mist');
    expect(resolveRegionalWeather('auto', 'summer', 'shio_no_ura', 4)).toBe('mist');
    expect(resolveRegionalWeather('auto', 'spring', 'kiri_no_mori', 14)).toBe('clear');
    expect(resolveRegionalWeather('storm', 'summer', 'kiri_no_mori', 14)).toBe('storm');
    expect(resolveRegionalWeather('rain', 'spring', 'take_no_sato', 12)).toBe('rain');
  });

  it('tracks all 14 regional/hidden discoveries and persists save/load state cleanly', () => {
    const tracker = new ExplorationTracker();
    expect(tracker.sites.length).toBe(14);
    expect(tracker.getSnapshot().discoveredCount).toBe(0);

    // Visiting Entrance discovers Kiri-no-Mori Sanctuary
    const found = tracker.update(0, 45.2);
    expect(found.length).toBeGreaterThanOrEqual(1);
    expect(tracker.getSnapshot().discoveredIds).toContain('landmark:kiri_no_mori');

    // In-memory mock Storage verifies SaveSystem round-trip & reset
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    };

    const ok = saveGameState(
      {
        version: 1,
        savedAt: '2026-12-28T00:00:00Z',
        playerPos: [12, 14, -20],
        playerYaw: 1.5,
        discoveredIds: tracker.getSnapshot().discoveredIds,
        customMarkers: [{ id: 'm1', x: 500, z: -300, label: 'Camp' }],
        settings: {
          season: 'spring',
          weather: 'rain',
          timeHours: 8.5,
          dayCycleEnabled: true,
          quality: 'high',
          bloom: true,
          adaptive: true,
        },
      },
      mockStorage
    );
    expect(ok).toBe(true);

    const loaded = loadGameState(mockStorage);
    expect(loaded).not.toBeNull();
    expect(loaded!.settings.season).toBe('spring');
    expect(loaded!.customMarkers.length).toBe(1);
    expect(loaded!.discoveredIds).toContain('landmark:kiri_no_mori');

    expect(clearGameState(mockStorage)).toBe(true);
    expect(loadGameState(mockStorage)).toBeNull();
  });

  it('models habitat-based wildlife selection, player fleeing, storm sheltering, and butterfly/firefly cycles', () => {
    expect(ALL_WILDLIFE_SPECIES.length).toBe(8);
    // Hakurei Alpine Peaks spawns macaques & hares
    expect(['macaque', 'rabbit']).toContain(pickGroundSpeciesForHabitat('hakurei_peaks', 'winter', 1));
    // Close player triggers fleeing; storm triggers sheltering
    expect(evaluateGroundBehavior('deer', 4.0, 'clear', 12.0, 0.5)).toBe('fleeing');
    expect(evaluateGroundBehavior('deer', 30.0, 'storm', 12.0, 0.5)).toBe('sheltering');
    // Daytime spring -> butterflies; twilight spring -> fireflies; storm/winter -> none
    expect(resolveActiveInsectMode('spring', 'clear', 13.0)).toBe('butterfly');
    expect(resolveActiveInsectMode('summer', 'clear', 20.5)).toBe('firefly');
    expect(resolveActiveInsectMode('summer', 'storm', 20.5)).toBe('none');
    expect(resolveActiveInsectMode('winter', 'clear', 13.0)).toBe('none');
  });

  it('classifies desktop 1280x720 (including Windows touchscreen laptops) accurately vs mobile devices', () => {
    expect(
      detectIsMobileDevice({
        innerWidth: 1280,
        innerHeight: 720,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0',
        hasCoarsePointer: false,
        maxTouchPoints: 10,
      })
    ).toBe(false);
    expect(
      detectIsMobileDevice({
        innerWidth: 844,
        innerHeight: 390,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1',
        hasCoarsePointer: true,
        maxTouchPoints: 5,
      })
    ).toBe(true);
  });

  it('evaluates regional NPC daily schedules, weather sheltering, and contextual dialogue', () => {
    expect(REGIONAL_NPCS.length).toBe(12);
    expect(evaluateNpcSchedule('merchant', 9.5, 'clear', 'spring', 0.3).activity).toBe('working');
    expect(evaluateNpcSchedule('villager', 18.5, 'clear', 'autumn', 0.3).activity).toBe('socializing');
    expect(evaluateNpcSchedule('fisherman', 22.5, 'clear', 'summer', 0.2).activity).toBe('resting');
    expect(evaluateNpcSchedule('pilgrim', 13.0, 'rain', 'autumn', 0.6).activity).toBe('sheltering');
    expect(evaluateNpcSchedule('merchant', 14.0, 'storm', 'summer', 0.2).waypointIndex).toBe(3);

    const line = buildNpcDialogue(REGIONAL_NPCS[0], {
      season: 'spring',
      weather: 'clear',
      timeHours: 9.0,
      activity: 'working',
      discoveredLandmarks: 5,
      observedWildlife: 4,
    });
    expect(line).toContain('Ohayō gozaimasu');
    expect(line).toContain('sakura');
    expect(line).toContain('5 landmarks');
  });

  it('defines 5 scalable graphics presets and parses Radiance HDR buffers cleanly', () => {
    expect(ALL_QUALITY_PRESETS).toEqual(['low', 'medium', 'high', 'ultra', 'cinematic']);
    expect(GRAPHICS_PRESETS.low.shadowCascades).toBe(1);
    expect(GRAPHICS_PRESETS.high.shadowCascades).toBe(3);
    expect(GRAPHICS_PRESETS.ultra.shadowCascades).toBe(4);
    expect(GRAPHICS_PRESETS.cinematic.shadowResolution).toBe(4096);
    expect(GRAPHICS_PRESETS.high.ssaoEnabled).toBe(true);
    expect(GRAPHICS_PRESETS.low.ssaoEnabled).toBe(false);
    expect(resolveQualityPreset('ultra')).toBe('ultra');
    expect(resolveQualityPreset('unknown')).toBe('high');

    // Minimal valid uncompressed 2x1 Radiance HDR buffer
    const header = '#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 2\n';
    const bytes = new Uint8Array(header.length + 8);
    for (let i = 0; i < header.length; i++) bytes[i] = header.charCodeAt(i);
    bytes.set([128, 64, 32, 128, 200, 180, 160, 129], header.length);
    const parsed = parseRadianceHdr(bytes.buffer);
    expect(parsed.width).toBe(2);
    expect(parsed.height).toBe(1);
    expect(parsed.rgbeData.length).toBe(8);
    expect(parsed.rgbeData[0]).toBe(128);
    expect(parsed.rgbeData[4]).toBe(200);
  });
});

describe('AdaptiveQualityGovernor', () => {
  it('steps render scale down under heavy frame times and recovers smoothly under headroom', () => {
    const gov = new AdaptiveQualityGovernor({
      minScale: 0.65,
      maxScale: 1.0,
      stepDown: 0.1,
      stepUp: 0.05,
      targetFrameMs: 16.67,
      highWaterMs: 21.0,
      lowWaterMs: 15.0,
      cooldownSec: 0.2,
    });

    // Feed heavy 32ms frames until EMA crosses highWaterMs
    let scaledDown: number | null = null;
    for (let i = 0; i < 40; i++) {
      const res = gov.update(32);
      if (res !== null) scaledDown = res;
    }
    expect(scaledDown).not.toBeNull();
    expect(gov.getScale()).toBeLessThan(1.0);
    expect(gov.getScale()).toBeGreaterThanOrEqual(0.65);

    // Feed fast 12ms frames until EMA recovers below lowWaterMs
    const lowScale = gov.getScale();
    for (let i = 0; i < 120; i++) {
      gov.update(12);
    }
    expect(gov.getScale()).toBeGreaterThan(lowScale);
  });
});
