import { WorldAreaKm2, WorldCellSpec } from '../types';
import { clamp } from '../utils/Noise';

export interface StreamingConfig {
  /** Total world area in km² (4 -> 2000m, 16 -> 4000m, 64 -> 8000m) */
  worldAreaKm2: WorldAreaKm2;
  /** Width/depth of a single streaming cell in meters */
  cellSizeMeters: number;
  /** Chebyshev cell radius for LOD0 (full detail), LOD1 (mid), LOD2 (impostors) */
  lod0Radius: number;
  lod1Radius: number;
  lod2Radius: number;
  /** Distance from current floating origin before triggering an origin shift */
  floatingOriginThresholdMeters: number;
  /** Predictive lookahead time in seconds along player velocity */
  predictiveLookaheadSec: number;
}

export function createStreamingConfig(worldAreaKm2: WorldAreaKm2 = 64): StreamingConfig {
  return {
    worldAreaKm2,
    cellSizeMeters: 128,
    lod0Radius: 1,
    lod1Radius: 2,
    lod2Radius: 3,
    floatingOriginThresholdMeters: 512,
    predictiveLookaheadSec: 2.5,
  };
}

export const DEFAULT_64KM2_STREAMING_CONFIG: StreamingConfig = createStreamingConfig(64);

export interface WorldBounds {
  sideMeters: number;
  halfMeters: number;
  minWorld: number;
  maxWorld: number;
  minCell: number;
  maxCell: number;
  cellsPerAxis: number;
  totalCells: number;
}

export interface StreamingDiff {
  toUnmount: string[];
  toMount: WorldCellSpec[];
  originShifted: boolean;
  originX: number;
  originZ: number;
}

/**
 * Scalable 4 / 16 / 64 km²+ world streaming & floating-origin planner.
 * Computes exact, symmetric cell boundaries, bounded O(1) active cell diffs
 * (at most 49 active cells for lod2Radius=3), predictive velocity-prioritized
 * mount ordering, and 512 m floating-origin rebasing.
 */
export class WorldStreamingPlanner {
  readonly sideMeters: number;
  readonly halfMeters: number;
  readonly minCell: number;
  readonly maxCell: number;
  readonly cellsPerAxis: number;
  readonly halfCells: number;
  readonly totalCells: number;

  private originX = 0;
  private originZ = 0;
  private originRebases = 0;
  private readonly activeCells = new Map<string, WorldCellSpec>();

  constructor(readonly config: StreamingConfig = DEFAULT_64KM2_STREAMING_CONFIG) {
    this.sideMeters = Math.round(Math.sqrt(config.worldAreaKm2) * 1000);
    this.halfMeters = this.sideMeters / 2;
    const cs = config.cellSizeMeters;
    // Exact inclusive cell bounds covering [-halfMeters, +halfMeters] symmetrically
    this.minCell = Math.floor(-this.halfMeters / cs);
    this.maxCell = Math.floor((this.halfMeters - 0.001) / cs);
    this.cellsPerAxis = this.maxCell - this.minCell + 1;
    this.halfCells = Math.floor(this.cellsPerAxis / 2);
    this.totalCells = this.cellsPerAxis * this.cellsPerAxis;
  }

  getBounds(): WorldBounds {
    return {
      sideMeters: this.sideMeters,
      halfMeters: this.halfMeters,
      minWorld: -this.halfMeters,
      maxWorld: this.halfMeters,
      minCell: this.minCell,
      maxCell: this.maxCell,
      cellsPerAxis: this.cellsPerAxis,
      totalCells: this.totalCells,
    };
  }

  clampWorldPosition(wx: number, wz: number, margin = 4): { x: number; z: number } {
    const limit = Math.max(16, this.halfMeters - margin);
    return {
      x: clamp(wx, -limit, limit),
      z: clamp(wz, -limit, limit),
    };
  }

  isCellInBounds(cx: number, cz: number): boolean {
    return cx >= this.minCell && cx <= this.maxCell && cz >= this.minCell && cz <= this.maxCell;
  }

  getOrigin(): { x: number; z: number } {
    return { x: this.originX, z: this.originZ };
  }

  getOriginRebaseCount(): number {
    return this.originRebases;
  }

  getActiveCount(): number {
    return this.activeCells.size;
  }

  worldToLocal(wx: number, wz: number): { x: number; z: number } {
    return { x: wx - this.originX, z: wz - this.originZ };
  }

  reset(): void {
    this.originX = 0;
    this.originZ = 0;
    this.originRebases = 0;
    this.activeCells.clear();
  }

  computeDesiredCells(
    camWorldX: number,
    camWorldZ: number,
    velX = 0,
    velZ = 0
  ): Map<string, WorldCellSpec> {
    const { cellSizeMeters, lod0Radius, lod1Radius, lod2Radius, predictiveLookaheadSec } = this.config;
    // Predictive lookahead biased gently in travel direction (capped to 1 cell)
    const leadX = clamp(velX * predictiveLookaheadSec, -cellSizeMeters, cellSizeMeters);
    const leadZ = clamp(velZ * predictiveLookaheadSec, -cellSizeMeters, cellSizeMeters);
    const focusX = clamp(camWorldX + leadX * 0.5, -this.halfMeters, this.halfMeters - 0.001);
    const focusZ = clamp(camWorldZ + leadZ * 0.5, -this.halfMeters, this.halfMeters - 0.001);

    const centerCx = clamp(Math.floor(focusX / cellSizeMeters), this.minCell, this.maxCell);
    const centerCz = clamp(Math.floor(focusZ / cellSizeMeters), this.minCell, this.maxCell);
    const desired = new Map<string, WorldCellSpec>();

    for (let dz = -lod2Radius; dz <= lod2Radius; dz++) {
      for (let dx = -lod2Radius; dx <= lod2Radius; dx++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        if (!this.isCellInBounds(cx, cz)) continue;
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
   * Mounts are prioritized toward the predictive lookahead position and closest LOD.
   */
  step(
    camWorldX: number,
    camWorldZ: number,
    maxMountsPerFrame = 2,
    velX = 0,
    velZ = 0
  ): StreamingDiff {
    let originShifted = false;
    const distFromOrigin = Math.hypot(camWorldX - this.originX, camWorldZ - this.originZ);
    if (distFromOrigin > this.config.floatingOriginThresholdMeters) {
      const cs = this.config.cellSizeMeters;
      this.originX = Math.round(camWorldX / cs) * cs;
      this.originZ = Math.round(camWorldZ / cs) * cs;
      this.originRebases++;
      originShifted = true;
    }

    const desired = this.computeDesiredCells(camWorldX, camWorldZ, velX, velZ);
    const toUnmount: string[] = [];

    for (const [key, cur] of this.activeCells) {
      const next = desired.get(key);
      if (!next || cur.lod !== next.lod) {
        toUnmount.push(key);
        this.activeCells.delete(key);
      }
    }

    // Prioritize missing cells closest to the predictive lookahead point
    const cs = this.config.cellSizeMeters;
    const predX = camWorldX + clamp(velX * this.config.predictiveLookaheadSec, -cs, cs);
    const predZ = camWorldZ + clamp(velZ * this.config.predictiveLookaheadSec, -cs, cs);

    const candidates: Array<{ spec: WorldCellSpec; score: number }> = [];
    for (const [key, spec] of desired) {
      if (!this.activeCells.has(key)) {
        const cxMid = spec.worldMinX + cs * 0.5;
        const czMid = spec.worldMinZ + cs * 0.5;
        const distSq = (cxMid - predX) * (cxMid - predX) + (czMid - predZ) * (czMid - predZ);
        // Strongly prefer lower LOD index + closer to predictive point
        const score = spec.lod * 1_000_000 + distSq;
        candidates.push({ spec, score });
      }
    }
    candidates.sort((a, b) => a.score - b.score);

    const toMount: WorldCellSpec[] = [];
    for (let i = 0; i < candidates.length && toMount.length < maxMountsPerFrame; i++) {
      const { spec } = candidates[i];
      toMount.push(spec);
      this.activeCells.set(spec.key, spec);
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
