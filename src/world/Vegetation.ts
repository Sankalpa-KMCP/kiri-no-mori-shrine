import * as THREE from 'three';
import { CircleCollider } from '../types';
import { TextureLibrary } from '../textures/ProceduralTextures';
import { applyWindShader } from '../shaders/WindShader';
import {
  BRIDGE_Z_NORTH,
  BRIDGE_Z_SOUTH,
  REAR_STAIR_Z_END,
  REAR_STAIR_Z_START,
  SKY_STAIR_Z_END,
  SKY_STAIR_Z_START,
  STAIR_Z_END,
  WATER_LEVEL,
  getBellTowerMask,
  getCourtyardMask,
  getEastTrailCenterZ,
  getEastTreasureTrailCenterZ,
  getHermitageMask,
  getInariMask,
  getOnsenMask,
  getPathCenterX,
  getPeakMask,
  getPondMask,
  getRearStairCenterX,
  getSummitMask,
  getTeahouseMask,
  getTerrainHeight,
  getTreasureMask,
  getVillageMask,
  getWestOnsenTrailCenterZ,
  getWestTrailCenterZ,
  getZenGardenMask,
} from './Terrain';
import { clamp, mulberry32 } from '../utils/Noise';

export interface VegetationSystem {
  group: THREE.Group;
  colliders: CircleCollider[];
  update: (time: number, dt: number, twilightFactor?: number) => void;
}

interface FallingLeaf {
  x: number;
  y: number;
  z: number;
  originX: number;
  originY: number;
  originZ: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  scale: number;
  phase: number;
}

interface FireflyNode {
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  speed: number;
  radius: number;
}

/**
 * Realistic Japanese mountain forest across the full 440m open sanctuary world.
 */
export function buildVegetation(textures: TextureLibrary): VegetationSystem {
  const group = new THREE.Group();
  group.name = 'Vegetation';

  const colliders: CircleCollider[] = [];
  const rand = mulberry32(9001);

  const isMobile =
    typeof window !== 'undefined' &&
    (Math.min(window.innerWidth, window.innerHeight) < 768 ||
      /iPhone|iPad|iPod|Android/i.test(navigator.userAgent));

  const isClearZone = (x: number, z: number, extraMargin = 0): boolean => {
    if (getPondMask(x, z) > 0.04) return true;
    if (getVillageMask(x, z) > 0.35) return true;
    if (getCourtyardMask(x, z) > 0.56) return true;
    if (getTeahouseMask(x, z) > 0.45) return true;
    if (getOnsenMask(x, z) > 0.35) return true;
    if (getHermitageMask(x, z) > 0.35) return true;
    if (getInariMask(x, z) > 0.48) return true;
    if (getTreasureMask(x, z) > 0.35) return true;
    if (getZenGardenMask(x, z) > 0.35) return true;
    if (getBellTowerMask(x, z) > 0.14 || Math.hypot(x - 52, z + 46) < 9.5) return true;
    if (getSummitMask(x, z) > 0.52) return true;
    if (getPeakMask(x, z) > 0.4) return true;
    if (Math.abs(x) < 9.5 && z < -23 && z > -39) return true;

    // Main pilgrimage path, village avenue & stairs
    if (z <= 108 && z >= STAIR_Z_END - 2) {
      if (Math.abs(x - getPathCenterX(z)) < 4.5 + extraMargin) return true;
    }
    if (z <= BRIDGE_Z_SOUTH + 3 && z >= BRIDGE_Z_NORTH - 3 && Math.abs(x) < 3.6 + extraMargin) {
      return true;
    }
    // West Bamboo & Onsen Trails
    if (x <= -2.5 && x >= -22.5 && Math.abs(z - getWestTrailCenterZ(x)) < 2.8 + extraMargin) return true;
    if (x <= -22.0 && x >= -57.0 && Math.abs(z - getWestOnsenTrailCenterZ(x)) < 3.0 + extraMargin) return true;
    if (z <= 21 && z >= -3 && Math.abs(x + 58) < 4.5 + extraMargin) return true;
    // East Inari, Treasure, Zen & Bell Trails
    if (x >= 12.5 && x <= 27.5 && Math.abs(z - getEastTrailCenterZ(x)) < 2.8 + extraMargin) return true;
    if (x >= 27.5 && x <= 58.5 && Math.abs(z - getEastTreasureTrailCenterZ(x)) < 3.0 + extraMargin) return true;
    if (z >= -47 && z <= 6 && Math.abs(x - 56) < 4.5 + extraMargin) return true;
    // Rear & Alpine Sky Staircases
    if (z <= REAR_STAIR_Z_START + 2 && z >= REAR_STAIR_Z_END - 2 && Math.abs(x - getRearStairCenterX(z)) < 3.2 + extraMargin) return true;
    if (z <= SKY_STAIR_Z_START + 2 && z >= SKY_STAIR_Z_END - 2 && Math.abs(x) < 4.2 + extraMargin) return true;
    return false;
  };

  // =========================================================================
  // 1. REALISTIC JAPANESE CEDAR (SUGI) TREES (Ruffled Organic Bough Tiers)
  // =========================================================================
  const cedarBarkMat = new THREE.MeshStandardMaterial({
    map: textures.cedarBark.map,
    normalMap: textures.cedarBark.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.cedarBark.roughnessMap,
    roughness: 0.92,
    metalness: 0.0,
  });

  const cedarNeedleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
  });
  applyWindShader(cedarNeedleMat, {
    amplitude: 0.17,
    frequency: 1.12,
    heightScale: 10.5,
    flutter: 0.03,
  });

  const cedarTarget = isMobile ? 145 : 220;
  const cedarPlacements: Array<{ x: number; y: number; z: number; scale: number; rot: number }> = [];
  let attempts = 0;
  while (cedarPlacements.length < cedarTarget && attempts < 5500) {
    attempts++;
    const x = (rand() - 0.5) * 235;
    const z = (rand() - 0.5) * 255 - 12;
    if (isClearZone(x, z, 2.0)) continue;
    let tooClose = false;
    for (const c of cedarPlacements) {
      const dx = c.x - x;
      const dz = c.z - z;
      if (dx * dx + dz * dz < 19) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.35) continue;
    cedarPlacements.push({
      x,
      y,
      z,
      scale: 0.84 + rand() * 0.78,
      rot: rand() * Math.PI * 2,
    });
  }

  // Tapered cedar trunk with flared mossy root base
  const trunkGeo = createFlaredTrunkGeometry(0.14, 0.44, 14.0);
  const trunkInst = new THREE.InstancedMesh(trunkGeo, cedarBarkMat, cedarPlacements.length);
  trunkInst.castShadow = true;
  trunkInst.receiveShadow = true;

  // 5 ruffled, organically drooping conifer bough tiers (replaces smooth cones!)
  const tierDefs = [
    { r: 2.75, h: 3.4, y: 5.8, seed: 11 },
    { r: 2.35, h: 3.2, y: 7.7, seed: 23 },
    { r: 1.95, h: 3.0, y: 9.6, seed: 37 },
    { r: 1.48, h: 2.7, y: 11.4, seed: 53 },
    { r: 0.96, h: 2.5, y: 13.0, seed: 71 },
  ];
  const tierInsts = tierDefs.map((td) => {
    const g = createRuffledCedarBoughGeometry(td.r, td.h, td.y, td.seed);
    const inst = new THREE.InstancedMesh(g, cedarNeedleMat, cedarPlacements.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    return inst;
  });

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  cedarPlacements.forEach((c, i) => {
    dummy.position.set(c.x, c.y, c.z);
    dummy.rotation.set((rand() - 0.5) * 0.04, c.rot, (rand() - 0.5) * 0.04);
    dummy.scale.set(c.scale, c.scale * (0.9 + rand() * 0.25), c.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    color.setHSL(0.35 + (rand() - 0.5) * 0.04, 0.25 + rand() * 0.1, 0.78 + rand() * 0.22);
    tierInsts.forEach((ti, tIdx) => {
      dummy.rotation.y = c.rot + tIdx * 0.85;
      dummy.updateMatrix();
      ti.setMatrixAt(i, dummy.matrix);
      ti.setColorAt(i, color);
    });

    if (Math.abs(c.x) < 56 && c.z > -66 && c.z < 54) {
      colliders.push({ x: c.x, z: c.z, radius: 0.45 * c.scale });
    }
  });
  trunkInst.instanceMatrix.needsUpdate = true;
  tierInsts.forEach((ti) => {
    ti.instanceMatrix.needsUpdate = true;
    if (ti.instanceColor) ti.instanceColor.needsUpdate = true;
  });
  group.add(trunkInst, ...tierInsts);

  // =========================================================================
  // 2. REALISTIC ALPHA-CUTOUT JAPANESE MAPLES (MOMIJI)
  // =========================================================================
  const mapleBarkMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3a2e28'),
    roughness: 0.9,
    metalness: 0.0,
  });

  const mapleCardMat = new THREE.MeshStandardMaterial({
    map: textures.mapleFoliageMap,
    alphaTest: 0.42,
    roughness: 0.72,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  applyWindShader(mapleCardMat, {
    amplitude: 0.22,
    frequency: 1.5,
    heightScale: 4.5,
    flutter: 0.065,
  });

  const heroMaples: Array<{ x: number; z: number; scale: number; leanX?: number; leanZ?: number }> = [
    // Framing Grand Entrance Torii
    { x: -6.8, z: 35.5, scale: 1.15 },
    { x: 6.6, z: 34.2, scale: 1.08 },
    // Overhanging Koi Pond & Bridge
    { x: -7.8, z: 26.2, scale: 1.22, leanX: 0.22 },
    { x: 9.8, z: 25.5, scale: 1.2, leanX: -0.2 },
    { x: 12.2, z: 19.2, scale: 1.25, leanX: -0.24 },
    { x: -8.4, z: 18.4, scale: 1.1, leanX: 0.18 },
    // Accenting curved staircase & Senbon Torii
    { x: getPathCenterX(8.0) + 5.2, z: 8.0, scale: 1.1 },
    { x: getPathCenterX(3.0) - 5.4, z: 3.0, scale: 1.14 },
    { x: getPathCenterX(-2.5) + 5.5, z: -2.5, scale: 1.08 },
    { x: getPathCenterX(-8.5) - 5.2, z: -8.5, scale: 1.16 },
    { x: getPathCenterX(-13.0) + 5.6, z: -13.0, scale: 1.12 },
    // Framing Shrine Courtyard & Haiden
    { x: -11.8, z: -21.5, scale: 1.28 },
    { x: 14.2, z: -25.0, scale: 1.18 },
    { x: -12.5, z: -32.0, scale: 1.32 },
    { x: 12.4, z: -31.5, scale: 1.26 },
    { x: -7.2, z: -39.2, scale: 1.18 },
    { x: 7.4, z: -39.5, scale: 1.2 },
    // NEW: Framing Waterfall Gorge & Viewing Teahouse
    { x: -25.8, z: 15.2, scale: 1.22, leanZ: 0.16 },
    { x: -17.5, z: 17.5, scale: 1.15 },
    { x: -24.0, z: 25.4, scale: 1.18 },
    // NEW: Framing East Inari Fox Shrine Grove
    { x: 22.8, z: -17.0, scale: 1.18 },
    { x: 31.2, z: -24.8, scale: 1.22 },
    // Framing North Summit Pagoda & Overlook
    { x: -15.5, z: -51.5, scale: 1.26 },
    { x: -4.2, z: -61.5, scale: 1.22 },
    { x: 14.5, z: -49.5, scale: 1.18 },
    // NEW: South Mountain Village
    { x: -8.5, z: 58.0, scale: 1.2 },
    { x: 8.5, z: 58.5, scale: 1.16 },
    { x: 12.0, z: 86.0, scale: 1.22 },
    // NEW: West Hot Springs & Monk's Hermitage
    { x: -48.5, z: 24.5, scale: 1.25 },
    { x: -64.0, z: 16.0, scale: 1.2 },
    { x: -53.0, z: -5.5, scale: 1.18 },
    // NEW: East Treasure Hall, Zen Garden & Bell Tower
    { x: 48.0, z: -15.5, scale: 1.22 },
    { x: 64.5, z: -14.0, scale: 1.18 },
    { x: 47.0, z: 7.5, scale: 1.24 },
    { x: 42.5, z: -49.5, scale: 1.16 },
    // NEW: Cloud-Peak Honden Sanctuary
    { x: -14.5, z: -96.5, scale: 1.28 },
    { x: 14.5, z: -96.5, scale: 1.28 },
  ];

  // Additional scenic hillside maples
  for (let i = 0; i < 12; i++) {
    const mx = (rand() - 0.5) * 78;
    const mz = (rand() - 0.5) * 96 - 6;
    if (isClearZone(mx, mz, 1.5)) continue;
    heroMaples.push({ x: mx, z: mz, scale: 0.92 + rand() * 0.42 });
  }

  const mapleCanopyPositions: THREE.Vector3[] = [];
  const mapleTintPalette = [
    new THREE.Color('#ffded8'), // Pure vibrant momiji crimson/orange
    new THREE.Color('#ffcfc2'), // Deep autumn scarlet
    new THREE.Color('#ffe8c4'), // Sunlit golden-amber maple
    new THREE.Color('#f2b8b5'), // Rich burgundy accent
  ];

  // Crossed 3-plane organic leaf-cluster card geometry so every canopy cluster looks lush from all angles
  const mapleClusterGeo = createCrossedFoliageCardGeometry(2.55, 1.85);
  const clustersPerMaple = 7;
  const mapleCardInst = new THREE.InstancedMesh(
    mapleClusterGeo,
    mapleCardMat,
    heroMaples.length * clustersPerMaple
  );
  mapleCardInst.castShadow = true;
  mapleCardInst.receiveShadow = true;

  let cardIdx = 0;
  for (const m of heroMaples) {
    const y = getTerrainHeight(m.x, m.z);
    const treeGroup = new THREE.Group();
    treeGroup.position.set(m.x, y, m.z);

    // Graceful sculpted maple trunk + 4 arching limbs
    const mainTrunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11 * m.scale, 0.25 * m.scale, 3.6 * m.scale, 8),
      mapleBarkMat
    );
    mainTrunk.position.y = 1.5 * m.scale;
    mainTrunk.rotation.z = m.leanX ?? (rand() - 0.5) * 0.18;
    mainTrunk.rotation.x = m.leanZ ?? (rand() - 0.5) * 0.14;
    mainTrunk.castShadow = true;
    treeGroup.add(mainTrunk);

    for (let b = 0; b < 4; b++) {
      const ba = (b / 4) * Math.PI * 2 + rand() * 0.55;
      const br = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045 * m.scale, 0.1 * m.scale, 2.4 * m.scale, 6),
        mapleBarkMat
      );
      br.position.set(
        Math.cos(ba) * 0.72 * m.scale + (m.leanX ?? 0) * 1.7,
        3.25 * m.scale,
        Math.sin(ba) * 0.72 * m.scale
      );
      br.rotation.z = -Math.cos(ba) * 0.72;
      br.rotation.x = Math.sin(ba) * 0.72;
      br.castShadow = true;
      treeGroup.add(br);
    }
    group.add(treeGroup);

    const tint = mapleTintPalette[Math.floor(rand() * mapleTintPalette.length)];
    for (let p = 0; p < clustersPerMaple; p++) {
      const pa = (p / clustersPerMaple) * Math.PI * 2 + rand() * 0.45;
      const pr = (p === 0 ? 0.25 : 1.15 + rand() * 0.95) * m.scale;
      const px = m.x + Math.cos(pa) * pr + (m.leanX ?? 0) * 2.5;
      const py = y + (3.65 + (p === 0 ? 1.05 : rand() * 1.15)) * m.scale;
      const pz = m.z + Math.sin(pa) * pr;

      dummy.position.set(px, py, pz);
      dummy.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI * 2, (rand() - 0.5) * 0.35);
      const s = (0.85 + rand() * 0.45) * m.scale;
      dummy.scale.set(s, s * 0.85, s);
      dummy.updateMatrix();
      mapleCardInst.setMatrixAt(cardIdx, dummy.matrix);

      color.copy(tint).offsetHSL((rand() - 0.5) * 0.02, 0, (rand() - 0.5) * 0.08);
      mapleCardInst.setColorAt(cardIdx, color);
      cardIdx++;

      if (p === 0) {
        mapleCanopyPositions.push(new THREE.Vector3(px, py, pz));
      }
    }

    colliders.push({ x: m.x, z: m.z, radius: 0.32 * m.scale });
  }
  mapleCardInst.instanceMatrix.needsUpdate = true;
  if (mapleCardInst.instanceColor) mapleCardInst.instanceColor.needsUpdate = true;
  group.add(mapleCardInst);

  // =========================================================================
  // 3. SWAYING BAMBOO GROVES (Including Arashiyama West Trail Corridor!)
  // =========================================================================
  const bambooMat = new THREE.MeshStandardMaterial({
    map: textures.bambooCulm.map,
    normalMap: textures.bambooCulm.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: textures.bambooCulm.roughnessMap,
    roughness: 0.5,
    metalness: 0.02,
  });
  applyWindShader(bambooMat, {
    amplitude: 0.34,
    frequency: 1.4,
    heightScale: 8.5,
  });

  const bambooLeafMat = new THREE.MeshStandardMaterial({
    map: textures.bambooLeafMap,
    alphaTest: 0.36,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  applyWindShader(bambooLeafMat, {
    amplitude: 0.38,
    frequency: 1.4,
    heightScale: 8.5,
    flutter: 0.055,
  });

  const bambooGroves = [
    { cx: -11.5, cz: 31.0, radius: 4.5, count: 28 },
    { cx: 13.5, cz: 29.5, radius: 4.8, count: 30 },
    { cx: 15.8, cz: 15.0, radius: 4.2, count: 24 },
    // Dense Kyoto bamboo corridor flanking the West Trail to the Waterfall Teahouse
    { cx: -9.5, cz: 10.5, radius: 4.5, count: 32 },
    { cx: -15.5, cz: 9.2, radius: 4.6, count: 34 },
    { cx: -14.2, cz: 17.5, radius: 3.6, count: 24 },
    { cx: -25.0, cz: 9.5, radius: 4.2, count: 24 },
  ];

  const culmPositions: Array<{ x: number; y: number; z: number; h: number; r: number; lean: number; rot: number }> = [];
  for (const grove of bambooGroves) {
    const count = isMobile ? Math.round(grove.count * 0.72) : grove.count;
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * grove.radius;
      const bx = grove.cx + Math.cos(a) * d;
      const bz = grove.cz + Math.sin(a) * d;
      if (isClearZone(bx, bz, 0.5)) continue;
      const by = getTerrainHeight(bx, bz);
      if (by < WATER_LEVEL + 0.15) continue;
      culmPositions.push({
        x: bx,
        y: by,
        z: bz,
        h: 7.4 + rand() * 5.6,
        r: 0.06 + rand() * 0.035,
        lean: 0.03 + rand() * 0.09,
        rot: rand() * Math.PI * 2,
      });
    }
  }

  const culmGeo = new THREE.CylinderGeometry(0.75, 1.0, 1.0, 6, 4);
  culmGeo.translate(0, 0.45, 0);
  const culmInst = new THREE.InstancedMesh(culmGeo, bambooMat, culmPositions.length);
  culmInst.castShadow = false;
  culmInst.receiveShadow = true;

  // Feathery alpha-cutout bamboo leaf fans near upper culms
  const sprayGeo = createCrossedFoliageCardGeometry(1.75, 1.35);
  const sprayInst = new THREE.InstancedMesh(sprayGeo, bambooLeafMat, culmPositions.length * 2);
  sprayInst.castShadow = false;

  culmPositions.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(Math.sin(b.rot) * b.lean, b.rot, Math.cos(b.rot) * b.lean);
    dummy.scale.set(b.r, b.h, b.r);
    dummy.updateMatrix();
    culmInst.setMatrixAt(i, dummy.matrix);

    for (let k = 0; k < 2; k++) {
      const fy = b.h * (0.66 + k * 0.25);
      dummy.position.set(
        b.x + Math.cos(b.rot) * b.lean * fy * 0.5,
        b.y + fy,
        b.z + Math.sin(b.rot) * b.lean * fy * 0.5
      );
      dummy.rotation.set(0.25, b.rot + k * 1.9, 0.18);
      dummy.scale.set(0.85 + rand() * 0.4, 0.85, 0.85 + rand() * 0.4);
      dummy.updateMatrix();
      sprayInst.setMatrixAt(i * 2 + k, dummy.matrix);
    }
  });
  culmInst.instanceMatrix.needsUpdate = true;
  sprayInst.instanceMatrix.needsUpdate = true;
  group.add(culmInst, sprayInst);

  // =========================================================================
  // 4. INSTANCED FOREST GRASS, FERNS, & FALLEN AUTUMN MAPLE LEAVES
  // =========================================================================
  const grassGeo = createGrassTuftGeometry();
  const grassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    roughness: 0.82,
    side: THREE.DoubleSide,
  });
  applyWindShader(grassMat, {
    amplitude: 0.16,
    frequency: 2.1,
    heightScale: 0.55,
    flutter: 0.03,
  });

  const grassCount = isMobile ? 950 : 1800;
  const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
  grassInst.receiveShadow = true;

  let placedGrass = 0;
  attempts = 0;
  while (placedGrass < grassCount && attempts < 8500) {
    attempts++;
    const x = (rand() - 0.5) * 108;
    const z = (rand() - 0.5) * 124 - 8;
    if (getPondMask(x, z) > 0.01) continue;
    if (getCourtyardMask(x, z) > 0.62 || getSummitMask(x, z) > 0.6) continue;
    if (z <= 47 && z >= STAIR_Z_END - 1 && Math.abs(x - getPathCenterX(z)) < 2.25) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.08) continue;

    dummy.position.set(x, y - 0.03, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    const s = (isMobile ? 0.84 : 0.74) + rand() * 0.85;
    dummy.scale.set(s, s * (0.75 + rand() * 0.55), s);
    dummy.updateMatrix();
    grassInst.setMatrixAt(placedGrass, dummy.matrix);

    color.setHSL(0.27 + (rand() - 0.5) * 0.06, 0.36 + rand() * 0.14, 0.22 + rand() * 0.1);
    grassInst.setColorAt(placedGrass, color);
    placedGrass++;
  }
  grassInst.count = placedGrass;
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  group.add(grassInst);

  // Woodland Ferns
  const fernGeo = createFernClusterGeometry();
  const fernMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3b622c'),
    roughness: 0.78,
    side: THREE.DoubleSide,
  });
  applyWindShader(fernMat, {
    amplitude: 0.14,
    frequency: 1.8,
    heightScale: 0.65,
    flutter: 0.025,
  });

  const fernCount = isMobile ? 220 : 380;
  const fernInst = new THREE.InstancedMesh(fernGeo, fernMat, fernCount);
  fernInst.receiveShadow = true;

  let placedFerns = 0;
  attempts = 0;
  while (placedFerns < fernCount && attempts < 2800) {
    attempts++;
    const x = (rand() - 0.5) * 98;
    const z = (rand() - 0.5) * 116 - 8;
    if (getPondMask(x, z) > 0.01) continue;
    if (getCourtyardMask(x, z) > 0.58 || getSummitMask(x, z) > 0.58) continue;
    if (z <= 47 && z >= STAIR_Z_END - 1 && Math.abs(x - getPathCenterX(z)) < 2.5) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.12) continue;

    dummy.position.set(x, y - 0.04, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    const s = 0.78 + rand() * 0.72;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    fernInst.setMatrixAt(placedFerns, dummy.matrix);
    placedFerns++;
  }
  fernInst.count = placedFerns;
  fernInst.instanceMatrix.needsUpdate = true;
  group.add(fernInst);

  // Scattered fallen crimson/amber maple leaves resting on stairs, gravel & mossy banks
  const singleLeafGeo = createSingleMapleLeafGeometry();
  const groundLeafMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    roughness: 0.75,
    side: THREE.DoubleSide,
  });
  const groundLeafPalette = [
    new THREE.Color('#b8281c'),
    new THREE.Color('#d6451e'),
    new THREE.Color('#e06e24'),
    new THREE.Color('#961f18'),
  ];
  const groundLeafCount = isMobile ? 160 : 280;
  const groundLeafInst = new THREE.InstancedMesh(singleLeafGeo, groundLeafMat, groundLeafCount);
  groundLeafInst.receiveShadow = true;
  for (let i = 0; i < groundLeafCount; i++) {
    const src = mapleCanopyPositions[i % mapleCanopyPositions.length] ?? new THREE.Vector3(0, 5, 0);
    const gx = src.x + (rand() - 0.5) * 11.5;
    const gz = src.z + (rand() - 0.5) * 11.5;
    const gy = Math.max(getTerrainHeight(gx, gz), WATER_LEVEL) + 0.035;
    dummy.position.set(gx, gy, gz);
    dummy.rotation.set(-Math.PI / 2 + (rand() - 0.5) * 0.15, rand() * Math.PI * 2, 0);
    dummy.scale.setScalar(0.11 + rand() * 0.08);
    dummy.updateMatrix();
    groundLeafInst.setMatrixAt(i, dummy.matrix);
    groundLeafInst.setColorAt(i, groundLeafPalette[i % groundLeafPalette.length]);
  }
  groundLeafInst.instanceMatrix.needsUpdate = true;
  if (groundLeafInst.instanceColor) groundLeafInst.instanceColor.needsUpdate = true;
  group.add(groundLeafInst);

  // =========================================================================
  // 5. SCATTERED MOSSY MOUNTAINSIDE BOULDERS
  // =========================================================================
  const boulderMat = new THREE.MeshStandardMaterial({
    map: textures.mossyGranite.map,
    normalMap: textures.mossyGranite.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: textures.mossyGranite.roughnessMap,
    roughness: 0.9,
  });
  const boulderGeo = new THREE.DodecahedronGeometry(1.0, 1);
  const bPos = boulderGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const vx = bPos.getX(i);
    const vy = bPos.getY(i);
    const vz = bPos.getZ(i);
    const k = 1.0 + 0.18 * Math.sin(vx * 2.9 + vz * 2.5) * Math.cos(vy * 3.1);
    bPos.setXYZ(i, vx * k, vy * k, vz * k);
  }
  boulderGeo.computeVertexNormals();

  const boulderCount = isMobile ? 55 : 85;
  const boulderInst = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderCount);
  boulderInst.castShadow = true;
  boulderInst.receiveShadow = true;

  let placedBoulders = 0;
  attempts = 0;
  while (placedBoulders < boulderCount && attempts < 1600) {
    attempts++;
    const x = (rand() - 0.5) * 108;
    const z = (rand() - 0.5) * 124 - 8;
    if (isClearZone(x, z, 0.2)) continue;
    const y = getTerrainHeight(x, z);
    const slope =
      Math.abs(getTerrainHeight(x + 1.2, z) - getTerrainHeight(x - 1.2, z)) +
      Math.abs(getTerrainHeight(x, z + 1.2) - getTerrainHeight(x, z - 1.2));
    if (slope > 1.85) continue;
    const sx = 0.7 + rand() * 1.5;
    const sy = 0.55 + rand() * 1.05;
    const sz = 0.7 + rand() * 1.4;

    dummy.position.set(x, y - sy * 0.52, z);
    dummy.rotation.set(rand() * 0.5, rand() * Math.PI * 2, rand() * 0.5);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    boulderInst.setMatrixAt(placedBoulders, dummy.matrix);
    placedBoulders++;
  }
  boulderInst.count = placedBoulders;
  boulderInst.instanceMatrix.needsUpdate = true;
  group.add(boulderInst);

  // =========================================================================
  // 6. DRIFTING AUTUMN MAPLE LEAVES + TWILIGHT FIREFLIES (HOTARU)
  // =========================================================================
  const leafCount = isMobile ? 120 : 210;
  const leafMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    roughness: 0.65,
    side: THREE.DoubleSide,
  });
  const leafInst = new THREE.InstancedMesh(singleLeafGeo, leafMat, leafCount);
  const leaves: FallingLeaf[] = [];

  for (let i = 0; i < leafCount; i++) {
    const src = mapleCanopyPositions[i % mapleCanopyPositions.length] ?? new THREE.Vector3(0, 8, 10);
    const ox = src.x + (rand() - 0.5) * 6.5;
    const oy = src.y + (rand() - 0.5) * 1.5;
    const oz = src.z + (rand() - 0.5) * 6.5;
    const fallOffset = rand() * 7.5;

    leaves.push({
      x: ox + (rand() - 0.5) * 3.0,
      y: oy - fallOffset,
      z: oz + (rand() - 0.5) * 3.0,
      originX: ox,
      originY: oy,
      originZ: oz,
      vx: 0.22 + rand() * 0.28,
      vy: -(0.38 + rand() * 0.32),
      vz: 0.14 + (rand() - 0.5) * 0.28,
      rotX: rand() * Math.PI * 2,
      rotY: rand() * Math.PI * 2,
      rotZ: rand() * Math.PI * 2,
      spinX: (rand() - 0.5) * 2.2,
      spinY: (rand() - 0.5) * 2.5,
      scale: 0.08 + rand() * 0.07,
      phase: rand() * Math.PI * 2,
    });

    leafInst.setColorAt(i, groundLeafPalette[i % groundLeafPalette.length]);
  }
  if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
  group.add(leafInst);

  // Glowing Twilight Fireflies (Hotaru) / Golden Hour sunlit motes
  const fireflyCount = isMobile ? 48 : 80;
  const fireflyGeo = new THREE.SphereGeometry(0.055, 6, 6);
  const fireflyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ffe88a'),
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const fireflyInst = new THREE.InstancedMesh(fireflyGeo, fireflyMat, fireflyCount);
  const fireflies: FireflyNode[] = [];
  const fireflyZones = [
    { cx: 2.0, cz: 22.0, r: 13.0 },   // Koi pond
    { cx: -22.5, cz: 19.0, r: 9.0 },  // Waterfall gorge & bamboo trail
    { cx: 0.0, cz: -24.0, r: 12.0 },  // Shrine courtyard
    { cx: 25.0, cz: -22.0, r: 7.0 },  // Inari fox grove
    { cx: 0.0, cz: -54.0, r: 11.0 },  // Summit pagoda terrace
  ];
  for (let i = 0; i < fireflyCount; i++) {
    const zZone = fireflyZones[i % fireflyZones.length];
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * zZone.r;
    const fx = zZone.cx + Math.cos(a) * d;
    const fz = zZone.cz + Math.sin(a) * d;
    const fy = Math.max(getTerrainHeight(fx, fz), WATER_LEVEL) + 0.85 + rand() * 2.6;
    fireflies.push({
      baseX: fx,
      baseY: fy,
      baseZ: fz,
      phase: rand() * Math.PI * 2,
      speed: 0.45 + rand() * 0.65,
      radius: 0.6 + rand() * 1.4,
    });
  }
  group.add(fireflyInst);

  const dayMoteCol = new THREE.Color('#ffe5a8');
  const fireflyCol = new THREE.Color('#d6ff70');

  const update = (time: number, dt: number, twilightFactor = 0) => {
    const clampedDt = clamp(dt, 0, 0.05);
    for (let i = 0; i < leaves.length; i++) {
      const l = leaves[i];
      l.x += (l.vx + Math.sin(time * 1.1 + l.phase) * 0.35) * clampedDt;
      l.y += l.vy * clampedDt;
      l.z += (l.vz + Math.cos(time * 0.9 + l.phase) * 0.28) * clampedDt;
      l.rotX += l.spinX * clampedDt;
      l.rotY += l.spinY * clampedDt;

      const groundY = Math.max(getTerrainHeight(l.x, l.z), WATER_LEVEL);
      if (l.y < groundY + 0.06) {
        l.x = l.originX + Math.sin(time + i) * 2.0;
        l.y = l.originY;
        l.z = l.originZ + Math.cos(time * 0.7 + i) * 2.0;
      }

      dummy.position.set(l.x, l.y, l.z);
      dummy.rotation.set(l.rotX, l.rotY, l.rotZ);
      dummy.scale.setScalar(l.scale);
      dummy.updateMatrix();
      leafInst.setMatrixAt(i, dummy.matrix);
    }
    leafInst.instanceMatrix.needsUpdate = true;

    // Update fireflies / sunlit pollen motes
    fireflyMat.color.copy(dayMoteCol).lerp(fireflyCol, twilightFactor);
    fireflyMat.opacity = 0.28 + twilightFactor * 0.62;
    for (let i = 0; i < fireflies.length; i++) {
      const f = fireflies[i];
      const t = time * f.speed + f.phase;
      dummy.position.set(
        f.baseX + Math.sin(t) * f.radius,
        f.baseY + Math.sin(t * 1.45) * 0.45,
        f.baseZ + Math.cos(t * 0.85) * f.radius
      );
      const pulse = 0.55 + 0.45 * Math.sin(time * 2.8 + f.phase * 2.0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar((0.65 + twilightFactor * 0.75) * pulse);
      dummy.updateMatrix();
      fireflyInst.setMatrixAt(i, dummy.matrix);
    }
    fireflyInst.instanceMatrix.needsUpdate = true;
  };

  return { group, colliders, update };
}

/**
 * Tapered cedar trunk with subtle organic root flare near the ground.
 */
function createFlaredTrunkGeometry(topR: number, bottomR: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(topR, bottomR, height, 8, 6);
  geo.translate(0, height * 0.5 - 0.6, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < 1.6) {
      const a = Math.atan2(z, x);
      const flare = 1.0 + Math.pow(clamp(1.0 - y / 1.6, 0, 1), 1.8) * (0.35 + 0.25 * Math.sin(a * 5.0));
      pos.setX(i, x * flare);
      pos.setZ(i, z * flare);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted ruffled Japanese cedar bough tier with organic jagged drooping tips
 * and vertex-color shading (darker inner core, sunlit evergreen outer tips).
 */
function createRuffledCedarBoughGeometry(
  radius: number,
  height: number,
  yOffset: number,
  seed: number
): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(radius, height, 11, 3);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const innerCol = new THREE.Color('#162818');
  const outerCol = new THREE.Color('#34572f');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const a = Math.atan2(z, x);
    const normR = clamp(r / Math.max(radius, 0.01), 0, 1);

    // Jagged asymmetric branch clusters + natural conifer bough droop at outer rim
    const branchWave = 1.0 + 0.24 * Math.sin(a * 5.0 + seed) + 0.14 * Math.cos(a * 9.0 - seed * 0.7);
    const droop = -Math.pow(normR, 1.7) * 0.42 * (0.7 + 0.3 * Math.sin(a * 7.0 + seed));
    pos.setXYZ(i, x * branchWave, y + droop + yOffset, z * branchWave);

    tmp.copy(innerCol).lerp(outerCol, Math.pow(normR, 0.85) * 0.82 + 0.18);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Three intersecting tilted quads forming a rich 3D volumetric foliage cluster card
 * for alpha-cutout Japanese maple leaves and feathery bamboo sprays.
 */
function createCrossedFoliageCardGeometry(width: number, height: number): THREE.BufferGeometry {
  const planes: THREE.PlaneGeometry[] = [];
  const angles = [0, Math.PI / 3, (2 * Math.PI) / 3];
  for (let i = 0; i < angles.length; i++) {
    const p = new THREE.PlaneGeometry(width, height);
    p.rotateX(i === 0 ? -0.42 : 0.32);
    p.rotateY(angles[i]);
    planes.push(p);
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vOffset = 0;

  for (const p of planes) {
    const pa = p.attributes.position;
    const na = p.attributes.normal;
    const ua = p.attributes.uv;
    for (let i = 0; i < pa.count; i++) {
      positions.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      // Bias normal slightly upward so canopies catch warm sky & sun light naturally
      normals.push(na.getX(i) * 0.4, 0.9, na.getZ(i) * 0.4);
      uvs.push(ua.getX(i), ua.getY(i));
    }
    const idx = p.index!;
    for (let i = 0; i < idx.count; i++) {
      indices.push(idx.getX(i) + vOffset);
    }
    vOffset += pa.count;
    p.dispose();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  const bladeCount = 4;
  let vOffset = 0;
  for (let b = 0; b < bladeCount; b++) {
    const a = (b / bladeCount) * Math.PI + b * 0.3;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const w = 0.055;
    const h = 0.42 + (b % 2) * 0.14;
    const lean = 0.14;

    const pts = [
      [-w * cos, 0, -w * sin],
      [w * cos, 0, w * sin],
      [-w * 0.6 * cos + lean * 0.35 * sin, h * 0.5, -w * 0.6 * sin - lean * 0.35 * cos],
      [w * 0.6 * cos + lean * 0.35 * sin, h * 0.5, w * 0.6 * sin - lean * 0.35 * cos],
      [lean * sin, h, -lean * cos],
    ];
    for (const p of pts) {
      positions.push(p[0], p[1], p[2]);
      normals.push(0, 1, 0);
    }
    indices.push(
      vOffset + 0, vOffset + 1, vOffset + 2,
      vOffset + 1, vOffset + 3, vOffset + 2,
      vOffset + 2, vOffset + 3, vOffset + 4
    );
    vOffset += 5;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

function createFernClusterGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  let vOffset = 0;

  const fronds = 5;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + 0.25;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const rx = -sin;
    const rz = cos;
    const len = 0.74;
    const w = 0.17;

    const pts = [
      [0, 0.02, 0],
      [cos * len * 0.38 - rx * w, 0.32, sin * len * 0.38 - rz * w],
      [cos * len * 0.38 + rx * w, 0.32, sin * len * 0.38 + rz * w],
      [cos * len * 0.78 - rx * w * 0.55, 0.36, sin * len * 0.78 - rz * w * 0.55],
      [cos * len * 0.78 + rx * w * 0.55, 0.36, sin * len * 0.78 + rz * w * 0.55],
      [cos * len, 0.22, sin * len],
    ];
    for (const p of pts) {
      positions.push(p[0], p[1], p[2]);
      normals.push(0, 1, 0);
    }
    indices.push(
      vOffset + 0, vOffset + 1, vOffset + 2,
      vOffset + 1, vOffset + 3, vOffset + 2,
      vOffset + 2, vOffset + 3, vOffset + 4,
      vOffset + 3, vOffset + 5, vOffset + 4
    );
    vOffset += 6;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

function createSingleMapleLeafGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.5);
  shape.lineTo(0.22, -0.18);
  shape.lineTo(0.75, -0.25);
  shape.lineTo(0.38, 0.12);
  shape.lineTo(0.65, 0.55);
  shape.lineTo(0.18, 0.38);
  shape.lineTo(0.0, 0.92);
  shape.lineTo(-0.18, 0.38);
  shape.lineTo(-0.65, 0.55);
  shape.lineTo(-0.38, 0.12);
  shape.lineTo(-0.75, -0.25);
  shape.lineTo(-0.22, -0.18);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}
