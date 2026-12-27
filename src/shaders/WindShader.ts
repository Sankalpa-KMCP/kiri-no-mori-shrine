import * as THREE from 'three';

export const sharedWindUniforms = {
  uWindTime: { value: 0 },
  uWindStrength: { value: 1.0 },
};

export interface WindOptions {
  /** Maximum horizontal sway amplitude in world units */
  amplitude: number;
  /** Wave frequency in time */
  frequency: number;
  /** Local Y height at which sway reaches full amplitude */
  heightScale: number;
  /** Subtle high-frequency leaf flutter */
  flutter?: number;
}

/**
 * Injects a custom GLSL world-space wind sway & leaf flutter vertex deformation
 * into any MeshStandardMaterial while preserving full PBR lighting, shadows, and instancing.
 */
export function applyWindShader(
  material: THREE.MeshStandardMaterial,
  opts: WindOptions
): void {
  const flutter = opts.flutter ?? 0.0;
  material.customProgramCacheKey = () =>
    `wind_${opts.amplitude}_${opts.frequency}_${opts.heightScale}_${flutter}`;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = sharedWindUniforms.uWindTime;
    shader.uniforms.uWindStrength = sharedWindUniforms.uWindStrength;
    shader.uniforms.uWindAmp = { value: opts.amplitude };
    shader.uniforms.uWindFreq = { value: opts.frequency };
    shader.uniforms.uWindHeight = { value: opts.heightScale };
    shader.uniforms.uWindFlutter = { value: flutter };

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uWindTime;
      uniform float uWindStrength;
      uniform float uWindAmp;
      uniform float uWindFreq;
      uniform float uWindHeight;
      uniform float uWindFlutter;
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec4 windWorldPos = modelMatrix * vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        windWorldPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
      #endif
      float hFactor = clamp(position.y / max(uWindHeight, 0.001), 0.0, 1.4);
      hFactor = hFactor * hFactor;
      float phase = windWorldPos.x * 0.22 + windWorldPos.z * 0.19;
      float gust = sin(uWindTime * uWindFreq + phase) * 0.65
                 + sin(uWindTime * uWindFreq * 1.73 + phase * 1.9) * 0.35;
      float crossWave = cos(uWindTime * uWindFreq * 0.82 + phase * 1.3);
      float sway = uWindAmp * uWindStrength * hFactor;
      transformed.x += gust * sway;
      transformed.z += crossWave * sway * 0.55;
      if (uWindFlutter > 0.0) {
        float fl = sin(uWindTime * 5.2 + windWorldPos.x * 3.1 + windWorldPos.z * 2.7 + position.y * 4.0);
        transformed.y += fl * uWindFlutter * uWindStrength * hFactor;
      }
      `
    );
  };
}
