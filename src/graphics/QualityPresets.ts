import { QualityPreset } from '../types';

export interface GraphicsPresetConfig {
  id: QualityPreset;
  label: string;
  renderScale: number;
  shadowCascades: 1 | 2 | 3 | 4;
  shadowResolution: 1024 | 2048 | 4096;
  shadowPcf5: boolean;
  shadowDistance: number;
  msaaSamples: 1 | 2 | 4;
  ssaoEnabled: boolean;
  ssaoIntensity: number;
  ssaoSamples: number;
  ssaoScale: number;
  bloomScale: number;
  bloomThreshold: number;
  gradingEnabled: boolean;
  gradingContrast: number;
  gradingSaturation: number;
  iblIntensityScale: number;
  contactShadows: boolean;
}

/**
 * Five scalable AAA graphics presets preserving consistent artistic mood
 * from integrated Intel UHD laptops / mobile (Low–High) to discrete GPUs (Ultra–Cinematic).
 */
export const GRAPHICS_PRESETS: Record<QualityPreset, GraphicsPresetConfig> = {
  low: {
    id: 'low',
    label: 'Low',
    renderScale: 0.72,
    shadowCascades: 1,
    shadowResolution: 1024,
    shadowPcf5: false,
    shadowDistance: 72,
    msaaSamples: 1,
    ssaoEnabled: false,
    ssaoIntensity: 0,
    ssaoSamples: 6,
    ssaoScale: 0.5,
    bloomScale: 0,
    bloomThreshold: 1.25,
    gradingEnabled: false,
    gradingContrast: 1.0,
    gradingSaturation: 1.0,
    iblIntensityScale: 0.90,
    contactShadows: false,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    renderScale: 0.85,
    shadowCascades: 2,
    shadowResolution: 1024,
    shadowPcf5: false,
    shadowDistance: 90,
    msaaSamples: 1,
    ssaoEnabled: false,
    ssaoIntensity: 0,
    ssaoSamples: 8,
    ssaoScale: 0.5,
    bloomScale: 0.65,
    bloomThreshold: 1.18,
    gradingEnabled: true,
    gradingContrast: 1.03,
    gradingSaturation: 1.02,
    iblIntensityScale: 0.96,
    contactShadows: true,
  },
  high: {
    id: 'high',
    label: 'High',
    renderScale: 1.0,
    shadowCascades: 3,
    shadowResolution: 2048,
    shadowPcf5: false,
    shadowDistance: 112,
    msaaSamples: 1,
    ssaoEnabled: true,
    ssaoIntensity: 0.36,
    ssaoSamples: 8,
    ssaoScale: 0.5,
    bloomScale: 0.78,
    bloomThreshold: 1.15,
    gradingEnabled: true,
    gradingContrast: 1.04,
    gradingSaturation: 1.03,
    iblIntensityScale: 1.0,
    contactShadows: true,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    renderScale: 1.0,
    shadowCascades: 4,
    shadowResolution: 2048,
    shadowPcf5: true,
    shadowDistance: 135,
    msaaSamples: 2,
    ssaoEnabled: true,
    ssaoIntensity: 0.44,
    ssaoSamples: 12,
    ssaoScale: 0.5,
    bloomScale: 0.85,
    bloomThreshold: 1.12,
    gradingEnabled: true,
    gradingContrast: 1.05,
    gradingSaturation: 1.04,
    iblIntensityScale: 1.04,
    contactShadows: true,
  },
  cinematic: {
    id: 'cinematic',
    label: 'Cinematic',
    renderScale: 1.15,
    shadowCascades: 4,
    shadowResolution: 4096,
    shadowPcf5: true,
    shadowDistance: 155,
    msaaSamples: 4,
    ssaoEnabled: true,
    ssaoIntensity: 0.50,
    ssaoSamples: 16,
    ssaoScale: 1.0,
    bloomScale: 0.90,
    bloomThreshold: 1.10,
    gradingEnabled: true,
    gradingContrast: 1.06,
    gradingSaturation: 1.04,
    iblIntensityScale: 1.06,
    contactShadows: true,
  },
};

export const ALL_QUALITY_PRESETS: readonly QualityPreset[] = [
  'low',
  'medium',
  'high',
  'ultra',
  'cinematic',
];

export function resolveQualityPreset(value: string | null | undefined): QualityPreset {
  if (value && value in GRAPHICS_PRESETS) {
    return value as QualityPreset;
  }
  return 'high';
}
