import * as pc from 'playcanvas';
import { PBRTextureSet } from '../types';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { initAssetCompression, upgradeTextureFromUrl } from '../graphics/AssetCompression';
import { clamp, lerp, tileableFbm2D, tileableNoise2D } from '../utils/Noise';

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  return [canvas, ctx];
}

function buildNormalFromHeight(height: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const [canvas, ctx] = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const tl = height[ym * size + xm];
      const t = height[ym * size + x];
      const tr = height[ym * size + xp];
      const l = height[y * size + xm];
      const r = height[y * size + xp];
      const bl = height[yp * size + xm];
      const b = height[yp * size + x];
      const br = height[yp * size + xp];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + 1.0);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function buildGrayscaleCanvas(values: Float32Array, size: number): HTMLCanvasElement {
  const [canvas, ctx] = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let i = 0; i < size * size; i++) {
    const v = Math.round(clamp(values[i], 0, 1) * 255);
    const idx = i * 4;
    data[idx] = v;
    data[idx + 1] = v;
    data[idx + 2] = v;
    data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function smoothStepLocal(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Generates seamless procedural PBR texture sets & botanical alpha-cutout maps,
 * reusing the original Kiri-no-Mori Shrine canvas algorithms and uploading to PlayCanvas.
 */
export class ProceduralTextureLibrary {
  readonly mossyGranite: PBRTextureSet;
  readonly darkStone: PBRTextureSet;
  readonly cliffRock: PBRTextureSet;
  readonly coastSand: PBRTextureSet;
  readonly vermilionLacquer: PBRTextureSet;
  readonly cedarTimber: PBRTextureSet;
  readonly roofTiles: PBRTextureSet;
  readonly cedarBark: PBRTextureSet;
  readonly bambooCulm: PBRTextureSet;
  readonly forestGround: PBRTextureSet;
  readonly courtyardGravel: PBRTextureSet;
  readonly waterNormal: pc.Texture;
  readonly mapleFoliageMap: pc.Texture;
  readonly sakuraFoliageMap: pc.Texture;
  readonly cedarBoughMap: pc.Texture;
  readonly bambooLeafMap: pc.Texture;
  readonly shrinePlaqueMap: pc.Texture;
  private upgradedPbrCount = 0;

  constructor(
    private readonly device: pc.GraphicsDevice,
    private readonly registry: ResourceRegistry,
    isMobile: boolean
  ) {
    initAssetCompression();
    const sz = isMobile ? 256 : 320;
    this.mossyGranite = this.createMossyGranite(sz, 0.42, false);
    this.darkStone = this.createMossyGranite(sz, 0.16, true);
    this.cliffRock = this.createMossyGranite(sz, 0.08, true);
    this.coastSand = this.createCourtyardGravel(sz);
    this.vermilionLacquer = this.createVermilionLacquer(sz);
    this.cedarTimber = this.createCedarTimber(sz);
    this.roofTiles = this.createRoofTiles(sz);
    this.cedarBark = this.createCedarBark(sz);
    this.bambooCulm = this.createBambooCulm(isMobile ? 128 : 256);
    this.forestGround = this.createForestGround(sz);
    this.courtyardGravel = this.createCourtyardGravel(sz);
    this.waterNormal = this.createWaterNormal(256);
    this.mapleFoliageMap = this.createMapleFoliageTexture(256);
    this.sakuraFoliageMap = this.createSakuraFoliageTexture(256);
    this.cedarBoughMap = this.createCedarBoughTexture(256);
    this.bambooLeafMap = this.createBambooLeafTexture(256);
    this.shrinePlaqueMap = this.createShrinePlaqueTexture(256, 384);

    // Asynchronously upgrade all 9 core surface sets in-place with verified Poly Haven CC0 1K photogrammetry PBR maps
    void this.upgradeWithPhotogrammetryPbr(isMobile ? 512 : 1024);
  }

  getUpgradedPbrCount(): number {
    return this.upgradedPbrCount;
  }

  private async upgradeWithPhotogrammetryPbr(maxRes: number): Promise<void> {
    const mappings: Array<[PBRTextureSet, string]> = [
      [this.mossyGranite, 'mossy_rock'],
      [this.cliffRock, 'rock_face'],
      [this.forestGround, 'forest_soil'],
      [this.courtyardGravel, 'stone_pavers'],
      [this.coastSand, 'coast_sand'],
      [this.cedarTimber, 'hinoki_timber'],
      [this.cedarBark, 'cedar_bark'],
      [this.roofTiles, 'kawara_roof'],
      [this.darkStone, 'castle_stone'],
    ];

    const tasks: Array<Promise<void>> = [];
    for (const [set, prefix] of mappings) {
      tasks.push(
        upgradeTextureFromUrl(set.map, `/assets/pbr/${prefix}_diff.jpg`, maxRes).then((ok) => {
          if (ok) this.upgradedPbrCount++;
        }),
        upgradeTextureFromUrl(set.normalMap, `/assets/pbr/${prefix}_nor.jpg`, maxRes).then((ok) => {
          if (ok) this.upgradedPbrCount++;
        }),
        upgradeTextureFromUrl(set.roughnessMap, `/assets/pbr/${prefix}_arm.jpg`, maxRes).then((ok) => {
          if (ok) this.upgradedPbrCount++;
        })
      );
    }
    await Promise.all(tasks);
  }

  private toTexture(canvas: HTMLCanvasElement, srgb: boolean, repeat = true): pc.Texture {
    const tex = new pc.Texture(this.device, {
      width: canvas.width,
      height: canvas.height,
      format: pc.PIXELFORMAT_RGBA8,
      srgb,
      addressU: repeat ? pc.ADDRESS_REPEAT : pc.ADDRESS_CLAMP_TO_EDGE,
      addressV: repeat ? pc.ADDRESS_REPEAT : pc.ADDRESS_CLAMP_TO_EDGE,
      mipmaps: true,
      anisotropy: 8,
    });
    tex.setSource(canvas);
    return this.registry.trackTexture(tex);
  }

  private createMossyGranite(size: number, mossAmount: number, darker: boolean): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;
        const base = tileableFbm2D(u, v, 6, 4, darker ? 401 : 101);
        const micro = tileableFbm2D(u, v, 24, 3, 211);
        const crystal = tileableNoise2D(u, v, 64, 64, 307);
        const crackNoise = Math.abs(tileableFbm2D(u, v, 8, 3, 509) - 0.5) * 2.0;
        const crack = crackNoise < 0.08 ? crackNoise / 0.08 : 1.0;

        const mossField = tileableFbm2D(u, v, 5, 4, 709);
        const mossMask = clamp((mossField - (1.0 - mossAmount) + (1.0 - crack) * 0.25) * 3.0, 0, 1);

        height[i] = base * 0.55 + micro * 0.25 + crystal * 0.1 + crack * 0.1 + mossMask * 0.08;

        const stoneLum = (darker ? 0.22 : 0.42) + (base - 0.5) * 0.18 + (crystal - 0.5) * 0.12;
        let r = stoneLum * (darker ? 0.94 : 0.98) * crack;
        let g = stoneLum * (darker ? 0.95 : 0.97) * crack;
        let b = stoneLum * (darker ? 0.98 : 0.92) * crack;

        const mossR = 0.16 + micro * 0.1;
        const mossG = 0.28 + micro * 0.14;
        const mossB = 0.11 + micro * 0.05;
        r = lerp(r, mossR, mossMask * 0.85);
        g = lerp(g, mossG, mossMask * 0.85);
        b = lerp(b, mossB, mossMask * 0.85);

        const idx = i * 4;
        data[idx] = Math.round(clamp(r, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(g, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(b, 0, 1) * 255);
        data[idx + 3] = 255;
        rough[i] = lerp(0.84 - crystal * 0.12, 0.96, mossMask);
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: this.toTexture(albedoCanvas, true),
      normalMap: this.toTexture(buildNormalFromHeight(height, size, 3.2), false),
      roughnessMap: this.toTexture(buildGrayscaleCanvas(rough, size), false),
    };
  }

  private createVermilionLacquer(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;
        const grain = tileableFbm2D(u * 3.0, v * 0.5, 8, 4, 911);
        const fineGrain = tileableNoise2D(u, v, 64, 8, 953);
        const weather = tileableFbm2D(u, v, 4, 4, 977);
        const wearMask = clamp((weather - 0.62) * 3.2, 0, 1);
        const patina = clamp((tileableFbm2D(u * 2.0, v * 0.4, 6, 3, 991) - 0.58) * 1.8, 0, 0.45);

        height[i] = 0.5 + (grain - 0.5) * 0.35 + (fineGrain - 0.5) * 0.15 - wearMask * 0.12;
        let r = lerp(0.72 + (grain - 0.5) * 0.08, 0.34, wearMask * 0.42) * (1 - patina * 0.25);
        let g = lerp(0.145 + (grain - 0.5) * 0.03, 0.16, wearMask * 0.42) * (1 - patina * 0.28);
        let b = lerp(0.095 + (grain - 0.5) * 0.02, 0.11, wearMask * 0.42) * (1 - patina * 0.22);

        const idx = i * 4;
        data[idx] = Math.round(clamp(r, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(g, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(b, 0, 1) * 255);
        data[idx + 3] = 255;
        rough[i] = clamp(0.36 + wearMask * 0.38 + patina * 0.18, 0.25, 0.92);
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: this.toTexture(albedoCanvas, true),
      normalMap: this.toTexture(buildNormalFromHeight(height, size, 1.8), false),
      roughnessMap: this.toTexture(buildGrayscaleCanvas(rough, size), false),
    };
  }

  private createCedarTimber(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;
        const plankIndex = Math.floor(u * 6);
        const plankLocal = (u * 6) % 1;
        const seam = Math.min(plankLocal, 1 - plankLocal) < 0.028 ? 0.0 : 1.0;
        const grain = tileableFbm2D((u + plankIndex * 0.37) * 4.0, v * 0.5, 8, 4, 1201);
        const rings = Math.sin((grain * 14.0 + u * 22.0) * Math.PI) * 0.5 + 0.5;
        height[i] = (grain * 0.6 + rings * 0.4) * (0.25 + 0.75 * seam);

        const plankTint = 0.88 + ((plankIndex * 37) % 10) * 0.022;
        const lum = (0.19 + rings * 0.075 + (grain - 0.5) * 0.06) * plankTint * (0.35 + 0.65 * seam);
        const idx = i * 4;
        data[idx] = Math.round(clamp(lum * 1.18, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(lum * 0.82, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(lum * 0.58, 0, 1) * 255);
        data[idx + 3] = 255;
        rough[i] = clamp(0.72 + (1 - rings) * 0.15 + (1 - seam) * 0.2, 0.5, 0.96);
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: this.toTexture(albedoCanvas, true),
      normalMap: this.toTexture(buildNormalFromHeight(height, size, 2.4), false),
      roughnessMap: this.toTexture(buildGrayscaleCanvas(rough, size), false),
    };
  }

  private createRoofTiles(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;
        const colPos = (u * 10) % 1;
        const rowPos = (v * 12) % 1;
        const ridge = Math.exp(-Math.pow((colPos - 0.5) / 0.16, 2)) * 0.65;
        const lapShadow = smoothStepLocal(0.0, 0.14, rowPos);
        const weather = tileableFbm2D(u, v, 8, 4, 1601);
        const moss = clamp((weather - 0.68) * 3.0 * (1.0 - ridge), 0, 0.55);

        height[i] = clamp(0.2 + ridge + rowPos * 0.22, 0, 1);
        const baseLum = (0.145 + ridge * 0.055) * (0.62 + 0.38 * lapShadow);
        const r = lerp(baseLum * 0.94, 0.17, moss);
        const g = lerp(baseLum * 0.98, 0.24, moss);
        const b = lerp(baseLum * 1.08, 0.14, moss);

        const idx = i * 4;
        data[idx] = Math.round(clamp(r, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(g, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(b, 0, 1) * 255);
        data[idx + 3] = 255;
        rough[i] = clamp(0.46 - ridge * 0.12 + moss * 0.42 + (1 - lapShadow) * 0.25, 0.28, 0.95);
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: this.toTexture(albedoCanvas, true),
      normalMap: this.toTexture(buildNormalFromHeight(height, size, 3.8), false),
      roughnessMap: this.toTexture(buildGrayscaleCanvas(rough, size), false),
    };
  }

  private createCedarBark(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;
        const strip = tileableFbm2D(u * 4.0, v * 0.5, 8, 4, 2111);
        const ridge = Math.pow(Math.sin((u * 18.0 + strip * 2.5) * Math.PI) * 0.5 + 0.5, 1.4);
        const moss = clamp((tileableFbm2D(u, v, 5, 3, 2179) - 0.62) * 2.8, 0, 0.7);
        height[i] = ridge * 0.7 + strip * 0.3;

        const r = lerp((0.20 + ridge * 0.11 + strip * 0.05) * 1.08, 0.16, moss * 0.7);
        const g = lerp((0.14 + ridge * 0.075 + strip * 0.04) * 0.95, 0.27, moss * 0.7);
        const b = lerp((0.10 + ridge * 0.05 + strip * 0.03) * 0.85, 0.11, moss * 0.7);
        const idx = i * 4;
        data[idx] = Math.round(clamp(r, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(g, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(b, 0, 1) * 255);
        data[idx + 3] = 255;
        rough[i] = clamp(0.86 + (1 - ridge) * 0.1, 0.75, 0.98);
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: this.toTexture(albedoCanvas, true),
      normalMap: this.toTexture(buildNormalFromHeight(height, size, 3.6), false),
      roughnessMap: this.toTexture(buildGrayscaleCanvas(rough, size), false),
    };
  }

  private createBambooCulm(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      const seg = (v * 5) % 1;
      const ring = clamp(
        Math.exp(-Math.pow((seg - 0.05) / 0.025, 2)) + Math.exp(-Math.pow((seg - 0.09) / 0.02, 2)) * 0.6,
        0,
        1
      );
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;
        const fiber = tileableNoise2D(u, v, 48, 4, 2411);
        const shade = 0.85 + seg * 0.18;
        height[i] = 0.4 + ring * 0.5 + fiber * 0.08;
        const r = lerp((0.28 + fiber * 0.06) * shade, 0.62, ring * 0.65);
        const g = lerp((0.44 + fiber * 0.08) * shade, 0.64, ring * 0.65);
        const b = lerp((0.18 + fiber * 0.04) * shade, 0.42, ring * 0.65);
        const idx = i * 4;
        data[idx] = Math.round(clamp(r, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(g, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(b, 0, 1) * 255);
        data[idx + 3] = 255;
        rough[i] = clamp(0.38 + ring * 0.35 + fiber * 0.1, 0.3, 0.85);
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: this.toTexture(albedoCanvas, true),
      normalMap: this.toTexture(buildNormalFromHeight(height, size, 2.2), false),
      roughnessMap: this.toTexture(buildGrayscaleCanvas(rough, size), false),
    };
  }

  private createForestGround(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;
        const base = tileableFbm2D(u, v, 8, 4, 3001);
        const detail = tileableFbm2D(u, v, 32, 3, 3109);
        const speck = tileableNoise2D(u, v, 96, 96, 3203);
        height[i] = base * 0.55 + detail * 0.3 + speck * 0.15;
        const lum = 0.56 + (base - 0.5) * 0.28 + (detail - 0.5) * 0.16;
        const idx = i * 4;
        data[idx] = Math.round(clamp(lum * 1.0, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(lum * 1.02, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(lum * 0.92, 0, 1) * 255);
        data[idx + 3] = 255;
        rough[i] = clamp(0.88 + (1 - detail) * 0.1, 0.74, 0.98);
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: this.toTexture(albedoCanvas, true),
      normalMap: this.toTexture(buildNormalFromHeight(height, size, 2.4), false),
      roughnessMap: this.toTexture(buildGrayscaleCanvas(rough, size), false),
    };
  }

  private createCourtyardGravel(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;
        const rake = Math.sin(v * Math.PI * 32) * 0.5 + 0.5;
        const pebble = tileableNoise2D(u, v, 80, 80, 4111);
        const coarse = tileableFbm2D(u, v, 10, 3, 4157);
        height[i] = rake * 0.35 + pebble * 0.45 + coarse * 0.2;
        const lum = 0.44 + (pebble - 0.5) * 0.2 + (coarse - 0.5) * 0.1 + (rake - 0.5) * 0.06;
        const idx = i * 4;
        data[idx] = Math.round(clamp(lum * 1.02, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(lum * 1.0, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(lum * 0.95, 0, 1) * 255);
        data[idx + 3] = 255;
        rough[i] = clamp(0.88 + (pebble - 0.5) * 0.1, 0.78, 0.98);
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: this.toTexture(albedoCanvas, true),
      normalMap: this.toTexture(buildNormalFromHeight(height, size, 2.2), false),
      roughnessMap: this.toTexture(buildGrayscaleCanvas(rough, size), false),
    };
  }

  private createWaterNormal(size: number): pc.Texture {
    const h = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        h[y * size + x] =
          tileableFbm2D(u, v, 8, 4, 555) * 0.6 +
          Math.sin((u * 6 + v * 4) * Math.PI * 2) * 0.16 +
          Math.cos((u * 4 - v * 8) * Math.PI * 2) * 0.16;
      }
    }
    return this.toTexture(buildNormalFromHeight(h, size, 2.4), false);
  }

  private createMapleFoliageTexture(size: number): pc.Texture {
    const [canvas, ctx] = createCanvas(size);
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = '#3b241c';
    ctx.lineCap = 'round';
    for (let b = 0; b < 6; b++) {
      const a = (b / 6) * Math.PI * 2 + 0.3;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(size * 0.5, size * 0.52);
      ctx.quadraticCurveTo(
        size * 0.5 + Math.cos(a + 0.25) * size * 0.2,
        size * 0.5 + Math.sin(a + 0.25) * size * 0.2,
        size * 0.5 + Math.cos(a) * size * 0.38,
        size * 0.5 + Math.sin(a) * size * 0.38
      );
      ctx.stroke();
    }

    const drawLeaf = (cx: number, cy: number, r: number, rot: number, fill: string, vein: string) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.fillStyle = fill;
      ctx.beginPath();
      const lobes = 7;
      for (let i = 0; i < lobes; i++) {
        const a = -Math.PI * 0.85 + (i / (lobes - 1)) * Math.PI * 1.7;
        const lobeLen = r * (0.68 + 0.34 * Math.cos(a * 0.9));
        if (i === 0) ctx.moveTo(0, r * 0.12);
        ctx.lineTo(Math.sin(a - 0.17) * lobeLen * 0.42, -Math.cos(a - 0.17) * lobeLen * 0.42);
        ctx.lineTo(Math.sin(a) * lobeLen, -Math.cos(a) * lobeLen);
        ctx.lineTo(Math.sin(a + 0.17) * lobeLen * 0.44, -Math.cos(a + 0.17) * lobeLen * 0.44);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = vein;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let i = 1; i < lobes - 1; i++) {
        const a = -Math.PI * 0.85 + (i / (lobes - 1)) * Math.PI * 1.7;
        const lobeLen = r * (0.62 + 0.3 * Math.cos(a * 0.9));
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.sin(a) * lobeLen * 0.78, -Math.cos(a) * lobeLen * 0.78);
      }
      ctx.stroke();
      ctx.restore();
    };

    const shades = [
      ['#7f1a15', '#5a110e'],
      ['#a82419', '#791811'],
      ['#c9351e', '#942113'],
      ['#df5322', '#a83315'],
      ['#e97a29', '#b85418'],
      ['#f2a238', '#c4741f'],
    ];
    for (let i = 0; i < 44; i++) {
      const t = i / 44;
      const dist = Math.sqrt(t) * size * 0.41;
      const theta = i * 2.39996;
      const cx = size * 0.5 + Math.cos(theta) * dist;
      const cy = size * 0.5 + Math.sin(theta) * dist;
      const r = size * (0.095 + ((i * 19) % 7) * 0.008);
      const rot = theta + ((i * 13) % 10) * 0.25;
      const shadeIdx = Math.min(shades.length - 1, Math.floor(t * shades.length * 0.85 + ((i * 7) % 2)));
      drawLeaf(cx, cy, r, rot, shades[shadeIdx][0], shades[shadeIdx][1]);
    }
    return this.toTexture(canvas, true, false);
  }

  private createCedarBoughTexture(size: number): pc.Texture {
    const [canvas, ctx] = createCanvas(size);
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = '#3b2c20';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.94);
    ctx.quadraticCurveTo(size * 0.48, size * 0.5, size * 0.5, size * 0.08);
    ctx.stroke();

    const greens = ['#172b19', '#1f3820', '#294828', '#33582d', '#3e6633'];
    for (let i = 0; i < 160; i++) {
      const t = i / 160;
      const y = size * (0.1 + t * 0.82);
      const spread = Math.sin(t * Math.PI * 0.92) * size * 0.42;
      const side = i % 2 === 0 ? 1 : -1;
      const len = spread * (0.45 + ((i * 29) % 11) * 0.055);
      const xStart = size * 0.5 + side * ((i * 7) % 5) * 1.4;
      const xEnd = xStart + side * len;
      const yEnd = y - len * (0.28 + ((i * 13) % 5) * 0.05);
      ctx.strokeStyle = greens[Math.min(greens.length - 1, Math.floor(((i * 17) % 10) / 2))];
      ctx.lineWidth = 2.6 + (1 - t) * 1.6;
      ctx.beginPath();
      ctx.moveTo(xStart, y);
      ctx.lineTo(xEnd, yEnd);
      ctx.stroke();
    }
    return this.toTexture(canvas, true, false);
  }

  private createBambooLeafTexture(size: number): pc.Texture {
    const [canvas, ctx] = createCanvas(size);
    ctx.clearRect(0, 0, size, size);
    const greens = ['#325525', '#416b2e', '#528036', '#67943e'];
    for (let i = 0; i < 26; i++) {
      const t = i / 26;
      const a = -Math.PI * 0.82 + t * Math.PI * 1.64 + (((i * 11) % 5) - 2) * 0.06;
      const baseX = size * 0.5 + Math.cos(a) * size * 0.08;
      const baseY = size * 0.52 + Math.sin(a) * size * 0.08;
      const len = size * (0.28 + ((i * 17) % 7) * 0.025);
      const w = size * 0.042;
      ctx.save();
      ctx.translate(baseX, baseY);
      ctx.rotate(a);
      ctx.fillStyle = greens[i % greens.length];
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(len * 0.45, -w, len, 0);
      ctx.quadraticCurveTo(len * 0.45, w, 0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    return this.toTexture(canvas, true, false);
  }

  private createShrinePlaqueTexture(width: number, height: number): pc.Texture {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#151416';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#d4af52';
    ctx.lineWidth = 10;
    ctx.strokeRect(14, 14, width - 28, height - 28);
    ctx.lineWidth = 2;
    ctx.strokeRect(26, 26, width - 52, height - 52);
    ctx.fillStyle = '#e6c56c';
    ctx.font = 'bold 54px "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ['霧', 'の', '森', '神', '社'].forEach((ch, idx) => ctx.fillText(ch, width * 0.5, 68 + idx * 62));
    return this.toTexture(canvas, true, false);
  }

  /** Dedicated white-and-pastel-pink 5-petal Sakura cherry blossom cluster texture for Spring */
  private createSakuraFoliageTexture(size: number): pc.Texture {
    const [canvas, ctx] = createCanvas(size);
    ctx.clearRect(0, 0, size, size);
    const palettes = ['#fff5f8', '#ffe3ec', '#ffc9da', '#ffb3cc', '#fffafc'];
    // Fine dark cherry twigs
    ctx.strokeStyle = 'rgba(72, 46, 52, 0.72)';
    ctx.lineWidth = 2.2;
    for (let b = 0; b < 5; b++) {
      ctx.beginPath();
      ctx.moveTo(size * 0.5, size * 0.85);
      ctx.quadraticCurveTo(size * (0.28 + b * 0.11), size * 0.52, size * (0.14 + b * 0.18), size * 0.18);
      ctx.stroke();
    }
    // 52 overlapping 5-petal sakura blossoms
    for (let i = 0; i < 52; i++) {
      const a = i * 2.39996;
      const r = Math.sqrt((i + 0.5) / 52) * size * 0.42;
      const cx = size * 0.5 + Math.cos(a) * r;
      const cy = size * 0.5 + Math.sin(a) * r;
      const petalR = size * (0.042 + ((i * 13) % 5) * 0.006);
      const col = palettes[i % palettes.length];
      ctx.fillStyle = col;
      for (let p = 0; p < 5; p++) {
        const pa = (p / 5) * Math.PI * 2 + i * 0.4;
        const px = cx + Math.cos(pa) * petalR * 0.65;
        const py = cy + Math.sin(pa) * petalR * 0.65;
        ctx.beginPath();
        ctx.arc(px, py, petalR * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#f8d488';
      ctx.beginPath();
      ctx.arc(cx, cy, petalR * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
    return this.toTexture(canvas, true, false);
  }
}
