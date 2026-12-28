import * as pc from 'playcanvas';
import { QualityPreset, TimeOfDay, Vec3Like } from '../types';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { GRAPHICS_PRESETS } from '../graphics/QualityPresets';
import { createFallbackEnvAtlas, loadHdrEnvAtlas } from '../graphics/HdrLoader';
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

function createSkyCanvas(preset: AtmosphereState, cloudCover = 0.25): HTMLCanvasElement {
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

  // Soft sun halo on horizon (attenuated by heavy cloud cover)
  const sunAlpha = Math.max(0.15, 1.0 - cloudCover * 0.85);
  const sunX = preset.sunEuler[1] < 0 ? w * 0.22 : w * 0.78;
  const sunY = h * 0.44;
  ctx.save();
  ctx.globalAlpha = sunAlpha;
  const rad = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 110);
  rad.addColorStop(0, preset.skyGlow);
  rad.addColorStop(0.3, preset.skyHorizon + 'aa');
  rad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // Dynamic layered procedural clouds across upper sky dome
  const cloudBands = Math.round(14 + cloudCover * 36);
  const darkCloud = preset.starIntensity > 0.4 || cloudCover > 0.75;
  for (let i = 0; i < cloudBands; i++) {
    const cx = ((i * 173 + 47) % w);
    const cy = h * (0.12 + ((i * 53) % 34) / 100);
    const rx = 38 + ((i * 29) % 52) * (0.7 + cloudCover * 0.7);
    const ry = 8 + ((i * 19) % 14) * (0.7 + cloudCover * 0.6);
    const alpha = Math.min(0.72, (0.12 + cloudCover * 0.46) * (0.6 + ((i * 13) % 5) * 0.1));
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
    g.addColorStop(0, darkCloud ? `rgba(68,78,94,${alpha})` : `rgba(246,242,235,${alpha})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Twinkling stars in twilight/night (hidden by thick overcast clouds)
  if (preset.starIntensity > 0.1 && cloudCover < 0.7) {
    ctx.fillStyle = `rgba(220,235,255,${(0.85 * (1 - cloudCover)).toFixed(2)})`;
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
  private timeHours = 17.2;
  private dayCycleEnabled = false;
  private cur: AtmosphereState;
  private target: AtmosphereState;
  private underwater = false;
  private underwaterBlend = 0;
  private weatherCloudCover = 0.25;
  private weatherRain = 0;
  private weatherSnow = 0;
  private weatherLightning = 0;
  private lastBakedCloud = 0.25;
  private lastBakedBucket = -1;
  private currentQuality: QualityPreset = 'high';
  private readonly envAtlases: Record<'day' | 'golden' | 'night', pc.Texture>;
  private activeHdriSlot: 'day' | 'golden' | 'night' = 'golden';
  private hdriLoadedCount = 0;

  constructor(
    private readonly app: pc.Application,
    private readonly cameraEntity: pc.Entity,
    registry: ResourceRegistry
  ) {
    const init = PRESETS.golden;
    this.cur = structuredClone(init);
    this.target = init;

    this.app.scene.fog.type = pc.FOG_EXP2;

    // Directional Sun/Moon Light with Cascaded Shadow Maps (CSM)
    this.sunEntity = new pc.Entity('SunLight');
    this.sunEntity.addComponent('light', {
      type: 'directional',
      color: new pc.Color(...init.sunColor),
      intensity: init.sunIntensity,
      castShadows: true,
      shadowResolution: 2048,
      numCascades: 3,
      cascadeDistribution: 0.58,
      shadowDistance: 112,
      shadowBias: 0.20,
      normalOffsetBias: 0.04,
      shadowType: pc.SHADOW_PCF3_32F,
    });
    this.sunEntity.setEulerAngles(...init.sunEuler);
    this.app.root.addChild(this.sunEntity);

    // Physically Based HDRI Environment Lighting (instant fallback + async verified Poly Haven CC0 .hdr upgrade)
    this.envAtlases = {
      day: createFallbackEnvAtlas(app.graphicsDevice, registry, 'day'),
      golden: createFallbackEnvAtlas(app.graphicsDevice, registry, 'golden'),
      night: createFallbackEnvAtlas(app.graphicsDevice, registry, 'night'),
    };
    this.app.scene.envAtlas = this.envAtlases.golden;
    this.app.scene.skyboxIntensity = 0.92;
    this.app.scene.exposure = 1.05;

    const hdriFiles: Array<['day' | 'golden' | 'night', string]> = [
      ['day', '/assets/hdri/day_puresky_1k.hdr'],
      ['golden', '/assets/hdri/golden_puresky_1k.hdr'],
      ['night', '/assets/hdri/night_dikhololo_1k.hdr'],
    ];
    for (const [slot, url] of hdriFiles) {
      void loadHdrEnvAtlas(app.graphicsDevice, url, registry).then((atlas) => {
        if (!atlas) return;
        this.envAtlases[slot] = atlas;
        this.hdriLoadedCount++;
        if (this.activeHdriSlot === slot) {
          this.app.scene.envAtlas = atlas;
        }
      });
    }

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
    this.timeHours = tod === 'dawn' ? 6.4 : tod === 'golden' ? 17.2 : 20.0;
    this.target = PRESETS[tod];
    this.skyTex.setSource(createSkyCanvas(this.target, this.weatherCloudCover));
    this.lastBakedCloud = this.weatherCloudCover;
    if (instant) {
      this.cur = structuredClone(this.target);
      this.applyImmediate();
    }
  }

  getTimeHours(): number {
    return this.timeHours;
  }

  isDayCycleEnabled(): boolean {
    return this.dayCycleEnabled;
  }

  setDayCycleEnabled(enabled: boolean): void {
    this.dayCycleEnabled = enabled;
  }

  setTimeHours(hours: number, instant = false): void {
    this.timeHours = ((hours % 24) + 24) % 24;
    // Map 24h clock smoothly to Dawn / Golden / Twilight presets + solar elevation
    const nextTod: TimeOfDay =
      this.timeHours >= 5.0 && this.timeHours < 11.5
        ? 'dawn'
        : this.timeHours >= 11.5 && this.timeHours < 18.8
          ? 'golden'
          : 'twilight';
    this.currentTod = nextTod;
    const base = PRESETS[nextTod];
    const solarAngle = ((this.timeHours - 6.0) / 12.0) * Math.PI;
    const elevDeg = Math.max(12, Math.sin(Math.max(0, Math.min(Math.PI, solarAngle))) * 58);
    const azimDeg = -60 + ((this.timeHours / 24) * 180);
    this.target = {
      ...base,
      sunEuler: [elevDeg, azimDeg, 0],
    };
    const bucket = Math.floor(this.timeHours * 2);
    if (bucket !== this.lastBakedBucket || Math.abs(this.weatherCloudCover - this.lastBakedCloud) > 0.14) {
      this.lastBakedBucket = bucket;
      this.lastBakedCloud = this.weatherCloudCover;
      this.skyTex.setSource(createSkyCanvas(this.target, this.weatherCloudCover));
    }
    if (instant) {
      this.cur = structuredClone(this.target);
      this.applyImmediate();
    }
  }

  setWeatherModulation(cloudCover: number, rain: number, snow: number, lightning: number): void {
    this.weatherCloudCover = cloudCover;
    this.weatherRain = rain;
    this.weatherSnow = snow;
    this.weatherLightning = lightning;
    if (Math.abs(cloudCover - this.lastBakedCloud) > 0.18) {
      this.lastBakedCloud = cloudCover;
      this.skyTex.setSource(createSkyCanvas(this.target, cloudCover));
    }
  }

  getTimeOfDay(): TimeOfDay {
    return this.currentTod;
  }

  getCurrentState(): AtmosphereState {
    return this.cur;
  }

  setQuality(q: QualityPreset): void {
    this.currentQuality = q;
    if (!this.sunEntity.light) return;
    const cfg = GRAPHICS_PRESETS[q] ?? GRAPHICS_PRESETS.high;
    this.sunEntity.light.castShadows = true;
    this.sunEntity.light.numCascades = cfg.shadowCascades;
    this.sunEntity.light.shadowResolution = cfg.shadowResolution;
    this.sunEntity.light.shadowDistance = cfg.shadowDistance;
    this.sunEntity.light.shadowType = cfg.shadowPcf5 ? pc.SHADOW_PCF5_32F : pc.SHADOW_PCF3_32F;
  }

  getLightingStats(): {
    quality: QualityPreset;
    hdriLoadedCount: number;
    activeHdriSlot: 'day' | 'golden' | 'night';
    shadowCascades: number;
    shadowResolution: number;
    exposure: number;
    skyboxIntensity: number;
  } {
    return {
      quality: this.currentQuality,
      hdriLoadedCount: this.hdriLoadedCount,
      activeHdriSlot: this.activeHdriSlot,
      shadowCascades: this.sunEntity.light?.numCascades ?? 1,
      shadowResolution: this.sunEntity.light?.shadowResolution ?? 1024,
      exposure: Number(this.app.scene.exposure.toFixed(2)),
      skyboxIntensity: Number(this.app.scene.skyboxIntensity.toFixed(2)),
    };
  }

  setUnderwater(underwater: boolean): void {
    this.underwater = underwater;
  }

  private applyImmediate(): void {
    const c = this.cur;
    const uw = this.underwaterBlend;
    const overcast = this.weatherCloudCover * 0.45 + this.weatherRain * 0.25;
    const flash = this.weatherLightning * 2.4;

    this.sunEntity.setEulerAngles(...c.sunEuler);
    if (this.sunEntity.light) {
      this.sunEntity.light.color = new pc.Color(
        lerp(lerp(c.sunColor[0], 0.72, overcast), 0.32, uw),
        lerp(lerp(c.sunColor[1], 0.78, overcast), 0.72, uw),
        lerp(lerp(c.sunColor[2], 0.88, overcast), 0.78, uw)
      );
      this.sunEntity.light.intensity = lerp(Math.max(0.25, c.sunIntensity * (1 - overcast * 0.6) + flash), 0.55, uw);
    }
    // Dynamic day/night HDRI EnvAtlas selection & physically balanced exposure/IBL
    const h = ((this.timeHours % 24) + 24) % 24;
    const nextSlot: 'day' | 'golden' | 'night' =
      h >= 8.5 && h < 15.5 ? 'day' : h >= 5.5 && h < 19.0 ? 'golden' : 'night';
    if (nextSlot !== this.activeHdriSlot) {
      this.activeHdriSlot = nextSlot;
      this.app.scene.envAtlas = this.envAtlases[nextSlot];
    }
    const presetCfg = GRAPHICS_PRESETS[this.currentQuality] ?? GRAPHICS_PRESETS.high;
    const baseIbl = nextSlot === 'day' ? 1.05 : nextSlot === 'golden' ? 0.90 : 0.44;
    this.app.scene.skyboxIntensity =
      lerp(baseIbl * (1 - overcast * 0.35), 0.35, uw) * presetCfg.iblIntensityScale;
    this.app.scene.exposure = lerp(
      nextSlot === 'night' ? 0.96 : nextSlot === 'golden' ? 1.05 : 1.02,
      0.92,
      uw
    );

    // Keep flat ambient low so the real HDRI EnvAtlas provides directional hemispherical skylight
    this.app.scene.ambientLight = new pc.Color(
      lerp(c.ambient[0] * 0.48 * (1 - this.weatherRain * 0.2) + flash * 0.12, 0.12, uw),
      lerp(c.ambient[1] * 0.48 * (1 - this.weatherRain * 0.15) + flash * 0.14, 0.34, uw),
      lerp(c.ambient[2] * 0.48 + this.weatherSnow * 0.06 + flash * 0.18, 0.40, uw)
    );
    const wFogR = lerp(c.fogColor[0], this.weatherSnow > 0.2 ? 0.78 : 0.36, Math.max(this.weatherRain * 0.65, this.weatherSnow * 0.55));
    const wFogG = lerp(c.fogColor[1], this.weatherSnow > 0.2 ? 0.82 : 0.40, Math.max(this.weatherRain * 0.65, this.weatherSnow * 0.55));
    const wFogB = lerp(c.fogColor[2], this.weatherSnow > 0.2 ? 0.88 : 0.46, Math.max(this.weatherRain * 0.65, this.weatherSnow * 0.55));
    const fogR = lerp(wFogR + flash * 0.18, 0.06, uw);
    const fogG = lerp(wFogG + flash * 0.20, 0.26, uw);
    const fogB = lerp(wFogB + flash * 0.24, 0.30, uw);
    this.app.scene.fog.color = new pc.Color(fogR, fogG, fogB);
    const weatherFogBoost = this.weatherCloudCover * 0.0045 + this.weatherRain * 0.0065 + this.weatherSnow * 0.0055;
    this.app.scene.fog.density = lerp(c.fogDensity + weatherFogBoost, 0.055, uw);
    if (this.cameraEntity.camera) {
      this.cameraEntity.camera.clearColor = new pc.Color(fogR, fogG, fogB, 1);
    }
    const showRays = c.godRayOpacity > 0.01 && uw < 0.5 && this.weatherRain < 0.3;
    this.rayMat.emissive.set(...c.godRayColor);
    this.rayMat.opacity = c.godRayOpacity * 0.22 * (1 - uw) * (1 - this.weatherRain * 0.85);
    this.rayMat.update();
    for (const r of this.rayEntities) r.enabled = showRays;
  }

  update(dt: number, camPos: Vec3Like): void {
    if (this.dayCycleEnabled) {
      // Smooth continuous day/night cycle (~12 minutes per full 24h cycle = 0.033 h/s)
      this.setTimeHours(this.timeHours + dt * 0.08, false);
    }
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
