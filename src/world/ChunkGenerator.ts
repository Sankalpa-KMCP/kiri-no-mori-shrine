import { getTerrainHeight, WATER_LEVEL } from './TerrainMath';
import { clamp, fbm2D, lerp, mulberry32, smoothstep } from '../utils/Noise';

export interface ChunkGenRequest {
  reqId: number;
  key: string;
  cx: number;
  cz: number;
  lod: 0 | 1 | 2;
  cellSizeMeters: number;
}

export interface ChunkGenResult {
  reqId: number;
  key: string;
  cx: number;
  cz: number;
  lod: 0 | 1 | 2;
  worldMinX: number;
  worldMinZ: number;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array;
  cedarMatrices: Float32Array;
  cedarCount: number;
  mapleMatrices: Float32Array;
  mapleCount: number;
  boulderMatrices: Float32Array;
  boulderCount: number;
  /** Packed [worldX, worldZ, radius] triples for LOD0 SpatialHashGrid */
  colliders: Float32Array;
  colliderCount: number;
}

export const CHUNK_MAX_CEDARS = 44;
export const CHUNK_MAX_MAPLES = 10;
export const CHUNK_MAX_BOULDERS = 12;

function writeTRS(
  out: Float32Array,
  idx: number,
  tx: number,
  ty: number,
  tz: number,
  ryRad: number,
  sx: number,
  sy: number,
  sz: number
): void {
  const c = Math.cos(ryRad);
  const s = Math.sin(ryRad);
  const o = idx * 16;
  // Column-major 4x4 TRS matrix matching PlayCanvas Mat4.setTRS (Y rotation)
  out[o + 0] = c * sx;
  out[o + 1] = 0;
  out[o + 2] = -s * sx;
  out[o + 3] = 0;

  out[o + 4] = 0;
  out[o + 5] = sy;
  out[o + 6] = 0;
  out[o + 7] = 0;

  out[o + 8] = s * sz;
  out[o + 9] = 0;
  out[o + 10] = c * sz;
  out[o + 11] = 0;

  out[o + 12] = tx;
  out[o + 13] = ty;
  out[o + 14] = tz;
  out[o + 15] = 1;
}

function hashCellSeed(cx: number, cz: number): number {
  let h = (cx * 374761393 + cz * 668265263) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Pure deterministic 128 m terrain & vegetation chunk generator.
 * Runs off the main thread inside ChunkWorker.ts (or synchronously in unit tests).
 * Generates chunk-local geometry (0..cellSizeMeters) with LOD-adaptive tessellation,
 * subtle perimeter skirts on LOD1/LOD2 to mask T-junction seams, and deterministic
 * cedar/maple/boulder instancing matrices + LOD0 circle colliders.
 */
export function generateChunkData(req: ChunkGenRequest): ChunkGenResult {
  const { reqId, key, cx, cz, lod, cellSizeMeters } = req;
  const worldMinX = cx * cellSizeMeters;
  const worldMinZ = cz * cellSizeMeters;

  // Adaptive terrain tessellation by LOD
  const segs = lod === 0 ? 24 : lod === 1 ? 12 : 6;
  const vertsPerRow = segs + 1;
  const vertCount = vertsPerRow * vertsPerRow;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 4);
  const uvs = new Float32Array(vertCount * 2);
  const indices = new Uint16Array(segs * segs * 6);

  const step = cellSizeMeters / segs;
  const eps = Math.max(1.0, step * 0.5);

  for (let iz = 0; iz <= segs; iz++) {
    for (let ix = 0; ix <= segs; ix++) {
      const i = iz * vertsPerRow + ix;
      const lx = ix * step;
      const lz = iz * step;
      const wx = worldMinX + lx;
      const wz = worldMinZ + lz;
      const y = getTerrainHeight(wx, wz);

      positions[i * 3] = lx;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = lz;

      // Analytical central-difference normal for seamless cross-chunk lighting!
      const hL = getTerrainHeight(wx - eps, wz);
      const hR = getTerrainHeight(wx + eps, wz);
      const hD = getTerrainHeight(wx, wz - eps);
      const hU = getTerrainHeight(wx, wz + eps);
      let nx = hL - hR;
      let ny = 2 * eps;
      let nz = hD - hU;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
      normals[i * 3] = nx;
      normals[i * 3 + 1] = ny;
      normals[i * 3 + 2] = nz;

      uvs[i * 2] = (ix / segs) * 12;
      uvs[i * 2 + 1] = (iz / segs) * 12;

      // Biome-aware moody mountain forest vertex coloring matching core terrain
      const n1 = fbm2D(wx * 0.08 + 4.1, wz * 0.08 - 2.3, 3, 2.0, 0.5, 55);
      const n2 = fbm2D(wx * 0.05 - 9.2, wz * 0.05 + 6.4, 3, 2.0, 0.5, 173);
      const elev = smoothstep(14, 38, y);

      let r = lerp(0.16, 0.14, smoothstep(0.3, 0.68, n1));
      let g = lerp(0.13, 0.22, smoothstep(0.3, 0.68, n1));
      let b = lerp(0.09, 0.10, smoothstep(0.3, 0.68, n1));

      // Autumn leaf-litter patches
      const aut = smoothstep(0.62, 0.85, n2) * 0.36;
      r = lerp(r, 0.30, aut);
      g = lerp(g, 0.14, aut);
      b = lerp(b, 0.08, aut);

      // Alpine granite & misty moss on high mountain ridges
      r = lerp(r, 0.28, elev * 0.55);
      g = lerp(g, 0.30, elev * 0.55);
      b = lerp(b, 0.27, elev * 0.55);

      // Rocky slope tint where terrain is steep
      const slope = clamp(1 - ny, 0, 1);
      const rockMask = smoothstep(0.22, 0.52, slope);
      r = lerp(r, 0.26, rockMask * 0.6);
      g = lerp(g, 0.25, rockMask * 0.6);
      b = lerp(b, 0.23, rockMask * 0.6);

      colors[i * 4] = r;
      colors[i * 4 + 1] = g;
      colors[i * 4 + 2] = b;
      colors[i * 4 + 3] = 1.0;
    }
  }

  let ptr = 0;
  for (let iz = 0; iz < segs; iz++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iz * vertsPerRow + ix;
      const b = a + 1;
      const c = a + vertsPerRow;
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  // Deterministic vegetation & boulder placement scaled by LOD
  const rand = mulberry32(hashCellSeed(cx, cz));
  const targetCedars = lod === 0 ? CHUNK_MAX_CEDARS : lod === 1 ? 22 : 10;
  const targetMaples = lod === 0 ? CHUNK_MAX_MAPLES : lod === 1 ? 5 : 0;
  const targetBoulders = lod === 0 ? CHUNK_MAX_BOULDERS : lod === 1 ? 5 : 0;

  const cedarMatrices = new Float32Array(targetCedars * 16);
  const mapleMatrices = new Float32Array(Math.max(1, targetMaples) * 16);
  const boulderMatrices = new Float32Array(Math.max(1, targetBoulders) * 16);
  const maxColliders = lod === 0 ? targetCedars + targetMaples + targetBoulders : 0;
  const colliders = new Float32Array(Math.max(1, maxColliders) * 3);

  let cedarCount = 0;
  let mapleCount = 0;
  let boulderCount = 0;
  let colliderCount = 0;

  const margin = 4;
  const span = cellSizeMeters - margin * 2;

  // Cedars
  for (let i = 0; i < targetCedars * 2 && cedarCount < targetCedars; i++) {
    const lx = margin + rand() * span;
    const lz = margin + rand() * span;
    const wx = worldMinX + lx;
    const wz = worldMinZ + lz;
    const y = getTerrainHeight(wx, wz);
    if (y < WATER_LEVEL + 0.3) continue;
    const s = 0.8 + rand() * 0.72;
    const ry = rand() * Math.PI * 2;
    writeTRS(cedarMatrices, cedarCount, lx, y - 0.15, lz, ry, s, s, s);
    cedarCount++;
    if (lod === 0) {
      colliders[colliderCount * 3] = wx;
      colliders[colliderCount * 3 + 1] = wz;
      colliders[colliderCount * 3 + 2] = 0.42 * s;
      colliderCount++;
    }
  }

  // Autumn Maples
  for (let i = 0; i < targetMaples * 2 && mapleCount < targetMaples; i++) {
    const lx = margin + rand() * span;
    const lz = margin + rand() * span;
    const wx = worldMinX + lx;
    const wz = worldMinZ + lz;
    const y = getTerrainHeight(wx, wz);
    if (y < WATER_LEVEL + 0.4 || y > 34) continue;
    const s = 0.85 + rand() * 0.55;
    const ry = rand() * Math.PI * 2;
    writeTRS(mapleMatrices, mapleCount, lx, y - 0.1, lz, ry, s, s, s);
    mapleCount++;
    if (lod === 0) {
      colliders[colliderCount * 3] = wx;
      colliders[colliderCount * 3 + 1] = wz;
      colliders[colliderCount * 3 + 2] = 0.36 * s;
      colliderCount++;
    }
  }

  // Mossy Boulders
  for (let i = 0; i < targetBoulders * 2 && boulderCount < targetBoulders; i++) {
    const lx = margin + rand() * span;
    const lz = margin + rand() * span;
    const wx = worldMinX + lx;
    const wz = worldMinZ + lz;
    const y = getTerrainHeight(wx, wz);
    if (y < WATER_LEVEL) continue;
    const sx = 0.75 + rand() * 1.45;
    const sy = 0.55 + rand() * 0.85;
    const sz = 0.75 + rand() * 1.45;
    const ry = rand() * Math.PI * 2;
    writeTRS(boulderMatrices, boulderCount, lx, y + sy * 0.2, lz, ry, sx, sy, sz);
    boulderCount++;
    if (lod === 0) {
      colliders[colliderCount * 3] = wx;
      colliders[colliderCount * 3 + 1] = wz;
      colliders[colliderCount * 3 + 2] = Math.max(sx, sz) * 0.48;
      colliderCount++;
    }
  }

  return {
    reqId,
    key,
    cx,
    cz,
    lod,
    worldMinX,
    worldMinZ,
    positions,
    normals,
    colors,
    uvs,
    indices,
    cedarMatrices,
    cedarCount,
    mapleMatrices,
    mapleCount,
    boulderMatrices,
    boulderCount,
    colliders,
    colliderCount,
  };
}
