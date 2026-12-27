import * as THREE from 'three';
import { BoxCollider, CircleCollider } from '../types';
import { TextureLibrary } from '../textures/ProceduralTextures';
import {
  BRIDGE_HALF_WIDTH,
  BRIDGE_Z_NORTH,
  BRIDGE_Z_SOUTH,
  COURTYARD_Y,
  LOWER_Y,
  STAIR_Z_END,
  STAIR_Z_START,
  getBridgeDeckHeight,
  getPathCenterX,
  getPathElevation,
  getPathTangentAngle,
  getTerrainHeight,
  registerWalkableZone,
} from './Terrain';
import { DoorManager, buildHollowEnterableRoom } from './DoorSystem';
import { lerp, mulberry32 } from '../utils/Noise';

export interface ArchitectureResult {
  group: THREE.Group;
  circleColliders: CircleCollider[];
  boxColliders: BoxCollider[];
  shrineGlowMaterials: THREE.MeshStandardMaterial[];
  shrineInteriorLight: THREE.PointLight;
}

/**
 * Builds all handcrafted Japanese architectural landmarks:
 * - Grand Entrance Torii (Myōjin style)
 * - Curved pathway of 14 smaller Senbon Torii gates
 * - Weathered mossy granite staircase & flagstone approach
 * - Arched vermilion wooden bridge (Taikobashi) over the koi pond
 * - Enterable Traditional Wooden Shrine Pavilion (Haiden) with curved irimoya roof,
 *   sliding kōshido lattice doors, full tatami & altar interior, hanging suzu bell, and shimenawa.
 */
export function buildArchitecture(
  textures: TextureLibrary,
  doorManager: DoorManager
): ArchitectureResult {
  const group = new THREE.Group();
  group.name = 'Architecture';

  const circleColliders: CircleCollider[] = [];
  const boxColliders: BoxCollider[] = [];
  const shrineGlowMaterials: THREE.MeshStandardMaterial[] = [];

  // Shared high-craft PBR materials
  const vermilionMat = new THREE.MeshStandardMaterial({
    map: textures.vermilionLacquer.map,
    normalMap: textures.vermilionLacquer.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: textures.vermilionLacquer.roughnessMap,
    aoMap: textures.vermilionLacquer.aoMap,
    roughness: 0.55,
    metalness: 0.04,
  });

  const cedarMat = new THREE.MeshStandardMaterial({
    map: textures.cedarTimber.map,
    normalMap: textures.cedarTimber.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: textures.cedarTimber.roughnessMap,
    aoMap: textures.cedarTimber.aoMap,
    roughness: 0.84,
    metalness: 0.03,
  });

  const darkTimberMat = new THREE.MeshStandardMaterial({
    map: textures.cedarTimber.map,
    normalMap: textures.cedarTimber.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures.cedarTimber.roughnessMap,
    color: new THREE.Color('#6b5a4e'),
    roughness: 0.86,
    metalness: 0.04,
  });

  const mossyGraniteMat = new THREE.MeshStandardMaterial({
    map: textures.mossyGranite.map,
    normalMap: textures.mossyGranite.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: textures.mossyGranite.roughnessMap,
    aoMap: textures.mossyGranite.aoMap,
    roughness: 0.9,
    metalness: 0.03,
  });

  const darkStoneMat = new THREE.MeshStandardMaterial({
    map: textures.darkStone.map,
    normalMap: textures.darkStone.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: textures.darkStone.roughnessMap,
    roughness: 0.86,
    metalness: 0.05,
  });

  const roofTileMat = new THREE.MeshStandardMaterial({
    map: textures.roofTiles.map,
    normalMap: textures.roofTiles.normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: textures.roofTiles.roughnessMap,
    aoMap: textures.roofTiles.aoMap,
    roughness: 0.62,
    metalness: 0.08,
  });

  const roofRidgeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#24272c'),
    roughness: 0.52,
    metalness: 0.14,
  });

  const blackLacquerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#191a1d'),
    roughness: 0.36,
    metalness: 0.16,
  });

  const bronzeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#8f7543'),
    roughness: 0.38,
    metalness: 0.82,
  });

  const agedGoldMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#c8a24b'),
    roughness: 0.34,
    metalness: 0.86,
  });

  const plasterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d8d2c3'),
    roughness: 0.92,
    metalness: 0.0,
  });

  const strawMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#bda268'),
    roughness: 0.95,
    metalness: 0.0,
  });

  const shideMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f4f1e8'),
    roughness: 0.85,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  // 1. Grand Entrance Torii
  const grandToriiZ = 36.0;
  const grandToriiY = getTerrainHeight(0, grandToriiZ);
  const plaqueFaceMat = new THREE.MeshStandardMaterial({
    map: textures.shrinePlaqueMap,
    roughness: 0.42,
    metalness: 0.25,
  });
  const grandTorii = createToriiGate({
    span: 5.8,
    height: 7.4,
    pillarRadius: 0.34,
    vermilionMat,
    darkStoneMat,
    blackLacquerMat,
    agedGoldMat,
    plaqueFaceMat,
    hasPlaque: true,
    baseSink: 0.85,
  });
  grandTorii.position.set(0, grandToriiY, grandToriiZ);
  group.add(grandTorii);
  circleColliders.push(
    { x: -2.9, z: grandToriiZ, radius: 0.65 },
    { x: 2.9, z: grandToriiZ, radius: 0.65 }
  );

  // 2. Curved Pathway Senbon Torii Gates ascending the staircase
  const toriiCount = 14;
  for (let i = 0; i < toriiCount; i++) {
    const t = i / (toriiCount - 1);
    const z = lerp(11.8, -14.2, t);
    const x = getPathCenterX(z);
    const y = getPathElevation(z);
    const angle = getPathTangentAngle(z);

    const gate = createToriiGate({
      span: 3.55,
      height: 4.15,
      pillarRadius: 0.17,
      vermilionMat,
      darkStoneMat,
      blackLacquerMat,
      agedGoldMat,
      hasPlaque: i === 0 || i === toriiCount - 1,
      baseSink: 1.35,
    });
    gate.position.set(x, y, z);
    gate.rotation.y = angle;
    group.add(gate);

    const halfSpan = 1.78;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    circleColliders.push(
      { x: x - cos * halfSpan, z: z + sin * halfSpan, radius: 0.38 },
      { x: x + cos * halfSpan, z: z - sin * halfSpan, radius: 0.38 }
    );
  }

  // 3. Weathered Stone Staircase & Flagstone Approach (Sandō)
  group.add(buildStoneStaircaseAndSando(mossyGraniteMat, darkStoneMat));

  // 4. Arched Vermilion Wooden Bridge (Taikobashi)
  group.add(
    buildArchedBridge({
      vermilionMat,
      cedarMat,
      darkTimberMat,
      darkStoneMat,
      bronzeMat,
      boxColliders,
    })
  );

  // 5. Enterable Traditional Wooden Shrine Pavilion (Haiden)
  const { haiden, glowMat, interiorLight } = buildHaidenPavilion({
    vermilionMat,
    cedarMat,
    darkTimberMat,
    mossyGraniteMat,
    roofTileMat,
    roofRidgeMat,
    bronzeMat,
    agedGoldMat,
    plasterMat,
    strawMat,
    shideMat,
    blackLacquerMat,
    doorManager,
    boxColliders,
    worldX: 0,
    worldY: COURTYARD_Y,
    worldZ: -31.8,
  });
  haiden.position.set(0, COURTYARD_Y, -31.8);
  group.add(haiden);
  shrineGlowMaterials.push(glowMat);

  // Courtyard stone border terrace edge on the south/west/east drop-offs
  group.add(buildCourtyardDetails(mossyGraniteMat, darkStoneMat, cedarMat, textures));

  return {
    group,
    circleColliders,
    boxColliders,
    shrineGlowMaterials,
    shrineInteriorLight: interiorLight,
  };
}

interface ToriiOptions {
  span: number;
  height: number;
  pillarRadius: number;
  vermilionMat: THREE.Material;
  darkStoneMat: THREE.Material;
  blackLacquerMat: THREE.Material;
  agedGoldMat: THREE.Material;
  plaqueFaceMat?: THREE.Material;
  hasPlaque: boolean;
  baseSink: number;
}

function createToriiGate(opts: ToriiOptions): THREE.Group {
  const {
    span,
    height,
    pillarRadius,
    vermilionMat,
    darkStoneMat,
    blackLacquerMat,
    agedGoldMat,
    hasPlaque,
    baseSink,
  } = opts;

  const g = new THREE.Group();
  const halfSpan = span * 0.5;
  const lean = 0.032; // Classic subtle inward batter (korobi)

  // Two slightly tapered, subtly tilted cylindrical vermilion pillars (hashira)
  const pillarGeo = new THREE.CylinderGeometry(
    pillarRadius * 0.88,
    pillarRadius * 1.04,
    height + 0.25,
    18
  );

  // Carved dark granite plinth bases (kamebara) sunk deep into slope so never floating
  const baseHeight = 0.72 + baseSink;
  const baseGeo = new THREE.CylinderGeometry(
    pillarRadius * 1.24,
    pillarRadius * 1.48,
    baseHeight,
    14
  );
  const collarGeo = new THREE.TorusGeometry(pillarRadius * 1.15, pillarRadius * 0.16, 8, 16);

  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, vermilionMat);
    pillar.position.set(side * (halfSpan - height * Math.sin(lean) * 0.45), height * 0.5, 0);
    pillar.rotation.z = side * lean;
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    g.add(pillar);

    const base = new THREE.Mesh(baseGeo, darkStoneMat);
    base.position.set(side * halfSpan, 0.72 - baseHeight * 0.5, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    const collar = new THREE.Mesh(collarGeo, blackLacquerMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(side * (halfSpan - 0.03), 0.74, 0);
    g.add(collar);
  }

  // Lower tie beam (nuki) extending cleanly past the pillars
  const nukiY = height * 0.80;
  const nukiW = span * 1.32;
  const nukiH = pillarRadius * 1.25;
  const nukiD = pillarRadius * 0.92;
  const nuki = new THREE.Mesh(new THREE.BoxGeometry(nukiW, nukiH, nukiD), vermilionMat);
  nuki.position.set(0, nukiY, 0);
  nuki.castShadow = true;
  nuki.receiveShadow = true;
  g.add(nuki);

  // Wedges (kusabi) where nuki meets pillars
  const wedgeGeo = new THREE.BoxGeometry(pillarRadius * 0.45, nukiH * 1.45, nukiD * 1.22);
  for (const side of [-1, 1]) {
    const wedge = new THREE.Mesh(wedgeGeo, blackLacquerMat);
    wedge.position.set(side * (halfSpan - height * 0.8 * Math.sin(lean) * 0.85), nukiY, 0);
    g.add(wedge);
  }

  // Curved upper lintel (kasagi + shimaki) with upturned ends (sori)
  const kasagiW = span * 1.54;
  const kasagiSegs = 24;
  const kasagiCurve = createCurvedBeamGeometry(
    kasagiW,
    pillarRadius * 1.05,
    pillarRadius * 1.65,
    pillarRadius * 1.35,
    kasagiSegs
  );
  const shimaki = new THREE.Mesh(kasagiCurve, vermilionMat);
  shimaki.position.set(0, height * 0.975, 0);
  shimaki.castShadow = true;
  shimaki.receiveShadow = true;
  g.add(shimaki);

  // Protective black-lacquered top cap (kasagi cap) slightly wider & thicker
  const capGeo = createCurvedBeamGeometry(
    kasagiW * 1.04,
    pillarRadius * 0.68,
    pillarRadius * 1.95,
    pillarRadius * 1.5,
    kasagiSegs
  );
  const cap = new THREE.Mesh(capGeo, blackLacquerMat);
  cap.position.set(0, height * 0.975 + pillarRadius * 0.72, 0);
  cap.castShadow = true;
  cap.receiveShadow = true;
  g.add(cap);

  // Central strut (gakuzuka) connecting nuki and kasagi
  const strutH = height * 0.975 - nukiY;
  const strut = new THREE.Mesh(
    new THREE.BoxGeometry(pillarRadius * 1.15, strutH, pillarRadius * 0.95),
    vermilionMat
  );
  strut.position.set(0, nukiY + strutH * 0.5, 0);
  strut.castShadow = true;
  g.add(strut);

  // Optional inscribed gold-trimmed shrine plaque (hengaku)
  if (hasPlaque) {
    const plaqueFrame = new THREE.Mesh(
      new THREE.BoxGeometry(pillarRadius * 2.1, strutH * 0.88, pillarRadius * 0.35),
      agedGoldMat
    );
    plaqueFrame.position.set(0, nukiY + strutH * 0.5, pillarRadius * 0.58);
    g.add(plaqueFrame);

    const plaqueInner = new THREE.Mesh(
      new THREE.BoxGeometry(pillarRadius * 1.75, strutH * 0.72, pillarRadius * 0.38),
      opts.plaqueFaceMat ?? blackLacquerMat
    );
    plaqueInner.position.set(0, nukiY + strutH * 0.5, pillarRadius * 0.6);
    g.add(plaqueInner);
  }

  return g;
}

/**
 * Generates a curved box beam with upturned ends (sori) for authentic Myōjin Torii lintels.
 */
function createCurvedBeamGeometry(
  width: number,
  height: number,
  depth: number,
  upturn: number,
  segments: number
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(width, height, depth, segments, 1, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const halfW = width * 0.5;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / halfW; // -1..1
    const absNx = Math.abs(nx);
    // Graceful upward sweep toward tips
    const lift = Math.pow(absNx, 2.6) * upturn;
    // Slight bevel taper at very tips
    const tipFlare = y > 0 ? Math.sign(x) * Math.pow(absNx, 4) * height * 0.25 : 0;
    pos.setX(i, x + tipFlare);
    pos.setY(i, y + lift);
  }

  geo.computeVertexNormals();
  return geo;
}

function buildStoneStaircaseAndSando(
  mossyGraniteMat: THREE.Material,
  darkStoneMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'StoneStaircase';
  const rand = mulberry32(4242);

  // 60 weathered granite steps along the S-curve staircase
  const stepCount = 60;
  const stepGeo = new THREE.BoxGeometry(3.45, 0.52, 0.64);
  const stepInst = new THREE.InstancedMesh(stepGeo, mossyGraniteMat, stepCount);
  stepInst.castShadow = true;
  stepInst.receiveShadow = true;

  const curbGeo = new THREE.BoxGeometry(0.42, 0.66, 0.72);
  const curbInst = new THREE.InstancedMesh(curbGeo, darkStoneMat, stepCount * 2);
  curbInst.castShadow = true;
  curbInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  for (let i = 0; i < stepCount; i++) {
    const t = i / (stepCount - 1);
    const z = lerp(STAIR_Z_START, STAIR_Z_END, t);
    const x = getPathCenterX(z);
    const y = getPathElevation(z);
    const angle = getPathTangentAngle(z);

    dummy.position.set(x, y - 0.24, z);
    dummy.rotation.set(
      (rand() - 0.5) * 0.015,
      angle + (rand() - 0.5) * 0.02,
      (rand() - 0.5) * 0.012
    );
    dummy.scale.set(0.98 + rand() * 0.04, 1.0, 0.98 + rand() * 0.05);
    dummy.updateMatrix();
    stepInst.setMatrixAt(i, dummy.matrix);

    const shade = 0.86 + rand() * 0.22;
    color.setRGB(shade, shade * (0.98 + rand() * 0.04), shade * 0.96);
    stepInst.setColorAt(i, color);

    // Left and right mossy retaining curb stones
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let s = 0; s < 2; s++) {
      const side = s === 0 ? -1 : 1;
      const offset = 1.88;
      dummy.position.set(x + cos * side * offset, y - 0.14, z - sin * side * offset);
      dummy.rotation.set(0, angle, (rand() - 0.5) * 0.04);
      dummy.scale.set(0.95 + rand() * 0.15, 0.95 + rand() * 0.12, 1.0);
      dummy.updateMatrix();
      curbInst.setMatrixAt(i * 2 + s, dummy.matrix);
    }
  }
  stepInst.instanceMatrix.needsUpdate = true;
  if (stepInst.instanceColor) stepInst.instanceColor.needsUpdate = true;
  curbInst.instanceMatrix.needsUpdate = true;
  g.add(stepInst, curbInst);

  // Flagstone approach pavers (lower clearing, bridge-to-stair landing, and courtyard sandō)
  const paverPositions: Array<{ x: number; z: number; w: number; d: number; yOverride?: number }> = [];

  // Lower clearing approach from z = 44 to bridge south abutment z = 28.2
  for (let z = 43.5; z >= 28.2; z -= 1.25) {
    paverPositions.push({ x: (rand() - 0.5) * 0.12, z, w: 2.5 + rand() * 0.3, d: 1.02 });
  }
  // North bridge landing to stair start (z = 16.0 to 14.0)
  for (let z = 15.9; z >= 14.0; z -= 0.95) {
    paverPositions.push({ x: 0, z, w: 3.1, d: 0.85, yOverride: LOWER_Y });
  }
  // Courtyard central stone sandō from stair top (z = -17.2) to Haiden steps (z = -25.4)
  for (let z = -17.2; z >= -25.2; z -= 1.1) {
    paverPositions.push({ x: 0, z, w: 3.15, d: 0.96, yOverride: COURTYARD_Y });
  }

  const paverGeo = new THREE.BoxGeometry(1, 0.18, 1);
  const paverInst = new THREE.InstancedMesh(paverGeo, mossyGraniteMat, paverPositions.length);
  paverInst.receiveShadow = true;
  paverInst.castShadow = false;

  paverPositions.forEach((p, idx) => {
    const py = p.yOverride !== undefined ? p.yOverride : getTerrainHeight(p.x, p.z);
    dummy.position.set(p.x, py - 0.06, p.z);
    dummy.rotation.set(0, (rand() - 0.5) * 0.03, 0);
    dummy.scale.set(p.w, 1, p.d);
    dummy.updateMatrix();
    paverInst.setMatrixAt(idx, dummy.matrix);

    const shade = 0.88 + rand() * 0.18;
    color.setRGB(shade, shade, shade * 0.98);
    paverInst.setColorAt(idx, color);
  });
  paverInst.instanceMatrix.needsUpdate = true;
  if (paverInst.instanceColor) paverInst.instanceColor.needsUpdate = true;
  g.add(paverInst);

  return g;
}

function buildArchedBridge(opts: {
  vermilionMat: THREE.Material;
  cedarMat: THREE.Material;
  darkTimberMat: THREE.Material;
  darkStoneMat: THREE.Material;
  bronzeMat: THREE.Material;
  boxColliders: BoxCollider[];
}): THREE.Group {
  const { vermilionMat, cedarMat, darkTimberMat, darkStoneMat, bronzeMat, boxColliders } = opts;
  const g = new THREE.Group();
  g.name = 'ArchedKoiBridge';

  const spanLen = BRIDGE_Z_SOUTH - BRIDGE_Z_NORTH;
  const width = BRIDGE_HALF_WIDTH * 2;

  // Stone abutments at both ends embedded deep into the pond banks
  const abutGeo = new THREE.BoxGeometry(width + 0.9, 2.2, 1.4);
  for (const zPos of [BRIDGE_Z_SOUTH + 0.35, BRIDGE_Z_NORTH - 0.35]) {
    const abut = new THREE.Mesh(abutGeo, darkStoneMat);
    abut.position.set(0, LOWER_Y - 1.05, zPos);
    abut.castShadow = true;
    abut.receiveShadow = true;
    g.add(abut);
  }

  // Arched wooden deck planks following exact getBridgeDeckHeight
  const plankCount = 34;
  const plankGeo = new THREE.BoxGeometry(width + 0.1, 0.14, spanLen / plankCount + 0.05);
  for (let i = 0; i < plankCount; i++) {
    const u = (i + 0.5) / plankCount;
    const z = lerp(BRIDGE_Z_SOUTH, BRIDGE_Z_NORTH, u);
    const y = getBridgeDeckHeight(0, z) ?? LOWER_Y;
    const dyDu = Math.cos(u * Math.PI) * Math.PI * 1.55;
    const slopeAngle = Math.atan2(dyDu, -spanLen);

    const plank = new THREE.Mesh(plankGeo, cedarMat);
    plank.position.set(0, y - 0.07, z);
    plank.rotation.x = -slopeAngle;
    plank.castShadow = true;
    plank.receiveShadow = true;
    g.add(plank);
  }

  // Curved structural stringer beams under the deck
  const archPointsLeft: THREE.Vector3[] = [];
  const archPointsRight: THREE.Vector3[] = [];
  const railTopLeft: THREE.Vector3[] = [];
  const railTopRight: THREE.Vector3[] = [];
  const railMidLeft: THREE.Vector3[] = [];
  const railMidRight: THREE.Vector3[] = [];

  const samples = 24;
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const z = lerp(BRIDGE_Z_SOUTH, BRIDGE_Z_NORTH, u);
    const y = LOWER_Y + Math.sin(u * Math.PI) * 1.55;
    archPointsLeft.push(new THREE.Vector3(-BRIDGE_HALF_WIDTH + 0.18, y - 0.22, z));
    archPointsRight.push(new THREE.Vector3(BRIDGE_HALF_WIDTH - 0.18, y - 0.22, z));
    railTopLeft.push(new THREE.Vector3(-BRIDGE_HALF_WIDTH + 0.08, y + 0.96, z));
    railTopRight.push(new THREE.Vector3(BRIDGE_HALF_WIDTH - 0.08, y + 0.96, z));
    railMidLeft.push(new THREE.Vector3(-BRIDGE_HALF_WIDTH + 0.08, y + 0.52, z));
    railMidRight.push(new THREE.Vector3(BRIDGE_HALF_WIDTH - 0.08, y + 0.52, z));
  }

  for (const pts of [archPointsLeft, archPointsRight]) {
    const curve = new THREE.CatmullRomCurve3(pts);
    const beam = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.16, 8, false), darkTimberMat);
    beam.castShadow = true;
    g.add(beam);
  }

  // Vermilion lacquered upper & middle curved handrails
  for (const pts of [railTopLeft, railTopRight]) {
    const curve = new THREE.CatmullRomCurve3(pts);
    const rail = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.075, 10, false), vermilionMat);
    rail.castShadow = true;
    g.add(rail);
  }
  for (const pts of [railMidLeft, railMidRight]) {
    const curve = new THREE.CatmullRomCurve3(pts);
    const rail = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.048, 8, false), vermilionMat);
    rail.castShadow = true;
    g.add(rail);
  }

  // Bridge posts with traditional bronze giboshi finials & submerged support pilings
  const postCount = 6;
  const postGeo = new THREE.BoxGeometry(0.16, 1.08, 0.16);
  const giboshiBaseGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.12, 12);
  const giboshiBulbGeo = new THREE.SphereGeometry(0.095, 12, 10);
  const giboshiTipGeo = new THREE.ConeGeometry(0.06, 0.11, 10);

  for (let i = 0; i <= postCount; i++) {
    const u = i / postCount;
    const z = lerp(BRIDGE_Z_SOUTH, BRIDGE_Z_NORTH, u);
    const y = LOWER_Y + Math.sin(u * Math.PI) * 1.55;
    const isMainPost = i === 0 || i === postCount || i === postCount / 2;

    for (const side of [-1, 1]) {
      const px = side * (BRIDGE_HALF_WIDTH - 0.08);
      const post = new THREE.Mesh(postGeo, vermilionMat);
      post.position.set(px, y + 0.48, z);
      post.castShadow = true;
      g.add(post);

      if (isMainPost) {
        const capBase = new THREE.Mesh(giboshiBaseGeo, bronzeMat);
        capBase.position.set(px, y + 1.06, z);
        const bulb = new THREE.Mesh(giboshiBulbGeo, bronzeMat);
        bulb.position.set(px, y + 1.16, z);
        const tip = new THREE.Mesh(giboshiTipGeo, bronzeMat);
        tip.position.set(px, y + 1.27, z);
        g.add(capBase, bulb, tip);
      }

      // Submerged dark cedar support pilings into the pond bed
      if (i === 2 || i === 4) {
        const pilingH = y - -1.8;
        const piling = new THREE.Mesh(
          new THREE.CylinderGeometry(0.15, 0.18, pilingH, 10),
          darkTimberMat
        );
        piling.position.set(side * (BRIDGE_HALF_WIDTH - 0.25), -1.8 + pilingH * 0.5, z);
        piling.castShadow = true;
        g.add(piling);
      }
    }
  }

  // Bridge side railing colliders so player walks safely across without stepping off
  boxColliders.push(
    {
      minX: -BRIDGE_HALF_WIDTH - 0.45,
      maxX: -BRIDGE_HALF_WIDTH + 0.12,
      minZ: BRIDGE_Z_NORTH,
      maxZ: BRIDGE_Z_SOUTH,
    },
    {
      minX: BRIDGE_HALF_WIDTH - 0.12,
      maxX: BRIDGE_HALF_WIDTH + 0.45,
      minZ: BRIDGE_Z_NORTH,
      maxZ: BRIDGE_Z_SOUTH,
    }
  );

  return g;
}

function buildHaidenPavilion(mats: {
  vermilionMat: THREE.Material;
  cedarMat: THREE.Material;
  darkTimberMat: THREE.Material;
  mossyGraniteMat: THREE.Material;
  roofTileMat: THREE.Material;
  roofRidgeMat: THREE.Material;
  bronzeMat: THREE.Material;
  agedGoldMat: THREE.Material;
  plasterMat: THREE.Material;
  strawMat: THREE.Material;
  shideMat: THREE.Material;
  blackLacquerMat: THREE.Material;
  doorManager: DoorManager;
  boxColliders: BoxCollider[];
  worldX: number;
  worldY: number;
  worldZ: number;
}): {
  haiden: THREE.Group;
  glowMat: THREE.MeshStandardMaterial;
  interiorLight: THREE.PointLight;
} {
  const {
    vermilionMat,
    cedarMat,
    darkTimberMat,
    mossyGraniteMat,
    roofTileMat,
    roofRidgeMat,
    bronzeMat,
    agedGoldMat,
    plasterMat,
    strawMat,
    shideMat,
    blackLacquerMat,
    doorManager,
    boxColliders,
    worldX,
    worldY,
    worldZ,
  } = mats;

  const g = new THREE.Group();
  g.name = 'HaidenShrinePavilion';

  // 1. Stone foundation plinth (kidan) firmly embedded 0.9m into courtyard
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(14.2, 1.8, 9.6), mossyGraniteMat);
  plinth.position.set(0, 0.0, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);

  const plinthCap = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.16, 9.9), mossyGraniteMat);
  plinthCap.position.set(0, 0.92, 0);
  plinthCap.receiveShadow = true;
  g.add(plinthCap);

  // 2. Raised wooden veranda (engawa)
  const deckY = 1.06;
  const veranda = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.22, 9.0), cedarMat);
  veranda.position.set(0, deckY, 0);
  veranda.castShadow = true;
  veranda.receiveShadow = true;
  g.add(veranda);

  // Register walkable veranda & front entrance stairs so player walks smoothly right into the Haiden!
  registerWalkableZone({
    minX: worldX - 6.8,
    maxX: worldX + 6.8,
    minZ: worldZ - 4.5,
    maxZ: worldZ + 4.55,
    getY: () => worldY + deckY + 0.12,
    surface: 'wood',
  });
  registerWalkableZone({
    minX: worldX - 2.0,
    maxX: worldX + 2.0,
    minZ: worldZ + 4.5,
    maxZ: worldZ + 6.3,
    getY: (_wx, wz) => {
      const t = Math.max(0, Math.min(1, (worldZ + 6.2 - wz) / 1.7));
      return worldY + t * (deckY + 0.12);
    },
    surface: 'wood',
  });

  // Wooden front stairs (kizahashi) descending from veranda (+Z side)
  const stairW = 3.8;
  for (let i = 0; i < 5; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(stairW, 0.22, 0.42), cedarMat);
    step.position.set(0, 0.11 + i * 0.21, 5.75 - i * 0.34);
    step.castShadow = true;
    step.receiveShadow = true;
    g.add(step);
  }
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.45, 2.15), vermilionMat);
    cheek.position.set(side * (stairW * 0.5 + 0.1), 0.72, 5.1);
    cheek.rotation.x = 0.46;
    cheek.castShadow = true;
    g.add(cheek);

    const stairPost = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.95, 0.2), vermilionMat);
    stairPost.position.set(side * (stairW * 0.5 + 0.1), 0.48, 6.0);
    g.add(stairPost);

    const fin = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), bronzeMat);
    fin.position.set(side * (stairW * 0.5 + 0.1), 1.02, 6.0);
    g.add(fin);
  }

  // Veranda perimeter balustrades (kōran)
  const railH = 0.85;
  const addRailSegment = (x1: number, z1: number, x2: number, z2: number) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.sqrt(dx * dx + dz * dz);
    const angle = Math.atan2(dx, dz);
    const seg = new THREE.Group();
    seg.position.set((x1 + x2) * 0.5, deckY + 0.11, (z1 + z2) * 0.5);
    seg.rotation.y = angle;

    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, len), vermilionMat);
    topRail.position.y = railH;
    const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, len), vermilionMat);
    midRail.position.y = railH * 0.52;
    seg.add(topRail, midRail);

    const posts = Math.max(2, Math.round(len / 1.4) + 1);
    for (let i = 0; i < posts; i++) {
      const pz = lerp(-len * 0.5, len * 0.5, i / (posts - 1));
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, railH + 0.08, 0.12), vermilionMat);
      p.position.set(0, railH * 0.5, pz);
      seg.add(p);
      if (i === 0 || i === posts - 1) {
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), bronzeMat);
        cap.position.set(0, railH + 0.12, pz);
        seg.add(cap);
      }
    }
    g.add(seg);
  };

  addRailSegment(-6.65, 4.35, -2.05, 4.35);
  addRailSegment(2.05, 4.35, 6.65, 4.35);
  addRailSegment(-6.65, -4.35, -6.65, 4.35);
  addRailSegment(6.65, -4.35, 6.65, 4.35);
  addRailSegment(-6.65, -4.35, 6.65, -4.35);

  // 3. ENTERABLE Sanctuary Hall with Interactive Sliding Lattice Doors & Full Interior
  const hallW = 10.6;
  const hallD = 6.2;
  const wallH = 3.85;
  const wallBaseY = deckY + 0.11;

  const glowMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#fff2d2'),
    emissive: new THREE.Color('#ffaa44'),
    emissiveIntensity: 0.75,
    roughness: 0.8,
    metalness: 0.0,
  });

  const tatamiMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#b5a978'),
    roughness: 0.92,
  });

  const room = buildHollowEnterableRoom({
    id: 'haiden-main-door',
    label: 'Haiden Main Sanctuary',
    worldX,
    worldY,
    worldZ,
    rotY: 0,
    width: hallW,
    depth: hallD,
    wallHeight: wallH,
    floorOffsetY: wallBaseY,
    doorWidth: 2.8,
    doorHeight: 2.55,
    wallMat: darkTimberMat,
    frameMat: vermilionMat,
    doorMat: glowMat,
    floorMat: tatamiMat,
    ceilingMat: darkTimberMat,
    doorManager,
    boxColliders,
    localZOffset: -0.35,
    rampLength: 0, // Veranda & stairs already registered above
  });
  g.add(room);

  // Handcrafted Haiden Sanctuary Interior: Tatami borders, Sacred Mirror Altar (Shinza), Offering Stands, & Andon Lanterns
  const interior = new THREE.Group();
  interior.position.set(0, wallBaseY + 0.03, -0.35);

  // Tatami mat brocade border strips
  for (const tz of [-1.4, 0, 1.4]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(hallW - 0.8, 0.02, 0.08), blackLacquerMat);
    strip.position.set(0, 0.01, tz);
    interior.add(strip);
  }
  for (const tx of [-2.4, 0, 2.4]) {
    const stripV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, hallD - 0.8), blackLacquerMat);
    stripV.position.set(tx, 0.01, 0);
    interior.add(stripV);
  }

  // Raised Sacred Inner Altar (Shinza) against the back wall
  const altarStep = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.36, 1.8), cedarMat);
  altarStep.position.set(0, 0.18, -1.9);
  const altarTable = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.72, 1.05), vermilionMat);
  altarTable.position.set(0, 0.72, -2.05);
  interior.add(altarStep, altarTable);

  // Gleaming Sacred Mirror (Shinkyō) on carved pedestal
  const mirrorBase = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.28, 0.32), agedGoldMat);
  mirrorBase.position.set(0, 1.22, -2.1);
  const mirrorDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.06, 24), agedGoldMat);
  mirrorDisc.rotation.x = Math.PI / 2;
  mirrorDisc.position.set(0, 1.65, -2.1);
  interior.add(mirrorBase, mirrorDisc);

  // Pair of warm glowing standing paper Andon floor lanterns inside the sanctuary
  for (const side of [-1, 1]) {
    const andonBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.42), darkTimberMat);
    andonBase.position.set(side * 2.8, 0.07, -1.7);
    const andonCore = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.75, 0.32), glowMat);
    andonCore.position.set(side * 2.8, 0.52, -1.7);
    const andonCap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.46), darkTimberMat);
    andonCap.position.set(side * 2.8, 0.92, -1.7);
    interior.add(andonBase, andonCore, andonCap);

    // Ceremonial Sanbō offering table
    const sanbo = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.42, 8), cedarMat);
    sanbo.position.set(side * 1.1, 1.28, -1.9);
    interior.add(sanbo);
  }
  g.add(interior);

  // Side glowing shoji windows
  for (const side of [-1, 1]) {
    const sideShoji = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.5), glowMat);
    sideShoji.rotation.y = side * (Math.PI / 2);
    sideShoji.position.set(side * (hallW * 0.5 + 0.03), wallBaseY + 1.85, -0.35);
    g.add(sideShoji);

    for (let k = -2; k <= 2; k++) {
      const sBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.54, 0.06), darkTimberMat);
      sBar.position.set(side * (hallW * 0.5 + 0.05), wallBaseY + 1.85, -0.35 + k * 0.78);
      g.add(sBar);
    }
  }

  // Warm interior sanctuary point light illuminating both the inner altar and the front veranda
  const interiorLight = new THREE.PointLight('#ff9d3b', 5.2, 18, 1.6);
  interiorLight.position.set(0, wallBaseY + 2.4, -0.4);
  g.add(interiorLight);

  // Structural perimeter timber columns
  const colGeo = new THREE.CylinderGeometry(0.19, 0.22, wallH + 0.2, 14);
  const colXs = [-5.4, -2.7, 0, 2.7, 5.4];
  const colZs = [-3.55, 2.85];
  for (const cx of colXs) {
    for (const cz of colZs) {
      if (cx === 0 && cz > 0) continue;
      const col = new THREE.Mesh(colGeo, vermilionMat);
      col.position.set(cx, wallBaseY + wallH * 0.5, cz);
      col.castShadow = true;
      col.receiveShadow = true;
      g.add(col);

      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.24, 0.62), darkTimberMat);
      bracket.position.set(cx, wallBaseY + wallH - 0.05, cz);
      g.add(bracket);
    }
  }

  // Front porch canopy columns (kōhai)
  for (const side of [-1, 1]) {
    const pCol = new THREE.Mesh(colGeo, vermilionMat);
    pCol.position.set(side * 2.35, wallBaseY + wallH * 0.5, 4.25);
    pCol.castShadow = true;
    g.add(pCol);

    // Hanging glowing red-gold Chōchin paper lanterns flanking the entrance
    const chochin = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), glowMat);
    chochin.scale.set(0.85, 1.35, 0.85);
    chochin.position.set(side * 2.35, wallBaseY + wallH - 0.95, 4.45);
    g.add(chochin);
  }
  const porchBeam = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.34, 0.34), vermilionMat);
  porchBeam.position.set(0, wallBaseY + wallH - 0.22, 4.25);
  porchBeam.castShadow = true;
  g.add(porchBeam);

  // 4. Curved Dark-Tiled Irimoya Roof with Upturned Eaves & Timber Rafters
  const roofBaseY = wallBaseY + wallH + 0.05;
  const roofGroup = buildIrimoyaRoof(roofTileMat, roofRidgeMat, cedarMat, plasterMat, agedGoldMat);
  roofGroup.position.set(0, roofBaseY, -0.15);
  g.add(roofGroup);

  // 5. Offertory Box (Saisen-bako) neatly placed to the right of the entrance so doorway stays wide open!
  const boxGroup = new THREE.Group();
  boxGroup.position.set(2.45, wallBaseY + 0.45, 3.65);
  const boxBody = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.85, 0.78), cedarMat);
  boxBody.castShadow = true;
  boxBody.receiveShadow = true;
  boxGroup.add(boxBody);
  for (let s = -2; s <= 2; s++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.06), darkTimberMat);
    slat.position.set(0, 0.44, s * 0.12);
    boxGroup.add(slat);
  }
  const trim = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.84), blackLacquerMat);
  trim.position.y = 0.38;
  boxGroup.add(trim);
  g.add(boxGroup);

  // 6. Hanging Bronze Bell (Suzu) & Braided Red-White Pull Rope (Suzu-o)
  const suzuY = wallBaseY + wallH - 0.62;
  const suzuZ = 4.1;
  const bellSphere = new THREE.Mesh(new THREE.SphereGeometry(0.28, 18, 14), bronzeMat);
  bellSphere.scale.set(1.0, 0.94, 1.0);
  bellSphere.position.set(0, suzuY, suzuZ);
  bellSphere.castShadow = true;
  g.add(bellSphere);

  const bellRim = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.032, 8, 20), agedGoldMat);
  bellRim.rotation.x = Math.PI / 2;
  bellRim.position.set(0, suzuY, suzuZ);
  g.add(bellRim);

  const ropeSegs = 9;
  for (let i = 0; i < ropeSegs; i++) {
    const ry = suzuY - 0.25 - i * 0.14;
    const isRed = i % 2 === 0;
    const strand = new THREE.Mesh(
      new THREE.TorusGeometry(0.065, 0.038, 6, 10),
      isRed ? vermilionMat : shideMat
    );
    strand.position.set(0, ry, suzuZ + 0.02);
    strand.rotation.x = Math.PI * 0.45;
    strand.rotation.z = i * 0.6;
    g.add(strand);
  }
  const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.26, 10), vermilionMat);
  tassel.position.set(0, suzuY - 0.25 - ropeSegs * 0.14 - 0.08, suzuZ + 0.02);
  g.add(tassel);

  // 7. Braided Shimenawa Rope & Zigzag White Paper Shide across front porch
  const shimePoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const u = i / 16;
    const sx = lerp(-2.3, 2.3, u);
    const sag = Math.sin(u * Math.PI) * 0.42;
    shimePoints.push(new THREE.Vector3(sx, wallBaseY + wallH - 0.55 - sag, 4.46));
  }
  const shimeCurve = new THREE.CatmullRomCurve3(shimePoints);
  const shimeGeo = createTaperedShimenawaGeometry(shimeCurve, 32, 0.19, 0.07);
  const shimenawa = new THREE.Mesh(shimeGeo, strawMat);
  shimenawa.castShadow = true;
  g.add(shimenawa);

  const shideGeo = createShideGeometry();
  const shideUs = [0.22, 0.36, 0.5, 0.64, 0.78];
  for (const u of shideUs) {
    const pt = shimeCurve.getPoint(u);
    const shide = new THREE.Mesh(shideGeo, shideMat);
    shide.position.set(pt.x, pt.y - 0.14, pt.z + 0.08);
    g.add(shide);
  }

  return { haiden: g, glowMat, interiorLight };
}

/**
 * Sculpted parametric curved irimoya (hip-and-gable) Japanese shrine roof
 * with concave sori slope, upturned corner eaves, exposed timber rafters, and ridges.
 */
function buildIrimoyaRoof(
  roofTileMat: THREE.Material,
  roofRidgeMat: THREE.Material,
  cedarMat: THREE.Material,
  plasterMat: THREE.Material,
  agedGoldMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();

  // Lower sweeping hipped skirt (17.2m wide x 13.0m deep at eaves, rising 3.1m to ridge)
  const eaveHalfW = 8.6;
  const eaveHalfD = 6.5;
  const ridgeHalfW = 4.6;
  const roofH = 3.35;

  // Build 4 curved roof slopes as custom parametric grids so tiles and sori curvature look genuine
  const buildCurvedSlope = (
    uSegs: number,
    vSegs: number,
    evalPoint: (u: number, v: number) => THREE.Vector3
  ) => {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      for (let iu = 0; iu <= uSegs; iu++) {
        const u = iu / uSegs;
        const p = evalPoint(u, v);
        positions.push(p.x, p.y, p.z);
        uvs.push(u * 3.5, v * 2.2);
      }
    }

    for (let iv = 0; iv < vSegs; iv++) {
      for (let iu = 0; iu < uSegs; iu++) {
        const a = iv * (uSegs + 1) + iu;
        const b = a + 1;
        const c = a + (uSegs + 1);
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };

  // Front (+Z) & Back (-Z) main sweeping slopes
  for (const side of [1, -1]) {
    const geo = buildCurvedSlope(24, 14, (u, v) => {
      // v = 0 at top ridge, v = 1 at bottom eave
      const halfWAtV = lerp(ridgeHalfW, eaveHalfW, v);
      const x = lerp(-halfWAtV, halfWAtV, u) * side;
      const z = side * lerp(0.0, eaveHalfD, v);
      // Concave Japanese roof curve (sori)
      const curveY = Math.pow(1 - v, 1.42) * roofH;
      // Subtle upward sweep at outer left/right corners
      const cornerFactor = Math.pow(Math.abs(u - 0.5) * 2, 2.8) * Math.pow(v, 1.8);
      const y = curveY + cornerFactor * 0.58 - 0.25;
      return new THREE.Vector3(x, y, z);
    });
    const mesh = new THREE.Mesh(geo, roofTileMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  }

  // Left (-X) & Right (+X) lower hipped slopes (up to the gable break at v = 0.42)
  for (const side of [1, -1]) {
    const geo = buildCurvedSlope(16, 10, (u, v) => {
      // v = 0 at gable shoulder, v = 1 at outer side eave
      const vGlobal = lerp(0.4, 1.0, v);
      const halfDAtV = lerp(eaveHalfD * 0.4, eaveHalfD, v);
      const z = lerp(-halfDAtV, halfDAtV, u) * -side;
      const x = side * lerp(ridgeHalfW, eaveHalfW, v);
      const curveY = Math.pow(1 - vGlobal, 1.42) * roofH;
      const cornerFactor = Math.pow(Math.abs(u - 0.5) * 2, 2.8) * Math.pow(v, 1.8);
      const y = curveY + cornerFactor * 0.58 - 0.25;
      return new THREE.Vector3(x, y, z);
    });
    const mesh = new THREE.Mesh(geo, roofTileMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);

    // Recessed white plaster irimoya gable triangle (tsuma)
    const gableShape = new THREE.Shape();
    const gableBaseHalfD = eaveHalfD * 0.42;
    const gableBaseY = Math.pow(1 - 0.42, 1.42) * roofH - 0.25;
    gableShape.moveTo(-gableBaseHalfD, gableBaseY);
    gableShape.lineTo(gableBaseHalfD, gableBaseY);
    gableShape.lineTo(0, roofH - 0.22);
    gableShape.closePath();

    const gableGeo = new THREE.ShapeGeometry(gableShape);
    const gable = new THREE.Mesh(gableGeo, plasterMat);
    gable.rotation.y = side * (Math.PI / 2);
    gable.position.x = side * (ridgeHalfW - 0.05);
    g.add(gable);

    // Ornate golden gable pendant (gegyo)
    const gegyo = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), agedGoldMat);
    gegyo.scale.set(0.5, 1.4, 0.8);
    gegyo.position.set(side * (ridgeHalfW + 0.14), roofH - 0.62, 0);
    g.add(gegyo);
  }

  // Prominent main horizontal ridge beam (ōmune) + decorative end tiles (onigawara)
  const mainRidge = new THREE.Mesh(
    new THREE.BoxGeometry(ridgeHalfW * 2 + 0.65, 0.46, 0.52),
    roofRidgeMat
  );
  mainRidge.position.set(0, roofH - 0.06, 0);
  mainRidge.castShadow = true;
  g.add(mainRidge);

  for (const side of [-1, 1]) {
    const oni = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.72, 0.64), roofRidgeMat);
    oni.position.set(side * (ridgeHalfW + 0.32), roofH + 0.08, 0);
    g.add(oni);

    const goldCap = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), agedGoldMat);
    goldCap.position.set(side * (ridgeHalfW + 0.38), roofH + 0.46, 0);
    g.add(goldCap);
  }

  // Exposed dark timber rafters (taruki) lining the front & back overhanging eaves
  const rafterGeo = new THREE.BoxGeometry(0.11, 0.12, 2.4);
  const rafterCount = 26;
  for (const side of [1, -1]) {
    for (let i = 0; i < rafterCount; i++) {
      const rx = lerp(-eaveHalfW + 0.6, eaveHalfW - 0.6, i / (rafterCount - 1));
      const rafter = new THREE.Mesh(rafterGeo, cedarMat);
      rafter.position.set(rx, -0.08, side * (eaveHalfD - 1.15));
      rafter.rotation.x = side * 0.24;
      g.add(rafter);
    }
  }

  // Underside cedar eave soffit backing so looking up under the roof is solid wood
  const soffit = new THREE.Mesh(new THREE.BoxGeometry(15.0, 0.16, 10.6), cedarMat);
  soffit.position.set(0, -0.1, 0);
  g.add(soffit);

  return g;
}

function createTaperedShimenawaGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegs: number,
  maxRadius: number,
  minRadius: number
): THREE.BufferGeometry {
  const radialSegs = 10;
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const positions: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs;
    curve.getPointAt(u, p);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const taper = Math.sin(u * Math.PI);
    const baseR = lerp(minRadius, maxRadius, Math.pow(taper, 0.65));

    for (let j = 0; j <= radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      // Helical braided rope twist ripple
      const twist = 1.0 + 0.16 * Math.sin(theta * 3.0 + u * Math.PI * 16.0);
      const r = baseR * twist;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);

      v.copy(p)
        .addScaledVector(N, cos * r)
        .addScaledVector(B, sin * r);
      positions.push(v.x, v.y, v.z);
    }
  }

  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * (radialSegs + 1) + j;
      const b = (i + 1) * (radialSegs + 1) + j;
      const c = (i + 1) * (radialSegs + 1) + (j + 1);
      const d = i * (radialSegs + 1) + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a crisp folded zigzag white paper shide pendant.
 */
function createShideGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.04, 0);
  shape.lineTo(0.04, 0);
  shape.lineTo(0.11, -0.14);
  shape.lineTo(0.03, -0.17);
  shape.lineTo(0.13, -0.32);
  shape.lineTo(0.04, -0.36);
  shape.lineTo(0.11, -0.50);
  shape.lineTo(-0.01, -0.47);
  shape.lineTo(-0.08, -0.33);
  shape.lineTo(0.0, -0.30);
  shape.lineTo(-0.09, -0.16);
  shape.lineTo(-0.02, -0.13);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

/**
 * Adds a traditional courtyard gravel pad & mossy stone water purification basin (Chōzuya / Tsukubai)
 * on the east side of the shrine courtyard for extra lived-in architectural craft.
 */
function buildCourtyardDetails(
  mossyGraniteMat: THREE.Material,
  darkStoneMat: THREE.Material,
  cedarMat: THREE.Material,
  textures: TextureLibrary
): THREE.Group {
  const g = new THREE.Group();

  // Subtle raked gravel plane blending seamlessly into the courtyard plateau
  const gravelMat = new THREE.MeshStandardMaterial({
    map: textures.courtyardGravel.map,
    normalMap: textures.courtyardGravel.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: textures.courtyardGravel.roughnessMap,
    roughness: 0.92,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const gravelPlane = new THREE.Mesh(new THREE.CircleGeometry(14.5, 48), gravelMat);
  gravelPlane.rotation.x = -Math.PI / 2;
  gravelPlane.position.set(0, COURTYARD_Y + 0.015, -28.0);
  gravelPlane.receiveShadow = true;
  g.add(gravelPlane);

  // Small stone purification basin (Tsukubai) on the right side of the courtyard entrance
  const basinGroup = new THREE.Group();
  basinGroup.position.set(6.8, COURTYARD_Y, -21.0);

  const stoneBasin = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 0.85, 10), mossyGraniteMat);
  stoneBasin.position.y = 0.35;
  stoneBasin.castShadow = true;
  stoneBasin.receiveShadow = true;
  basinGroup.add(stoneBasin);

  const basinWater = new THREE.Mesh(
    new THREE.CircleGeometry(0.52, 16),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2d524c'),
      roughness: 0.08,
      metalness: 0.35,
    })
  );
  basinWater.rotation.x = -Math.PI / 2;
  basinWater.position.y = 0.785;
  basinGroup.add(basinWater);

  // Bamboo water spout (kakehi)
  const spoutPost = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 1.25, 8), cedarMat);
  spoutPost.position.set(0.85, 0.58, 0);
  spoutPost.castShadow = true;
  basinGroup.add(spoutPost);

  const spoutPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.75, 8), cedarMat);
  spoutPipe.rotation.z = Math.PI / 2 + 0.14;
  spoutPipe.position.set(0.55, 1.05, 0);
  basinGroup.add(spoutPipe);

  // Low dark stone border curbs framing the top of the stairs
  for (const side of [-1, 1]) {
    const pillarStone = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.75, 0.55), darkStoneMat);
    pillarStone.position.set(side * 2.2, COURTYARD_Y + 0.25, -16.8);
    pillarStone.castShadow = true;
    pillarStone.receiveShadow = true;
    g.add(pillarStone);
  }

  g.add(basinGroup);
  return g;
}
