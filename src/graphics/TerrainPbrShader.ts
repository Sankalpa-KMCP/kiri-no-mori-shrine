import * as pc from 'playcanvas';

/**
 * PlayCanvas 2.x GLSL diffusePS chunk override providing:
 * - Height-blended multilayer photogrammetry terrain (soil, mossy rock, coastal sand, cliff rock)
 * - Triplanar world-space cliff projection (eliminates UV stretching on steep slopes/gorges)
 * - Dual-scale rotated anti-tiling & distance-based detail attenuation
 * - Weather-responsive porous surface wetness darkening & slope-aware snow accumulation
 *
 * Gracefully preserves standard vertex-colored PBR on WebGPU.
 */
const TERRAIN_MULTILAYER_DIFFUSE_PS = `
uniform vec3 material_diffuse;
uniform sampler2D uSoilTex;
uniform sampler2D uMossRockTex;
uniform sampler2D uCliffTex;
uniform sampler2D uSandTex;
uniform float uTerrainWetness;
uniform float uTerrainSnow;

vec3 sampleAntiTile(sampler2D tex, vec2 wp, float nearScale, float farScale, float distFade) {
	vec2 uvNear = wp * nearScale;
	vec2 uvFar = mat2(0.80, -0.60, 0.60, 0.80) * (wp * farScale);
	vec3 cNear = decodeGamma(texture2D(tex, uvNear)).rgb;
	vec3 cFar  = decodeGamma(texture2D(tex, uvFar)).rgb;
	return mix(cNear, cFar, distFade * 0.62);
}

vec3 sampleTriplanarCliff(sampler2D tex, vec3 wp, vec3 wn) {
	vec3 blend = pow(abs(wn), vec3(4.0));
	blend /= max(blend.x + blend.y + blend.z, 0.0001);
	vec3 cx = decodeGamma(texture2D(tex, wp.zy * 0.11)).rgb;
	vec3 cy = decodeGamma(texture2D(tex, wp.xz * 0.11)).rgb;
	vec3 cz = decodeGamma(texture2D(tex, wp.xy * 0.11)).rgb;
	return cx * blend.x + cy * blend.y + cz * blend.z;
}

void getAlbedo() {
	vec3 wp = vPositionW;
	vec3 wn = normalize(vNormalW);
	float camDist = length(wp - view_position);
	float distFade = smoothstep(18.0, 95.0, camDist);

	vec3 soil = sampleAntiTile(uSoilTex, wp.xz, 0.16, 0.036, distFade);
	vec3 mossRock = sampleAntiTile(uMossRockTex, wp.xz, 0.14, 0.032, distFade);
	vec3 sand = sampleAntiTile(uSandTex, wp.xz, 0.18, 0.04, distFade);
	vec3 cliff = sampleTriplanarCliff(uCliffTex, wp, wn);

	// Height-blended soil <-> mossy rock using micro-luminance contrast
	float hSoil = dot(soil, vec3(0.3, 0.59, 0.11));
	float hMoss = dot(mossRock, vec3(0.3, 0.59, 0.11));
	float rockBias = smoothstep(0.08, 0.34, 1.0 - wn.y) + smoothstep(16.0, 42.0, wp.y) * 0.35;
	float mossMix = smoothstep(-0.12, 0.18, (hMoss + rockBias * 0.65) - (hSoil + 0.18));
	vec3 ground = mix(soil, mossRock, clamp(mossMix, 0.0, 1.0));

	// Coastal / lakeside shoreline sand blend below y = 5.4 m
	float sandMask = (1.0 - smoothstep(1.2, 5.4, wp.y)) * smoothstep(0.55, 0.85, wn.y);
	ground = mix(ground, sand, sandMask * 0.82);

	// Steep slope triplanar cliff rock projection (gorges, mountain faces, alpine crags)
	float cliffMask = smoothstep(0.24, 0.52, 1.0 - wn.y);
	vec3 albedo = mix(ground, cliff, cliffMask);

	// Preserve regional biome tinting gently (55% photogrammetry, 45% biome-modulated)
	#ifdef STD_DIFFUSE_VERTEX
		vec3 vTint = saturate(vVertexColor.rgb);
		albedo *= mix(vec3(1.0), vTint * 1.42, 0.48);
	#endif

	// Porous wetness darkening during rain/storms
	albedo *= mix(1.0, 0.64, clamp(uTerrainWetness, 0.0, 1.0) * 0.78);

	// Slope-aware snow accumulation (accumulates on horizontal surfaces & alpine heights, avoids vertical cliffs)
	float snowSlope = smoothstep(0.45, 0.78, wn.y);
	float alpineSnow = smoothstep(38.0, 56.0, wp.y) * 0.65;
	float snowMask = clamp((uTerrainSnow * 1.15 + alpineSnow) * snowSlope - (1.0 - hMoss) * 0.18, 0.0, 1.0);
	albedo = mix(albedo, vec3(0.86, 0.90, 0.95), snowMask);

	dAlbedo = albedo * material_diffuse.rgb;
}
`;

export interface TerrainLayerTextures {
  soil: pc.Texture;
  mossRock: pc.Texture;
  cliff: pc.Texture;
  sand: pc.Texture;
}

/**
 * Applies the height-blended multilayer triplanar terrain shader to a PlayCanvas
 * StandardMaterial on WebGL2 (with clean fallback on WebGPU).
 */
export function applyMultilayerTerrainShader(
  mat: pc.StandardMaterial,
  device: pc.GraphicsDevice,
  layers: TerrainLayerTextures
): void {
  if (device.isWebGPU) return;
  const chunks = mat.getShaderChunks(pc.SHADERLANGUAGE_GLSL);
  chunks.set('diffusePS', TERRAIN_MULTILAYER_DIFFUSE_PS);
  mat.setParameter('uSoilTex', layers.soil);
  mat.setParameter('uMossRockTex', layers.mossRock);
  mat.setParameter('uCliffTex', layers.cliff);
  mat.setParameter('uSandTex', layers.sand);
  mat.setParameter('uTerrainWetness', 0.0);
  mat.setParameter('uTerrainSnow', 0.0);
  mat.update();
}

export function updateTerrainShaderWeather(
  mat: pc.StandardMaterial,
  device: pc.GraphicsDevice,
  wetness: number,
  snowAccumulation: number
): void {
  if (device.isWebGPU) return;
  mat.setParameter('uTerrainWetness', wetness);
  mat.setParameter('uTerrainSnow', snowAccumulation);
}
