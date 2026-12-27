import { getTerrainHeight, WATER_LEVEL } from './TerrainMath';
import { OUTER_WATER_LEVEL, sampleBiome } from './Biomes';
import { SEA_LEVEL, sampleOuterDistrictTerrace } from './WorldManifest';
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
  bambooMatrices: Float32Array;
  bambooCount: number;
  boulderMatrices: Float32Array;
  boulderCount: number;
  landmarkMatrices: Float32Array;
  landmarkCount: number;
  hasWater: boolean;
  waterY: number;
  hasWaterfall: boolean;
  waterfallX: number;
  waterfallY: number;
  waterfallZ: number;
  /** Packed [worldX, worldZ, radius] triples for LOD0 SpatialHashGrid */
  colliders: Float32Array;
  colliderCount: number;
}

export const CHUNK_MAX_CEDARS = 44;
export const CHUNK_MAX_MAPLES = 16;
export const CHUNK_MAX_BAMBOO = 36;
export const CHUNK_MAX_BOULDERS = 14;
export const CHUNK_MAX_LANDMARKS = 2;

const SKIRT_DROP = 4.5;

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
 * Pure deterministic 128 m terrain, biome, river/waterfall & vegetation chunk generator.
 * - Extrudes 4.5 m vertical perimeter skirts along all 4 edges so LOD0↔LOD1 and LOD1↔LOD2
 *   transitions never show T-junction sky cracks.
 * - Populates biome-specific vegetation (cedar forests, bamboo valleys, autumn maple groves,
 *   alpine granite peaks), mountain pilgrimage trails, wayside torii gates, rivers & waterfalls.
 */
export function generateChunkData(req: ChunkGenRequest): ChunkGenResult {
  const { reqId, key, cx, cz, lod, cellSizeMeters } = req;
  const worldMinX = cx * cellSizeMeters;
  const worldMinZ = cz * cellSizeMeters;

  const segs = lod === 0 ? 24 : lod === 1 ? 12 : 6;
  const vertsPerRow = segs + 1;
  const gridVertCount = vertsPerRow * vertsPerRow;
  // Perimeter skirt adds (segs + 1) vertices per side × 4 sides
  const skirtVertCount = vertsPerRow * 4;
  const totalVertCount = gridVertCount + skirtVertCount;

  const gridIdxCount = segs * segs * 6;
  const skirtIdxCount = segs * 4 * 6;

  const positions = new Float32Array(totalVertCount * 3);
  const normals = new Float32Array(totalVertCount * 3);
  const colors = new Float32Array(totalVertCount * 4);
  const uvs = new Float32Array(totalVertCount * 2);
  const indices = new Uint16Array(gridIdxCount + skirtIdxCount);

  const step = cellSizeMeters / segs;
  const eps = Math.max(1.0, step * 0.5);

  let hasWater = false;
  let hasWaterfall = false;
  let waterfallX = 0;
  let waterfallY = 0;
  let waterfallZ = 0;

  for (let iz = 0; iz <= segs; iz++) {
    for (let ix = 0; ix <= segs; ix++) {
      const i = iz * vertsPerRow + ix;
      const lx = ix * step;
      const lz = iz * step;
      const wx = worldMinX + lx;
      const wz = worldMinZ + lz;
      const y = getTerrainHeight(wx, wz);
      const bio = sampleBiome(wx, wz, y);

      if ((bio.riverMask > 0.35 || bio.pondMask > 0.3 || bio.lakeMask > 0.25) && y < OUTER_WATER_LEVEL + 0.15) {
        hasWater = true;
      }

      positions[i * 3] = lx;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = lz;

      // Analytical central-difference normal for seamless cross-chunk lighting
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

      // Detect river-adjacent steep cliff for procedural waterfall placement
      if (
        !hasWaterfall &&
        lod <= 1 &&
        bio.riverMask > 0.08 &&
        bio.riverMask < 0.45 &&
        y > OUTER_WATER_LEVEL + 5.5 &&
        ny < 0.86
      ) {
        hasWaterfall = true;
        waterfallX = lx;
        waterfallY = y;
        waterfallZ = lz;
      }

      // Multi-biome moody vertex coloring
      const n1 = fbm2D(wx * 0.08 + 4.1, wz * 0.08 - 2.3, 3, 2.0, 0.5, 55);
      const n2 = fbm2D(wx * 0.05 - 9.2, wz * 0.05 + 6.4, 3, 2.0, 0.5, 173);

      let r = lerp(0.16, 0.14, smoothstep(0.3, 0.68, n1));
      let g = lerp(0.13, 0.22, smoothstep(0.3, 0.68, n1));
      let b = lerp(0.09, 0.10, smoothstep(0.3, 0.68, n1));

      if (bio.biome === 'bamboo_valley') {
        r = lerp(r, 0.12, 0.7);
        g = lerp(g, 0.27, 0.7);
        b = lerp(b, 0.11, 0.7);
      } else if (bio.biome === 'maple_grove') {
        const aut = smoothstep(0.35, 0.78, n2);
        r = lerp(r, 0.36, 0.55 + aut * 0.3);
        g = lerp(g, 0.16, 0.55 + aut * 0.2);
        b = lerp(b, 0.08, 0.55);
      } else if (bio.biome === 'alpine_peaks') {
        const snow = smoothstep(42.0, 56.0, y) * smoothstep(0.55, 0.85, ny);
        r = lerp(0.28, 0.76, snow);
        g = lerp(0.29, 0.78, snow);
        b = lerp(0.28, 0.82, snow);
      } else if (bio.biome === 'coastal_shore') {
        // Warm sandy coastal beach & tide-washed rock
        const sand = smoothstep(SEA_LEVEL - 1.0, SEA_LEVEL + 4.5, y);
        r = lerp(0.36, 0.56, sand);
        g = lerp(0.34, 0.50, sand);
        b = lerp(0.28, 0.38, sand);
      } else if (bio.biome === 'lake_basin') {
        r = lerp(r, 0.14, 0.55);
        g = lerp(g, 0.24, 0.55);
        b = lerp(b, 0.18, 0.55);
      }

      // Rocky slope exposure on steep cliffs
      const slope = clamp(1 - ny, 0, 1);
      const rockMask = smoothstep(0.2, 0.5, slope);
      r = lerp(r, 0.26, rockMask * 0.65);
      g = lerp(g, 0.25, rockMask * 0.65);
      b = lerp(b, 0.24, rockMask * 0.65);

      // Mountain pilgrimage trail gravel
      if (bio.trailMask > 0.02) {
        r = lerp(r, 0.43, bio.trailMask * 0.78);
        g = lerp(g, 0.40, bio.trailMask * 0.78);
        b = lerp(b, 0.35, bio.trailMask * 0.78);
      }

      // Wet dark river stone banks, pond beds & pale shoreline foam ribbon
      const waterMask = Math.max(bio.riverMask, bio.pondMask, bio.lakeMask);
      if (waterMask > 0.04 || y < OUTER_WATER_LEVEL + 0.5) {
        const wet = clamp(Math.max(waterMask, 1.0 - smoothstep(OUTER_WATER_LEVEL - 0.2, OUTER_WATER_LEVEL + 0.6, y)) * 0.85, 0, 1);
        r = lerp(r, 0.09, wet);
        g = lerp(g, 0.12, wet);
        b = lerp(b, 0.11, wet);
        // Subtle white-turquoise shoreline foam band right at water edge
        const foam = (1.0 - smoothstep(0.0, 0.55, Math.abs(y - OUTER_WATER_LEVEL))) * clamp(waterMask * 1.4, 0, 1);
        if (foam > 0.02) {
          r = lerp(r, 0.72, foam * 0.65);
          g = lerp(g, 0.84, foam * 0.65);
          b = lerp(b, 0.85, foam * 0.65);
        }
      }
      if (bio.coastSeaMask > 0.04) {
        const seaFoam = 1.0 - smoothstep(0.0, 0.75, Math.abs(y - SEA_LEVEL));
        if (seaFoam > 0.02) {
          r = lerp(r, 0.80, seaFoam * 0.72);
          g = lerp(g, 0.89, seaFoam * 0.72);
          b = lerp(b, 0.92, seaFoam * 0.72);
        }
      }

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

  // Extrude 4.5 m vertical perimeter skirts along North, South, West, East edges
  let vSkirt = gridVertCount;
  const copySkirtVert = (srcIdx: number): number => {
    const dst = vSkirt++;
    positions[dst * 3] = positions[srcIdx * 3];
    positions[dst * 3 + 1] = positions[srcIdx * 3 + 1] - SKIRT_DROP;
    positions[dst * 3 + 2] = positions[srcIdx * 3 + 2];
    normals[dst * 3] = normals[srcIdx * 3];
    normals[dst * 3 + 1] = normals[srcIdx * 3 + 1];
    normals[dst * 3 + 2] = normals[srcIdx * 3 + 2];
    colors[dst * 4] = colors[srcIdx * 4] * 0.85;
    colors[dst * 4 + 1] = colors[srcIdx * 4 + 1] * 0.85;
    colors[dst * 4 + 2] = colors[srcIdx * 4 + 2] * 0.85;
    colors[dst * 4 + 3] = 1.0;
    uvs[dst * 2] = uvs[srcIdx * 2];
    uvs[dst * 2 + 1] = uvs[srcIdx * 2 + 1];
    return dst;
  };

  const addEdgeSkirt = (edgeIndices: number[], flipWinding: boolean) => {
    const skirtIndices: number[] = new Array(edgeIndices.length);
    for (let i = 0; i < edgeIndices.length; i++) {
      skirtIndices[i] = copySkirtVert(edgeIndices[i]);
    }
    for (let i = 0; i < edgeIndices.length - 1; i++) {
      const t0 = edgeIndices[i];
      const t1 = edgeIndices[i + 1];
      const b0 = skirtIndices[i];
      const b1 = skirtIndices[i + 1];
      if (flipWinding) {
        indices[ptr++] = t0;
        indices[ptr++] = t1;
        indices[ptr++] = b0;
        indices[ptr++] = b0;
        indices[ptr++] = t1;
        indices[ptr++] = b1;
      } else {
        indices[ptr++] = t0;
        indices[ptr++] = b0;
        indices[ptr++] = t1;
        indices[ptr++] = t1;
        indices[ptr++] = b0;
        indices[ptr++] = b1;
      }
    }
  };

  const northEdge: number[] = [];
  const southEdge: number[] = [];
  const westEdge: number[] = [];
  const eastEdge: number[] = [];
  for (let i = 0; i <= segs; i++) {
    northEdge.push(i);
    southEdge.push(segs * vertsPerRow + i);
    westEdge.push(i * vertsPerRow);
    eastEdge.push(i * vertsPerRow + segs);
  }
  addEdgeSkirt(northEdge, false);
  addEdgeSkirt(southEdge, true);
  addEdgeSkirt(westEdge, true);
  addEdgeSkirt(eastEdge, false);

  // Biome-driven vegetation, boulders & wayside landmarks scaled by LOD
  const rand = mulberry32(hashCellSeed(cx, cz));
  const midX = worldMinX + cellSizeMeters * 0.5;
  const midZ = worldMinZ + cellSizeMeters * 0.5;
  const centerBiome = sampleBiome(midX, midZ, getTerrainHeight(midX, midZ)).biome;

  const cedarCap =
    centerBiome === 'bamboo_valley'
      ? lod === 0 ? 12 : lod === 1 ? 6 : 3
      : centerBiome === 'alpine_peaks'
        ? lod === 0 ? 18 : lod === 1 ? 10 : 5
        : lod === 0 ? CHUNK_MAX_CEDARS : lod === 1 ? 22 : 10;

  const mapleCap =
    centerBiome === 'maple_grove'
      ? lod === 0 ? CHUNK_MAX_MAPLES : lod === 1 ? 9 : 0
      : centerBiome === 'alpine_peaks'
        ? 0
        : lod === 0 ? 8 : lod === 1 ? 4 : 0;

  const bambooCap =
    centerBiome === 'bamboo_valley'
      ? lod === 0 ? CHUNK_MAX_BAMBOO : lod === 1 ? 18 : 0
      : 0;

  const boulderCap =
    centerBiome === 'alpine_peaks'
      ? lod === 0 ? CHUNK_MAX_BOULDERS : lod === 1 ? 8 : 0
      : lod === 0 ? 10 : lod === 1 ? 4 : 0;

  const cedarMatrices = new Float32Array(Math.max(1, cedarCap) * 16);
  const mapleMatrices = new Float32Array(Math.max(1, mapleCap) * 16);
  const bambooMatrices = new Float32Array(Math.max(1, bambooCap) * 16);
  const boulderMatrices = new Float32Array(Math.max(1, boulderCap) * 16);
  const landmarkMatrices = new Float32Array(CHUNK_MAX_LANDMARKS * 16);
  const maxColliders = lod === 0 ? cedarCap + mapleCap + boulderCap + CHUNK_MAX_LANDMARKS * 2 : 0;
  const colliders = new Float32Array(Math.max(1, maxColliders) * 3);

  let cedarCount = 0;
  let mapleCount = 0;
  let bambooCount = 0;
  let boulderCount = 0;
  let landmarkCount = 0;
  let colliderCount = 0;

  const margin = 4;
  const span = cellSizeMeters - margin * 2;
  const minDryY = Math.max(WATER_LEVEL + 0.3, OUTER_WATER_LEVEL + 0.35);
  const isBlocked = (wx: number, wz: number, y: number) => {
    const b = sampleBiome(wx, wz, y);
    if (b.trailMask > 0.22 || b.riverMask > 0.18 || b.pondMask > 0.18 || b.lakeMask > 0.15 || b.coastSeaMask > 0.12) {
      return true;
    }
    if (sampleOuterDistrictTerrace(wx, wz).mask > 0.15) return true;
    return false;
  };

  // Cedars
  for (let i = 0; i < cedarCap * 2 && cedarCount < cedarCap; i++) {
    const lx = margin + rand() * span;
    const lz = margin + rand() * span;
    const wx = worldMinX + lx;
    const wz = worldMinZ + lz;
    const y = getTerrainHeight(wx, wz);
    if (y < minDryY || y > 48 || isBlocked(wx, wz, y)) continue;
    const alpineShrink = y > 36 ? 0.68 : 1.0;
    const s = (0.78 + rand() * 0.72) * alpineShrink;
    writeTRS(cedarMatrices, cedarCount, lx, y - 0.15, lz, rand() * Math.PI * 2, s, s, s);
    cedarCount++;
    if (lod === 0) {
      colliders[colliderCount * 3] = wx;
      colliders[colliderCount * 3 + 1] = wz;
      colliders[colliderCount * 3 + 2] = 0.42 * s;
      colliderCount++;
    }
  }

  // Autumn Maples
  for (let i = 0; i < mapleCap * 2 && mapleCount < mapleCap; i++) {
    const lx = margin + rand() * span;
    const lz = margin + rand() * span;
    const wx = worldMinX + lx;
    const wz = worldMinZ + lz;
    const y = getTerrainHeight(wx, wz);
    if (y < minDryY || y > 34 || isBlocked(wx, wz, y)) continue;
    const s = 0.85 + rand() * 0.58;
    writeTRS(mapleMatrices, mapleCount, lx, y - 0.1, lz, rand() * Math.PI * 2, s, s, s);
    mapleCount++;
    if (lod === 0) {
      colliders[colliderCount * 3] = wx;
      colliders[colliderCount * 3 + 1] = wz;
      colliders[colliderCount * 3 + 2] = 0.36 * s;
      colliderCount++;
    }
  }

  // Bamboo Groves (clustered culms in sheltered bamboo valleys)
  for (let i = 0; i < bambooCap * 2 && bambooCount < bambooCap; i++) {
    const lx = margin + rand() * span;
    const lz = margin + rand() * span;
    const wx = worldMinX + lx;
    const wz = worldMinZ + lz;
    const y = getTerrainHeight(wx, wz);
    if (y < minDryY || y > 24 || isBlocked(wx, wz, y)) continue;
    const s = 0.85 + rand() * 0.45;
    writeTRS(bambooMatrices, bambooCount, lx, y - 0.1, lz, rand() * Math.PI * 2, s, s * (0.9 + rand() * 0.35), s);
    bambooCount++;
  }

  // Mossy / Alpine Boulders
  for (let i = 0; i < boulderCap * 2 && boulderCount < boulderCap; i++) {
    const lx = margin + rand() * span;
    const lz = margin + rand() * span;
    const wx = worldMinX + lx;
    const wz = worldMinZ + lz;
    const y = getTerrainHeight(wx, wz);
    if (y < OUTER_WATER_LEVEL - 0.3) continue;
    const b = sampleBiome(wx, wz, y);
    if (b.trailMask > 0.35) continue;
    const sx = 0.8 + rand() * 1.5;
    const sy = 0.55 + rand() * 0.9;
    const sz = 0.8 + rand() * 1.5;
    writeTRS(boulderMatrices, boulderCount, lx, y + sy * 0.2, lz, rand() * Math.PI * 2, sx, sy, sz);
    boulderCount++;
    if (lod === 0) {
      colliders[colliderCount * 3] = wx;
      colliders[colliderCount * 3 + 1] = wz;
      colliders[colliderCount * 3 + 2] = Math.max(sx, sz) * 0.48;
      colliderCount++;
    }
  }

  // Wayside Trail Torii Gates along mountain pilgrimage trails (LOD0/LOD1)
  if (lod <= 1 && (Math.abs(cx + cz) % 2 === 0)) {
    for (let t = 0; t < 16 && landmarkCount < 1; t++) {
      const lx = 16 + rand() * (cellSizeMeters - 32);
      const lz = 16 + rand() * (cellSizeMeters - 32);
      const wx = worldMinX + lx;
      const wz = worldMinZ + lz;
      const y = getTerrainHeight(wx, wz);
      const b = sampleBiome(wx, wz, y);
      if (b.trailMask > 0.6 && y > minDryY && b.riverMask < 0.1) {
        const yaw = Math.abs(wx) > Math.abs(wz) ? Math.PI * 0.5 : 0;
        writeTRS(landmarkMatrices, landmarkCount, lx, y, lz, yaw, 1, 1, 1);
        landmarkCount++;
        if (lod === 0) {
          // Two torii pillar colliders
          const px = Math.cos(yaw) * 1.65;
          const pz = -Math.sin(yaw) * 1.65;
          colliders[colliderCount * 3] = wx - px;
          colliders[colliderCount * 3 + 1] = wz - pz;
          colliders[colliderCount * 3 + 2] = 0.32;
          colliderCount++;
          colliders[colliderCount * 3] = wx + px;
          colliders[colliderCount * 3 + 1] = wz + pz;
          colliders[colliderCount * 3 + 2] = 0.32;
          colliderCount++;
        }
      }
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
    bambooMatrices,
    bambooCount,
    boulderMatrices,
    boulderCount,
    landmarkMatrices,
    landmarkCount,
    hasWater,
    waterY: OUTER_WATER_LEVEL,
    hasWaterfall,
    waterfallX,
    waterfallY,
    waterfallZ,
    colliders,
    colliderCount,
  };
}
