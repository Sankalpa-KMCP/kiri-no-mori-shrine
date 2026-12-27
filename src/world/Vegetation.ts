import * as THREE from 'three';
import { CircleCollider } from '../types';
import { TextureLibrary } from '../textures/ProceduralTextures';
import { applyWindShader } from '../shaders/WindShader';
import {
  BRIDGE_Z_NORTH,
  BRIDGE_Z_SOUTH,
  STAIR_Z_END,
  WATER_LEVEL,
  getCourtyardMask,
  getPathCenterX,
  getPondMask,
  getTerrainHeight,
} from './Terrain';
import { clamp, mulberry32 } from '../utils/Noise';

export interface VegetationSystem {
  group: THREE.Group;
  colliders: CircleCollider[];
  update: (time: number, dt: number) => void;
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

/**
 * Populates the mountainside with dense Japanese cedar (sugi) trees,
 * swaying bamboo groves, vibrant autumn Japanese maples (momiji),
 * instanced forest ferns & grass, mossy boulders, and drifting maple leaves.
 */
export function buildVegetation(textures: TextureLibrary): VegetationSystem {
  const group = new THREE.Group();
  group.name = 'Vegetation';

  const colliders: CircleCollider[] = [];
  const rand = mulberry32(9001);

  const isClearZone = (x: number, z: number, extraMargin = 0): boolean => {
    // Keep pond water clear
    if (getPondMask(x, z) > 0.04) return true;
    // Keep courtyard plateau interior clear (allow trees around the outer rim)
    if (getCourtyardMask(x, z) > 0.58) return true;
    // Keep Haiden shrine footprint & immediate front clear
    if (Math.abs(x) < 9.5 && z < -23 && z > -39) return true;
    // Keep pilgrimage path & staircase clear
    if (z <= 48 && z >= STAIR_Z_END - 2) {
      const dist = Math.abs(x - getPathCenterX(z));
      if (dist < 4.3 + extraMargin) return true;
    }
    // Keep bridge approaches clear
    if (z <= BRIDGE_Z_SOUTH + 3 && z >= BRIDGE_Z_NORTH - 3 && Math.abs(x) < 3.6 + extraMargin) {
      return true;
    }
    return false;
  };

  // =========================================================================
  // 1. DENSE JAPANESE CEDAR (SUGI) TREES
  // =========================================================================
  const cedarBarkMat = new THREE.MeshStandardMaterial({
    map: textures.cedarBark.map,
    normalMap: textures.cedarBark.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: textures.cedarBark.roughnessMap,
    roughness: 0.92,
    metalness: 0.0,
  });

  const cedarNeedleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#274129'),
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
  });
  applyWindShader(cedarNeedleMat, {
    amplitude: 0.18,
    frequency: 1.15,
    heightScale: 10.0,
    flutter: 0.03,
  });

  const isMobile =
    typeof window !== 'undefined' &&
    (Math.min(window.innerWidth, window.innerHeight) < 768 ||
      /iPhone|iPad|iPod|Android/i.test(navigator.userAgent));

  const cedarTarget = isMobile ? 74 : 100;
  const cedarPlacements: Array<{ x: number; y: number; z: number; scale: number; rot: number }> = [];
  let attempts = 0;
  while (cedarPlacements.length < cedarTarget && attempts < 2200) {
    attempts++;
    const x = (rand() - 0.5) * 116;
    const z = (rand() - 0.5) * 116 - 4;
    if (isClearZone(x, z, 1.8)) continue;
    // Avoid crowding right on top of another cedar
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
    if (y < WATER_LEVEL + 0.3) continue;
    cedarPlacements.push({
      x,
      y,
      z,
      scale: 0.82 + rand() * 0.72,
      rot: rand() * Math.PI * 2,
    });
  }

  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.42, 13.5, 9);
  trunkGeo.translate(0, 6.2, 0); // sunk 0.55m into ground at y=0
  const trunkInst = new THREE.InstancedMesh(trunkGeo, cedarBarkMat, cedarPlacements.length);
  trunkInst.castShadow = true;
  trunkInst.receiveShadow = true;

  // 5 layered drooping cedar needle bough tiers per tree
  const tierDefs = [
    { r: 2.55, h: 3.4, y: 5.8 },
    { r: 2.2, h: 3.2, y: 7.7 },
    { r: 1.85, h: 3.0, y: 9.5 },
    { r: 1.4, h: 2.7, y: 11.2 },
    { r: 0.92, h: 2.4, y: 12.7 },
  ];
  const tierInsts = tierDefs.map((td) => {
    const g = new THREE.ConeGeometry(td.r, td.h, 8);
    g.translate(0, td.y, 0);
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

    color.setHSL(0.35 + (rand() - 0.5) * 0.04, 0.28 + rand() * 0.08, 0.2 + rand() * 0.07);
    tierInsts.forEach((ti, tIdx) => {
      dummy.rotation.y = c.rot + tIdx * 0.7;
      dummy.updateMatrix();
      ti.setMatrixAt(i, dummy.matrix);
      ti.setColorAt(i, color);
    });

    if (Math.abs(c.x) < 42 && c.z > -46 && c.z < 52) {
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
  // 2. VIBRANT JAPANESE MAPLE (MOMIJI) TREES
  // =========================================================================
  const mapleBarkMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3b2f2a'),
    roughness: 0.9,
    metalness: 0.0,
  });

  const mapleLeafMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    roughness: 0.76,
    metalness: 0.02,
    flatShading: true,
  });
  applyWindShader(mapleLeafMat, {
    amplitude: 0.24,
    frequency: 1.55,
    heightScale: 4.5,
    flutter: 0.06,
  });

  // Hand-curated hero maple placements framing the Torii, Koi Bridge, Stairs, and Shrine Courtyard
  const heroMaples: Array<{ x: number; z: number; scale: number; leanX?: number; leanZ?: number }> = [
    // Framing Grand Entrance Torii
    { x: -6.8, z: 35.5, scale: 1.15 },
    { x: 6.6, z: 34.2, scale: 1.05 },
    // Overhanging the Koi Pond & Bridge
    { x: -7.8, z: 26.2, scale: 1.2, leanX: 0.22 },
    { x: 9.8, z: 25.5, scale: 1.18, leanX: -0.2 },
    { x: 12.2, z: 19.2, scale: 1.25, leanX: -0.24 },
    { x: -8.4, z: 18.4, scale: 1.1, leanX: 0.18 },
    // Accenting the curved staircase & Senbon Torii
    { x: getPathCenterX(8.0) + 5.2, z: 8.0, scale: 1.08 },
    { x: getPathCenterX(3.0) - 5.4, z: 3.0, scale: 1.12 },
    { x: getPathCenterX(-2.5) + 5.5, z: -2.5, scale: 1.05 },
    { x: getPathCenterX(-8.5) - 5.2, z: -8.5, scale: 1.15 },
    { x: getPathCenterX(-13.0) + 5.6, z: -13.0, scale: 1.1 },
    // Framing the Shrine Courtyard & Haiden Pavilion
    { x: -11.8, z: -21.5, scale: 1.28 },
    { x: 11.6, z: -22.2, scale: 1.22 },
    { x: -12.5, z: -32.0, scale: 1.32 },
    { x: 12.4, z: -31.5, scale: 1.26 },
    { x: -7.2, z: -39.2, scale: 1.18 },
    { x: 7.4, z: -39.5, scale: 1.2 },
  ];

  // Add a few extra hillside maples for rich autumn depth
  for (let i = 0; i < 12; i++) {
    const mx = (rand() - 0.5) * 62;
    const mz = (rand() - 0.5) * 76 + 2;
    if (isClearZone(mx, mz, 1.5)) continue;
    heroMaples.push({ x: mx, z: mz, scale: 0.9 + rand() * 0.4 });
  }

  const mapleCanopyPositions: THREE.Vector3[] = [];
  const maplePalette = [
    new THREE.Color('#c92a1e'), // Deep crimson momiji
    new THREE.Color('#de4820'), // Vibrant vermilion-orange
    new THREE.Color('#a61d19'), // Rich burgundy red
    new THREE.Color('#e37422'), // Autumn amber-gold
  ];

  const leafCloudGeo = new THREE.DodecahedronGeometry(1.0, 1);
  // Count canopy puffs (6 per maple)
  const puffsPerMaple = 6;
  const maplePuffInst = new THREE.InstancedMesh(
    leafCloudGeo,
    mapleLeafMat,
    heroMaples.length * puffsPerMaple
  );
  maplePuffInst.castShadow = true;
  maplePuffInst.receiveShadow = true;

  let puffIdx = 0;
  for (const m of heroMaples) {
    const y = getTerrainHeight(m.x, m.z);
    const treeGroup = new THREE.Group();
    treeGroup.position.set(m.x, y, m.z);

    // Gnarled main trunk + 3 spreading branches
    const mainTrunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13 * m.scale, 0.26 * m.scale, 3.6 * m.scale, 8),
      mapleBarkMat
    );
    mainTrunk.position.y = 1.5 * m.scale;
    mainTrunk.rotation.z = m.leanX ?? (rand() - 0.5) * 0.16;
    mainTrunk.rotation.x = m.leanZ ?? (rand() - 0.5) * 0.12;
    mainTrunk.castShadow = true;
    treeGroup.add(mainTrunk);

    for (let b = 0; b < 3; b++) {
      const ba = (b / 3) * Math.PI * 2 + rand() * 0.6;
      const br = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055 * m.scale, 0.11 * m.scale, 2.3 * m.scale, 6),
        mapleBarkMat
      );
      br.position.set(
        Math.cos(ba) * 0.65 * m.scale + (m.leanX ?? 0) * 1.6,
        3.2 * m.scale,
        Math.sin(ba) * 0.65 * m.scale
      );
      br.rotation.z = -Math.cos(ba) * 0.65;
      br.rotation.x = Math.sin(ba) * 0.65;
      br.castShadow = true;
      treeGroup.add(br);
    }
    group.add(treeGroup);

    // Layered flat-ish Japanese maple foliage clouds
    const treeBaseCol = maplePalette[Math.floor(rand() * maplePalette.length)];
    for (let p = 0; p < puffsPerMaple; p++) {
      const pa = (p / puffsPerMaple) * Math.PI * 2 + rand() * 0.5;
      const pr = (p === 0 ? 0.3 : 1.05 + rand() * 0.85) * m.scale;
      const px = m.x + Math.cos(pa) * pr + (m.leanX ?? 0) * 2.5;
      const py = y + (3.6 + (p === 0 ? 1.15 : rand() * 1.15)) * m.scale;
      const pz = m.z + Math.sin(pa) * pr;

      dummy.position.set(px, py, pz);
      dummy.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4);
      dummy.scale.set(
        (1.35 + rand() * 0.65) * m.scale,
        (0.58 + rand() * 0.25) * m.scale,
        (1.35 + rand() * 0.65) * m.scale
      );
      dummy.updateMatrix();
      maplePuffInst.setMatrixAt(puffIdx, dummy.matrix);

      color.copy(treeBaseCol).offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.08);
      maplePuffInst.setColorAt(puffIdx, color);
      puffIdx++;

      if (p === 0) {
        mapleCanopyPositions.push(new THREE.Vector3(px, py, pz));
      }
    }

    colliders.push({ x: m.x, z: m.z, radius: 0.32 * m.scale });
  }
  maplePuffInst.instanceMatrix.needsUpdate = true;
  if (maplePuffInst.instanceColor) maplePuffInst.instanceColor.needsUpdate = true;
  group.add(maplePuffInst);

  // =========================================================================
  // 3. SWAYING BAMBOO GROVES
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
    color: new THREE.Color('#4a7232'),
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  applyWindShader(bambooLeafMat, {
    amplitude: 0.38,
    frequency: 1.4,
    heightScale: 8.5,
    flutter: 0.05,
  });

  const bambooGroves = [
    { cx: -11.5, cz: 31.0, radius: 4.5, count: 32 },
    { cx: 13.5, cz: 29.5, radius: 4.8, count: 34 },
    { cx: 15.8, cz: 15.0, radius: 4.2, count: 28 },
    { cx: -12.2, cz: 11.5, radius: 4.5, count: 30 },
  ];

  const culmPositions: Array<{ x: number; y: number; z: number; h: number; r: number; lean: number; rot: number }> = [];
  for (const grove of bambooGroves) {
    for (let i = 0; i < grove.count; i++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * grove.radius;
      const bx = grove.cx + Math.cos(a) * d;
      const bz = grove.cz + Math.sin(a) * d;
      if (isClearZone(bx, bz, 0.8)) continue;
      const by = getTerrainHeight(bx, bz);
      if (by < WATER_LEVEL + 0.15) continue;
      culmPositions.push({
        x: bx,
        y: by,
        z: bz,
        h: 7.0 + rand() * 5.2,
        r: 0.06 + rand() * 0.035,
        lean: 0.03 + rand() * 0.09,
        rot: rand() * Math.PI * 2,
      });
    }
  }

  const culmGeo = new THREE.CylinderGeometry(0.75, 1.0, 1.0, 6, 4);
  culmGeo.translate(0, 0.45, 0); // embed base slightly
  const culmInst = new THREE.InstancedMesh(culmGeo, bambooMat, culmPositions.length);
  culmInst.castShadow = false;
  culmInst.receiveShadow = true;

  // Feathery bamboo leaf sprays near upper culms
  const sprayGeo = new THREE.ConeGeometry(0.85, 1.8, 5);
  sprayGeo.scale(1.0, 0.55, 1.0);
  const sprayInst = new THREE.InstancedMesh(sprayGeo, bambooLeafMat, culmPositions.length * 2);
  sprayInst.castShadow = false;

  culmPositions.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(Math.sin(b.rot) * b.lean, b.rot, Math.cos(b.rot) * b.lean);
    dummy.scale.set(b.r, b.h, b.r);
    dummy.updateMatrix();
    culmInst.setMatrixAt(i, dummy.matrix);

    for (let k = 0; k < 2; k++) {
      const fy = b.h * (0.68 + k * 0.24);
      dummy.position.set(
        b.x + Math.cos(b.rot) * b.lean * fy * 0.5,
        b.y + fy,
        b.z + Math.sin(b.rot) * b.lean * fy * 0.5
      );
      dummy.rotation.set(0.2, b.rot + k * 1.9, 0.15);
      dummy.scale.set(0.85 + rand() * 0.45, 0.9, 0.85 + rand() * 0.45);
      dummy.updateMatrix();
      sprayInst.setMatrixAt(i * 2 + k, dummy.matrix);
    }
  });
  culmInst.instanceMatrix.needsUpdate = true;
  sprayInst.instanceMatrix.needsUpdate = true;
  group.add(culmInst, sprayInst);

  // =========================================================================
  // 4. INSTANCED FOREST GRASS & WOODLAND FERNS (Wind-Animated)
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

  const grassCount = isMobile ? 850 : 1600;
  const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
  grassInst.receiveShadow = true;

  let placedGrass = 0;
  attempts = 0;
  while (placedGrass < grassCount && attempts < 7000) {
    attempts++;
    const x = (rand() - 0.5) * 76;
    const z = (rand() - 0.5) * 90 + 4;
    if (getPondMask(x, z) > 0.01) continue;
    if (getCourtyardMask(x, z) > 0.62) continue;
    if (z <= 47 && z >= STAIR_Z_END - 1 && Math.abs(x - getPathCenterX(z)) < 2.25) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.08) continue;

    dummy.position.set(x, y - 0.03, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    const s = (isMobile ? 0.82 : 0.72) + rand() * 0.85;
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
    color: new THREE.Color('#3c632d'),
    roughness: 0.78,
    side: THREE.DoubleSide,
  });
  applyWindShader(fernMat, {
    amplitude: 0.14,
    frequency: 1.8,
    heightScale: 0.65,
    flutter: 0.025,
  });

  const fernCount = isMobile ? 200 : 340;
  const fernInst = new THREE.InstancedMesh(fernGeo, fernMat, fernCount);
  fernInst.receiveShadow = true;

  let placedFerns = 0;
  attempts = 0;
  while (placedFerns < fernCount && attempts < 2400) {
    attempts++;
    const x = (rand() - 0.5) * 68;
    const z = (rand() - 0.5) * 86 + 3;
    if (getPondMask(x, z) > 0.01) continue;
    if (getCourtyardMask(x, z) > 0.58) continue;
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

  const boulderCount = isMobile ? 45 : 65;
  const boulderInst = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderCount);
  boulderInst.castShadow = true;
  boulderInst.receiveShadow = true;

  let placedBoulders = 0;
  attempts = 0;
  while (placedBoulders < boulderCount && attempts < 1200) {
    attempts++;
    const x = (rand() - 0.5) * 74;
    const z = (rand() - 0.5) * 86 + 2;
    if (isClearZone(x, z, 0.2)) continue;
    const y = getTerrainHeight(x, z);
    const sx = 0.7 + rand() * 1.6;
    const sy = 0.5 + rand() * 1.1;
    const sz = 0.7 + rand() * 1.5;

    dummy.position.set(x, y - sy * 0.28, z);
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
  // 6. DRIFTING AUTUMN MAPLE LEAVES PARTICLE SYSTEM
  // =========================================================================
  const leafCount = isMobile ? 110 : 190;
  const leafGeo = createSingleMapleLeafGeometry();
  const leafMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    roughness: 0.65,
    side: THREE.DoubleSide,
  });
  const leafInst = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
  const leaves: FallingLeaf[] = [];

  for (let i = 0; i < leafCount; i++) {
    const src = mapleCanopyPositions[i % mapleCanopyPositions.length] ?? new THREE.Vector3(0, 8, 10);
    const ox = src.x + (rand() - 0.5) * 6.0;
    const oy = src.y + (rand() - 0.5) * 1.5;
    const oz = src.z + (rand() - 0.5) * 6.0;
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

    const col = maplePalette[i % maplePalette.length];
    leafInst.setColorAt(i, col);
  }
  if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
  group.add(leafInst);

  const update = (time: number, dt: number) => {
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
        l.x = l.originX + (Math.sin(time + i) * 2.0);
        l.y = l.originY;
        l.z = l.originZ + (Math.cos(time * 0.7 + i) * 2.0);
      }

      dummy.position.set(l.x, l.y, l.z);
      dummy.rotation.set(l.rotX, l.rotY, l.rotZ);
      dummy.scale.setScalar(l.scale);
      dummy.updateMatrix();
      leafInst.setMatrixAt(i, dummy.matrix);
    }
    leafInst.instanceMatrix.needsUpdate = true;
  };

  return { group, colliders, update };
}

function createGrassTuftGeometry(): THREE.BufferGeometry {
  // 3 crossed tapered grass blades merged into a single lightweight BufferGeometry
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  const bladeCount = 4;
  let vOffset = 0;
  for (let b = 0; b < bladeCount; b++) {
    const a = (b / bladeCount) * Math.PI + (b * 0.3);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const w = 0.055;
    const h = 0.42 + (b % 2) * 0.14;
    const lean = 0.14;

    // 5 vertices per curved blade (base L/R, mid L/R, tip)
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
  // 5 arching woodland fern fronds radiating outward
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
    const len = 0.72;
    const w = 0.16;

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
  // Stylized 5-lobe Japanese momiji maple leaf star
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
