import * as THREE from 'three';
import { BoxCollider, CircleCollider } from '../types';
import { TextureLibrary } from '../textures/ProceduralTextures';
import { applyWindShader } from '../shaders/WindShader';
import {
  COURTYARD_Y,
  INARI_Y,
  REAR_STAIR_Z_END,
  REAR_STAIR_Z_START,
  SUMMIT_Y,
  TEAHOUSE_Y,
  getEastTrailCenterZ,
  getEastTrailElevation,
  getRearStairCenterX,
  getRearStairElevation,
  getTerrainHeight,
  getWestTrailCenterZ,
  getWestTrailElevation,
  registerWalkableZone,
} from './Terrain';
import { lerp, mulberry32 } from '../utils/Noise';

export interface ExpandedLandmarksResult {
  group: THREE.Group;
  circleColliders: CircleCollider[];
  boxColliders: BoxCollider[];
  glowMaterials: THREE.MeshStandardMaterial[];
}

/**
 * Builds the expanded mountain sanctuary landmarks and realistic courtyard craft:
 * - Three-Tiered Wooden Pagoda (Sanjū-no-tō) on the North Summit Terrace
 * - Ancient Sacred Cedar (Goshinboku) wrapped in braided shimenawa & shide
 * - Summit Overlook Wooden Viewing Deck & Rear Stone Staircase
 * - West Bamboo Gorge Viewing Teahouse (Azumaya) with red tea bench & chōchin lantern
 * - East Inari Fox Sub-Shrine (Oku-no-In) with Kitsune statues & Ema prayer wall
 * - Courtyard Roofed Chōzuya Purification Pavilion, Komainu guardians, & Ishigaki retaining wall
 * - Mossy stone stepping trails connecting all zones
 */
export function buildExpandedLandmarks(textures: TextureLibrary): ExpandedLandmarksResult {
  const group = new THREE.Group();
  group.name = 'ExpandedLandmarks';

  const circleColliders: CircleCollider[] = [];
  const boxColliders: BoxCollider[] = [];
  const glowMaterials: THREE.MeshStandardMaterial[] = [];

  const vermilionMat = new THREE.MeshStandardMaterial({
    map: textures.vermilionLacquer.map,
    normalMap: textures.vermilionLacquer.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: textures.vermilionLacquer.roughnessMap,
    roughness: 0.54,
    metalness: 0.04,
  });

  const cedarMat = new THREE.MeshStandardMaterial({
    map: textures.cedarTimber.map,
    normalMap: textures.cedarTimber.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: textures.cedarTimber.roughnessMap,
    roughness: 0.84,
    metalness: 0.03,
  });

  const darkTimberMat = new THREE.MeshStandardMaterial({
    map: textures.cedarTimber.map,
    normalMap: textures.cedarTimber.normalMap,
    color: new THREE.Color('#655449'),
    roughness: 0.86,
    metalness: 0.04,
  });

  const mossyGraniteMat = new THREE.MeshStandardMaterial({
    map: textures.mossyGranite.map,
    normalMap: textures.mossyGranite.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.mossyGranite.roughnessMap,
    roughness: 0.9,
    metalness: 0.03,
  });

  const darkStoneMat = new THREE.MeshStandardMaterial({
    map: textures.darkStone.map,
    normalMap: textures.darkStone.normalMap,
    roughnessMap: textures.darkStone.roughnessMap,
    roughness: 0.86,
    metalness: 0.05,
  });

  const roofTileMat = new THREE.MeshStandardMaterial({
    map: textures.roofTiles.map,
    normalMap: textures.roofTiles.normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: textures.roofTiles.roughnessMap,
    roughness: 0.62,
    metalness: 0.08,
  });

  const bronzeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#9c8049'),
    roughness: 0.36,
    metalness: 0.84,
  });

  const plasterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#dbd4c5'),
    roughness: 0.92,
  });

  const warmGlowMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#fff2d4'),
    emissive: new THREE.Color('#ffaa42'),
    emissiveIntensity: 0.85,
    roughness: 0.78,
  });
  glowMaterials.push(warmGlowMat);

  const redClothMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#b5231c'),
    roughness: 0.9,
  });

  const paperWhiteMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f5f2ea'),
    roughness: 0.85,
    side: THREE.DoubleSide,
  });

  // =========================================================================
  // 1. THREE-TIERED PAGODA (Sanjū-no-tō) ON NORTH SUMMIT TERRACE
  // =========================================================================
  const pagoda = buildThreeTieredPagoda({
    vermilionMat,
    darkTimberMat,
    mossyGraniteMat,
    roofTileMat,
    plasterMat,
    bronzeMat,
    warmGlowMat,
  });
  pagoda.position.set(-10.5, SUMMIT_Y, -56.5);
  group.add(pagoda);
  boxColliders.push({
    minX: -14.2,
    maxX: -6.8,
    minZ: -60.2,
    maxZ: -52.8,
  });

  // =========================================================================
  // 2. ANCIENT SACRED CEDAR (Goshinboku) ON NORTH SUMMIT TERRACE
  // =========================================================================
  const sacredCedar = buildSacredCedar(textures, paperWhiteMat, mossyGraniteMat);
  sacredCedar.position.set(10.5, SUMMIT_Y, -55.5);
  group.add(sacredCedar);
  circleColliders.push({ x: 10.5, z: -55.5, radius: 2.35 });

  // =========================================================================
  // 3. SUMMIT OVERLOOK WOODEN DECK & REAR STONE STAIRCASE
  // =========================================================================
  const overlookDeck = buildSummitOverlookDeck(cedarMat, vermilionMat, bronzeMat, darkStoneMat);
  overlookDeck.position.set(0, SUMMIT_Y, -47.4);
  group.add(overlookDeck);

  group.add(buildRearStaircaseAndTrails(mossyGraniteMat, darkStoneMat));

  // =========================================================================
  // 4. WEST BAMBOO GORGE VIEWING TEAHOUSE (Azumaya)
  // =========================================================================
  const teahouse = buildViewingTeahouse({
    cedarMat,
    darkTimberMat,
    mossyGraniteMat,
    roofTileMat,
    bronzeMat,
    redClothMat,
    warmGlowMat,
  });
  teahouse.position.set(-21.5, TEAHOUSE_Y, 12.2);
  teahouse.rotation.y = 0.58; // Angled directly toward the waterfall & plunge pool
  group.add(teahouse);
  registerWalkableZone({
    minX: -23.7,
    maxX: -19.3,
    minZ: 10.0,
    maxZ: 14.4,
    getY: () => TEAHOUSE_Y + 0.48,
    surface: 'wood',
  });
  // Small corner pillar colliders so you can step right onto the teahouse deck
  const thCos = Math.cos(0.58);
  const thSin = Math.sin(0.58);
  for (const sx of [-1.8, 1.8]) {
    for (const sz of [-1.8, 1.8]) {
      circleColliders.push({
        x: -21.5 + sx * thCos + sz * thSin,
        z: 12.2 - sx * thSin + sz * thCos,
        radius: 0.22,
      });
    }
  }

  // Wooden Japanese trail signposts (Dōhyō) at key mountain trail intersections
  const signposts: Array<{ x: number; z: number; rotY: number }> = [
    { x: -3.2, z: 14.2, rotY: 0.35 },    // North bridge landing -> West Waterfall / North Shrine
    { x: 13.5, z: -20.8, rotY: -0.25 },  // Courtyard east -> Inari Grove & Treasure Hall
    { x: 9.8, z: -33.2, rotY: 0.2 },     // Courtyard rear -> Summit Pagoda & Cloud Honden
    { x: -4.2, z: 48.2, rotY: 0.1 },     // Lower clearing -> South Shrine Village
  ];
  for (const sp of signposts) {
    const sy = getTerrainHeight(sp.x, sp.z);
    const post = new THREE.Group();
    post.position.set(sp.x, sy, sp.z);
    post.rotation.y = sp.rotY;
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.85, 0.14), darkTimberMat);
    pole.position.y = 0.88;
    pole.castShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.28), roofTileMat);
    cap.position.y = 1.84;
    const board1 = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.22, 0.05), cedarMat);
    board1.position.set(0.25, 1.5, 0.08);
    const board2 = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.05), cedarMat);
    board2.position.set(-0.22, 1.2, -0.08);
    post.add(pole, cap, board1, board2);
    group.add(post);
  }

  // =========================================================================
  // 5. EAST INARI FOX SUB-SHRINE (Oku-no-In), KITSUNE STATUES & EMA WALL
  // =========================================================================
  const inari = buildInariGrove({
    vermilionMat,
    cedarMat,
    darkTimberMat,
    mossyGraniteMat,
    roofTileMat,
    bronzeMat,
    redClothMat,
    warmGlowMat,
    paperWhiteMat,
  });
  group.add(inari);
  boxColliders.push({
    minX: 25.0,
    maxX: 30.2,
    minZ: -24.4,
    maxZ: -19.6,
  });

  // =========================================================================
  // 6. COURTYARD REALISM: ROOFED CHŌZUYA, KOMAINU GUARDIANS, & ISHIGAKI WALL
  // =========================================================================
  const chozuya = buildRoofedChozuya({
    cedarMat,
    darkTimberMat,
    mossyGraniteMat,
    roofTileMat,
    bronzeMat,
  });
  chozuya.position.set(8.2, COURTYARD_Y, -21.4);
  chozuya.rotation.y = -Math.PI / 2;
  group.add(chozuya);
  boxColliders.push({
    minX: 6.4,
    maxX: 10.0,
    minZ: -23.1,
    maxZ: -19.7,
  });

  // Pair of mossy stone Komainu (lion-dog guardians) flanking the courtyard stair entrance
  for (const side of [-1, 1]) {
    const komainu = buildKomainuGuardian(mossyGraniteMat, darkStoneMat);
    komainu.position.set(side * 3.55, COURTYARD_Y, -16.9);
    komainu.rotation.y = side * -0.45;
    group.add(komainu);
    circleColliders.push({ x: side * 3.55, z: -16.9, radius: 0.72 });
  }

  // Mossy stone retaining wall (Ishigaki) along the southern drop-off of the main courtyard
  group.add(buildCourtyardIshigaki(mossyGraniteMat, darkStoneMat));

  // Summit gravel pad
  const gravelMat = new THREE.MeshStandardMaterial({
    map: textures.courtyardGravel.map,
    normalMap: textures.courtyardGravel.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: textures.courtyardGravel.roughnessMap,
    roughness: 0.92,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const summitPad = new THREE.Mesh(new THREE.CircleGeometry(14.5, 40), gravelMat);
  summitPad.rotation.x = -Math.PI / 2;
  summitPad.position.set(0, SUMMIT_Y + 0.015, -55.8);
  summitPad.receiveShadow = true;
  group.add(summitPad);

  return { group, circleColliders, boxColliders, glowMaterials };
}

function buildThreeTieredPagoda(mats: {
  vermilionMat: THREE.Material;
  darkTimberMat: THREE.Material;
  mossyGraniteMat: THREE.Material;
  roofTileMat: THREE.Material;
  plasterMat: THREE.Material;
  bronzeMat: THREE.Material;
  warmGlowMat: THREE.Material;
}): THREE.Group {
  const {
    vermilionMat,
    darkTimberMat,
    mossyGraniteMat,
    roofTileMat,
    plasterMat,
    bronzeMat,
    warmGlowMat,
  } = mats;
  const g = new THREE.Group();
  g.name = 'ThreeTieredPagoda';

  // Stone podium embedded into summit plateau
  const podium = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.9, 7.2), mossyGraniteMat);
  podium.position.y = 0.05;
  podium.castShadow = true;
  podium.receiveShadow = true;
  g.add(podium);

  // 3 progressively tapering pagoda tiers
  const tiers = [
    { baseY: 1.0, bodyW: 5.0, bodyH: 3.1, roofW: 8.6, roofH: 1.85 },
    { baseY: 4.95, bodyW: 4.0, bodyH: 2.65, roofW: 7.2, roofH: 1.65 },
    { baseY: 8.35, bodyW: 3.1, bodyH: 2.35, roofW: 5.9, roofH: 1.85 },
  ];

  tiers.forEach((tier, idx) => {
    // White plaster core
    const core = new THREE.Mesh(
      new THREE.BoxGeometry(tier.bodyW, tier.bodyH, tier.bodyW),
      plasterMat
    );
    core.position.y = tier.baseY + tier.bodyH * 0.5;
    core.castShadow = true;
    core.receiveShadow = true;
    g.add(core);

    // Vermilion corner & bay columns
    const half = tier.bodyW * 0.5;
    const colGeo = new THREE.CylinderGeometry(0.14, 0.16, tier.bodyH + 0.1, 10);
    for (const sx of [-1, 0, 1]) {
      for (const sz of [-1, 0, 1]) {
        if (sx === 0 && sz === 0) continue;
        const col = new THREE.Mesh(colGeo, vermilionMat);
        col.position.set(sx * half, tier.baseY + tier.bodyH * 0.5, sz * half);
        g.add(col);
      }
    }

    // Glowing shoji window panels on all 4 sides
    const winW = tier.bodyW * 0.36;
    const winH = tier.bodyH * 0.48;
    const winGeo = new THREE.PlaneGeometry(winW, winH);
    for (let side = 0; side < 4; side++) {
      const win = new THREE.Mesh(winGeo, warmGlowMat);
      const a = (side * Math.PI) / 2;
      win.position.set(
        Math.sin(a) * (half + 0.03),
        tier.baseY + tier.bodyH * 0.52,
        Math.cos(a) * (half + 0.03)
      );
      win.rotation.y = a;
      g.add(win);
    }

    // Perimeter vermilion balcony railing on tiers 1 & 2
    const balcW = tier.bodyW + 1.05;
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(balcW, 0.14, balcW),
      darkTimberMat
    );
    rail.position.y = tier.baseY + 0.08;
    g.add(rail);

    // Carved dark-timber bracket cornice (Tokyō) bridging wall to overhanging eaves
    const cornice = new THREE.Mesh(
      new THREE.BoxGeometry(tier.bodyW + 0.55, 0.34, tier.bodyW + 0.55),
      darkTimberMat
    );
    cornice.position.y = tier.baseY + tier.bodyH - 0.04;
    cornice.castShadow = true;
    g.add(cornice);

    // Curved upturned square pagoda roof
    const roof = createCurvedSquareRoof(
      tier.roofW,
      idx === 2 ? 0.45 : tier.bodyW * 0.68,
      idx === 2 ? 2.15 : tier.roofH,
      roofTileMat
    );
    roof.position.y = tier.baseY + tier.bodyH - 0.14;
    g.add(roof);
  });

  // Ornate bronze pinnacle spire (Sōrin) with 9 sacred rings (Kurin)
  const spireBaseY = 12.45;
  const spirePole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 3.6, 10), bronzeMat);
  spirePole.position.y = spireBaseY + 1.8;
  g.add(spirePole);

  const ringGeo = new THREE.TorusGeometry(0.24, 0.045, 6, 12);
  for (let r = 0; r < 7; r++) {
    const ring = new THREE.Mesh(ringGeo, bronzeMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = spireBaseY + 0.55 + r * 0.28;
    ring.scale.setScalar(1.0 - r * 0.06);
    g.add(ring);
  }
  const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), bronzeMat);
  jewel.scale.set(1, 1.4, 1);
  jewel.position.y = spireBaseY + 3.65;
  g.add(jewel);

  return g;
}

/**
 * Parametric curved square roof with concave Japanese sori sweep and upturned corner eaves.
 */
function createCurvedSquareRoof(
  bottomWidth: number,
  topWidth: number,
  height: number,
  mat: THREE.Material
): THREE.Mesh {
  const segs = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // 4 triangular/trapezoidal sloped sides around Y
  let vOffset = 0;
  for (let side = 0; side < 4; side++) {
    const rotY = (side * Math.PI) / 2;
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);

    for (let iv = 0; iv <= segs; iv++) {
      const v = iv / segs; // 0 = top, 1 = bottom eave
      const halfSpan = lerp(topWidth * 0.5, bottomWidth * 0.5, v);
      for (let iu = 0; iu <= segs; iu++) {
        const u = iu / segs;
        const lx = lerp(-halfSpan, halfSpan, u);
        const lz = halfSpan;
        const corner = Math.pow(Math.abs(u - 0.5) * 2, 2.6) * Math.pow(v, 1.7);
        const ly = Math.pow(1 - v, 1.45) * height + corner * (bottomWidth * 0.065);

        const wx = lx * cos + lz * sin;
        const wz = -lx * sin + lz * cos;
        positions.push(wx, ly, wz);
        uvs.push(u * 2.4, v * 1.8);
      }
    }

    for (let iv = 0; iv < segs; iv++) {
      for (let iu = 0; iu < segs; iu++) {
        const a = vOffset + iv * (segs + 1) + iu;
        const b = a + 1;
        const c = a + (segs + 1);
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }
    vOffset += (segs + 1) * (segs + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildSacredCedar(
  textures: TextureLibrary,
  paperWhiteMat: THREE.Material,
  mossyGraniteMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'SacredCedarGoshinboku';

  const barkMat = new THREE.MeshStandardMaterial({
    map: textures.cedarBark.map,
    normalMap: textures.cedarBark.normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: textures.cedarBark.roughnessMap,
    roughness: 0.94,
  });

  const boughMat = new THREE.MeshStandardMaterial({
    map: textures.cedarBoughMap,
    alphaTest: 0.36,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  applyWindShader(boughMat, {
    amplitude: 0.16,
    frequency: 1.0,
    heightScale: 16.0,
    flutter: 0.03,
  });

  // Massive ancient tapered trunk
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.75, 21.5, 14), barkMat);
  trunk.position.y = 10.2;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  g.add(trunk);

  // Sculpted buttress roots gripping the earth
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.2;
    const root = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.65, 3.6, 8), barkMat);
    root.position.set(Math.cos(a) * 1.35, 0.9, Math.sin(a) * 1.35);
    root.rotation.z = -Math.cos(a) * 0.58;
    root.rotation.x = Math.sin(a) * 0.58;
    root.castShadow = true;
    g.add(root);
  }

  // Thick braided straw shimenawa encircling the ancient trunk
  const strawMat = new THREE.MeshStandardMaterial({ color: '#c4a96e', roughness: 0.95 });
  const rope = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.22, 10, 24), strawMat);
  rope.rotation.x = Math.PI / 2;
  rope.position.y = 2.65;
  g.add(rope);

  // Hanging zigzag white paper shide around the trunk
  const shideGeo = new THREE.PlaneGeometry(0.24, 0.58);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const sh = new THREE.Mesh(shideGeo, paperWhiteMat);
    sh.position.set(Math.cos(a) * 1.82, 2.25, Math.sin(a) * 1.82);
    sh.rotation.y = -a + Math.PI / 2;
    g.add(sh);
  }

  // Low circular mossy stone ring around the sacred cedar
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 1), mossyGraniteMat);
    st.scale.set(1.2, 0.65, 1.0);
    st.position.set(Math.cos(a) * 2.8, 0.15, Math.sin(a) * 2.8);
    g.add(st);
  }

  // Lush layered cedar bough canopy cards radiating out from upper trunk
  const cardGeo = new THREE.PlaneGeometry(5.8, 4.4);
  for (let tier = 0; tier < 6; tier++) {
    const y = 8.5 + tier * 2.35;
    const radius = lerp(3.4, 1.1, tier / 5);
    const count = tier < 4 ? 7 : 5;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + tier * 0.55;
      const bough = new THREE.Mesh(cardGeo, boughMat);
      bough.position.set(Math.cos(a) * radius, y, Math.sin(a) * radius);
      bough.rotation.y = -a + Math.PI / 2;
      bough.rotation.x = -0.82; // Drooping conifer bough pitch
      bough.scale.setScalar(lerp(1.15, 0.55, tier / 5));
      g.add(bough);
    }
  }

  return g;
}

function buildSummitOverlookDeck(
  cedarMat: THREE.Material,
  vermilionMat: THREE.Material,
  bronzeMat: THREE.Material,
  darkStoneMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();

  // Cantilevered wooden viewing platform overlooking the valley
  const deck = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.24, 3.8), cedarMat);
  deck.position.y = 0.08;
  deck.receiveShadow = true;
  deck.castShadow = true;
  g.add(deck);

  // Timber support struts anchored into the cliff below
  for (const sx of [-3.2, 0, 3.2]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 3.2, 8), darkStoneMat);
    strut.position.set(sx, -1.5, 1.45);
    g.add(strut);
  }

  // Front vermilion safety railing with bronze giboshi finials
  const topRail = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.1, 0.12), vermilionMat);
  topRail.position.set(0, 1.05, 1.82);
  const midRail = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.07, 0.09), vermilionMat);
  midRail.position.set(0, 0.58, 1.82);
  g.add(topRail, midRail);

  for (let i = 0; i <= 4; i++) {
    const px = lerp(-3.7, 3.7, i / 4);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.05, 0.13), vermilionMat);
    post.position.set(px, 0.55, 1.82);
    g.add(post);
    if (i === 0 || i === 4) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), bronzeMat);
      cap.position.set(px, 1.15, 1.82);
      g.add(cap);
    }
  }

  return g;
}

function buildRearStaircaseAndTrails(
  mossyGraniteMat: THREE.Material,
  darkStoneMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const rand = mulberry32(5512);
  const dummy = new THREE.Object3D();

  // 1. Rear Stone Staircase climbing from East Courtyard to Summit Terrace
  const rearSteps = 28;
  const stepGeo = new THREE.BoxGeometry(2.7, 0.5, 0.62);
  const stepInst = new THREE.InstancedMesh(stepGeo, mossyGraniteMat, rearSteps);
  stepInst.receiveShadow = true;

  for (let i = 0; i < rearSteps; i++) {
    const t = i / (rearSteps - 1);
    const z = lerp(REAR_STAIR_Z_START, REAR_STAIR_Z_END, t);
    const x = getRearStairCenterX(z);
    const y = getRearStairElevation(z);
    const xNext = getRearStairCenterX(z - 0.3);
    const angle = Math.atan2(xNext - x, -0.3);

    dummy.position.set(x, y - 0.22, z);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stepInst.setMatrixAt(i, dummy.matrix);
  }
  stepInst.instanceMatrix.needsUpdate = true;
  g.add(stepInst);

  // 2. Stepping stones along West Bamboo Trail & East Inari Trail
  const stones: Array<{ x: number; y: number; z: number; sx: number; sz: number; rot: number }> = [];
  for (let x = -3.8; x >= -19.8; x -= 1.05) {
    const z = getWestTrailCenterZ(x) + (rand() - 0.5) * 0.22;
    const y = getWestTrailElevation(x);
    stones.push({ x, y, z, sx: 0.72 + rand() * 0.28, sz: 0.92 + rand() * 0.32, rot: rand() * 0.4 });
  }
  for (let x = 13.8; x <= 25.0; x += 1.05) {
    const z = getEastTrailCenterZ(x) + (rand() - 0.5) * 0.22;
    const y = getEastTrailElevation(x);
    stones.push({ x, y, z, sx: 0.75 + rand() * 0.28, sz: 0.9 + rand() * 0.3, rot: rand() * 0.4 });
  }

  const stoneGeo = new THREE.CylinderGeometry(0.65, 0.72, 0.22, 7);
  const stoneInst = new THREE.InstancedMesh(stoneGeo, darkStoneMat, stones.length);
  stoneInst.receiveShadow = true;
  stones.forEach((s, idx) => {
    dummy.position.set(s.x, s.y - 0.06, s.z);
    dummy.rotation.set(0, s.rot, 0);
    dummy.scale.set(s.sx, 1, s.sz);
    dummy.updateMatrix();
    stoneInst.setMatrixAt(idx, dummy.matrix);
  });
  stoneInst.instanceMatrix.needsUpdate = true;
  g.add(stoneInst);

  return g;
}

function buildViewingTeahouse(mats: {
  cedarMat: THREE.Material;
  darkTimberMat: THREE.Material;
  mossyGraniteMat: THREE.Material;
  roofTileMat: THREE.Material;
  bronzeMat: THREE.Material;
  redClothMat: THREE.Material;
  warmGlowMat: THREE.Material;
}): THREE.Group {
  const {
    cedarMat,
    darkTimberMat,
    mossyGraniteMat,
    roofTileMat,
    bronzeMat,
    redClothMat,
    warmGlowMat,
  } = mats;
  const g = new THREE.Group();
  g.name = 'WaterfallViewingTeahouse';

  // Stone foundation piers embedded deep into terrace
  const pierGeo = new THREE.CylinderGeometry(0.24, 0.32, 1.4, 8);
  for (const sx of [-1.8, 1.8]) {
    for (const sz of [-1.8, 1.8]) {
      const pier = new THREE.Mesh(pierGeo, mossyGraniteMat);
      pier.position.set(sx, -0.35, sz);
      g.add(pier);
    }
  }

  // Raised cedar floor deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.22, 4.4), cedarMat);
  deck.position.y = 0.36;
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  // 4 corner cedar columns
  const colGeo = new THREE.CylinderGeometry(0.12, 0.14, 3.0, 10);
  for (const sx of [-1.8, 1.8]) {
    for (const sz of [-1.8, 1.8]) {
      const col = new THREE.Mesh(colGeo, darkTimberMat);
      col.position.set(sx, 1.9, sz);
      col.castShadow = true;
      g.add(col);
    }
  }

  // Sweeping square tiled gazebo roof
  const roof = createCurvedSquareRoof(6.2, 0.28, 1.75, roofTileMat);
  roof.position.y = 3.25;
  g.add(roof);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), bronzeMat);
  finial.position.y = 5.1;
  g.add(finial);

  // Red-draped Japanese viewing bench (Shōgi) facing the waterfall
  const benchBase = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.44, 0.85), darkTimberMat);
  benchBase.position.set(0, 0.68, -0.7);
  g.add(benchBase);
  const benchCloth = new THREE.Mesh(new THREE.BoxGeometry(2.46, 0.12, 0.92), redClothMat);
  benchCloth.position.set(0, 0.9, -0.7);
  g.add(benchCloth);

  // Warm glowing hanging paper lantern (Chōchin) beneath the eave
  const lanternBody = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), warmGlowMat);
  lanternBody.scale.set(0.85, 1.3, 0.85);
  lanternBody.position.set(0, 2.75, 1.45);
  g.add(lanternBody);

  return g;
}

function buildInariGrove(mats: {
  vermilionMat: THREE.Material;
  cedarMat: THREE.Material;
  darkTimberMat: THREE.Material;
  mossyGraniteMat: THREE.Material;
  roofTileMat: THREE.Material;
  bronzeMat: THREE.Material;
  redClothMat: THREE.Material;
  warmGlowMat: THREE.Material;
  paperWhiteMat: THREE.Material;
}): THREE.Group {
  const {
    vermilionMat,
    cedarMat,
    darkTimberMat,
    mossyGraniteMat,
    roofTileMat,
    bronzeMat,
    redClothMat,
    warmGlowMat,
    paperWhiteMat,
  } = mats;
  const g = new THREE.Group();
  g.name = 'InariFoxShrineGrove';

  // Miniature vermilion Inari sub-shrine (Hokora) at (27.6, INARI_Y, -22.0) facing west (-X)
  const hokora = new THREE.Group();
  hokora.position.set(27.6, INARI_Y, -22.0);
  hokora.rotation.y = -Math.PI / 2;

  const base = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.3, 3.2), mossyGraniteMat);
  base.position.y = 0.05;
  base.receiveShadow = true;
  hokora.add(base);

  const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.2, 2.2), vermilionMat);
  body.position.y = 1.8;
  body.castShadow = true;
  hokora.add(body);

  const doorGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.35), warmGlowMat);
  doorGlow.position.set(0, 1.8, 1.12);
  hokora.add(doorGlow);

  const roof = createCurvedSquareRoof(4.4, 0.45, 1.45, roofTileMat);
  roof.position.y = 2.85;
  hokora.add(roof);

  // Two sculpted mossy stone Kitsune (fox) guardians with red bibs flanking the Hokora
  for (const side of [-1, 1]) {
    const fox = buildKitsuneStatue(mossyGraniteMat, redClothMat);
    fox.position.set(side * 2.1, 0, 2.1);
    fox.rotation.y = side * -0.25;
    hokora.add(fox);
  }
  g.add(hokora);

  // Entrance mini-Torii at the start of the Inari grove (x = 20.5, z = -22.2)
  const miniTorii = new THREE.Group();
  miniTorii.position.set(20.5, getTerrainHeight(20.5, -22.2), -22.2);
  miniTorii.rotation.y = Math.PI / 2;
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 3.4, 10), vermilionMat);
    p.position.set(s * 1.25, 1.6, 0);
    p.castShadow = true;
    miniTorii.add(p);
  }
  const top = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.24, 0.3), vermilionMat);
  top.position.y = 3.25;
  const nuki = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 0.18), vermilionMat);
  nuki.position.y = 2.65;
  miniTorii.add(top, nuki);
  g.add(miniTorii);

  // Wooden Ema-kake (Prayer Plaque Wall) on the north edge of the Inari grove
  const emaRack = new THREE.Group();
  emaRack.position.set(25.0, INARI_Y, -26.2);
  for (const sx of [-1.7, 1.7]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.5, 0.14), darkTimberMat);
    post.position.set(sx, 1.2, 0);
    emaRack.add(post);
  }
  const rackRoof = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.16, 1.1), roofTileMat);
  rackRoof.position.set(0, 2.48, 0);
  rackRoof.rotation.x = 0.18;
  emaRack.add(rackRoof);

  // Rows of small wooden ema plaques & white omikuji fortune slips
  const emaGeo = new THREE.BoxGeometry(0.18, 0.14, 0.03);
  const emaMat = new THREE.MeshStandardMaterial({ color: '#d8bc8a', roughness: 0.85 });
  const slipGeo = new THREE.PlaneGeometry(0.06, 0.22);

  for (let row = 0; row < 3; row++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.06, 0.06), cedarMat);
    bar.position.set(0, 1.15 + row * 0.42, 0);
    emaRack.add(bar);

    for (let col = 0; col < 10; col++) {
      const ex = lerp(-1.42, 1.42, col / 9);
      const isEma = (row + col) % 3 !== 0;
      const item = new THREE.Mesh(isEma ? emaGeo : slipGeo, isEma ? emaMat : paperWhiteMat);
      item.position.set(ex, 1.0 + row * 0.42, 0.05);
      item.rotation.z = ((col * 17 + row * 7) % 5 - 2) * 0.06;
      emaRack.add(item);
    }
  }
  g.add(emaRack);

  // Subtle bronze offering lantern near Hokora
  const offer = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.5, 8), bronzeMat);
  offer.position.set(25.8, INARI_Y + 0.25, -22.0);
  g.add(offer);

  return g;
}

function buildKitsuneStatue(stoneMat: THREE.Material, redClothMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const ped = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.7, 0.68), stoneMat);
  ped.position.y = 0.35;
  g.add(ped);

  // Seated fox body
  const torso = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.72, 8), stoneMat);
  torso.position.y = 1.04;
  g.add(torso);

  // Red cloth bib (Yodarekake)
  const bib = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.28, 4), redClothMat);
  bib.position.set(0, 1.12, 0.14);
  bib.rotation.x = 0.35;
  g.add(bib);

  // Slender fox head & snout + pointed ears
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), stoneMat);
  head.position.set(0, 1.45, 0.04);
  const snout = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.24, 6), stoneMat);
  snout.rotation.x = Math.PI / 2;
  snout.position.set(0, 1.43, 0.2);
  g.add(head, snout);

  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.18, 5), stoneMat);
    ear.position.set(s * 0.08, 1.62, 0.02);
    g.add(ear);
  }

  // Sweeping upright fox tail
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.65, 7), stoneMat);
  tail.position.set(0, 1.05, -0.22);
  tail.rotation.x = -0.35;
  g.add(tail);

  return g;
}

function buildRoofedChozuya(mats: {
  cedarMat: THREE.Material;
  darkTimberMat: THREE.Material;
  mossyGraniteMat: THREE.Material;
  roofTileMat: THREE.Material;
  bronzeMat: THREE.Material;
}): THREE.Group {
  const { cedarMat, darkTimberMat, mossyGraniteMat, roofTileMat, bronzeMat } = mats;
  const g = new THREE.Group();
  g.name = 'RoofedChozuya';

  // Stone paving slab
  const slab = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.25, 2.8), mossyGraniteMat);
  slab.position.y = 0.02;
  slab.receiveShadow = true;
  g.add(slab);

  // 4 timber pillars supporting an overhanging curved tiled roof
  const colGeo = new THREE.CylinderGeometry(0.11, 0.13, 2.75, 10);
  for (const sx of [-1.25, 1.25]) {
    for (const sz of [-0.95, 0.95]) {
      const col = new THREE.Mesh(colGeo, darkTimberMat);
      col.position.set(sx, 1.45, sz);
      col.castShadow = true;
      g.add(col);
    }
  }

  // Horizontal perimeter tie-beams (Keta) & solid dark-timber eave soffit connecting all 4 pillars
  const beamXGeo = new THREE.BoxGeometry(2.85, 0.18, 0.18);
  for (const sz of [-0.95, 0.95]) {
    const b = new THREE.Mesh(beamXGeo, darkTimberMat);
    b.position.set(0, 2.74, sz);
    g.add(b);
  }
  const beamZGeo = new THREE.BoxGeometry(0.18, 0.18, 2.25);
  for (const sx of [-1.25, 1.25]) {
    const b = new THREE.Mesh(beamZGeo, darkTimberMat);
    b.position.set(sx, 2.74, 0);
    g.add(b);
  }
  const soffit = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.24, 2.3), darkTimberMat);
  soffit.position.y = 2.84;
  soffit.castShadow = true;
  g.add(soffit);

  const roof = createCurvedSquareRoof(4.3, 0.45, 1.25, roofTileMat);
  roof.position.y = 2.66;
  g.add(roof);

  // Carved mossy granite water trough (Mizubachi)
  const trough = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.85, 0.95), mossyGraniteMat);
  trough.position.y = 0.52;
  trough.castShadow = true;
  trough.receiveShadow = true;
  g.add(trough);

  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(1.45, 0.68),
    new THREE.MeshStandardMaterial({ color: '#2b5852', roughness: 0.08, metalness: 0.4 })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.955;
  g.add(water);

  // Bamboo water spout & resting wooden ladle (Hishaku)
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 1.5, 8), cedarMat);
  spout.rotation.z = Math.PI / 2;
  spout.position.set(0, 1.22, -0.35);
  g.add(spout);

  const ladleHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.65, 6), cedarMat);
  ladleHandle.rotation.x = Math.PI / 2;
  ladleHandle.position.set(0.32, 0.98, 0.05);
  const ladleCup = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.055, 0.09, 8), bronzeMat);
  ladleCup.position.set(0.32, 0.99, -0.25);
  g.add(ladleHandle, ladleCup);

  return g;
}

function buildKomainuGuardian(stoneMat: THREE.Material, darkStoneMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();

  // Tiered mossy granite pedestal
  const pedBase = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.75, 1.15), darkStoneMat);
  pedBase.position.y = 0.25;
  pedBase.castShadow = true;
  pedBase.receiveShadow = true;
  g.add(pedBase);

  const pedTop = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.55, 0.95), stoneMat);
  pedTop.position.y = 0.85;
  pedTop.castShadow = true;
  g.add(pedTop);

  // Sculpted seated lion-dog silhouette
  const body = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 1), stoneMat);
  body.scale.set(0.95, 1.15, 1.2);
  body.position.set(0, 1.48, -0.05);
  g.add(body);

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), stoneMat);
  chest.position.set(0, 1.62, 0.14);
  g.add(chest);

  const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 1), stoneMat);
  head.position.set(0, 1.98, 0.2);
  g.add(head);

  // Front legs
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.095, 0.55, 7), stoneMat);
    leg.position.set(s * 0.18, 1.38, 0.26);
    g.add(leg);
  }

  return g;
}

function buildCourtyardIshigaki(
  mossyGraniteMat: THREE.Material,
  darkStoneMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const rand = mulberry32(8192);
  const blockGeo = new THREE.BoxGeometry(1.15, 0.65, 0.85);
  const blocks: Array<{ x: number; y: number; z: number; sx: number; sy: number }> = [];

  // Two terraced courses along the southern courtyard edge flanking the main staircase
  for (const side of [-1, 1]) {
    for (let xAbs = 3.8; xAbs <= 13.8; xAbs += 1.18) {
      for (let row = 0; row < 3; row++) {
        blocks.push({
          x: side * xAbs + (row % 2) * 0.3,
          y: COURTYARD_Y - 0.32 - row * 0.58,
          z: -15.6 - (xAbs - 3.8) * 0.18,
          sx: 0.92 + rand() * 0.18,
          sy: 0.88 + rand() * 0.2,
        });
      }
    }
  }

  const inst = new THREE.InstancedMesh(blockGeo, mossyGraniteMat, blocks.length);
  inst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  blocks.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, (rand() - 0.5) * 0.08, 0);
    dummy.scale.set(b.sx, b.sy, 1);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  });
  inst.instanceMatrix.needsUpdate = true;
  g.add(inst);

  // Subtle capstone rail along the top of the retaining wall
  for (const side of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.18, 0.95), darkStoneMat);
    cap.position.set(side * 8.8, COURTYARD_Y + 0.05, -16.5);
    cap.rotation.y = side * 0.17;
    cap.receiveShadow = true;
    g.add(cap);
  }

  return g;
}
