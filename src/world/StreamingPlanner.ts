import { WorldCellSpec } from '../types';

export interface StreamingConfig {
  /** Total world area in km² (e.g., 64 -> 8000m x 8000m) */
  worldAreaKm2: number;
  /** Width/depth of a single streaming cell in meters */
  cellSizeMeters: number;
  /** Chebyshev cell radius for LOD0 (full detail), LOD1 (mid), LOD2 (impostors) */
  lod0Radius: number;
  lod1Radius: number;
  lod2Radius: number;
  /** Distance from current floating origin before triggering an origin shift */
  floatingOriginThresholdMeters: number;
}

export const DEFAULT_64KM2_STREAMING_CONFIG: StreamingConfig = {
  worldAreaKm2: 64,
  cellSizeMeters: 128,
  lod0Radius: 1,
  lod1Radius: 2,
  lod2Radius: 3,
  floatingOriginThresholdMeters: 512,
};

export interface StreamingDiff {
  toUnmount: string[];
  toMount: WorldCellSpec[];
  originShifted: boolean;
  originX: number;
  originZ: number;
}

/**
 * Scalable 64 km²+ world streaming & floating-origin planner.
 * Designed for Phase 2 fixed-pool streaming: computes bounded O(1) active cell diffs
 * (49 active cells regardless of whether the world is 1 km² or 64 km²+) and keeps
 * render coordinates within ±512 m of origin to eliminate FP32 precision loss.
 */
export class WorldStreamingPlanner {
  readonly sideMeters: number;
  readonly halfCells: number;
  readonly totalCells: number;

  private originX = 0;
  private originZ = 0;
  private readonly activeCells = new Map<string, WorldCellSpec>();

  constructor(readonly config: StreamingConfig = DEFAULT_64KM2_STREAMING_CONFIG) {
    this.sideMeters = Math.round(Math.sqrt(config.worldAreaKm2) * 1000);
    const cellsPerAxis = Math.ceil(this.sideMeters / config.cellSizeMeters);
    this.halfCells = Math.floor(cellsPerAxis / 2);
    this.totalCells = cellsPerAxis * cellsPerAxis;
  }

  getOrigin(): { x: number; z: number } {
    return { x: this.originX, z: this.originZ };
  }

  getActiveCount(): number {
    return this.activeCells.size;
  }

  worldToLocal(wx: number, wz: number): { x: number; z: number } {
    return { x: wx - this.originX, z: wz - this.originZ };
  }

  computeDesiredCells(camWorldX: number, camWorldZ: number): Map<string, WorldCellSpec> {
    const { cellSizeMeters, lod0Radius, lod1Radius, lod2Radius } = this.config;
    const centerCx = Math.floor(camWorldX / cellSizeMeters);
    const centerCz = Math.floor(camWorldZ / cellSizeMeters);
    const desired = new Map<string, WorldCellSpec>();

    for (let dz = -lod2Radius; dz <= lod2Radius; dz++) {
      for (let dx = -lod2Radius; dx <= lod2Radius; dx++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        if (cx < -this.halfCells || cx >= this.halfCells || cz < -this.halfCells || cz >= this.halfCells) {
          continue;
        }
        const dist = Math.max(Math.abs(dx), Math.abs(dz));
        const lod: 0 | 1 | 2 = dist <= lod0Radius ? 0 : dist <= lod1Radius ? 1 : 2;
        const key = `${cx},${cz}`;
        desired.set(key, {
          key,
          cx,
          cz,
          lod,
          worldMinX: cx * cellSizeMeters,
          worldMinZ: cz * cellSizeMeters,
        });
      }
    }
    return desired;
  }

  /**
   * Computes the unmount/mount diff for the current camera position, unmounting
   * LOD-changed cells before mounting new ones so fixed-pool slot counts never spike.
   */
  step(camWorldX: number, camWorldZ: number, maxMountsPerFrame = 2): StreamingDiff {
    let originShifted = false;
    const distFromOrigin = Math.hypot(camWorldX - this.originX, camWorldZ - this.originZ);
    if (distFromOrigin > this.config.floatingOriginThresholdMeters) {
      const cs = this.config.cellSizeMeters;
      this.originX = Math.round(camWorldX / cs) * cs;
      this.originZ = Math.round(camWorldZ / cs) * cs;
      originShifted = true;
    }

    const desired = this.computeDesiredCells(camWorldX, camWorldZ);
    const toUnmount: string[] = [];

    for (const [key, cur] of this.activeCells) {
      const next = desired.get(key);
      if (!next || cur.lod !== next.lod) {
        toUnmount.push(key);
        this.activeCells.delete(key);
      }
    }

    const toMount: WorldCellSpec[] = [];
    for (const [key, spec] of desired) {
      if (toMount.length >= maxMountsPerFrame) break;
      if (!this.activeCells.has(key)) {
        toMount.push(spec);
        this.activeCells.set(key, spec);
      }
    }

    return {
      toUnmount,
      toMount,
      originShifted,
      originX: this.originX,
      originZ: this.originZ,
    };
  }
}
