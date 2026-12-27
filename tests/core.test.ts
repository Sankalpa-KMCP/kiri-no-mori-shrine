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
  registerWalkableZone,
} from '../src/world/TerrainMath';
import { SpatialHashGrid } from '../src/world/SpatialHash';
import { DEFAULT_64KM2_STREAMING_CONFIG, WorldStreamingPlanner } from '../src/world/StreamingPlanner';
import { AdaptiveQualityGovernor } from '../src/graphics/AdaptiveQuality';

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

  it('honors registered elevated walkable zones', () => {
    registerWalkableZone({
      minX: -5,
      maxX: 5,
      minZ: -35,
      maxZ: -28,
      getY: () => COURTYARD_Y + 1.2,
      surface: 'wood',
    });
    expect(getWalkHeight(0, -31)).toBeCloseTo(COURTYARD_Y + 1.2, 4);
    expect(getSurfaceType(0, -31)).toBe('wood');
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

describe('WorldStreamingPlanner (64 km²+ architecture)', () => {
  it('maintains bounded 49 active cells across a 64 km² world and shifts floating origin', () => {
    const planner = new WorldStreamingPlanner(DEFAULT_64KM2_STREAMING_CONFIG);
    expect(planner.sideMeters).toBe(8000);
    expect(planner.totalCells).toBeGreaterThanOrEqual(3969);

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
    expect(planner.worldToLocal(645, -638)).toEqual({ x: 5, z: 2 });
    expect(planner.getActiveCount()).toBe(49);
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
