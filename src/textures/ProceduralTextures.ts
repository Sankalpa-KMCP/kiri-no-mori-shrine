import * as THREE from 'three';
import { PBRTextureSet } from '../types';
import { clamp, lerp, tileableFbm2D, tileableNoise2D } from '../utils/Noise';

/**
 * Generates seamless procedural PBR texture sets (albedo, normal, roughness, AO)
 * directly on offscreen canvases so every material has rich organic grain, weathering,
 * and surface relief without flat plastic colors.
 */

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildNormalFromHeight(
  height: Float32Array,
  size: number,
  strength: number
): HTMLCanvasElement {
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
      const dz = 1.0;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((-dx * invLen) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((-dy * invLen) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((dz * invLen) * 0.5 + 0.5) * 255);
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

export class TextureLibrary {
  readonly mossyGranite: PBRTextureSet;
  readonly darkStone: PBRTextureSet;
  readonly vermilionLacquer: PBRTextureSet;
  readonly cedarTimber: PBRTextureSet;
  readonly roofTiles: PBRTextureSet;
  readonly cedarBark: PBRTextureSet;
  readonly bambooCulm: PBRTextureSet;
  readonly forestGround: PBRTextureSet;
  readonly courtyardGravel: PBRTextureSet;
  readonly mapleFoliageMap: THREE.CanvasTexture;
  readonly cedarBoughMap: THREE.CanvasTexture;
  readonly bambooLeafMap: THREE.CanvasTexture;
  readonly shrinePlaqueMap: THREE.CanvasTexture;

  constructor() {
    const isMobile =
      typeof window !== 'undefined' &&
      (Math.min(window.innerWidth, window.innerHeight) < 768 ||
        /iPhone|iPad|iPod|Android/i.test(navigator.userAgent));
    const sz = isMobile ? 256 : 384;
    this.mossyGranite = this.createMossyGranite(sz, 0.42);
    this.darkStone = this.createMossyGranite(sz, 0.16, true);
    this.vermilionLacquer = this.createVermilionLacquer(sz);
    this.cedarTimber = this.createCedarTimber(sz);
    this.roofTiles = this.createRoofTiles(sz);
    this.cedarBark = this.createCedarBark(sz);
    this.bambooCulm = this.createBambooCulm(isMobile ? 128 : 256);
    this.forestGround = this.createForestGround(sz);
    this.courtyardGravel = this.createCourtyardGravel(sz);
    this.mapleFoliageMap = this.createMapleFoliageTexture(256);
    this.cedarBoughMap = this.createCedarBoughTexture(256);
    this.bambooLeafMap = this.createBambooLeafTexture(256);
    this.shrinePlaqueMap = this.createShrinePlaqueTexture(256, 384);
  }

  private createMossyGranite(size: number, mossAmount: number, darker = false): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;

    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);
    const ao = new Float32Array(size * size);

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

        // Organic moss patches favoring crevices and upper bands
        const mossField = tileableFbm2D(u, v, 5, 4, 709);
        const mossMask = clamp((mossField - (1.0 - mossAmount) + (1.0 - crack) * 0.25) * 3.0, 0, 1);

        const h = base * 0.55 + micro * 0.25 + crystal * 0.1 + crack * 0.1 + mossMask * 0.08;
        height[i] = h;

        const stoneLum = (darker ? 0.22 : 0.42) + (base - 0.5) * 0.18 + (crystal - 0.5) * 0.12;
        let r = stoneLum * (darker ? 0.94 : 0.98) * crack;
        let g = stoneLum * (darker ? 0.95 : 0.97) * crack;
        let b = stoneLum * (darker ? 0.98 : 0.92) * crack;

        // Lichen flecks
        if (mossField > 0.65 && crystal > 0.72 && !darker) {
          r = lerp(r, 0.56, 0.35);
          g = lerp(g, 0.61, 0.35);
          b = lerp(b, 0.48, 0.35);
        }

        // Rich velvety mountain moss
        const mossR = 0.16 + micro * 0.10;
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
        ao[i] = clamp(0.65 + crack * 0.25 + base * 0.15 - mossMask * 0.15, 0.3, 1.0);
      }
    }

    ctx.putImageData(img, 0, 0);
    return {
      map: configureTexture(albedoCanvas, true),
      normalMap: configureTexture(buildNormalFromHeight(height, size, 3.2), false),
      roughnessMap: configureTexture(buildGrayscaleCanvas(rough, size), false),
      aoMap: configureTexture(buildGrayscaleCanvas(ao, size), false),
    };
  }

  private createVermilionLacquer(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;

    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);
    const ao = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;

        // Vertical timber grain beneath aged cinnabar lacquer
        const grain = tileableFbm2D(u * 3.0, v * 0.5, 8, 4, 911);
        const fineGrain = tileableNoise2D(u, v, 64, 8, 953);
        const weather = tileableFbm2D(u, v, 4, 4, 977);
        const wearMask = clamp((weather - 0.62) * 3.2, 0, 1);

        // Subtle moisture darkening near bottom
        const drip = tileableFbm2D(u * 2.0, v * 0.4, 6, 3, 991);
        const patina = clamp((drip - 0.58) * 1.8, 0, 0.45);

        height[i] = 0.5 + (grain - 0.5) * 0.35 + (fineGrain - 0.5) * 0.15 - wearMask * 0.12;

        // Authentic Japanese Shū-iro (cinnabar vermilion)
        let r = 0.72 + (grain - 0.5) * 0.08;
        let g = 0.145 + (grain - 0.5) * 0.03;
        let b = 0.095 + (grain - 0.5) * 0.02;

        // Exposed dark aged wood in weathered scratches
        r = lerp(r, 0.34, wearMask * 0.42);
        g = lerp(g, 0.16, wearMask * 0.42);
        b = lerp(b, 0.11, wearMask * 0.42);

        // Subtle dark weather patina
        r *= 1.0 - patina * 0.25;
        g *= 1.0 - patina * 0.28;
        b *= 1.0 - patina * 0.22;

        const idx = i * 4;
        data[idx] = Math.round(clamp(r, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(g, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(b, 0, 1) * 255);
        data[idx + 3] = 255;

        // Satin lacquer with matte weathered spots
        rough[i] = clamp(0.36 + wearMask * 0.38 + patina * 0.18 + (fineGrain - 0.5) * 0.08, 0.25, 0.92);
        ao[i] = clamp(0.84 + (grain - 0.5) * 0.16 - wearMask * 0.18, 0.5, 1.0);
      }
    }

    ctx.putImageData(img, 0, 0);
    return {
      map: configureTexture(albedoCanvas, true),
      normalMap: configureTexture(buildNormalFromHeight(height, size, 1.8), false),
      roughnessMap: configureTexture(buildGrayscaleCanvas(rough, size), false),
      aoMap: configureTexture(buildGrayscaleCanvas(ao, size), false),
    };
  }

  private createCedarTimber(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;

    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);
    const ao = new Float32Array(size * size);

    const planks = 6;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;

        const plankIndex = Math.floor(u * planks);
        const plankLocal = (u * planks) % 1;
        const seam = Math.min(plankLocal, 1 - plankLocal) < 0.028 ? 0.0 : 1.0;

        const offset = plankIndex * 0.37;
        const grain = tileableFbm2D((u + offset) * 4.0, v * 0.5, 8, 4, 1201);
        const rings = Math.sin((grain * 14.0 + u * 22.0) * Math.PI) * 0.5 + 0.5;
        const micro = tileableNoise2D(u, v, 64, 16, 1259);

        const h = (grain * 0.5 + rings * 0.3 + micro * 0.2) * (0.25 + 0.75 * seam);
        height[i] = h;

        const plankTint = 0.88 + ((plankIndex * 37) % 10) * 0.022;
        const lum = (0.19 + rings * 0.075 + (grain - 0.5) * 0.06) * plankTint * (0.35 + 0.65 * seam);

        const r = lum * 1.18;
        const g = lum * 0.82;
        const b = lum * 0.58;

        const idx = i * 4;
        data[idx] = Math.round(clamp(r, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(g, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(b, 0, 1) * 255);
        data[idx + 3] = 255;

        rough[i] = clamp(0.72 + (1 - rings) * 0.15 + (1 - seam) * 0.2, 0.5, 0.96);
        ao[i] = clamp(0.45 + seam * 0.45 + rings * 0.1, 0.3, 1.0);
      }
    }

    ctx.putImageData(img, 0, 0);
    return {
      map: configureTexture(albedoCanvas, true),
      normalMap: configureTexture(buildNormalFromHeight(height, size, 2.4), false),
      roughnessMap: configureTexture(buildGrayscaleCanvas(rough, size), false),
      aoMap: configureTexture(buildGrayscaleCanvas(ao, size), false),
    };
  }

  private createRoofTiles(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;

    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);
    const ao = new Float32Array(size * size);

    const cols = 10;
    const rows = 12;

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;

        const colPos = (u * cols) % 1;
        const rowPos = (v * rows) % 1;
        const rowIdx = Math.floor(v * rows);
        const colIdx = Math.floor(u * cols);

        // Traditional curved kawara roof tile profile: concave pan + raised round cover ridge
        const ridge = Math.exp(-Math.pow((colPos - 0.5) / 0.16, 2)) * 0.65;
        const pan = Math.cos((colPos - 0.5) * Math.PI * 2) * -0.15 + 0.15;
        const lap = rowPos; // stepped overlap down each row
        const lapShadow = smoothStepLocal(0.0, 0.14, rowPos);

        const weather = tileableFbm2D(u, v, 8, 4, 1601);
        const tileVar = (((rowIdx * 17 + colIdx * 31) % 13) / 13 - 0.5) * 0.05;
        const moss = clamp((weather - 0.68) * 3.0 * (1.0 - ridge), 0, 0.55);

        const h = clamp(0.2 + ridge + pan + lap * 0.22 + (weather - 0.5) * 0.05, 0, 1);
        height[i] = h;

        const baseLum = (0.145 + tileVar + ridge * 0.055) * (0.62 + 0.38 * lapShadow);
        let r = baseLum * 0.94;
        let g = baseLum * 0.98;
        let b = baseLum * 1.08;

        // Subtle roof moss in tile valleys
        r = lerp(r, 0.17, moss);
        g = lerp(g, 0.24, moss);
        b = lerp(b, 0.14, moss);

        const idx = i * 4;
        data[idx] = Math.round(clamp(r, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(g, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(b, 0, 1) * 255);
        data[idx + 3] = 255;

        // Ceramic glaze sheen on clean tile crowns, rougher in overlaps/moss
        rough[i] = clamp(0.46 - ridge * 0.12 + moss * 0.42 + (1 - lapShadow) * 0.25, 0.28, 0.95);
        ao[i] = clamp(0.42 + lapShadow * 0.45 + ridge * 0.15, 0.25, 1.0);
      }
    }

    ctx.putImageData(img, 0, 0);
    return {
      map: configureTexture(albedoCanvas, true, 3, 2),
      normalMap: configureTexture(buildNormalFromHeight(height, size, 3.8), false, 3, 2),
      roughnessMap: configureTexture(buildGrayscaleCanvas(rough, size), false, 3, 2),
      aoMap: configureTexture(buildGrayscaleCanvas(ao, size), false, 3, 2),
    };
  }

  private createCedarBark(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);
    const ao = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;

        const strip = tileableFbm2D(u * 4.0, v * 0.5, 8, 4, 2111);
        const ridge = Math.pow(Math.sin((u * 18.0 + strip * 2.5) * Math.PI) * 0.5 + 0.5, 1.4);
        const moss = clamp((tileableFbm2D(u, v, 5, 3, 2179) - 0.62) * 2.8, 0, 0.7);

        height[i] = ridge * 0.7 + strip * 0.3;

        let r = (0.20 + ridge * 0.11 + strip * 0.05) * 1.08;
        let g = (0.14 + ridge * 0.075 + strip * 0.04) * 0.95;
        let b = (0.10 + ridge * 0.05 + strip * 0.03) * 0.85;

        r = lerp(r, 0.16, moss * 0.7);
        g = lerp(g, 0.27, moss * 0.7);
        b = lerp(b, 0.11, moss * 0.7);

        const idx = i * 4;
        data[idx] = Math.round(clamp(r, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(g, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(b, 0, 1) * 255);
        data[idx + 3] = 255;

        rough[i] = clamp(0.86 + (1 - ridge) * 0.1, 0.75, 0.98);
        ao[i] = clamp(0.42 + ridge * 0.55, 0.3, 1.0);
      }
    }

    ctx.putImageData(img, 0, 0);
    return {
      map: configureTexture(albedoCanvas, true, 1, 3),
      normalMap: configureTexture(buildNormalFromHeight(height, size, 3.6), false, 1, 3),
      roughnessMap: configureTexture(buildGrayscaleCanvas(rough, size), false, 1, 3),
      aoMap: configureTexture(buildGrayscaleCanvas(ao, size), false, 1, 3),
    };
  }

  private createBambooCulm(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);
    const ao = new Float32Array(size * size);

    const nodes = 5;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      const seg = (v * nodes) % 1;
      const nodeRing = Math.exp(-Math.pow((seg - 0.05) / 0.025, 2));
      const nodeRing2 = Math.exp(-Math.pow((seg - 0.09) / 0.02, 2)) * 0.6;
      const ring = clamp(nodeRing + nodeRing2, 0, 1);

      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;
        const fiber = tileableNoise2D(u, v, 48, 4, 2411);
        const shade = 0.85 + seg * 0.18;

        height[i] = 0.4 + ring * 0.5 + fiber * 0.08;

        let r = (0.28 + fiber * 0.06) * shade;
        let g = (0.44 + fiber * 0.08) * shade;
        let b = (0.18 + fiber * 0.04) * shade;

        // Pale cream-ochre nodal rings
        r = lerp(r, 0.62, ring * 0.65);
        g = lerp(g, 0.64, ring * 0.65);
        b = lerp(b, 0.42, ring * 0.65);

        const idx = i * 4;
        data[idx] = Math.round(clamp(r, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(g, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(b, 0, 1) * 255);
        data[idx + 3] = 255;

        rough[i] = clamp(0.38 + ring * 0.35 + fiber * 0.1, 0.3, 0.85);
        ao[i] = clamp(0.92 - ring * 0.25, 0.55, 1.0);
      }
    }

    ctx.putImageData(img, 0, 0);
    return {
      map: configureTexture(albedoCanvas, true),
      normalMap: configureTexture(buildNormalFromHeight(height, size, 2.2), false),
      roughnessMap: configureTexture(buildGrayscaleCanvas(rough, size), false),
      aoMap: configureTexture(buildGrayscaleCanvas(ao, size), false),
    };
  }

  private createForestGround(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);
    const ao = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;

        const base = tileableFbm2D(u, v, 8, 4, 3001);
        const detail = tileableFbm2D(u, v, 32, 3, 3109);
        const speck = tileableNoise2D(u, v, 96, 96, 3203);

        height[i] = base * 0.55 + detail * 0.3 + speck * 0.15;

        // Neutral-warm detailed mulch/moss base (tinted further by terrain vertex colors)
        const lum = 0.62 + (base - 0.5) * 0.28 + (detail - 0.5) * 0.16 + (speck - 0.5) * 0.12;
        const idx = i * 4;
        data[idx] = Math.round(clamp(lum * 1.02, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(lum * 1.03, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(lum * 0.94, 0, 1) * 255);
        data[idx + 3] = 255;

        rough[i] = clamp(0.86 + (1 - detail) * 0.1, 0.72, 0.98);
        ao[i] = clamp(0.62 + base * 0.38, 0.4, 1.0);
      }
    }

    ctx.putImageData(img, 0, 0);
    return {
      map: configureTexture(albedoCanvas, true, 24, 24),
      normalMap: configureTexture(buildNormalFromHeight(height, size, 2.5), false, 24, 24),
      roughnessMap: configureTexture(buildGrayscaleCanvas(rough, size), false, 24, 24),
      aoMap: configureTexture(buildGrayscaleCanvas(ao, size), false, 24, 24),
    };
  }

  private createCourtyardGravel(size: number): PBRTextureSet {
    const [albedoCanvas, ctx] = createCanvas(size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);
    const ao = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = y * size + x;

        const rake = Math.sin(v * Math.PI * 32) * 0.5 + 0.5;
        const pebble = tileableNoise2D(u, v, 80, 80, 4111);
        const coarse = tileableFbm2D(u, v, 10, 3, 4157);

        height[i] = rake * 0.35 + pebble * 0.45 + coarse * 0.2;

        const lum = 0.48 + (pebble - 0.5) * 0.2 + (coarse - 0.5) * 0.1 + (rake - 0.5) * 0.06;
        const idx = i * 4;
        data[idx] = Math.round(clamp(lum * 1.02, 0, 1) * 255);
        data[idx + 1] = Math.round(clamp(lum * 1.0, 0, 1) * 255);
        data[idx + 2] = Math.round(clamp(lum * 0.95, 0, 1) * 255);
        data[idx + 3] = 255;

        rough[i] = clamp(0.88 + (pebble - 0.5) * 0.1, 0.78, 0.98);
        ao[i] = clamp(0.65 + rake * 0.2 + pebble * 0.15, 0.45, 1.0);
      }
    }

    ctx.putImageData(img, 0, 0);
    return {
      map: configureTexture(albedoCanvas, true, 8, 8),
      normalMap: configureTexture(buildNormalFromHeight(height, size, 2.2), false, 8, 8),
      roughnessMap: configureTexture(buildGrayscaleCanvas(rough, size), false, 8, 8),
      aoMap: configureTexture(buildGrayscaleCanvas(ao, size), false, 8, 8),
    };
  }

  private createMapleFoliageTexture(size: number): THREE.CanvasTexture {
    const [canvas, ctx] = createCanvas(size);
    ctx.clearRect(0, 0, size, size);

    // Subtle dark branches radiating from center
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

    const drawMomijiLeaf = (cx: number, cy: number, r: number, rot: number, fill: string, vein: string) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.fillStyle = fill;
      ctx.beginPath();
      const lobes = 7;
      for (let i = 0; i < lobes; i++) {
        const a = -Math.PI * 0.85 + (i / (lobes - 1)) * Math.PI * 1.7;
        const lobeLen = r * (0.68 + 0.34 * Math.cos(a * 0.9));
        const midA = a - 0.17;
        const nextA = a + 0.17;
        if (i === 0) ctx.moveTo(0, r * 0.12);
        ctx.lineTo(Math.sin(midA) * lobeLen * 0.42, -Math.cos(midA) * lobeLen * 0.42);
        ctx.lineTo(Math.sin(a) * lobeLen, -Math.cos(a) * lobeLen);
        ctx.lineTo(Math.sin(nextA) * lobeLen * 0.44, -Math.cos(nextA) * lobeLen * 0.44);
      }
      ctx.closePath();
      ctx.fill();

      // Delicate leaf veins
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

    // Deterministic spiral distribution of 44 overlapping momiji leaves
    for (let i = 0; i < 44; i++) {
      const t = i / 44;
      const dist = Math.sqrt(t) * size * 0.41;
      const theta = i * 2.39996;
      const cx = size * 0.5 + Math.cos(theta) * dist;
      const cy = size * 0.5 + Math.sin(theta) * dist;
      const r = size * (0.095 + ((i * 19) % 7) * 0.008);
      const rot = theta + ((i * 13) % 10) * 0.25;
      // Brighter warm leaves toward outer edges, deeper crimson in interior
      const shadeIdx = Math.min(shades.length - 1, Math.floor(t * shades.length * 0.85 + ((i * 7) % 2)));
      drawMomijiLeaf(cx, cy, r, rot, shades[shadeIdx][0], shades[shadeIdx][1]);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private createCedarBoughTexture(size: number): THREE.CanvasTexture {
    const [canvas, ctx] = createCanvas(size);
    ctx.clearRect(0, 0, size, size);

    // Central woody branch stem
    ctx.strokeStyle = '#3b2c20';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.94);
    ctx.quadraticCurveTo(size * 0.48, size * 0.5, size * 0.5, size * 0.08);
    ctx.stroke();

    // Dense feathered Japanese sugi cedar needle sprays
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

      // Fine secondary needle tufts
      ctx.lineWidth = 1.6;
      for (let k = 0; k < 3; k++) {
        const kt = 0.35 + k * 0.28;
        const nx = lerp(xStart, xEnd, kt);
        const ny = lerp(y, yEnd, kt);
        ctx.beginPath();
        ctx.moveTo(nx, ny);
        ctx.lineTo(nx + side * 7, ny - 8 + (k - 1) * 4);
        ctx.stroke();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private createBambooLeafTexture(size: number): THREE.CanvasTexture {
    const [canvas, ctx] = createCanvas(size);
    ctx.clearRect(0, 0, size, size);

    const greens = ['#325525', '#416b2e', '#528036', '#67943e'];
    // 26 delicate lance-shaped bamboo leaves fanning gracefully outward
    for (let i = 0; i < 26; i++) {
      const t = i / 26;
      const a = -Math.PI * 0.82 + t * Math.PI * 1.64 + ((i * 11) % 5 - 2) * 0.06;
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

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private createShrinePlaqueTexture(width: number, height: number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;

    // Deep lacquered dark wood background
    ctx.fillStyle = '#151416';
    ctx.fillRect(0, 0, width, height);

    // Ornate gold inner border
    ctx.strokeStyle = '#d4af52';
    ctx.lineWidth = 10;
    ctx.strokeRect(14, 14, width - 28, height - 28);
    ctx.lineWidth = 2;
    ctx.strokeRect(26, 26, width - 52, height - 52);

    // Vertical gold-leaf kanji calligraphy: 霧の森神社
    ctx.fillStyle = '#e6c56c';
    ctx.font = 'bold 54px "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const chars = ['霧', 'の', '森', '神', '社'];
    chars.forEach((ch, idx) => {
      ctx.fillText(ch, width * 0.5, 68 + idx * 62);
    });

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
}

function smoothStepLocal(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
