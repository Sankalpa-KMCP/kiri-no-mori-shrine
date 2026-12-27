import * as pc from 'playcanvas';
import { QualityPreset, TimeOfDay, Vec3Like } from '../types';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { lerp } from '../utils/Noise';

export interface AtmosphereState {
  sunEuler: [number, number, number];
  sunColor: [number, number, number];
  sunIntensity: number;
  ambient: [number, number, number];
  skyZenith: string;
  skyHorizon: string;
  skyGlow: string;
  fogColor: [number, number, number];
  fogDensity: number;
  godRayOpacity: number;
  godRayColor: [number, number, number];
  starIntensity: number;
  lanternMultiplier: number;
  shrineGlow: number;
  bloomIntensity: number;
}

const PRESETS: Record<TimeOfDay, AtmosphereState> = {
  dawn: {
    sunEuler: [22, 132, 0],
    sunColor: [1.0, 0.83, 0.72],
    sunIntensity: 2.15,
    ambient: [0.24, 0.28, 0.34],
    skyZenith: '#354f73',
    skyHorizon: '#e4c2b8',
    skyGlow: '#ffe0c2',
    fogColor: [0.78, 0.77, 0.78],
    fogDensity: 0.0128,
    godRayOpacity: 0.13,
    godRayColor: [1.0, 0.90, 0.82],
    starIntensity: 0,
    lanternMultiplier: 0.8,
    shrineGlow: 0.95,
    bloomIntensity: 0.028,
  },
  golden: {
    sunEuler: [25, -135, 0],
    sunColor: [1.0, 0.70, 0.38],
    sunIntensity: 2.75,
    ambient: [0.22, 0.21, 0.19],
    skyZenith: '#234a78',
    skyHorizon: '#e3a668',
    skyGlow: '#ffd38c',
    fogColor: [0.80, 0.63, 0.48],
    fogDensity: 0.0102,
    godRayOpacity: 0.16,
    godRayColor: [1.0, 0.82, 0.55],
    starIntensity: 0,
    lanternMultiplier: 0.75,
    shrineGlow: 0.92,
    bloomIntensity: 0.032,
  },
  twilight: {
    sunEuler: [36, 30, 0],
    sunColor: [0.42, 0.55, 0.77],
    sunIntensity: 0.72,
    ambient: [0.07, 0.11, 0.19],
    skyZenith: '#091326',
    skyHorizon: '#203352',
    skyGlow: '#46608a',
    fogColor: [0.08, 0.125, 0.20],
    fogDensity: 0.0115,
    godRayOpacity: 0,
    godRayColor: [0.44, 0.56, 0.76],
    starIntensity: 0.95,
    lanternMultiplier: 1.8,
    shrineGlow: 1.55,
    bloomIntensity: 0.036,
  },
};

function createSkyCanvas(preset: AtmosphereState): HTMLCanvasElement {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, preset.skyZenith);
  grad.addColorStop(0.46, preset.skyHorizon);
  grad.addColorStop(0.55, preset.skyGlow);
  grad.addColorStop(1.0, preset.skyHorizon);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft sun halo on horizon
  const sunX = preset.sunEuler[1] < 0 ? w * 0.22 : w * 0.78;
  const sunY = h * 0.44;
  const rad = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 110);
  rad.addColorStop(0, preset.skyGlow);
  rad.addColorStop(0.3, preset.skyHorizon + 'aa');
  rad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, w, h);

  // Twinkling stars in twilight
  if (preset.starIntensity > 0.1) {
    ctx.fillStyle = 'rgba(220,235,255,0.85)';
    for (let i = 0; i < 160; i++) {
      const sx = ((i * 733) % w);
      const sy = ((i * 197) % Math.floor(h * 0.44));
      const r = (i % 3 === 0) ? 1.4 : 0.9;
      ctx.fillRect(sx, sy, r, r);
    }
  }
  return c;
}

/**
 * Visual-parity Atmosphere system:
 * - Smoothly blended Misty Dawn / Golden Hour / Blue-Hour Twilight lighting
 * - Procedural Sky Dome (compatible with both WebGL2 & WebGPU)
 * - Directional sun light with crisp shadows + moody ground ambient
 * - Exponential atmospheric fog & golden-hour volumetric sunbeams (god rays)
 */
export class AtmosphereSystem {
  readonly sunEntity: pc.Entity;
  private readonly skyEntity: pc.Entity;
  private readonly skyTex: pc.Texture;
  private readonly skyMat: pc.StandardMaterial;
  private readonly rayEntities: pc.Entity[] = [];
  private readonly rayMat: pc.StandardMaterial;

  private currentTod: TimeOfDay = 'golden';
  private cur: AtmosphereState;
  private target: AtmosphereState;
  private underwater = false;
  private underwaterBlend = 0;

  constructor(
    private readonly app: pc.Application,
    private readonly cameraEntity: pc.Entity,
    registry: ResourceRegistry
  ) {
    const init = PRESETS.golden;
    this.cur = structuredClone(init);
    this.target = init;

    this.app.scene.fog.type = pc.FOG_EXP2;

    // Directional Sun/Moon Light
    this.sunEntity = new pc.Entity('SunLight');
    this.sunEntity.addComponent('light', {
      type: 'directional',
      color: new pc.Color(...init.sunColor),
      intensity: init.sunIntensity,
      castShadows: true,
      shadowResolution: 2048,
      shadowDistance: 95,
      shadowBias: 0.28,
      normalOffsetBias: 0.055,
    });
    this.sunEntity.setEulerAngles(...init.sunEuler);
    this.app.root.addChild(this.sunEntity);

    // Sky Dome
    this.skyTex = registry.trackTexture(
      new pc.Texture(app.graphicsDevice, {
        width: 512,
        height: 256,
        format: pc.PIXELFORMAT_RGBA8,
        srgb: true,
        addressU: pc.ADDRESS_REPEAT,
        addressV: pc.ADDRESS_CLAMP_TO_EDGE,
        mipmaps: false,
      })
    );
    this.skyTex.setSource(createSkyCanvas(init));

    this.skyMat = registry.trackMaterial(new pc.StandardMaterial());
    this.skyMat.emissiveMap = this.skyTex;
    this.skyMat.emissive = new pc.Color(1, 1, 1);
    this.skyMat.diffuse = new pc.Color(0, 0, 0);
    this.skyMat.useLighting = false;
    this.skyMat.useFog = false;
    this.skyMat.cull = pc.CULLFACE_FRONT;
    this.skyMat.depthWrite = false;
    this.skyMat.update();

    this.skyEntity = new pc.Entity('SkyDome');
    this.skyEntity.addComponent('render', {
      type: 'sphere',
      material: this.skyMat,
      castShadows: false,
      receiveShadows: false,
    });
    this.skyEntity.setLocalScale(460, 460, 460);
    this.app.root.addChild(this.skyEntity);

    // Volumetric sunbeam cones (god rays) filtering through cedars
    this.rayMat = registry.trackMaterial(new pc.StandardMaterial());
    this.rayMat.emissive = new pc.Color(...init.godRayColor);
    this.rayMat.diffuse = new pc.Color(0, 0, 0);
    this.rayMat.useLighting = false;
    this.rayMat.opacity = init.godRayOpacity * 0.2;
    this.rayMat.blendType = pc.BLEND_ADDITIVEALPHA;
    this.rayMat.depthWrite = false;
    this.rayMat.cull = pc.CULLFACE_NONE;
    this.rayMat.update();

    const anchors: Array<[number, number, number]> = [
      [-3, 9, 31],
      [6, 8.5, 22],
      [-4, 11.5, 8],
      [4, 15.0, -5],
      [-6, 18.5, -23],
      [5, 18.5, -25],
    ];
    for (const [rx, ry, rz] of anchors) {
      const ray = new pc.Entity('Sunbeam');
      ray.addComponent('render', {
        type: 'cone',
        material: this.rayMat,
        castShadows: false,
        receiveShadows: false,
      });
      ray.setPosition(rx, ry, rz);
      ray.setLocalScale(4.8, 22, 4.8);
      ray.setEulerAngles(24, -35, 18);
      this.app.root.addChild(ray);
      this.rayEntities.push(ray);
    }

    this.applyImmediate();
  }

  setTimeOfDay(tod: TimeOfDay, instant = false): void {
    this.currentTod = tod;
    this.target = PRESETS[tod];
    this.skyTex.setSource(createSkyCanvas(this.target));
    if (instant) {
      this.cur = structuredClone(this.target);
      this.applyImmediate();
    }
  }

  getTimeOfDay(): TimeOfDay {
    return this.currentTod;
  }

  getCurrentState(): AtmosphereState {
    return this.cur;
  }

  setQuality(q: QualityPreset): void {
    if (!this.sunEntity.light) return;
    if (q === 'high') {
      this.sunEntity.light.castShadows = true;
      this.sunEntity.light.shadowResolution = 2048;
    } else if (q === 'medium') {
      this.sunEntity.light.castShadows = true;
      this.sunEntity.light.shadowResolution = 1024;
    } else {
      this.sunEntity.light.castShadows = false;
    }
  }

  setUnderwater(underwater: boolean): void {
    this.underwater = underwater;
  }

  private applyImmediate(): void {
    const c = this.cur;
    const uw = this.underwaterBlend;
    this.sunEntity.setEulerAngles(...c.sunEuler);
    if (this.sunEntity.light) {
      this.sunEntity.light.color = new pc.Color(
        lerp(c.sunColor[0], 0.32, uw),
        lerp(c.sunColor[1], 0.72, uw),
        lerp(c.sunColor[2], 0.78, uw)
      );
      this.sunEntity.light.intensity = lerp(c.sunIntensity, 0.55, uw);
    }
    this.app.scene.ambientLight = new pc.Color(
      lerp(c.ambient[0], 0.14, uw),
      lerp(c.ambient[1], 0.38, uw),
      lerp(c.ambient[2], 0.44, uw)
    );
    const fogR = lerp(c.fogColor[0], 0.06, uw);
    const fogG = lerp(c.fogColor[1], 0.26, uw);
    const fogB = lerp(c.fogColor[2], 0.30, uw);
    this.app.scene.fog.color = new pc.Color(fogR, fogG, fogB);
    this.app.scene.fog.density = lerp(c.fogDensity, 0.055, uw);
    if (this.cameraEntity.camera) {
      this.cameraEntity.camera.clearColor = new pc.Color(fogR, fogG, fogB, 1);
    }
    const showRays = c.godRayOpacity > 0.01 && uw < 0.5;
    this.rayMat.emissive.set(...c.godRayColor);
    this.rayMat.opacity = c.godRayOpacity * 0.22 * (1 - uw);
    this.rayMat.update();
    for (const r of this.rayEntities) r.enabled = showRays;
  }

  update(dt: number, camPos: Vec3Like): void {
    const b = Math.min(1, dt * 2.4);
    this.underwaterBlend = lerp(this.underwaterBlend, this.underwater ? 1 : 0, Math.min(1, dt * 9.0));
    const c = this.cur;
    const t = this.target;

    for (let i = 0; i < 3; i++) {
      c.sunEuler[i] = lerp(c.sunEuler[i], t.sunEuler[i], b);
      c.sunColor[i] = lerp(c.sunColor[i], t.sunColor[i], b);
      c.ambient[i] = lerp(c.ambient[i], t.ambient[i], b);
      c.fogColor[i] = lerp(c.fogColor[i], t.fogColor[i], b);
      c.godRayColor[i] = lerp(c.godRayColor[i], t.godRayColor[i], b);
    }
    c.sunIntensity = lerp(c.sunIntensity, t.sunIntensity, b);
    c.fogDensity = lerp(c.fogDensity, t.fogDensity, b);
    c.godRayOpacity = lerp(c.godRayOpacity, t.godRayOpacity, b);
    c.lanternMultiplier = lerp(c.lanternMultiplier, t.lanternMultiplier, b);
    c.shrineGlow = lerp(c.shrineGlow, t.shrineGlow, b);
    c.bloomIntensity = lerp(c.bloomIntensity, t.bloomIntensity, b);

    this.skyEntity.setPosition(camPos.x, 0, camPos.z);
    this.applyImmediate();
  }
}
