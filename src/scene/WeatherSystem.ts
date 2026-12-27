import * as pc from 'playcanvas';
import {
  ActiveWeatherType,
  SeasonType,
  Vec3Like,
  WeatherStateSnapshot,
  WeatherType,
} from '../types';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { clamp, lerp, mulberry32 } from '../utils/Noise';
import { RegionId } from '../world/WorldManifest';

const PARTICLE_COUNT_DESKTOP = 1100;
const PARTICLE_COUNT_MOBILE = 550;
const BOX_W = 28;
const BOX_H = 18;

/**
 * Pure regional weather resolver for 'auto' mode:
 * - Hakurei Alpine Peaks (> 36 m): snow in winter/autumn, misty peaks otherwise
 * - Shio-no-Ura Coastline: sea mist & passing coastal rain
 * - Yamabushi Gorge / Lake Kagami: tranquil mountain mist
 * - Winter everywhere: snowfall
 */
export function resolveRegionalWeather(
  requested: WeatherType,
  season: SeasonType,
  regionId: RegionId,
  elevation: number
): ActiveWeatherType {
  if (requested !== 'auto') return requested;
  if (season === 'winter') return 'snow';
  if (regionId === 'hakurei_peaks' && elevation > 36) {
    return season === 'autumn' ? 'snow' : 'mist';
  }
  if (regionId === 'shio_no_ura') return 'mist';
  if (regionId === 'yamabushi_gorge' || regionId === 'lake_kagami') return 'mist';
  return 'clear';
}

interface PrecipParticle {
  x: number;
  y: number;
  z: number;
  phase: number;
  speedMul: number;
  scale: number;
}

/**
 * Dynamic Weather & Seasons Controller:
 * - Single fixed-capacity GPU instanced particle buffer (1 draw call, zero runtime allocs)
 *   serving rain streaks, snowflakes, spring sakura petals, and autumn maple leaves.
 * - Tracks smooth wetness (0..1), snow accumulation (0..1), cloud cover (0..1),
 *   storm lightning flash pulses, and regional weather variation.
 */
export class WeatherSystem {
  private season: SeasonType = 'autumn';
  private requestedWeather: WeatherType = 'auto';
  private activeWeather: ActiveWeatherType = 'clear';

  private cloudCover = 0.25;
  private rainIntensity = 0;
  private snowIntensity = 0;
  private wetness = 0;
  private snowAccumulation = 0;
  private lightningFlash = 0;
  private nextLightningTimer = 5.0;

  private readonly particles: PrecipParticle[] = [];
  private readonly particleCount: number;
  private readonly matData: Float32Array;
  private readonly vb: pc.VertexBuffer;
  private readonly mat: pc.StandardMaterial;
  private readonly ent: pc.Entity;

  private readonly tmpMat = new pc.Mat4();
  private readonly tmpPos = new pc.Vec3();
  private readonly tmpRot = new pc.Quat();
  private readonly tmpScl = new pc.Vec3();

  constructor(
    app: pc.Application,
    registry: ResourceRegistry,
    isMobile: boolean,
    private readonly onThunder?: () => void
  ) {
    const device = app.graphicsDevice;
    this.particleCount = isMobile ? PARTICLE_COUNT_MOBILE : PARTICLE_COUNT_DESKTOP;

    const mesh = registry.trackMesh(
      pc.Mesh.fromGeometry(device, new pc.PlaneGeometry({ halfExtents: new pc.Vec2(0.06, 0.06) }))
    );

    this.mat = registry.trackMaterial(new pc.StandardMaterial());
    this.mat.diffuse = new pc.Color(0.85, 0.28, 0.16);
    this.mat.emissive = new pc.Color(0.35, 0.35, 0.35);
    this.mat.emissiveIntensity = 0.35;
    this.mat.opacity = 0.82;
    this.mat.blendType = pc.BLEND_NORMAL;
    this.mat.cull = pc.CULLFACE_NONE;
    this.mat.depthWrite = false;
    this.mat.update();

    this.matData = new Float32Array(this.particleCount * 16);
    this.vb = registry.trackVertexBuffer(
      new pc.VertexBuffer(device, pc.VertexFormat.getDefaultInstancingFormat(device), this.particleCount, {
        usage: pc.BUFFER_DYNAMIC,
        data: this.matData.buffer as ArrayBuffer,
      })
    );

    const mi = new pc.MeshInstance(mesh, this.mat);
    mi.cull = false;
    mi.setInstancing(this.vb);

    this.ent = new pc.Entity('WeatherPrecipitation');
    this.ent.addComponent('render', {
      meshInstances: [mi],
      castShadows: false,
      receiveShadows: false,
    });
    app.root.addChild(this.ent);

    const rand = mulberry32(42071);
    for (let i = 0; i < this.particleCount; i++) {
      this.particles.push({
        x: (rand() - 0.5) * BOX_W,
        y: (rand() - 0.5) * BOX_H,
        z: (rand() - 0.5) * BOX_W,
        phase: rand() * Math.PI * 2,
        speedMul: 0.8 + rand() * 0.45,
        scale: 0.75 + rand() * 0.55,
      });
    }
  }

  getSeason(): SeasonType {
    return this.season;
  }

  getRequestedWeather(): WeatherType {
    return this.requestedWeather;
  }

  getActiveWeather(): ActiveWeatherType {
    return this.activeWeather;
  }

  setSeason(season: SeasonType, instant = false): void {
    this.season = season;
    if (instant) {
      this.snowAccumulation = season === 'winter' ? 1.0 : 0.0;
    }
  }

  setWeather(weather: WeatherType, instant = false): void {
    this.requestedWeather = weather;
    if (instant && weather !== 'auto') {
      this.activeWeather = weather;
      this.rainIntensity = weather === 'rain' ? 0.8 : weather === 'storm' ? 1.0 : 0;
      this.snowIntensity = weather === 'snow' ? 1.0 : 0;
      this.wetness = weather === 'rain' || weather === 'storm' ? 0.92 : 0;
      this.cloudCover =
        weather === 'storm' ? 0.95 : weather === 'rain' ? 0.82 : weather === 'snow' ? 0.72 : weather === 'mist' ? 0.58 : 0.2;
      if (weather === 'snow') this.snowAccumulation = Math.max(this.snowAccumulation, 0.85);
    }
  }

  getSnapshot(timeHours: number, dayCycleEnabled: boolean): WeatherStateSnapshot {
    return {
      season: this.season,
      requestedWeather: this.requestedWeather,
      activeWeather: this.activeWeather,
      timeHours: Number(timeHours.toFixed(2)),
      dayCycleEnabled,
      cloudCover: Number(this.cloudCover.toFixed(2)),
      rainIntensity: Number(this.rainIntensity.toFixed(2)),
      snowIntensity: Number(this.snowIntensity.toFixed(2)),
      wetness: Number(this.wetness.toFixed(2)),
      snowAccumulation: Number(this.snowAccumulation.toFixed(2)),
      lightningFlash: Number(this.lightningFlash.toFixed(2)),
    };
  }

  /**
   * Advances regional weather transitions, wetness/snow accumulation, thunderstorm
   * lightning pulses, and the single camera-centered instanced precipitation buffer.
   */
  update(
    dt: number,
    elapsedTime: number,
    localCamPos: Vec3Like,
    regionId: RegionId,
    elevation: number,
    isUnderwater: boolean
  ): void {
    const cDt = clamp(dt, 0, 0.05);
    this.activeWeather = resolveRegionalWeather(this.requestedWeather, this.season, regionId, elevation);

    // Target atmospheric parameters
    const targetRain = this.activeWeather === 'storm' ? 1.0 : this.activeWeather === 'rain' ? 0.78 : 0;
    const targetSnow = this.activeWeather === 'snow' ? 1.0 : 0;
    const targetClouds =
      this.activeWeather === 'storm'
        ? 0.96
        : this.activeWeather === 'rain'
          ? 0.82
          : this.activeWeather === 'snow'
            ? 0.72
            : this.activeWeather === 'mist'
              ? 0.58
              : 0.22;

    const rate = Math.min(1, cDt * 1.4);
    this.rainIntensity = lerp(this.rainIntensity, targetRain, rate);
    this.snowIntensity = lerp(this.snowIntensity, targetSnow, rate);
    this.cloudCover = lerp(this.cloudCover, targetClouds, rate);

    // Wetness rises quickly in rain/storm and dries gently afterward
    const targetWet = targetRain > 0.1 ? clamp(targetRain * 1.1, 0, 1) : 0;
    this.wetness = lerp(this.wetness, targetWet, Math.min(1, cDt * (targetWet > this.wetness ? 0.65 : 0.18)));

    // Snow accumulation builds in winter, snowfall, or high alpine peaks
    const targetSnowAcc =
      this.season === 'winter' || this.activeWeather === 'snow'
        ? 0.95
        : regionId === 'hakurei_peaks' && elevation > 38
          ? 0.75
          : 0;
    this.snowAccumulation = lerp(this.snowAccumulation, targetSnowAcc, Math.min(1, cDt * 0.45));

    // Thunderstorm lightning flash pulses
    this.lightningFlash = Math.max(0, this.lightningFlash - cDt * 3.8);
    if (this.activeWeather === 'storm') {
      this.nextLightningTimer -= cDt;
      if (this.nextLightningTimer <= 0) {
        this.lightningFlash = 1.0;
        this.nextLightningTimer = 4.5 + ((elapsedTime * 7.3) % 6.0);
        this.onThunder?.();
      }
    }

    // Hide precipitation while submerged underwater
    const showSeasonalDrifters = this.season === 'spring' || this.season === 'autumn';
    const hasParticles = !isUnderwater && (this.rainIntensity > 0.05 || this.snowIntensity > 0.05 || showSeasonalDrifters);
    this.ent.enabled = hasParticles;
    if (!hasParticles) return;

    const isRain = this.rainIntensity > 0.15;
    const isSnow = !isRain && this.snowIntensity > 0.15;
    const isSakura = !isRain && !isSnow && this.season === 'spring';

    // Update shared particle material appearance
    if (isRain) {
      this.mat.diffuse.set(0.74, 0.85, 0.94);
      this.mat.emissive.set(0.32, 0.40, 0.48);
      this.mat.opacity = 0.48 + this.rainIntensity * 0.22;
    } else if (isSnow) {
      this.mat.diffuse.set(0.96, 0.98, 1.0);
      this.mat.emissive.set(0.65, 0.72, 0.80);
      this.mat.opacity = 0.88;
    } else if (isSakura) {
      this.mat.diffuse.set(0.98, 0.72, 0.80);
      this.mat.emissive.set(0.55, 0.32, 0.40);
      this.mat.opacity = 0.88;
    } else {
      // Autumn drifting Momiji leaves
      this.mat.diffuse.set(0.88, 0.28, 0.14);
      this.mat.emissive.set(0.35, 0.10, 0.04);
      this.mat.opacity = 0.85;
    }
    this.mat.update();

    const activeCount = isRain || isSnow ? this.particleCount : Math.floor(this.particleCount * 0.25);
    const fallSpeed = isRain ? 15.5 + this.rainIntensity * 4.0 : isSnow ? 2.1 : 1.35;
    const windX = isRain ? (this.activeWeather === 'storm' ? 4.8 : 1.8) : isSnow ? 1.2 : 1.5;
    const halfW = BOX_W * 0.5;
    const halfH = BOX_H * 0.5;

    for (let i = 0; i < this.particleCount; i++) {
      if (i >= activeCount) {
        // Zero-scale unused particles (zero buffer reallocation)
        this.matData.fill(0, i * 16, i * 16 + 16);
        continue;
      }
      const p = this.particles[i];
      p.y -= fallSpeed * p.speedMul * cDt;
      p.x += (windX + Math.sin(elapsedTime * 1.4 + p.phase) * (isRain ? 0.2 : 0.9)) * cDt;
      p.z += Math.cos(elapsedTime * 1.1 + p.phase) * (isRain ? 0.1 : 0.7) * cDt;

      // Wrap relative to camera local position
      const rx = ((((p.x - localCamPos.x + halfW) % BOX_W) + BOX_W) % BOX_W) - halfW;
      const ry = ((((p.y - localCamPos.y + halfH) % BOX_H) + BOX_H) % BOX_H) - halfH;
      const rz = ((((p.z - localCamPos.z + halfW) % BOX_W) + BOX_W) % BOX_W) - halfW;
      p.x = localCamPos.x + rx;
      p.y = localCamPos.y + ry;
      p.z = localCamPos.z + rz;

      this.tmpPos.set(p.x, p.y, p.z);
      if (isRain) {
        this.tmpRot.setFromEulerAngles(0, (i * 37) % 180, -12);
        this.tmpScl.set(0.28, 6.2 * p.scale, 0.28);
      } else if (isSnow) {
        this.tmpRot.setFromEulerAngles(elapsedTime * 40 + i, elapsedTime * 55 + i * 2, 0);
        this.tmpScl.set(0.85 * p.scale, 0.85 * p.scale, 0.85 * p.scale);
      } else {
        // Sakura petals / autumn maple leaves tumbling
        this.tmpRot.setFromEulerAngles(elapsedTime * 75 + i * 23, elapsedTime * 95 + i * 31, elapsedTime * 40);
        this.tmpScl.set(1.15 * p.scale, 0.85 * p.scale, 1.15 * p.scale);
      }
      this.tmpMat.setTRS(this.tmpPos, this.tmpRot, this.tmpScl);
      this.matData.set(this.tmpMat.data, i * 16);
    }

    const locked = new Float32Array(this.vb.lock() as ArrayBuffer);
    locked.set(this.matData);
    this.vb.unlock();
  }
}
