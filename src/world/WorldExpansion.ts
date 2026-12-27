import * as THREE from 'three';
import { BoxCollider, CircleCollider } from '../types';
import { TextureLibrary } from '../textures/ProceduralTextures';
import { DoorManager, buildHollowEnterableRoom } from './DoorSystem';
import {
  BELL_Y,
  HERMITAGE_Y,
  ONSEN_Y,
  PEAK_Y,
  SKY_STAIR_Z_END,
  SKY_STAIR_Z_START,
  TREASURE_Y,
  VILLAGE_Y,
  ZEN_Y,
  getEastTreasureTrailCenterZ,
  getEastTreasureTrailElevation,
  getPathElevation,
  getSkyStairElevation,
  getTerrainHeight,
  getWestOnsenTrailCenterZ,
  getWestOnsenTrailElevation,
} from './Terrain';
import { lerp, mulberry32 } from '../utils/Noise';

export interface WorldExpansionResult {
  group: THREE.Group;
  circleColliders: CircleCollider[];
  boxColliders: BoxCollider[];
  glowMaterials: THREE.MeshStandardMaterial[];
  /** Warm interior & village lantern anchor positions for the dynamic PointLight pool */
  extraLightAnchors: THREE.Vector3[];
  update: (time: number) => void;
}

/**
 * Builds the 4 outer sanctuary districts and 6 enterable interiors:
 * - SOUTH: Monzen-machi Mountain Village (Kabukimon Gate, Stone Well, Enterable Tea Inn,
 *          Enterable Omamori Shop, Enterable Cypress Bathhouse)
 * - WEST:  Steaming Hot Spring Ravine (Rotenburo), Enterable Zen Monk's Hermitage (Sōan), & Jizō Trail
 * - EAST:  Enterable Sacred Treasure Hall (Hōmotsuden), Walled Zen Rock Garden (Karesansui), & Bell Tower (Shōrō)
 * - NORTH: 42-Step Alpine Sky-Staircase, Cloud-Peak Torii, & Enterable Inner Sanctuary (Honden)
 */
export function buildWorldExpansion(
  textures: TextureLibrary,
  doorManager: DoorManager
): WorldExpansionResult {
  const group = new THREE.Group();
  group.name = 'WorldExpansion';

  const circleColliders: CircleCollider[] = [];
  const boxColliders: BoxCollider[] = [];
  const glowMaterials: THREE.MeshStandardMaterial[] = [];
  const extraLightAnchors: THREE.Vector3[] = [];
  const steamSprites: Array<{ sprite: THREE.Sprite; baseY: number; phase: number }> = [];

  // Shared PBR materials
  const vermilionMat = new THREE.MeshStandardMaterial({
    map: textures.vermilionLacquer.map,
    normalMap: textures.vermilionLacquer.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: textures.vermilionLacquer.roughnessMap,
    roughness: 0.54,
  });
  const cedarMat = new THREE.MeshStandardMaterial({
    map: textures.cedarTimber.map,
    normalMap: textures.cedarTimber.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: textures.cedarTimber.roughnessMap,
    roughness: 0.84,
  });
  const darkTimberMat = new THREE.MeshStandardMaterial({
    map: textures.cedarTimber.map,
    normalMap: textures.cedarTimber.normalMap,
    color: new THREE.Color('#5f4f44'),
    roughness: 0.86,
  });
  const mossyGraniteMat = new THREE.MeshStandardMaterial({
    map: textures.mossyGranite.map,
    normalMap: textures.mossyGranite.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.mossyGranite.roughnessMap,
    roughness: 0.9,
  });
  const darkStoneMat = new THREE.MeshStandardMaterial({
    map: textures.darkStone.map,
    normalMap: textures.darkStone.normalMap,
    roughnessMap: textures.darkStone.roughnessMap,
    roughness: 0.86,
  });
  const roofTileMat = new THREE.MeshStandardMaterial({
    map: textures.roofTiles.map,
    normalMap: textures.roofTiles.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: textures.roofTiles.roughnessMap,
    roughness: 0.6,
    metalness: 0.08,
  });
  const plasterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#dcd6c8'),
    roughness: 0.92,
  });
  const tatamiMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#b8ac7a'),
    roughness: 0.92,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#cfa84e'),
    roughness: 0.32,
    metalness: 0.86,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#6f684e'),
    roughness: 0.42,
    metalness: 0.78,
  });
  const redClothMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#b6251d'),
    roughness: 0.88,
  });
  const indigoClothMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#20334f'),
    roughness: 0.88,
    side: THREE.DoubleSide,
  });
  const warmGlowMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#fff2d4'),
    emissive: new THREE.Color('#ffaa42'),
    emissiveIntensity: 0.9,
    roughness: 0.78,
  });
  glowMaterials.push(warmGlowMat);

  const onsenWaterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3e8d84'),
    emissive: new THREE.Color('#143836'),
    emissiveIntensity: 0.38,
    roughness: 0.42,
    metalness: 0.08,
    transparent: true,
    opacity: 0.88,
  });

  const steamTex = createSteamTexture();

  const addSteamCluster = (x: number, y: number, z: number, count: number, spread: number) => {
    for (let i = 0; i < count; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: steamTex,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        })
      );
      const sx = x + Math.cos(i * 2.1) * spread;
      const sz = z + Math.sin(i * 2.1) * spread;
      sp.position.set(sx, y + (i % 3) * 0.6, sz);
      sp.scale.set(3.2, 2.8, 1);
      group.add(sp);
      steamSprites.push({ sprite: sp, baseY: y + 0.5, phase: i * 1.37 });
    }
  };

  // =========================================================================
  // 1. SOUTH DISTRICT — MONZEN-MACHI MOUNTAIN VILLAGE (z = 54..106)
  // =========================================================================
  // 1a. Enterable Tea & Soba Inn (Chaya) at (-14.5, VILLAGE_Y, 68), facing +X (rotY = +PI/2)
  {
    const bx = -14.5;
    const by = VILLAGE_Y;
    const bz = 68.0;
    const rotY = Math.PI / 2;
    const bGroup = new THREE.Group();
    bGroup.position.set(bx, by, bz);
    bGroup.rotation.y = rotY;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.9, 8.2), mossyGraniteMat);
    plinth.position.y = 0.05;
    bGroup.add(plinth);

    const room = buildHollowEnterableRoom({
      id: 'village-tea-inn',
      label: 'Mountain Tea & Soba Inn',
      worldX: bx,
      worldY: by,
      worldZ: bz,
      rotY,
      width: 9.6,
      depth: 7.2,
      wallHeight: 3.4,
      floorOffsetY: 0.52,
      doorWidth: 2.4,
      doorHeight: 2.35,
      wallMat: plasterMat,
      frameMat: darkTimberMat,
      doorMat: warmGlowMat,
      floorMat: tatamiMat,
      ceilingMat: cedarMat,
      doorManager,
      boxColliders,
      rampLength: 1.5,
    });
    bGroup.add(room);

    // Gabled dark-tiled village inn roof
    const roof = createPitchedRoof(11.6, 9.2, 2.5, roofTileMat, plasterMat);
    roof.position.y = 3.92;
    bGroup.add(roof);

    // Interior furnishings: 2 low chabudai tea tables, red zabuton cushions, ceramic teapots, & andon lantern
    for (const tx of [-2.2, 2.2]) {
      const table = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.42, 1.15), darkTimberMat);
      table.position.set(tx, 0.75, -0.8);
      bGroup.add(table);
      const pot = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), darkStoneMat);
      pot.position.set(tx, 1.04, -0.8);
      bGroup.add(pot);
      for (const cz of [-1.65, 0.05]) {
        const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.1, 0.68), redClothMat);
        cushion.position.set(tx, 0.59, cz);
        bGroup.add(cushion);
      }
    }
    const andon = createAndonLantern(darkTimberMat, warmGlowMat);
    andon.position.set(0, 0.54, -2.5);
    bGroup.add(andon);

    // Hanging indigo noren curtain & welcoming entrance steps + chochin lanterns
    for (let n = -1; n <= 1; n++) {
      const noren = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 0.72), indigoClothMat);
      noren.position.set(n * 0.74, 2.62, 3.78);
      bGroup.add(noren);
    }
    addEntrancePorchAndSteps(bGroup, 3.6, 2.5, 0.52, cedarMat, darkTimberMat, roofTileMat, warmGlowMat);

    group.add(bGroup);
    extraLightAnchors.push(new THREE.Vector3(bx, by + 2.3, bz));
  }

  // 1b. Enterable Omamori Charm & Calligraphy Shop (Juyosho) at (+14.5, VILLAGE_Y, 68), facing -X
  {
    const bx = 14.5;
    const by = VILLAGE_Y;
    const bz = 68.0;
    const rotY = -Math.PI / 2;
    const bGroup = new THREE.Group();
    bGroup.position.set(bx, by, bz);
    bGroup.rotation.y = rotY;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.9, 7.6), mossyGraniteMat);
    plinth.position.y = 0.05;
    bGroup.add(plinth);

    const room = buildHollowEnterableRoom({
      id: 'village-omamori-shop',
      label: 'Omamori & Calligraphy Shop',
      worldX: bx,
      worldY: by,
      worldZ: bz,
      rotY,
      width: 8.8,
      depth: 6.6,
      wallHeight: 3.3,
      floorOffsetY: 0.52,
      doorWidth: 2.3,
      doorHeight: 2.3,
      wallMat: darkTimberMat,
      frameMat: vermilionMat,
      doorMat: warmGlowMat,
      floorMat: cedarMat,
      ceilingMat: darkTimberMat,
      doorManager,
      boxColliders,
      rampLength: 1.5,
    });
    bGroup.add(room);

    const roof = createPitchedRoof(10.8, 8.6, 2.4, roofTileMat, plasterMat);
    roof.position.y = 3.82;
    bGroup.add(roof);

    // Interior: wooden display counter, colorful omamori lucky charms, & glowing lanterns
    const counter = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.95, 0.85), cedarMat);
    counter.position.set(0, 1.0, -1.65);
    bGroup.add(counter);

    const charmCols = ['#d43428', '#e5a93c', '#2e6b4f', '#3d5ea8', '#d97fa0'];
    for (let i = 0; i < 10; i++) {
      const charm = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.36, 0.08),
        new THREE.MeshStandardMaterial({ color: charmCols[i % charmCols.length], roughness: 0.7 })
      );
      charm.position.set(lerp(-2.3, 2.3, i / 9), 1.66, -1.65);
      bGroup.add(charm);
    }
    const andon = createAndonLantern(darkTimberMat, warmGlowMat);
    andon.position.set(-2.9, 0.54, -2.0);
    bGroup.add(andon);
    addEntrancePorchAndSteps(bGroup, 3.3, 2.4, 0.52, cedarMat, vermilionMat, roofTileMat, warmGlowMat);

    group.add(bGroup);
    extraLightAnchors.push(new THREE.Vector3(bx, by + 2.3, bz));
  }

  // 1c. Enterable Village Cypress Bathhouse (Onsen-ya) at (-15.0, VILLAGE_Y, 90), facing +X
  {
    const bx = -15.0;
    const by = VILLAGE_Y;
    const bz = 90.0;
    const rotY = Math.PI / 2;
    const bGroup = new THREE.Group();
    bGroup.position.set(bx, by, bz);
    bGroup.rotation.y = rotY;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.9, 8.4), darkStoneMat);
    plinth.position.y = 0.05;
    bGroup.add(plinth);

    const room = buildHollowEnterableRoom({
      id: 'village-bathhouse',
      label: 'Hinoki Cypress Bathhouse',
      worldX: bx,
      worldY: by,
      worldZ: bz,
      rotY,
      width: 9.4,
      depth: 7.4,
      wallHeight: 3.5,
      floorOffsetY: 0.52,
      doorWidth: 2.3,
      doorHeight: 2.3,
      wallMat: cedarMat,
      frameMat: darkTimberMat,
      doorMat: warmGlowMat,
      floorMat: darkStoneMat,
      ceilingMat: cedarMat,
      doorManager,
      boxColliders,
      rampLength: 1.5,
    });
    bGroup.add(room);

    const roof = createPitchedRoof(11.4, 9.4, 2.5, roofTileMat, plasterMat);
    roof.position.y = 4.02;
    bGroup.add(roof);

    // Indoor steaming Hinoki cypress soaking tub!
    const tubWall = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.72, 3.2), cedarMat);
    tubWall.position.set(0, 0.88, -1.35);
    bGroup.add(tubWall);
    const tubWater = new THREE.Mesh(new THREE.PlaneGeometry(4.3, 2.7), onsenWaterMat);
    tubWater.rotation.x = -Math.PI / 2;
    tubWater.position.set(0, 1.25, -1.35);
    bGroup.add(tubWater);

    // Wooden bath buckets (oke) & andon
    for (const sx of [-2.8, 2.8]) {
      const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.22, 10), cedarMat);
      bucket.position.set(sx, 0.65, 1.2);
      bGroup.add(bucket);
    }
    const andon = createAndonLantern(darkTimberMat, warmGlowMat);
    andon.position.set(3.2, 0.54, -2.2);
    bGroup.add(andon);
    addEntrancePorchAndSteps(bGroup, 3.7, 2.4, 0.52, cedarMat, darkTimberMat, roofTileMat, warmGlowMat);

    group.add(bGroup);
    addSteamCluster(bx - 1.2, by + 1.4, bz, 3, 1.0);
    extraLightAnchors.push(new THREE.Vector3(bx, by + 2.4, bz));
  }

  // 1d. Village Square Stone Well (Ido) at (0, VILLAGE_Y, 81) & Kabukimon Entrance Gate at (0, VILLAGE_Y, 103)
  {
    const well = new THREE.Group();
    well.position.set(0, VILLAGE_Y, 81.0);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 0.95, 12), mossyGraniteMat);
    rim.position.y = 0.45;
    well.add(rim);
    const wWater = new THREE.Mesh(new THREE.CircleGeometry(0.88, 12), onsenWaterMat);
    wWater.rotation.x = -Math.PI / 2;
    wWater.position.y = 0.72;
    well.add(wWater);
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.5, 0.16), darkTimberMat);
      p.position.set(s * 1.15, 1.25, 0);
      well.add(p);
    }
    const wRoof = createPitchedRoof(3.2, 2.2, 0.95, roofTileMat, darkTimberMat);
    wRoof.position.y = 2.45;
    well.add(wRoof);
    group.add(well);
    circleColliders.push({ x: 0, z: 81.0, radius: 1.45 });

    // Welcoming Wooden Kabukimon Village Gate at z = 103
    const gate = new THREE.Group();
    gate.position.set(0, VILLAGE_Y, 103.0);
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 5.2, 12), darkTimberMat);
      post.position.set(s * 3.4, 2.4, 0);
      post.castShadow = true;
      gate.add(post);
      circleColliders.push({ x: s * 3.4, z: 103.0, radius: 0.55 });
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.48, 0.48), darkTimberMat);
    lintel.position.y = 4.65;
    const gRoof = createPitchedRoof(9.4, 2.2, 1.15, roofTileMat, darkTimberMat);
    gRoof.position.y = 4.95;
    gate.add(lintel, gRoof);
    group.add(gate);
  }

  // =========================================================================
  // 2. WEST DISTRICT — STEAMING HOT SPRINGS (ROTENBURO) & ENTERABLE HERMITAGE (SŌAN)
  // =========================================================================
  // 2a. Steaming Outdoor Mineral Hot Springs at (-56, ONSEN_Y, 20)
  {
    const onsenGroup = new THREE.Group();
    onsenGroup.position.set(-56.0, ONSEN_Y, 20.0);

    const pool1 = new THREE.Mesh(new THREE.CircleGeometry(4.8, 24), onsenWaterMat);
    pool1.rotation.x = -Math.PI / 2;
    pool1.position.set(0, 0.06, 0);
    onsenGroup.add(pool1);

    const pool2 = new THREE.Mesh(new THREE.CircleGeometry(3.2, 20), onsenWaterMat);
    pool2.rotation.x = -Math.PI / 2;
    pool2.position.set(-4.2, 0.32, 3.8);
    onsenGroup.add(pool2);

    // Mossy volcanic rocks ringing both mineral pools
    const rockGeo = new THREE.DodecahedronGeometry(0.95, 1);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const r = new THREE.Mesh(rockGeo, darkStoneMat);
      r.position.set(Math.cos(a) * 5.0, 0.25, Math.sin(a) * 4.8);
      r.scale.set(1.0 + (i % 3) * 0.3, 0.55 + (i % 2) * 0.25, 0.95);
      onsenGroup.add(r);
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = new THREE.Mesh(rockGeo, darkStoneMat);
      r.position.set(-4.2 + Math.cos(a) * 3.35, 0.42, 3.8 + Math.sin(a) * 3.25);
      r.scale.set(0.85 + (i % 3) * 0.22, 0.52 + (i % 2) * 0.2, 0.85);
      onsenGroup.add(r);
    }

    // Bamboo privacy fence (Takegaki) on the north-east edge
    const fence = new THREE.Mesh(new THREE.BoxGeometry(9.0, 2.2, 0.16), cedarMat);
    fence.position.set(0, 1.1, -6.8);
    onsenGroup.add(fence);

    group.add(onsenGroup);
    addSteamCluster(-56.0, ONSEN_Y + 0.35, 20.0, 6, 3.2);
    extraLightAnchors.push(new THREE.Vector3(-56.0, ONSEN_Y + 2.2, 16.0));
  }

  // 2b. Enterable Zen Monk's Hermitage (Sōan) at (-60, HERMITAGE_Y, -2), facing +Z (rotY = 0)
  {
    const bx = -60.0;
    const by = HERMITAGE_Y;
    const bz = -2.0;
    const bGroup = new THREE.Group();
    bGroup.position.set(bx, by, bz);

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.9, 7.6), mossyGraniteMat);
    plinth.position.y = 0.05;
    bGroup.add(plinth);

    const room = buildHollowEnterableRoom({
      id: 'west-zen-hermitage',
      label: "Zen Monk's Hermitage (Sōan)",
      worldX: bx,
      worldY: by,
      worldZ: bz,
      rotY: 0,
      width: 8.2,
      depth: 6.6,
      wallHeight: 3.25,
      floorOffsetY: 0.52,
      doorWidth: 2.2,
      doorHeight: 2.25,
      wallMat: plasterMat,
      frameMat: darkTimberMat,
      doorMat: warmGlowMat,
      floorMat: tatamiMat,
      ceilingMat: cedarMat,
      doorManager,
      boxColliders,
      rampLength: 1.5,
    });
    bGroup.add(room);

    const roof = createPitchedRoof(10.6, 8.8, 2.55, roofTileMat, plasterMat);
    roof.position.y = 3.78;
    bGroup.add(roof);

    // Interior: Low calligraphy desk, scroll, zabuton meditation cushion, & warm andon
    const desk = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.42, 0.95), darkTimberMat);
    desk.position.set(0, 0.75, -1.4);
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.12, 0.75), indigoClothMat);
    cushion.position.set(0, 0.6, -0.35);
    const scroll = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.45), plasterMat);
    scroll.position.set(0, 2.0, -3.12);
    const andon = createAndonLantern(darkTimberMat, warmGlowMat);
    andon.position.set(2.4, 0.54, -2.0);
    bGroup.add(desk, cushion, scroll, andon);
    addEntrancePorchAndSteps(bGroup, 3.3, 2.3, 0.52, cedarMat, darkTimberMat, roofTileMat, warmGlowMat);

    group.add(bGroup);
    extraLightAnchors.push(new THREE.Vector3(bx, by + 2.2, bz));
  }

  // 2c. Mossy Stone Jizō Guardian Statues with red bibs lining the West Onsen Trail
  {
    const jizoCoords = [
      [-28, 13.5], [-33, 14.5], [-38, 16.0], [-43, 17.8], [-48, 19.0],
      [-56, 11.0], [-57, 7.0], [-54.5, 4.5],
    ];
    for (const [jx, jz] of jizoCoords) {
      const jy = getTerrainHeight(jx, jz);
      const jizo = new THREE.Group();
      jizo.position.set(jx, jy, jz);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.45, 0.55), mossyGraniteMat);
      base.position.y = 0.15;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.65, 8), mossyGraniteMat);
      body.position.y = 0.68;
      const bib = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.26, 4), redClothMat);
      bib.position.set(0, 0.85, 0.12);
      bib.rotation.x = 0.35;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 8), mossyGraniteMat);
      head.position.y = 1.12;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.155, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), redClothMat);
      cap.position.y = 1.15;
      jizo.add(base, body, bib, head, cap);
      group.add(jizo);
    }
  }

  // =========================================================================
  // 3. EAST DISTRICT — ENTERABLE TREASURE HALL, ZEN GARDEN & BELL TOWER
  // =========================================================================
  // 3a. Enterable Sacred Treasure & Scroll Hall (Hōmotsuden) at (+58, TREASURE_Y, -22), facing -X
  {
    const bx = 58.0;
    const by = TREASURE_Y;
    const bz = -22.0;
    const rotY = -Math.PI / 2;
    const bGroup = new THREE.Group();
    bGroup.position.set(bx, by, bz);
    bGroup.rotation.y = rotY;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(11.4, 1.1, 8.8), darkStoneMat);
    plinth.position.y = 0.1;
    bGroup.add(plinth);

    const room = buildHollowEnterableRoom({
      id: 'east-treasure-hall',
      label: 'Sacred Treasure Hall (Hōmotsuden)',
      worldX: bx,
      worldY: by,
      worldZ: bz,
      rotY,
      width: 10.2,
      depth: 7.6,
      wallHeight: 3.75,
      floorOffsetY: 0.65,
      doorWidth: 2.5,
      doorHeight: 2.45,
      wallMat: plasterMat,
      frameMat: darkTimberMat,
      doorMat: darkTimberMat,
      floorMat: cedarMat,
      ceilingMat: darkTimberMat,
      doorManager,
      boxColliders,
      rampLength: 1.7,
    });
    bGroup.add(room);

    const roof = createPitchedRoof(12.6, 10.0, 2.8, roofTileMat, plasterMat);
    roof.position.y = 4.4;
    bGroup.add(roof);

    // Interior: Red-velvet relic pedestal holding a Ceremonial Katana & Golden Sacred Mirror
    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.95, 1.35), darkTimberMat);
    pedestal.position.set(0, 1.12, -1.6);
    const cloth = new THREE.Mesh(new THREE.BoxGeometry(3.48, 0.08, 1.42), redClothMat);
    cloth.position.set(0, 1.62, -1.6);
    bGroup.add(pedestal, cloth);

    // Ceremonial Katana blade on twin wooden rests
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.06, 0.04),
      new THREE.MeshStandardMaterial({ color: '#e6ecf2', roughness: 0.12, metalness: 0.95 })
    );
    blade.position.set(-0.6, 1.98, -1.6);
    const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, 0.07), goldMat);
    hilt.position.set(0.48, 1.98, -1.6);
    // Golden mirror relic
    const relicMirror = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.06, 20), goldMat);
    relicMirror.rotation.x = Math.PI / 2;
    relicMirror.position.set(1.15, 2.08, -1.6);
    bGroup.add(blade, hilt, relicMirror);

    for (const sx of [-3.4, 3.4]) {
      const andon = createAndonLantern(darkTimberMat, warmGlowMat);
      andon.position.set(sx, 0.67, -2.2);
      bGroup.add(andon);
    }
    addEntrancePorchAndSteps(bGroup, 3.8, 2.6, 0.65, cedarMat, darkTimberMat, roofTileMat, warmGlowMat);

    group.add(bGroup);
    extraLightAnchors.push(new THREE.Vector3(bx, by + 2.6, bz));
  }

  // 3b. Walled Zen Dry Rock Garden (Karesansui) at (+56, ZEN_Y, 4)
  {
    const zg = new THREE.Group();
    zg.position.set(56.0, ZEN_Y, 4.0);

    // Deep stone terrace foundation embedding the walled Zen garden solidly into the slope
    const zgFoundation = new THREE.Mesh(new THREE.BoxGeometry(15.0, 2.6, 15.0), mossyGraniteMat);
    zgFoundation.position.set(0, -1.28, 0);
    zgFoundation.receiveShadow = true;
    zg.add(zgFoundation);

    // Low perimeter plaster wall with north entrance opening + accurate BoxColliders
    const addWall = (x: number, z: number, w: number, d: number) => {
      const wMesh = new THREE.Mesh(new THREE.BoxGeometry(w, 1.65, d), plasterMat);
      wMesh.position.set(x, 0.82, z);
      wMesh.castShadow = true;
      wMesh.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.25, 0.22, d + 0.25), roofTileMat);
      cap.position.set(x, 1.72, z);
      zg.add(wMesh, cap);
      boxColliders.push({
        minX: 56.0 + x - w * 0.5,
        maxX: 56.0 + x + w * 0.5,
        minZ: 4.0 + z - d * 0.5,
        maxZ: 4.0 + z + d * 0.5,
      });
    };
    addWall(0, 7.2, 14.4, 0.35);
    addWall(-7.2, 0, 0.35, 14.4);
    addWall(7.2, 0, 0.35, 14.4);
    addWall(-4.5, -7.2, 5.4, 0.35);
    addWall(4.5, -7.2, 5.4, 0.35);

    // Curated Zen boulder islands rising from raked pale gravel
    const zenRocks = [
      { x: -2.4, z: 1.2, sx: 1.8, sy: 1.35, sz: 1.4 },
      { x: -0.6, z: 2.1, sx: 0.9, sy: 0.72, sz: 0.85 },
      { x: 2.8, z: -1.4, sx: 1.5, sy: 1.6, sz: 1.3 },
      { x: 1.2, z: 3.4, sx: 1.1, sy: 0.85, sz: 1.0 },
    ];
    const rockGeo = new THREE.DodecahedronGeometry(1.0, 1);
    for (const r of zenRocks) {
      const m = new THREE.Mesh(rockGeo, mossyGraniteMat);
      m.position.set(r.x, r.sy * 0.45, r.z);
      m.scale.set(r.sx, r.sy, r.sz);
      m.castShadow = true;
      zg.add(m);
    }

    // Wooden viewing bench along the north entrance
    const deck = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.35, 1.8), cedarMat);
    deck.position.set(0, 0.18, -5.6);
    zg.add(deck);
    group.add(zg);
  }

  // 3c. Mountain Bell Tower (Shōrō) at (+52, BELL_Y, -46)
  {
    const bg = new THREE.Group();
    bg.position.set(52.0, BELL_Y, -46.0);

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(5.8, 3.4, 5.8), mossyGraniteMat);
    plinth.position.y = -0.55;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    bg.add(plinth);

    // 4 heavy timber belfry columns
    for (const sx of [-1.85, 1.85]) {
      for (const sz of [-1.85, 1.85]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 4.2, 10), darkTimberMat);
        col.position.set(sx, 3.15, sz);
        col.castShadow = true;
        bg.add(col);
      }
    }

    const roof = createPitchedRoof(7.8, 7.8, 2.4, roofTileMat, plasterMat);
    roof.position.y = 5.15;
    bg.add(roof);

    // Massive patinated bronze temple bell (Bonshō) + wooden striker beam (Shumoku)
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.86, 1.95, 18), bronzeMat);
    bell.position.set(0, 3.1, 0);
    bell.castShadow = true;
    const bellCap = new THREE.Mesh(new THREE.SphereGeometry(0.68, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), bronzeMat);
    bellCap.position.set(0, 4.05, 0);
    const striker = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 3.4, 10), cedarMat);
    striker.rotation.z = Math.PI / 2;
    striker.position.set(2.15, 2.55, 0);
    bg.add(bell, bellCap, striker);

    group.add(bg);
    boxColliders.push({ minX: 49.0, maxX: 55.0, minZ: -49.0, maxZ: -43.0 });
  }

  // =========================================================================
  // 4. FAR NORTH — ALPINE SKY-STAIRCASE & ENTERABLE INNER SANCTUARY (HONDEN)
  // =========================================================================
  // 4a. 42-Step Alpine Sky-Staircase climbing from Summit (z=-64.5) to Cloud Peak (z=-88.5)
  {
    const skySteps = 42;
    const stepGeo = new THREE.BoxGeometry(3.6, 0.55, 0.68);
    const stepInst = new THREE.InstancedMesh(stepGeo, mossyGraniteMat, skySteps);
    stepInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < skySteps; i++) {
      const z = lerp(SKY_STAIR_Z_START, SKY_STAIR_Z_END, i / (skySteps - 1));
      const y = getSkyStairElevation(z);
      dummy.position.set(0, y - 0.24, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stepInst.setMatrixAt(i, dummy.matrix);
    }
    stepInst.instanceMatrix.needsUpdate = true;
    group.add(stepInst);

    // Cloud-Peak Vermilion Torii Gate at (0, PEAK_Y, -90.0)
    const pTorii = new THREE.Group();
    pTorii.position.set(0, PEAK_Y, -90.0);
    for (const s of [-1, 1]) {
      const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 6.6, 14), vermilionMat);
      pil.position.set(s * 2.7, 3.2, 0);
      pil.castShadow = true;
      pTorii.add(pil);
      circleColliders.push({ x: s * 2.7, z: -90.0, radius: 0.5 });
    }
    const nuki = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.36, 0.3), vermilionMat);
    nuki.position.y = 5.2;
    const kasagi = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.48, 0.55), vermilionMat);
    kasagi.position.y = 6.35;
    pTorii.add(nuki, kasagi);
    group.add(pTorii);
  }

  // 4b. Enterable Cloud-Peak Inner Sanctuary (Honden — Holy of Holies) at (0, PEAK_Y, -108.5)
  {
    const bx = 0;
    const by = PEAK_Y;
    const bz = -108.5;
    const bGroup = new THREE.Group();
    bGroup.position.set(bx, by, bz);

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(15.2, 1.8, 11.4), mossyGraniteMat);
    plinth.position.y = 0.05;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    bGroup.add(plinth);

    const room = buildHollowEnterableRoom({
      id: 'peak-honden-sanctuary',
      label: 'Cloud-Peak Inner Sanctuary (Honden)',
      worldX: bx,
      worldY: by,
      worldZ: bz,
      rotY: 0,
      width: 12.4,
      depth: 8.6,
      wallHeight: 4.3,
      floorOffsetY: 1.0,
      doorWidth: 3.0,
      doorHeight: 2.75,
      wallMat: vermilionMat,
      frameMat: goldMat,
      doorMat: warmGlowMat,
      floorMat: tatamiMat,
      ceilingMat: darkTimberMat,
      doorManager,
      boxColliders,
      rampLength: 2.2,
    });
    bGroup.add(room);

    // Wooden entrance stairs up to Honden doorway
    for (let i = 0; i < 4; i++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.24, 0.52), cedarMat);
      st.position.set(0, 0.14 + i * 0.24, 6.2 - i * 0.48);
      bGroup.add(st);
    }

    // Grand double-eaved dark-tiled Honden roof with golden chigi roof finials
    const roof = createPitchedRoof(16.4, 12.2, 3.8, roofTileMat, plasterMat);
    roof.position.y = 5.3;
    bGroup.add(roof);
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.55, 0.62), goldMat);
    ridge.position.y = 9.0;
    bGroup.add(ridge);

    // Grand Luminous Goshintai Golden Altar inside the Honden!
    const altarBase = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.5, 2.4), darkTimberMat);
    altarBase.position.set(0, 1.25, -2.5);
    const goshintai = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.2, 1.4), goldMat);
    goshintai.position.set(0, 2.5, -2.7);
    const sacredMirror = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.08, 24), warmGlowMat);
    sacredMirror.rotation.x = Math.PI / 2;
    sacredMirror.position.set(0, 2.65, -1.95);
    bGroup.add(altarBase, goshintai, sacredMirror);

    for (const sx of [-4.0, -2.0, 2.0, 4.0]) {
      const andon = createAndonLantern(vermilionMat, warmGlowMat);
      andon.position.set(sx, 1.02, -2.2);
      bGroup.add(andon);
    }

    group.add(bGroup);
    extraLightAnchors.push(new THREE.Vector3(bx, by + 3.0, bz));
  }

  // =========================================================================
  // 5. CONNECTING STONE PAVERS ACROSS ALL NEW DISTRICTS
  // =========================================================================
  {
    const rand = mulberry32(9912);
    const pavers: Array<{ x: number; y: number; z: number; sx: number; sz: number }> = [];
    // South Village Avenue flagstones (z = 46..102)
    for (let z = 46.5; z <= 101.5; z += 1.6) {
      pavers.push({ x: 0, y: getPathElevation(z), z, sx: 3.4, sz: 1.28 });
    }
    // West Onsen Trail stepping stones (-24..-53)
    for (let x = -24.0; x >= -52.5; x -= 1.4) {
      const z = getWestOnsenTrailCenterZ(x);
      pavers.push({ x, y: getWestOnsenTrailElevation(x), z, sx: 1.05, sz: 1.15 });
    }
    // East Treasure Trail stepping stones (+30..+55)
    for (let x = 30.0; x <= 55.0; x += 1.4) {
      const z = getEastTreasureTrailCenterZ(x);
      pavers.push({ x, y: getEastTreasureTrailElevation(x), z, sx: 1.05, sz: 1.15 });
    }

    const pGeo = new THREE.BoxGeometry(1, 0.16, 1);
    const pInst = new THREE.InstancedMesh(pGeo, mossyGraniteMat, pavers.length);
    pInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    pavers.forEach((p, idx) => {
      dummy.position.set(p.x, p.y - 0.04, p.z);
      dummy.rotation.set(0, (rand() - 0.5) * 0.04, 0);
      dummy.scale.set(p.sx, 1, p.sz);
      dummy.updateMatrix();
      pInst.setMatrixAt(idx, dummy.matrix);
    });
    pInst.instanceMatrix.needsUpdate = true;
    group.add(pInst);
  }

  const update = (time: number) => {
    for (const s of steamSprites) {
      const cycle = (time * 0.28 + s.phase) % 1;
      s.sprite.position.y = s.baseY + cycle * 2.4;
      const mat = s.sprite.material as THREE.SpriteMaterial;
      mat.opacity = Math.sin(cycle * Math.PI) * 0.36;
      const scale = 2.6 + cycle * 1.8;
      s.sprite.scale.set(scale, scale * 0.85, 1);
    }
  };

  return {
    group,
    circleColliders,
    boxColliders,
    glowMaterials,
    extraLightAnchors,
    update,
  };
}

function createAndonLantern(frameMat: THREE.Material, glowMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.42), frameMat);
  base.position.y = 0.06;
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.72, 0.32), glowMat);
  core.position.y = 0.48;
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.46), frameMat);
  cap.position.y = 0.88;
  g.add(base, core, cap);
  return g;
}

function addEntrancePorchAndSteps(
  parent: THREE.Group,
  frontWallZ: number,
  doorWidth: number,
  floorY: number,
  stepMat: THREE.Material,
  postMat: THREE.Material,
  roofMat: THREE.Material,
  glowMat: THREE.Material
): void {
  // Two solid entrance steps leading smoothly up to the doorway
  for (let i = 0; i < 2; i++) {
    const sy = ((i + 1) / 2) * floorY * 0.85;
    const step = new THREE.Mesh(new THREE.BoxGeometry(doorWidth + 0.5, 0.22, 0.58), stepMat);
    step.position.set(0, sy - 0.1, frontWallZ + 1.05 - i * 0.52);
    step.receiveShadow = true;
    parent.add(step);
  }

  // Overhanging wooden entrance canopy (Hisashi) with twin slender columns & glowing Chōchin lanterns
  const halfSpan = doorWidth * 0.5 + 0.45;
  const canopyY = floorY + 2.55;
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(doorWidth + 1.4, 0.14, 1.45), roofMat);
  canopy.position.set(0, canopyY, frontWallZ + 0.68);
  canopy.rotation.x = 0.22;
  canopy.castShadow = true;
  parent.add(canopy);

  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.095, canopyY - 0.1, 8), postMat);
    post.position.set(side * halfSpan, (canopyY - 0.1) * 0.5, frontWallZ + 1.18);
    post.castShadow = true;
    parent.add(post);

    const chochin = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), glowMat);
    chochin.scale.set(0.85, 1.32, 0.85);
    chochin.position.set(side * halfSpan, canopyY - 0.52, frontWallZ + 1.18);
    parent.add(chochin);
  }
}

function createPitchedRoof(
  width: number,
  depth: number,
  height: number,
  roofMat: THREE.Material,
  gableMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const halfD = depth * 0.5;
  const slopeLen = Math.hypot(halfD, height);
  const angle = Math.atan2(height, halfD);

  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(width, 0.18, slopeLen + 0.3), roofMat);
    panel.position.set(0, height * 0.5, side * halfD * 0.5);
    panel.rotation.x = side * angle;
    panel.castShadow = true;
    panel.receiveShadow = true;
    g.add(panel);

    // Decorative underside eave fascia beam
    const eaveBeam = new THREE.Mesh(new THREE.BoxGeometry(width - 0.2, 0.14, 0.14), gableMat);
    eaveBeam.position.set(0, -0.02, side * (halfD - 0.12));
    g.add(eaveBeam);
  }

  // Solid attic/frieze box sealing the wall-to-roof seam cleanly from every angle
  const frieze = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(1.2, width - 1.35), 0.62, Math.max(1.2, depth - 1.45)),
    gableMat
  );
  frieze.position.y = 0.12;
  g.add(frieze);

  // Gable end triangles
  const shape = new THREE.Shape();
  shape.moveTo(-halfD, 0);
  shape.lineTo(halfD, 0);
  shape.lineTo(0, height);
  shape.closePath();
  const gableGeo = new THREE.ShapeGeometry(shape);
  for (const side of [-1, 1]) {
    const gable = new THREE.Mesh(gableGeo, gableMat);
    gable.rotation.y = side * (Math.PI / 2);
    gable.position.x = side * (width * 0.5 - 0.55);
    g.add(gable);
  }

  // Ridge beam + decorative end tiles (Onigawara)
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, 0.36, 0.38), roofMat);
  ridge.position.y = height + 0.08;
  g.add(ridge);

  for (const side of [-1, 1]) {
    const oni = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.52, 0.44), roofMat);
    oni.position.set(side * (width * 0.5 + 0.18), height + 0.16, 0);
    g.add(oni);
  }

  return g;
}

function createSteamTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(240, 248, 252, 0.65)');
  grad.addColorStop(0.5, 'rgba(225, 238, 245, 0.25)');
  grad.addColorStop(1, 'rgba(225, 238, 245, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
