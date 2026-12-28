import * as pc from 'playcanvas';
import { GraphicsApi, QualityPreset } from '../types';
import { AdaptiveQualityGovernor } from './AdaptiveQuality';
import { GRAPHICS_PRESETS } from './QualityPresets';

export interface GraphicsEngineOptions {
  canvas: HTMLCanvasElement;
  preferredApi: GraphicsApi;
  width: number;
  height: number;
  adaptiveEnabled?: boolean;
}

/**
 * PlayCanvas graphics engine wrapper:
 * - Defaults to WebGL2 with optional WebGPU (graceful fallback to WebGL2).
 * - Configures HDR CameraFrame + ACES Filmic tone mapping + subtle Bloom.
 * - Integrates AdaptiveQualityGovernor for smooth resolution scaling on low-end GPUs.
 */
export class GraphicsEngine {
  readonly app: pc.Application;
  readonly device: pc.GraphicsDevice;
  readonly actualBackend: GraphicsApi;
  readonly cameraEntity: pc.Entity;
  readonly adaptive: AdaptiveQualityGovernor;
  private cameraFrame: pc.CameraFrame | null = null;
  private bloomEnabled = true;
  private bloomIntensity = 0.028;
  private baseWidth: number;
  private baseHeight: number;
  private quality: QualityPreset = 'high';

  private constructor(
    app: pc.Application,
    device: pc.GraphicsDevice,
    actualBackend: GraphicsApi,
    width: number,
    height: number,
    adaptiveEnabled: boolean
  ) {
    this.app = app;
    this.device = device;
    this.actualBackend = actualBackend;
    this.baseWidth = Math.max(1, width);
    this.baseHeight = Math.max(1, height);
    this.adaptive = new AdaptiveQualityGovernor();
    this.adaptive.setEnabled(adaptiveEnabled);

    this.cameraEntity = new pc.Entity('MainCamera');
    this.cameraEntity.addComponent('camera', {
      clearColor: new pc.Color(0.81, 0.65, 0.52, 1),
      fov: 56,
      nearClip: 0.15,
      farClip: 540,
      toneMapping: pc.TONEMAP_ACES,
    });
    this.app.root.addChild(this.cameraEntity);

    if (typeof pc.CameraFrame === 'function' && this.cameraEntity.camera) {
      try {
        this.cameraFrame = new pc.CameraFrame(this.app, this.cameraEntity.camera);
        this.cameraFrame.rendering.samples = 1;
        this.cameraFrame.rendering.toneMapping = pc.TONEMAP_ACES;
        this.cameraFrame.bloom.intensity = this.bloomIntensity;
        this.cameraFrame.bloom.blurLevel = 6;
        this.cameraFrame.bloom.threshold = 1.15;
        this.cameraFrame.ssao.radius = 3.2;
        this.cameraFrame.ssao.power = 2.0;
        this.cameraFrame.ssao.minAngle = 10;
        this.cameraFrame.ssao.blurEnabled = true;
        this.cameraFrame.grading.brightness = 1.0;
        this.applyCameraFramePreset('high');
      } catch {
        this.cameraFrame = null;
      }
    }

    this.applyResolution();
  }

  static async create(opts: GraphicsEngineOptions): Promise<GraphicsEngine> {
    const deviceTypes =
      opts.preferredApi === 'webgpu'
        ? [pc.DEVICETYPE_WEBGPU, pc.DEVICETYPE_WEBGL2]
        : [pc.DEVICETYPE_WEBGL2];

    const device = await pc.createGraphicsDevice(opts.canvas, {
      deviceTypes,
      antialias: false,
      powerPreference: 'high-performance',
    });

    const actualBackend: GraphicsApi = device.isWebGPU ? 'webgpu' : 'webgl2';
    const app = new pc.Application(opts.canvas, { graphicsDevice: device });

    return new GraphicsEngine(
      app,
      device,
      actualBackend,
      opts.width,
      opts.height,
      opts.adaptiveEnabled ?? true
    );
  }

  setViewportSize(width: number, height: number): void {
    this.baseWidth = Math.max(1, Math.floor(width));
    this.baseHeight = Math.max(1, Math.floor(height));
    this.applyResolution();
  }

  getQuality(): QualityPreset {
    return this.quality;
  }

  setQuality(quality: QualityPreset): void {
    this.quality = quality;
    const cfg = GRAPHICS_PRESETS[quality] ?? GRAPHICS_PRESETS.high;
    this.adaptive.setScale(Math.min(1.0, cfg.renderScale));
    this.bloomEnabled = cfg.bloomScale > 0;
    this.applyCameraFramePreset(quality);
    this.applyResolution();
  }

  private applyCameraFramePreset(quality: QualityPreset): void {
    if (!this.cameraFrame) return;
    const cfg = GRAPHICS_PRESETS[quality] ?? GRAPHICS_PRESETS.high;
    this.cameraFrame.rendering.samples = cfg.msaaSamples;
    this.cameraFrame.rendering.toneMapping = pc.TONEMAP_ACES;
    this.cameraFrame.bloom.threshold = cfg.bloomThreshold;
    this.cameraFrame.bloom.intensity = this.bloomEnabled ? this.bloomIntensity * cfg.bloomScale : 0;
    this.cameraFrame.ssao.type = cfg.ssaoEnabled ? pc.SSAOTYPE_LIGHTING : pc.SSAOTYPE_NONE;
    this.cameraFrame.ssao.intensity = cfg.ssaoIntensity;
    this.cameraFrame.ssao.samples = cfg.ssaoSamples;
    this.cameraFrame.ssao.scale = cfg.ssaoScale;
    this.cameraFrame.grading.enabled = cfg.gradingEnabled;
    this.cameraFrame.grading.brightness = 1.0;
    this.cameraFrame.grading.contrast = cfg.gradingContrast;
    this.cameraFrame.grading.saturation = cfg.gradingSaturation;
    this.cameraFrame.update();
  }

  setBloomEnabled(enabled: boolean): void {
    this.bloomEnabled = enabled;
    if (this.cameraFrame) {
      const cfg = GRAPHICS_PRESETS[this.quality] ?? GRAPHICS_PRESETS.high;
      this.cameraFrame.bloom.intensity = enabled ? this.bloomIntensity * Math.max(0.5, cfg.bloomScale) : 0;
      this.cameraFrame.update();
    }
  }

  isBloomEnabled(): boolean {
    return this.bloomEnabled;
  }

  setBloomStrength(intensity: number): void {
    if (Math.abs(intensity - this.bloomIntensity) < 0.0015) return;
    this.bloomIntensity = intensity;
    if (this.cameraFrame && this.bloomEnabled) {
      const cfg = GRAPHICS_PRESETS[this.quality] ?? GRAPHICS_PRESETS.high;
      this.cameraFrame.bloom.intensity = intensity * cfg.bloomScale;
      this.cameraFrame.update();
    }
  }

  setAdaptiveEnabled(enabled: boolean): void {
    this.adaptive.setEnabled(enabled);
    if (!enabled) {
      this.applyResolution();
    }
  }

  updateAdaptive(frameMs: number): void {
    const newScale = this.adaptive.update(frameMs);
    if (newScale !== null) {
      this.applyResolution();
    }
  }

  private applyResolution(): void {
    const cfg = GRAPHICS_PRESETS[this.quality] ?? GRAPHICS_PRESETS.high;
    const scale = this.quality === 'cinematic' && !this.adaptive.isEnabled()
      ? cfg.renderScale
      : this.adaptive.getScale();
    const w = Math.max(320, Math.round(this.baseWidth * scale));
    const h = Math.max(180, Math.round(this.baseHeight * scale));
    this.app.setCanvasFillMode(pc.FILLMODE_NONE, this.baseWidth, this.baseHeight);
    this.app.setCanvasResolution(pc.RESOLUTION_FIXED, w, h);
    const canvas = this.device.canvas as HTMLCanvasElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
  }

  dispose(): void {
    this.cameraFrame?.destroy();
    this.cameraFrame = null;
    this.app.destroy();
  }
}
