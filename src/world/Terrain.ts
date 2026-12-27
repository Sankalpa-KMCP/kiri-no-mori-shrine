import * as THREE from 'three';
import { SurfaceType } from '../types';
import { TextureLibrary } from '../textures/ProceduralTextures';
import { clamp, fbm2D, lerp, smoothstep } from '../utils/Noise';

/**
 * Expanded deterministic mountainside terrain with:
 * - Main pilgrimage path: Lower Clearing -> Grand Torii -> Arched Koi Bridge -> Winding Stairs -> Shrine Courtyard
 * - West Branch: Bamboo Forest Trail -> Waterfall Gorge & Stream -> Viewing Teahouse Terrace
 * - East Branch: Mossy Cedar Trail -> Inari Fox Sub-Shrine Grove (Oku-no-In)
 * - North Summit: Rear Stone Stairs -> Upper Summit Terrace (3-Tiered Pagoda, Ancient Sacred Cedar, & Overlook)
 */

export const WORLD_SIZE = 270;
export const WATER_LEVEL = 0.55;
export const BRIDGE_Z_SOUTH = 27.5;
export const BRIDGE_Z_NORTH = 16.5;
export const BRIDGE_HALF_WIDTH = 1.75;
export const STAIR_Z_START = 13.5;
export const STAIR_Z_END = -16.5;
export const LOWER_Y = 1.35;
export const COURTYARD_Y = 13.35;
export const TEAHOUSE_Y = 2.65;
export const INARI_Y = 14.65;
export const SUMMIT_Y = 20.2;

export const REAR_STAIR_Z_START = -34.0;
export const REAR_STAIR_Z_END = -47.5;

export function getPathCenterX(z: number): number {
  if (z >= STAIR_Z_START) return 0;
  if (z <= STAIR_Z_END) return 0;
  const t = (STAIR_Z_START - z) / (STAIR_Z_START - STAIR_Z_END);
  return 4.2 * Math.sin(t * Math.PI * 2) * Math.sin(t * Math.PI);
}

export function getPathTangentAngle(z: number): number {
  const eps = 0.15;
  const x0 = getPathCenterX(z + eps);
  const x1 = getPathCenterX(z - eps);
  return Math.atan2(x1 - x0, -2 * eps);
}

export function getPathElevation(z: number): number {
  if (z >= STAIR_Z_START) {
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
 * Rear staircase path climbing from East Courtyard (x=10.5, z=-34) up to Summit Terrace (x=5.2, z=-47.5).
 */
export function getRearStairCenterX(z: number): number {
  const t = clamp((REAR_STAIR_Z_START - z) / (REAR_STAIR_Z_START - REAR_STAIR_Z_END), 0, 1);
  return lerp(10.5, 5.2, smoothstep(0, 1, t));
}

export function getRearStairElevation(z: number): number {
  const t = clamp((REAR_STAIR_Z_START - z) / (REAR_STAIR_Z_START - REAR_STAIR_Z_END), 0, 1);
  const eased = lerp(t, smoothstep(0, 1, t), 0.25);
  return lerp(COURTYARD_Y, SUMMIT_Y, eased);
}

/**
 * West bamboo trail centerline Z(x) from north bridge landing (x=-3.2, z=14.6) to Teahouse (x=-21.5, z=12.4).
 */
export function getWestTrailCenterZ(x: number): number {
  const t = clamp((-3.2 - x) / (-3.2 - -21.5), 0, 1);
  return lerp(14.6, 12.4, smoothstep(0, 1, t)) + Math.sin(t * Math.PI) * 1.1;
}

export function getWestTrailElevation(x: number): number {
  const t = clamp((-3.2 - x) / (-3.2 - -21.5), 0, 1);
  return lerp(LOWER_Y, TEAHOUSE_Y, smoothstep(0, 1, t));
}

/**
 * East Inari trail centerline Z(x) from courtyard east edge (x=13.5, z=-22.5) to Inari grove (x=26.5, z=-22.0).
 */
export function getEastTrailCenterZ(x: number): number {
  const t = clamp((x - 13.5) / (26.5 - 13.5), 0, 1);
  return lerp(-22.5, -22.0, t) + Math.sin(t * Math.PI) * 1.4;
}

export function getEastTrailElevation(x: number): number {
  const t = clamp((x - 13.5) / (26.5 - 13.5), 0, 1);
  return lerp(COURTYARD_Y, INARI_Y, smoothstep(0, 1, t));
}

export function getBridgeDeckHeight(x: number, z: number): number | null {
  if (z < BRIDGE_Z_NORTH - 0.5 || z > BRIDGE_Z_SOUTH + 0.5) return null;
  if (Math.abs(x) > BRIDGE_HALF_WIDTH + 0.15) return null;
  const u = clamp((BRIDGE_Z_SOUTH - z) / (BRIDGE_Z_SOUTH - BRIDGE_Z_NORTH), 0, 1);
  return LOWER_Y + Math.sin(u * Math.PI) * 1.55;
}

/**
 * Main koi pond mask in [0, 1].
 */
export function getPondMask(x: number, z: number): number {
  const cx = 2.4;
  const cz = 22.0;
  const dx = (x - cx) / 13.5;
  const dz = (z - cz) / 5.4;
  const angle = Math.atan2(dz, dx);
  const lobe = 1.0 + 0.12 * Math.sin(angle * 2.0 + 0.6) + 0.08 * Math.cos(angle * 3.0 - 0.4);
  const dist = Math.sqrt(dx * dx + dz * dz) / lobe;
  const mainPond = 1.0 - smoothstep(0.62, 1.04, dist);

  // West waterfall plunge pool at (-24.5, 20.8)
  const pdx = (x + 24.5) / 5.2;
  const pdz = (z - 20.8) / 4.2;
  const plungePool = 1.0 - smoothstep(0.55, 1.05, Math.sqrt(pdx * pdx + pdz * pdz));

  // Winding mountain stream channel connecting plunge pool (-24.5) to koi pond (-9.5)
  let stream = 0;
  if (x >= -24.5 && x <= -8.0) {
    const streamZ = 21.0 + Math.sin(x * 0.28) * 1.25;
    const dStream = Math.abs(z - streamZ);
    stream = 1.0 - smoothstep(1.3, 2.8, dStream);
  }

  return Math.max(mainPond, plungePool, stream * 0.85);
}

export function getCourtyardMask(x: number, z: number): number {
  const cx = 0;
  const cz = -29.0;
  const dx = Math.abs(x - cx) / 16.5;
  const dz = Math.abs(z - cz) / 13.2;
  const boxDist = Math.max(dx, dz) * 0.72 + Math.sqrt(dx * dx + dz * dz) * 0.28;
  return 1.0 - smoothstep(0.76, 1.15, boxDist);
}

export function getTeahouseMask(x: number, z: number): number {
  const dx = (x + 21.5) / 6.2;
  const dz = (z - 12.0) / 5.4;
  return 1.0 - smoothstep(0.65, 1.15, Math.sqrt(dx * dx + dz * dz));
}

export function getInariMask(x: number, z: number): number {
  const dx = (x - 26.8) / 7.2;
  const dz = (z + 22.0) / 6.8;
  return 1.0 - smoothstep(0.68, 1.18, Math.sqrt(dx * dx + dz * dz));
}

export function getSummitMask(x: number, z: number): number {
  const dx = Math.abs(x) / 17.5;
  const dz = Math.abs(z + 56.5) / 9.8;
  const boxDist = Math.max(dx, dz) * 0.72 + Math.sqrt(dx * dx + dz * dz) * 0.28;
  return 1.0 - smoothstep(0.74, 1.16, boxDist);
}

/**
 * Continuous terrain height at any world (x, z).
 */
export function getTerrainHeight(x: number, z: number): number {
  // Base mountainside slope rising from south (+Z) to north (-Z)
  const hillT = clamp((24 - z) / 55, 0, 2.2);
  let h = LOWER_Y + Math.pow(Math.max(0, hillT), 1.12) * 14.2;

  // Sheltered mountain valley walls rising on far east/west flanks and behind summit
  const valleyDist = Math.max(0, Math.abs(x) - 24) / 52;
  h += valleyDist * valleyDist * 18.0;

  if (z < -64) {
    const backT = (-64 - z) / 42;
    h += backT * backT * 26.0;
  }

  // Dramatic rocky cliff face behind the west waterfall (-31, 21)
  const cliffDx = (x + 33.5) / 7.5;
  const cliffDz = (z - 21.5) / 8.5;
  const cliffMask = 1.0 - smoothstep(0.45, 1.15, Math.sqrt(cliffDx * cliffDx + cliffDz * cliffDz));
  if (cliffMask > 0) {
    h = lerp(h, 11.8, cliffMask * 0.92);
  }

  // Organic multi-octave mountain undulation
  const macroNoise = (fbm2D(x * 0.025 + 11.3, z * 0.025 - 7.1, 4, 2.0, 0.5, 42) - 0.5) * 6.0;
  const detailNoise = (fbm2D(x * 0.09 - 3.7, z * 0.09 + 5.2, 3, 2.0, 0.5, 99) - 0.5) * 1.05;
  h += macroNoise + detailNoise;

  // Flatten lower clearing around Grand Entrance Torii
  const clearingDx = Math.abs(x) / 14.0;
  const clearingDz = Math.abs(z - 39.0) / 11.5;
  const clearingMask = 1.0 - smoothstep(0.65, 1.15, Math.sqrt(clearingDx * clearingDx + clearingDz * clearingDz));
  if (clearingMask > 0) {
    const targetClearing = LOWER_Y - clamp((z - BRIDGE_Z_SOUTH) / 26, 0, 1) * 0.25 + detailNoise * 0.16;
    h = lerp(h, targetClearing, clearingMask);
  }

  // Main pilgrimage path & staircase corridor
  if (z <= 48 && z >= STAIR_Z_END - 2) {
    const px = getPathCenterX(z);
    const distFromPath = Math.abs(x - px);
    const pathHalfW = z < STAIR_Z_START ? 3.2 : 3.6;
    const pathMask = 1.0 - smoothstep(pathHalfW, pathHalfW + 5.5, distFromPath);
    if (pathMask > 0) {
      const targetY = getPathElevation(z);
      const endFade = smoothstep(49, 44, z) * smoothstep(STAIR_Z_END - 3, STAIR_Z_END, z);
      h = lerp(h, targetY, pathMask * endFade);
    }
  }

  // West Bamboo Trail to Viewing Teahouse
  if (x <= -2.0 && x >= -23.0) {
    const tz = getWestTrailCenterZ(x);
    const dTrail = Math.abs(z - tz);
    const tMask = 1.0 - smoothstep(1.9, 4.4, dTrail);
    if (tMask > 0) {
      const endFade = smoothstep(-1.5, -4.0, x) * smoothstep(-23.5, -20.5, x);
      h = lerp(h, getWestTrailElevation(x), tMask * endFade);
    }
  }

  // Viewing Teahouse plateau
  const teaMask = getTeahouseMask(x, z);
  if (teaMask > 0) {
    h = lerp(h, TEAHOUSE_Y, teaMask);
  }

  // Main Shrine Courtyard plateau
  const courtMask = getCourtyardMask(x, z);
  if (courtMask > 0) {
    h = lerp(h, COURTYARD_Y, courtMask);
  }

  // East Trail to Inari Fox Sub-Shrine
  if (x >= 12.5 && x <= 28.0) {
    const tz = getEastTrailCenterZ(x);
    const dTrail = Math.abs(z - tz);
    const tMask = 1.0 - smoothstep(1.9, 4.4, dTrail);
    if (tMask > 0) {
      const endFade = smoothstep(12.0, 14.5, x) * smoothstep(28.5, 25.5, x);
      h = lerp(h, getEastTrailElevation(x), tMask * endFade);
    }
  }

  // East Inari Sub-Shrine terrace
  const inariMask = getInariMask(x, z);
  if (inariMask > 0) {
    h = lerp(h, INARI_Y, inariMask);
  }

  // Rear Staircase corridor climbing to Upper Summit Terrace
  if (z <= REAR_STAIR_Z_START + 2 && z >= REAR_STAIR_Z_END - 2) {
    const rx = getRearStairCenterX(z);
    const dRear = Math.abs(x - rx);
    const rMask = 1.0 - smoothstep(2.2, 5.2, dRear);
    if (rMask > 0) {
      const endFade =
        smoothstep(REAR_STAIR_Z_START + 2.5, REAR_STAIR_Z_START - 0.5, z) *
        smoothstep(REAR_STAIR_Z_END - 2.5, REAR_STAIR_Z_END + 0.5, z);
      h = lerp(h, getRearStairElevation(z), rMask * endFade);
    }
  }

  // Upper Summit Sanctuary plateau (3-Tiered Pagoda & Ancient Sacred Cedar)
  const summitMask = getSummitMask(x, z);
  if (summitMask > 0) {
    h = lerp(h, SUMMIT_Y, summitMask);
  }

  // Carve Koi Pond, Mountain Stream & Waterfall Plunge Pool basin
  const pondMask = getPondMask(x, z);
  if (pondMask > 0) {
    const bedNoise = (fbm2D(x * 0.2, z * 0.2, 2, 2.0, 0.5, 777) - 0.5) * 0.22;
    const pondBed = -1.15 + bedNoise;
    h = lerp(h, pondBed, pondMask);
  }

  return h;
}

export function getWalkHeight(x: number, z: number): number {
  const bridgeY = getBridgeDeckHeight(x, z);
  if (bridgeY !== null) {
    return bridgeY;
  }
  return getTerrainHeight(x, z);
}

export function getSurfaceType(x: number, z: number): SurfaceType {
  if (getBridgeDeckHeight(x, z) !== null) return 'wood';
  if (getTeahouseMask(x, z) > 0.72) return 'wood';
  if (getCourtyardMask(x, z) > 0.65 || getSummitMask(x, z) > 0.68 || getInariMask(x, z) > 0.68) {
    if (Math.abs(x) < 2.3 && z > -28 && z < -15) return 'stone';
    return 'gravel';
  }
  if (z <= STAIR_Z_START + 2.5 && z >= STAIR_Z_END - 1) {
    if (Math.abs(x - getPathCenterX(z)) < 2.6) return 'stone';
  }
  if (z <= REAR_STAIR_Z_START + 1 && z >= REAR_STAIR_Z_END - 1) {
    if (Math.abs(x - getRearStairCenterX(z)) < 2.3) return 'stone';
  }
  if (x <= -3.0 && x >= -22.0 && Math.abs(z - getWestTrailCenterZ(x)) < 1.8) return 'stone';
  if (x >= 13.0 && x <= 27.0 && Math.abs(z - getEastTrailCenterZ(x)) < 1.8) return 'stone';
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
    const segments = 112;
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    const mossColor = new THREE.Color('#395229');
    const pineFloorColor = new THREE.Color('#453726');
    const autumnFloorColor = new THREE.Color('#6b3822');
    const gravelColor = new THREE.Color('#9e978a');
    const rockColor = new THREE.Color('#494e4b');
    const wetBedColor = new THREE.Color('#222e22');
    const tmpColor = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, getTerrainHeight(x, z));
    }

    geo.computeVertexNormals();
    const normals = geo.attributes.normal as THREE.BufferAttribute;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const ny = normals.getY(i);

      const n1 = fbm2D(x * 0.08 + 4.1, z * 0.08 - 2.3, 3, 2.0, 0.5, 55);
      const n2 = fbm2D(x * 0.05 - 9.2, z * 0.05 + 6.4, 3, 2.0, 0.5, 173);

      // Rich organic forest floor: pine needles + lush mountain moss + patches of fallen autumn leaves
      tmpColor.copy(pineFloorColor).lerp(mossColor, smoothstep(0.3, 0.68, n1));
      tmpColor.lerp(autumnFloorColor, smoothstep(0.62, 0.85, n2) * 0.38);

      // Steep rocky cliff faces expose dark mountain granite
      const slopeRock = smoothstep(0.84, 0.58, ny);
      tmpColor.lerp(rockColor, slopeRock * 0.86);

      // Main pilgrimage path
      if (z <= 47 && z >= STAIR_Z_END - 1) {
        const dist = Math.abs(x - getPathCenterX(z));
        const pathFactor = 1.0 - smoothstep(1.9, 3.3, dist);
        tmpColor.lerp(gravelColor, pathFactor * 0.72);
      }

      // West bamboo trail, east Inari trail, and rear staircase trails
      if (x <= -2.5 && x >= -22.0) {
        const dW = Math.abs(z - getWestTrailCenterZ(x));
        tmpColor.lerp(gravelColor, (1.0 - smoothstep(1.3, 2.6, dW)) * 0.55);
      }
      if (x >= 13.0 && x <= 27.0) {
        const dE = Math.abs(z - getEastTrailCenterZ(x));
        tmpColor.lerp(gravelColor, (1.0 - smoothstep(1.3, 2.6, dE)) * 0.55);
      }
      if (z <= REAR_STAIR_Z_START + 1 && z >= REAR_STAIR_Z_END - 1) {
        const dR = Math.abs(x - getRearStairCenterX(z));
        tmpColor.lerp(gravelColor, (1.0 - smoothstep(1.6, 3.0, dR)) * 0.68);
      }

      // Terraced sanctuary plateaus (Courtyard, Summit, Inari grove)
      const terraceMask = Math.max(
        getCourtyardMask(x, z),
        getSummitMask(x, z) * 0.92,
        getInariMask(x, z) * 0.8
      );
      if (terraceMask > 0.05) {
        tmpColor.lerp(gravelColor, smoothstep(0.25, 0.75, terraceMask) * 0.84);
      }

      // Wet dark mossy pond bed, stream channel, and damp waterfall gorge
      const pondMask = getPondMask(x, z);
      if (pondMask > 0.01 || y < WATER_LEVEL + 0.38) {
        const wet = Math.max(pondMask, 1.0 - smoothstep(WATER_LEVEL - 0.1, WATER_LEVEL + 0.42, y));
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
      normalScale: new THREE.Vector2(0.95, 0.95),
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

  private buildDistantMountainRing(): THREE.Mesh {
    const radialSegs = 96;
    const heightSegs = 12;
    const innerR = 120;
    const outerR = 265;

    const geo = new THREE.RingGeometry(innerR, outerR, radialSegs, heightSegs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const r = Math.sqrt(x * x + z * z);
      const t = clamp((r - innerR) / (outerR - innerR), 0, 1);
      const angle = Math.atan2(z, x);

      const northBias = 0.65 + 0.6 * clamp(-Math.sin(angle), -0.25, 1.0);
      const ridge1 = Math.sin(angle * 5.0 + 0.8) * 0.5 + 0.5;
      const ridge2 = Math.cos(angle * 11.0 - 1.2) * 0.5 + 0.5;
      const noise = fbm2D(x * 0.011, z * 0.011, 4, 2.0, 0.5, 808);

      const peakProfile = Math.sin(t * Math.PI * 0.85);
      const y =
        -4.0 +
        peakProfile * (30.0 + ridge1 * 28.0 + ridge2 * 12.0 + noise * 32.0) * northBias;
      pos.setY(i, y);
    }

    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#253430'),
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
