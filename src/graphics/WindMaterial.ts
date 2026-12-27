import * as pc from 'playcanvas';

const WIND_TRANSFORM_VS = `
uniform float uWindTime;
uniform float uWindStrength;
#ifdef PIXELSNAP
uniform vec4 screen_size;
#endif
#ifdef SCREENSPACE
uniform float projectionFlipY;
#endif
vec4 evalWorldPosition(vec3 vertexPosition, mat4 modelMatrix) {
	vec3 localPos = getLocalPosition(vertexPosition);
	vec4 posW = modelMatrix * vec4(localPos, 1.0);
	float windH = clamp(max(localPos.y, 0.25), 0.0, 10.0) * 0.14;
	float phase = uWindTime * 1.85 + posW.x * 0.21 + posW.z * 0.19;
	posW.x += sin(phase) * uWindStrength * windH;
	posW.z += cos(phase * 0.82) * uWindStrength * 0.65 * windH;
	return posW;
}
vec4 getPosition() {
	dModelMatrix = getModelMatrix();
	vec4 posW = evalWorldPosition(vertex_position.xyz, dModelMatrix);
	dPositionW = posW.xyz;
	return matrix_viewProjection * posW;
}
vec3 getWorldPosition() {
	return dPositionW;
}
`;

/**
 * Applies real GPU vertex-displacement wind animation to a PlayCanvas StandardMaterial
 * on WebGL2 (zero CPU vertex-buffer overhead, works seamlessly with hardware instancing).
 * Gracefully no-ops on WebGPU to preserve cross-backend compatibility.
 */
export function applyVertexWind(
  mat: pc.StandardMaterial,
  device: pc.GraphicsDevice,
  strength = 0.28
): void {
  if (device.isWebGPU) return;
  const chunks = mat.getShaderChunks(pc.SHADERLANGUAGE_GLSL);
  chunks.set('transformVS', WIND_TRANSFORM_VS);
  mat.setParameter('uWindStrength', strength);
  mat.update();
}

/**
 * Updates the global GPU wind clock uniform once per frame for all wind-enabled materials.
 */
export function updateGlobalWindUniform(device: pc.GraphicsDevice, elapsedTime: number): void {
  if (device.isWebGPU) return;
  device.scope.resolve('uWindTime').setValue(elapsedTime);
}
