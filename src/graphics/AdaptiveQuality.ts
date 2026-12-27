import { clamp } from '../utils/Noise';

export interface AdaptiveQualityConfig {
  minScale: number;
  maxScale: number;
  stepDown: number;
  stepUp: number;
  targetFrameMs: number;
  highWaterMs: number;
  lowWaterMs: number;
  cooldownSec: number;
}

export const DEFAULT_ADAPTIVE_CONFIG: AdaptiveQualityConfig = {
  minScale: 0.65,
  maxScale: 1.0,
  stepDown: 0.08,
  stepUp: 0.05,
  targetFrameMs: 16.67,
  highWaterMs: 21.5, // < ~46 FPS triggers smooth downscale
  lowWaterMs: 17.5,  // Sustained ~60 FPS on 60 Hz VSync allows gradual upscale back to 1.0x
  cooldownSec: 1.5,
};

/**
 * Pure frame-time EMA controller for adaptive resolution scaling on low-end GPUs.
 * Prevents abrupt resolution thrashing via hysteresis and cooldown windows.
 */
export class AdaptiveQualityGovernor {
  private enabled = true;
  private scale = 1.0;
  private emaFrameMs = 16.67;
  private cooldownRemaining = 0;

  constructor(private readonly cfg: AdaptiveQualityConfig = DEFAULT_ADAPTIVE_CONFIG) {}

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.scale = this.cfg.maxScale;
    }
  }

  getScale(): number {
    return this.scale;
  }

  setScale(scale: number): void {
    this.scale = clamp(scale, this.cfg.minScale, this.cfg.maxScale);
  }

  getEmaFrameMs(): number {
    return this.emaFrameMs;
  }

  /**
   * Feeds the latest frame delta (ms) and returns the new render scale if it changed,
   * or null if no change is needed.
   */
  update(frameMs: number): number | null {
    // Ignore tab-backgrounding / window-occlusion resume spikes (> 120 ms)
    if (frameMs > 120) return null;
    const dtSec = clamp(frameMs * 0.001, 0, 0.1);
    const clampedMs = clamp(frameMs, 4, 120);
    this.emaFrameMs = this.emaFrameMs * 0.92 + clampedMs * 0.08;

    if (!this.enabled) return null;

    if (this.cooldownRemaining > 0) {
      this.cooldownRemaining -= dtSec;
      return null;
    }

    let nextScale = this.scale;
    if (this.emaFrameMs > this.cfg.highWaterMs && this.scale > this.cfg.minScale) {
      nextScale = clamp(this.scale - this.cfg.stepDown, this.cfg.minScale, this.cfg.maxScale);
    } else if (this.emaFrameMs < this.cfg.lowWaterMs && this.scale < this.cfg.maxScale) {
      nextScale = clamp(this.scale + this.cfg.stepUp, this.cfg.minScale, this.cfg.maxScale);
    }

    if (Math.abs(nextScale - this.scale) > 0.001) {
      this.scale = +nextScale.toFixed(3);
      this.cooldownRemaining = this.cfg.cooldownSec;
      return this.scale;
    }
    return null;
  }
}
