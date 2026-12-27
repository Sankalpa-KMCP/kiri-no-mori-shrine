import * as THREE from 'three';
import { SurfaceType } from '../types';
import { TextureLibrary } from '../textures/ProceduralTextures';
import { clamp, fbm2D, lerp, smoothstep } from '../utils/Noise';

/**
 * Deterministic mountainside terrain, pilgrimage path, koi pond basin,
 * shrine courtyard plateau, and distant misty mountain backdrop.
 *
 * Every landmark queries this module so geometry is firmly grounded with zero floating.
 */

export const WORLD_SIZE = 220;
export const WATER_LEVEL = 0.55;
export const BRIDGE_Z_SOUTH = 27.5;
export const BRIDGE_Z_NORTH = 16.5;
export const BRIDGE_HALF_WIDTH = 1.75;
export const STAIR_Z_START = 13.5;
export const STAIR_Z_END = -16.5;
export const LOWER_Y = 1.35;
export const COURTYARD_Y = 13.35;

/**
 * Returns the X center of the pilgrimage path at a given Z coordinate.
 * Straight through the Grand Torii and arched bridge, then a graceful S-curve
 * ascending the stone staircase to the shrine courtyard.
 */
export function getPathCenterX(z: number): number {
  if (z >= STAIR_Z_START) return 0;
  if (z <= STAIR_Z_END) return 0;
  const t = (STAIR_Z_START - z) / (STAIR_Z_START - STAIR_Z_END); // 0 -> 1
  return 4.2 * Math.sin(t * Math.PI * 2) * Math.sin(t * Math.PI);
}

/**
 * Returns the tangent angle (radians around Y, 0 = facing -Z) of the path at Z.
 */
export function getPathTangentAngle(z: number): number {
  const eps = 0.15;
  const x0 = getPathCenterX(z + eps);
  const x1 = getPathCenterX(z - eps);
  return Math.atan2(x1 - x0, -2 * eps);
}

/**
 * Returns the exact height of the pilgrimage staircase/approach along Z.
 */
export function getPathElevation(z: number): number {
  if (z >= STAIR_Z_START) {
    // Gentle rise in lower forest clearing up to bridge abutment
    const clearingT = clamp((z - BRIDGE_Z_SOUTH) / 26, 0, 1);
    return LOWER_Y - clearingT * 0.25;
  }
  if (z <= STAIR_Z_END) {
    return COURTYARD_Y;
  }
  const t = (STAIR_Z_START - z) / (STAIR_Z_START - STAIR_Z_END);
  const eased = lerp(t, smoothstep(0, 1, t), 0.28);
  return lerp(LOWER_Y, COURTYARD_Y, eased);
}

/**
 * Returns the arched vermilion bridge deck height when (x, z) is on the bridge,
 * or null if outside the bridge footprint.
 */
export function getBridgeDeckHeight(x: number, z: number): number | null {
  if (z < BRIDGE_Z_NORTH - 0.5 || z > BRIDGE_Z_SOUTH + 0.5) return null;
  if (Math.abs(x) > BRIDGE_HALF_WIDTH + 0.15) return null;
  const u = clamp((BRIDGE_Z_SOUTH - z) / (BRIDGE_Z_SOUTH - BRIDGE_Z_NORTH), 0, 1);
  return LOWER_Y + Math.sin(u * Math.PI) * 1.55;
}

/**
 * Signed distance-like pond mask in [0, 1] where 1 = deep pond interior, 0 = outside pond.
 */
export function getPondMask(x: number, z: number): number {
  // Organic elongated kidney-like pond spanning beneath the bridge (x = 0) and extending right
  const cx = 2.4;
  const cz = 22.0;
  const dx = (x - cx) / 13.5;
  const dz = (z - cz) / 5.4;
  // Slight organic lobe warp
  const angle = Math.atan2(dz, dx);
  const lobe = 1.0 + 0.12 * Math.sin(angle * 2.0 + 0.6) + 0.08 * Math.cos(angle * 3.0 - 0.4);
  const dist = Math.sqrt(dx * dx + dz * dz) / lobe;
  return 1.0 - smoothstep(0.62, 1.04, dist);
}

/**
 * Courtyard flat plateau mask in [0, 1].
 */
export function getCourtyardMask(x: number, z: number): number {
  const cx = 0;
  const cz = -29.0;
  const dx = Math.abs(x - cx) / 16.5;
  const dz = Math.abs(z - cz) / 13.2;
  const boxDist = Math.max(dx, dz) * 0.72 + Math.sqrt(dx * dx + dz * dz) * 0.28;
  return 1.0 - smoothstep(0.76, 1.15, boxDist);
}

/**
 * Continuous terrain height at any world (x, z).
 */
export function getTerrainHeight(x: number, z: number): number {
  // Base mountainside slope rising from south (+Z) to north (-Z)
  const hillT = clamp((24 - z) / 55, 0, 1.7);
  let h = LOWER_Y + Math.pow(Math.max(0, hillT), 1.15) * 14.5;

  // Sheltered mountain valley walls rising on east/west flanks and behind shrine
  const valleyDist = Math.max(0, Math.abs(x) - 15) / 48;
  h += valleyDist * valleyDist * 16.0;

  if (z < -40) {
    const backT = (-40 - z) / 40;
    h += backT * backT * 22.0;
  }

  // Organic multi-octave mountain undulation
  const macroNoise = (fbm2D(x * 0.025 + 11.3, z * 0.025 - 7.1, 4, 2.0, 0.5, 42) - 0.5) * 6.5;
  const detailNoise = (fbm2D(x * 0.09 - 3.7, z * 0.09 + 5.2, 3, 2.0, 0.5, 99) - 0.5) * 1.1;
  h += macroNoise + detailNoise;

  // Flatten lower clearing around Grand Entrance Torii (z = 29..50, x = -12..12)
  const clearingDx = Math.abs(x) / 14.0;
  const clearingDz = Math.abs(z - 39.0) / 11.5;
  const clearingMask = 1.0 - smoothstep(0.65, 1.15, Math.sqrt(clearingDx * clearingDx + clearingDz * clearingDz));
  if (clearingMask > 0) {
    const targetClearing = LOWER_Y - clamp((z - BRIDGE_Z_SOUTH) / 26, 0, 1) * 0.25 + detailNoise * 0.18;
    h = lerp(h, targetClearing, clearingMask);
  }

  // Carve pilgrimage path & staircase corridor cleanly into the mountainside
  if (z <= 48 && z >= STAIR_Z_END - 2) {
    const px = getPathCenterX(z);
    const distFromPath = Math.abs(x - px);
    const pathHalfW = z < STAIR_Z_START ? 3.2 : 3.6;
    const pathMask = 1.0 - smoothstep(pathHalfW, pathHalfW + 5.5, distFromPath);
    if (pathMask > 0) {
      const targetY = getPathElevation(z);
      // Slight gentle fade at north/south ends of corridor
      const endFade = smoothstep(49, 44, z) * smoothstep(STAIR_Z_END - 3, STAIR_Z_END, z);
      h = lerp(h, targetY, pathMask * endFade);
    }
  }

  // Flatten shrine courtyard plateau at COURTYARD_Y
  const courtMask = getCourtyardMask(x, z);
  if (courtMask > 0) {
    h = lerp(h, COURTYARD_Y, courtMask);
  }

  // Carve tranquil koi pond basin
  const pondMask = getPondMask(x, z);
  if (pondMask > 0) {
    const bedNoise = (fbm2D(x * 0.2, z * 0.2, 2, 2.0, 0.5, 777) - 0.5) * 0.22;
    const pondBed = -1.15 + bedNoise;
    h = lerp(h, pondBed, pondMask);
  }

  return h;
}

/**
 * Exact walkable surface height (accounting for arched bridge and staircase).
 */
export function getWalkHeight(x: number, z: number): number {
  const bridgeY = getBridgeDeckHeight(x, z);
  if (bridgeY !== null) {
    return bridgeY;
  }
  return getTerrainHeight(x, z);
}

/**
 * Identifies the surface material under (x, z) for footstep audio and foliage masking.
 */
export function getSurfaceType(x: number, z: number): SurfaceType {
  if (getBridgeDeckHeight(x, z) !== null) return 'wood';
  if (getCourtyardMask(x, z) > 0.65) {
    if (Math.abs(x) < 2.3 && z > -28 && z < -15) return 'stone';
    return 'gravel';
  }
  if (z <= STAIR_Z_START + 2.5 && z >= STAIR_Z_END - 1) {
    const dist = Math.abs(x - getPathCenterX(z));
    if (dist < 2.6) return 'stone';
  }
  if (z > BRIDGE_Z_SOUTH && z < 46 && Math.abs(x) < 2.5) return 'gravel';
  return 'earth';
}

export class MountainTerrain {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;

  constructor(textures: TextureLibrary) {
    this.mesh = this.buildMainTerrain(textures);
    this.group.add(this.mesh);
    this.group.add(this.buildDistantMountainRing());
  }

  private buildMainTerrain(textures: TextureLibrary): THREE.Mesh {
    const segments = 96;
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    // Palette colors for rich organic vertex splatting
    const mossColor = new THREE.Color('#3b522c');
    const pineFloorColor = new THREE.Color('#443827');
    const gravelColor = new THREE.Color('#9e988c');
    const rockColor = new THREE.Color('#4c4f4c');
    const wetBedColor = new THREE.Color('#273124');
    const tmpColor = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z);
      pos.setY(i, y);
    }

    geo.computeVertexNormals();
    const normals = geo.attributes.normal as THREE.BufferAttribute;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const ny = normals.getY(i);

      const n1 = fbm2D(x * 0.08 + 4.1, z * 0.08 - 2.3, 3, 2.0, 0.5, 55);
      // Base blend between mossy forest floor and warm cedar needle earth
      tmpColor.copy(pineFloorColor).lerp(mossColor, smoothstep(0.32, 0.68, n1));

      // Steep rocky slopes expose grey-green mountain granite
      const slopeRock = smoothstep(0.84, 0.62, ny);
      tmpColor.lerp(rockColor, slopeRock * 0.82);

      // Pilgrimage path gravel/earth tone
      if (z <= 47 && z >= STAIR_Z_END - 1) {
        const dist = Math.abs(x - getPathCenterX(z));
        const pathFactor = 1.0 - smoothstep(1.9, 3.3, dist);
        tmpColor.lerp(gravelColor, pathFactor * 0.72);
      }

      // Shrine courtyard raked pale gravel
      const courtMask = getCourtyardMask(x, z);
      if (courtMask > 0.05) {
        tmpColor.lerp(gravelColor, smoothstep(0.25, 0.75, courtMask) * 0.88);
      }

      // Wet dark mossy pond bed & damp shoreline
      const pondMask = getPondMask(x, z);
      if (pondMask > 0.01 || y < WATER_LEVEL + 0.35) {
        const wet = Math.max(pondMask, 1.0 - smoothstep(WATER_LEVEL - 0.1, WATER_LEVEL + 0.4, y));
        tmpColor.lerp(wetBedColor, clamp(wet * 0.88, 0, 1));
      }

      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.MeshStandardMaterial({
      map: textures.forestGround.map,
      normalMap: textures.forestGround.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: textures.forestGround.roughnessMap,
      roughness: 0.94,
      metalness: 0.02,
      vertexColors: true,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.name = 'MountainTerrain';
    return mesh;
  }

  /**
   * Builds a distant ring of misty layered mountain ridges surrounding the valley
   * so the horizon always looks vast and deeply atmospheric.
   */
  private buildDistantMountainRing(): THREE.Mesh {
    const radialSegs = 96;
    const heightSegs = 12;
    const innerR = 95;
    const outerR = 230;

    const geo = new THREE.RingGeometry(innerR, outerR, radialSegs, heightSegs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const r = Math.sqrt(x * x + z * z);
      const t = clamp((r - innerR) / (outerR - innerR), 0, 1);
      const angle = Math.atan2(z, x);

      // Taller peaks in the north/background (-Z), lower misty ridges to the south
      const northBias = 0.65 + 0.55 * clamp(-Math.sin(angle), -0.3, 1.0);
      const ridge1 = Math.sin(angle * 5.0 + 0.8) * 0.5 + 0.5;
      const ridge2 = Math.cos(angle * 11.0 - 1.2) * 0.5 + 0.5;
      const noise = fbm2D(x * 0.012, z * 0.012, 4, 2.0, 0.5, 808);

      const peakProfile = Math.sin(t * Math.PI * 0.85);
      const y =
        -4.0 +
        peakProfile * (26.0 + ridge1 * 24.0 + ridge2 * 10.0 + noise * 28.0) * northBias;
      pos.setY(i, y);
    }

    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#273530'),
      roughness: 0.96,
      metalness: 0.0,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    mesh.name = 'DistantMountains';
    return mesh;
  }
}
