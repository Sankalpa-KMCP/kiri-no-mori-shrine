import * as pc from 'playcanvas';
import { BoxCollider, Vec3Like } from '../types';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { SpatialHashGrid } from './SpatialHash';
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
} from './TerrainMath';
import { clamp, lerp, mulberry32 } from '../utils/Noise';

export interface InteractiveDoor {
  pos: Vec3Like;
  label: string;
  isOpen: () => boolean;
  toggle: (onSlide?: () => void) => void;
}

export interface ArchitectureSystem {
  door: InteractiveDoor;
  update: (dt: number, camPos: Vec3Like, shrineGlow: number, onAutoSlide?: () => void) => void;
}

/**
 * Builds handcrafted visual-parity Japanese shrine architecture in PlayCanvas:
 * - Grand Entrance Torii with gold-bordered 霧の森神社 plaque
 * - 14 Senbon Torii gates along the S-curve mossy granite staircase + flagstone sandō
 * - Arched Vermilion Bridge (Taikobashi) with curved deck, handrails, bronze giboshi, and pilings
 * - Enterable Haiden Pavilion with veranda, balustrades, overhanging irimoya roof & rafters,
 *   hanging bronze suzu bell, shimenawa & shide, saisen-bako, chōchin lanterns, full tatami altar
 *   interior, and interactive sliding lattice doors.
 */
export function buildShrineArchitecture(
  app: pc.Application,
  textures: ProceduralTextureLibrary,
  registry: ResourceRegistry,
  spatialHash: SpatialHashGrid
): ArchitectureSystem {
  const device = app.graphicsDevice;
  const rand = mulberry32(4242);

  const makePbr = (
    set: { map: pc.Texture; normalMap: pc.Texture; roughnessMap: pc.Texture },
    opts: { diffuse?: pc.Color; tiling?: pc.Vec2; gloss?: number; metalness?: number } = {}
  ) => {
    const m = registry.trackMaterial(new pc.StandardMaterial());
    m.diffuseMap = set.map;
    m.normalMap = set.normalMap;
    m.glossMap = set.roughnessMap;
    m.glossInvert = true;
    m.gloss = opts.gloss ?? 0.9;
    m.useMetalness = true;
    m.metalness = opts.metalness ?? 0.04;
    if (opts.diffuse) m.diffuse = opts.diffuse;
    if (opts.tiling) {
      m.diffuseMapTiling = opts.tiling;
      m.normalMapTiling = opts.tiling;
      m.glossMapTiling = opts.tiling;
    }
    m.update();
    return m;
  };

  const vermilionMat = makePbr(textures.vermilionLacquer, { gloss: 0.65 });
  const cedarMat = makePbr(textures.cedarTimber);
  const darkTimberMat = makePbr(textures.cedarTimber, { diffuse: new pc.Color(0.42, 0.35, 0.30) });
  const graniteMat = makePbr(textures.mossyGranite);
  const darkStoneMat = makePbr(textures.darkStone);
  const roofTileMat = makePbr(textures.roofTiles, { tiling: new pc.Vec2(3, 2), metalness: 0.08 });

  const blackLacquerMat = registry.trackMaterial(new pc.StandardMaterial());
  blackLacquerMat.diffuse = new pc.Color(0.1, 0.1, 0.11);
  blackLacquerMat.gloss = 0.64;
  blackLacquerMat.update();

  const bronzeMat = registry.trackMaterial(new pc.StandardMaterial());
  bronzeMat.diffuse = new pc.Color(0.56, 0.46, 0.26);
  bronzeMat.useMetalness = true;
  bronzeMat.metalness = 0.82;
  bronzeMat.gloss = 0.62;
  bronzeMat.update();

  const agedGoldMat = registry.trackMaterial(new pc.StandardMaterial());
  agedGoldMat.diffuse = new pc.Color(0.78, 0.64, 0.29);
  agedGoldMat.useMetalness = true;
  agedGoldMat.metalness = 0.86;
  agedGoldMat.gloss = 0.66;
  agedGoldMat.update();

  const strawMat = registry.trackMaterial(new pc.StandardMaterial());
  strawMat.diffuse = new pc.Color(0.74, 0.64, 0.41);
  strawMat.gloss = 0.06;
  strawMat.update();

  const shideMat = registry.trackMaterial(new pc.StandardMaterial());
  shideMat.diffuse = new pc.Color(0.95, 0.94, 0.90);
  shideMat.cull = pc.CULLFACE_NONE;
  shideMat.gloss = 0.12;
  shideMat.update();

  const tatamiMat = registry.trackMaterial(new pc.StandardMaterial());
  tatamiMat.diffuse = new pc.Color(0.71, 0.66, 0.47);
  tatamiMat.gloss = 0.08;
  tatamiMat.update();

  const plaqueFaceMat = registry.trackMaterial(new pc.StandardMaterial());
  plaqueFaceMat.diffuseMap = textures.shrinePlaqueMap;
  plaqueFaceMat.gloss = 0.58;
  plaqueFaceMat.update();

  const shojiGlowMat = registry.trackMaterial(new pc.StandardMaterial());
  shojiGlowMat.diffuse = new pc.Color(1.0, 0.95, 0.82);
  shojiGlowMat.emissive = new pc.Color(1.0, 0.67, 0.27);
  shojiGlowMat.emissiveIntensity = 0.92;
  shojiGlowMat.update();

  const addBox = (
    parent: pc.Entity,
    w: number,
    h: number,
    d: number,
    mat: pc.Material,
    x: number,
    y: number,
    z: number,
    castShadows = true
  ) => {
    const e = new pc.Entity();
    e.addComponent('render', { type: 'box', material: mat, castShadows, receiveShadows: true });
    e.setLocalScale(w, h, d);
    e.setLocalPosition(x, y, z);
    parent.addChild(e);
    return e;
  };

  const addCyl = (
    parent: pc.Entity,
    r: number,
    h: number,
    mat: pc.Material,
    x: number,
    y: number,
    z: number,
    castShadows = true
  ) => {
    const e = new pc.Entity();
    e.addComponent('render', { type: 'cylinder', material: mat, castShadows, receiveShadows: true });
    e.setLocalScale(r * 2, h, r * 2);
    e.setLocalPosition(x, y, z);
    parent.addChild(e);
    return e;
  };

  // =========================================================================
  // 1. GRAND ENTRANCE TORII & 14 SENBON TORII GATES
  // =========================================================================
  const createTorii = (span: number, height: number, r: number, hasPlaque: boolean, useCalligraphy: boolean) => {
    const g = new pc.Entity('ToriiGate');
    const half = span * 0.5;
    for (const s of [-1, 1]) {
      const pil = addCyl(g, r, height + 0.2, vermilionMat, s * (half - 0.08), height * 0.5, 0);
      pil.setLocalEulerAngles(0, 0, s * 1.8);
      addCyl(g, r * 1.4, 1.5, darkStoneMat, s * half, 0.1, 0);
      addCyl(g, r * 1.2, 0.14, blackLacquerMat, s * half, 0.78, 0, false);
    }
    const nukiY = height * 0.80;
    addBox(g, span * 1.32, r * 1.25, r * 0.92, vermilionMat, 0, nukiY, 0);
    // Upturned curved kasagi lintel (3-segment graceful sori approximation)
    const kasagiY = height * 0.97;
    addBox(g, span * 1.15, r * 1.05, r * 1.6, vermilionMat, 0, kasagiY, 0);
    addBox(g, span * 1.18, r * 0.65, r * 1.88, blackLacquerMat, 0, kasagiY + r * 0.68, 0);
    for (const s of [-1, 1]) {
      const tip = addBox(g, span * 0.28, r * 1.0, r * 1.62, vermilionMat, s * span * 0.68, kasagiY + r * 0.32, 0);
      tip.setLocalEulerAngles(0, 0, s * 12);
      const capTip = addBox(g, span * 0.30, r * 0.62, r * 1.9, blackLacquerMat, s * span * 0.69, kasagiY + r * 0.98, 0);
      capTip.setLocalEulerAngles(0, 0, s * 12);
    }
    const strutH = kasagiY - nukiY;
    addBox(g, r * 1.15, strutH, r * 0.95, vermilionMat, 0, nukiY + strutH * 0.5, 0);
    if (hasPlaque) {
      addBox(g, r * 2.1, strutH * 0.88, r * 0.35, agedGoldMat, 0, nukiY + strutH * 0.5, r * 0.58, false);
      addBox(
        g,
        r * 1.75,
        strutH * 0.72,
        r * 0.38,
        useCalligraphy ? plaqueFaceMat : blackLacquerMat,
        0,
        nukiY + strutH * 0.5,
        r * 0.61,
        false
      );
    }
    return g;
  };

  const grandToriiZ = 36.0;
  const grandTorii = createTorii(5.8, 7.4, 0.34, true, true);
  grandTorii.setPosition(0, getTerrainHeight(0, grandToriiZ), grandToriiZ);
  app.root.addChild(grandTorii);
  spatialHash.addCircle({ x: -2.9, z: grandToriiZ, radius: 0.65 }, 'core');
  spatialHash.addCircle({ x: 2.9, z: grandToriiZ, radius: 0.65 }, 'core');

  for (let i = 0; i < 14; i++) {
    const z = lerp(11.8, -14.2, i / 13);
    const x = getPathCenterX(z);
    const y = getPathElevation(z);
    const angle = getPathTangentAngle(z);
    const gate = createTorii(3.55, 4.15, 0.17, i === 0 || i === 13, false);
    gate.setPosition(x, y, z);
    gate.setEulerAngles(0, (angle * 180) / Math.PI, 0);
    app.root.addChild(gate);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    spatialHash.addCircle({ x: x - cos * 1.78, z: z + sin * 1.78, radius: 0.38 }, 'core');
    spatialHash.addCircle({ x: x + cos * 1.78, z: z - sin * 1.78, radius: 0.38 }, 'core');
  }

  // =========================================================================
  // 2. INSTANCED 60-STEP MOSSY GRANITE STAIRCASE & FLAGSTONE SANDŌ
  // =========================================================================
  {
    const stepCount = 60;
    const stepMesh = registry.trackMesh(
      pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(1.72, 0.26, 0.32) }))
    );
    const stepMats = new Float32Array(stepCount * 16);
    const m = new pc.Mat4(), pos = new pc.Vec3(), rot = new pc.Quat(), scl = new pc.Vec3();
    for (let i = 0; i < stepCount; i++) {
      const z = lerp(STAIR_Z_START, STAIR_Z_END, i / (stepCount - 1));
      const x = getPathCenterX(z);
      const y = getPathElevation(z);
      const ang = getPathTangentAngle(z);
      pos.set(x, y - 0.24, z);
      rot.setFromEulerAngles(0, (ang * 180) / Math.PI, 0);
      scl.set(0.98 + rand() * 0.04, 1, 0.98 + rand() * 0.05);
      m.setTRS(pos, rot, scl);
      stepMats.set(m.data, i * 16);
    }
    const vb = registry.trackVertexBuffer(
      new pc.VertexBuffer(device, pc.VertexFormat.getDefaultInstancingFormat(device), stepCount, {
        usage: pc.BUFFER_STATIC,
        data: stepMats.buffer,
      })
    );
    const mi = new pc.MeshInstance(stepMesh, graniteMat);
    mi.setInstancing(vb);
    const stEnt = new pc.Entity('StoneStaircase');
    stEnt.addComponent('render', { meshInstances: [mi], castShadows: true, receiveShadows: true });
    app.root.addChild(stEnt);

    // Flagstone sandō pavers (lower approach, north bridge landing, courtyard path)
    const pavers: Array<{ x: number; y: number; z: number; w: number; d: number }> = [];
    for (let z = 43.5; z >= 28.2; z -= 1.25) {
      pavers.push({ x: (rand() - 0.5) * 0.1, y: getTerrainHeight(0, z), z, w: 2.55, d: 1.02 });
    }
    for (let z = 15.9; z >= 14.0; z -= 0.95) {
      pavers.push({ x: 0, y: LOWER_Y, z, w: 3.1, d: 0.85 });
    }
    for (let z = -17.2; z >= -25.2; z -= 1.1) {
      pavers.push({ x: 0, y: COURTYARD_Y, z, w: 3.15, d: 0.96 });
    }
    const paverMesh = registry.trackMesh(
      pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.5, 0.09, 0.5) }))
    );
    const paverMats = new Float32Array(pavers.length * 16);
    pavers.forEach((p, idx) => {
      pos.set(p.x, p.y - 0.05, p.z);
      rot.setFromEulerAngles(0, (rand() - 0.5) * 2, 0);
      scl.set(p.w, 1, p.d);
      m.setTRS(pos, rot, scl);
      paverMats.set(m.data, idx * 16);
    });
    const pVb = registry.trackVertexBuffer(
      new pc.VertexBuffer(device, pc.VertexFormat.getDefaultInstancingFormat(device), pavers.length, {
        usage: pc.BUFFER_STATIC,
        data: paverMats.buffer,
      })
    );
    const pMi = new pc.MeshInstance(paverMesh, graniteMat);
    pMi.setInstancing(pVb);
    const pEnt = new pc.Entity('FlagstoneSando');
    pEnt.addComponent('render', { meshInstances: [pMi], castShadows: false, receiveShadows: true });
    app.root.addChild(pEnt);
  }

  // =========================================================================
  // 3. ARCHED VERMILION BRIDGE (TAIKOBASHI) WITH HANDRAILS & GIBOSHI FINIALS
  // =========================================================================
  {
    const bridge = new pc.Entity('ArchedKoiBridge');
    const spanLen = BRIDGE_Z_SOUTH - BRIDGE_Z_NORTH;
    const width = BRIDGE_HALF_WIDTH * 2;

    for (const zPos of [BRIDGE_Z_SOUTH + 0.35, BRIDGE_Z_NORTH - 0.35]) {
      addBox(bridge, width + 0.9, 2.2, 1.4, darkStoneMat, 0, LOWER_Y - 1.05, zPos);
    }

    const plankCount = 32;
    for (let i = 0; i < plankCount; i++) {
      const u = (i + 0.5) / plankCount;
      const z = lerp(BRIDGE_Z_SOUTH, BRIDGE_Z_NORTH, u);
      const y = getBridgeDeckHeight(0, z) ?? LOWER_Y;
      const slope = Math.atan2(Math.cos(u * Math.PI) * Math.PI * 1.55, -spanLen);
      const plank = addBox(bridge, width + 0.1, 0.14, spanLen / plankCount + 0.05, cedarMat, 0, y - 0.07, z);
      plank.setLocalEulerAngles((-slope * 180) / Math.PI, 0, 0);
    }

    // Segmented curved handrails + posts + bronze giboshi finials + pilings
    const postCount = 6;
    for (let i = 0; i <= postCount; i++) {
      const u = i / postCount;
      const z = lerp(BRIDGE_Z_SOUTH, BRIDGE_Z_NORTH, u);
      const y = LOWER_Y + Math.sin(u * Math.PI) * 1.55;
      const isMain = i === 0 || i === postCount || i === 3;

      for (const s of [-1, 1]) {
        const px = s * (BRIDGE_HALF_WIDTH - 0.08);
        addBox(bridge, 0.15, 1.05, 0.15, vermilionMat, px, y + 0.48, z);
        if (isMain) {
          const fin = new pc.Entity();
          fin.addComponent('render', { type: 'sphere', material: bronzeMat, castShadows: false });
          fin.setLocalScale(0.2, 0.24, 0.2);
          fin.setLocalPosition(px, y + 1.12, z);
          bridge.addChild(fin);
        }
        if (i === 2 || i === 4) {
          const pilingH = y + 1.8;
          addCyl(bridge, 0.16, pilingH, darkTimberMat, s * (BRIDGE_HALF_WIDTH - 0.25), -1.8 + pilingH * 0.5, z);
        }
        // Connect rail segment to next post
        if (i < postCount) {
          const uNext = (i + 1) / postCount;
          const zNext = lerp(BRIDGE_Z_SOUTH, BRIDGE_Z_NORTH, uNext);
          const yNext = LOWER_Y + Math.sin(uNext * Math.PI) * 1.55;
          const segLen = Math.hypot(zNext - z, yNext - y);
          const pitch = Math.atan2(yNext - y, -(zNext - z));
          for (const railY of [0.95, 0.52]) {
            const rail = addBox(
              bridge,
              0.10,
              0.09,
              segLen + 0.08,
              vermilionMat,
              px,
              (y + yNext) * 0.5 + railY,
              (z + zNext) * 0.5
            );
            rail.setLocalEulerAngles((pitch * 180) / Math.PI, 0, 0);
          }
        }
      }
    }

    app.root.addChild(bridge);
    spatialHash.addBox(
      { minX: -BRIDGE_HALF_WIDTH - 0.45, maxX: -BRIDGE_HALF_WIDTH + 0.12, minZ: BRIDGE_Z_NORTH, maxZ: BRIDGE_Z_SOUTH },
      'core'
    );
    spatialHash.addBox(
      { minX: BRIDGE_HALF_WIDTH - 0.12, maxX: BRIDGE_HALF_WIDTH + 0.45, minZ: BRIDGE_Z_NORTH, maxZ: BRIDGE_Z_SOUTH },
      'core'
    );
  }

  // =========================================================================
  // 4. ENTERABLE HAIDEN PAVILION WITH IRIMOYA ROOF, SHIMENAWA & SLIDING DOORS
  // =========================================================================
  let doorIsOpen = false;
  let doorOpenAmt = 0;
  let doorManual = false;
  const doorWorldPos: Vec3Like = { x: 0, y: COURTYARD_Y + 1.18, z: -29.0 };
  const doorCollider: BoxCollider = { minX: -1.4, maxX: 1.4, minZ: -29.2, maxZ: -28.8, active: true };
  spatialHash.addBox(doorCollider, 'core');

  let leftLeaf!: pc.Entity;
  let rightLeaf!: pc.Entity;
  let interiorLight!: pc.Entity;
  {
    const haiden = new pc.Entity('HaidenShrinePavilion');
    haiden.setPosition(0, COURTYARD_Y, -31.8);

    // Stone plinth & raised veranda (engawa)
    addBox(haiden, 14.2, 1.8, 9.6, graniteMat, 0, 0, 0);
    addBox(haiden, 13.6, 0.22, 9.0, cedarMat, 0, 1.06, 0);
    for (let i = 0; i < 5; i++) {
      addBox(haiden, 3.8, 0.22, 0.42, cedarMat, 0, 0.11 + i * 0.21, 5.75 - i * 0.34);
    }
    for (const s of [-1, 1]) {
      addBox(haiden, 0.2, 0.95, 0.2, vermilionMat, s * 2.0, 0.48, 6.0);
      // Veranda balustrades
      addBox(haiden, 4.6, 0.1, 0.11, vermilionMat, s * 4.35, 2.0, 4.35);
      addBox(haiden, 0.11, 0.1, 8.7, vermilionMat, s * 6.65, 2.0, 0);
    }

    // Hollow sanctuary walls leaving 2.8m front doorway
    const baseY = 1.17;
    const wallH = 3.85;
    addBox(haiden, 10.6, 0.14, 6.2, tatamiMat, 0, baseY - 0.04, -0.35, false);
    addBox(haiden, 10.6, wallH, 0.24, darkTimberMat, 0, baseY + wallH * 0.5, -3.45);
    addBox(haiden, 0.24, wallH, 6.2, darkTimberMat, -5.2, baseY + wallH * 0.5, -0.35);
    addBox(haiden, 0.24, wallH, 6.2, darkTimberMat, 5.2, baseY + wallH * 0.5, -0.35);
    addBox(haiden, 3.9, wallH, 0.24, darkTimberMat, -3.35, baseY + wallH * 0.5, 2.75);
    addBox(haiden, 3.9, wallH, 0.24, darkTimberMat, 3.35, baseY + wallH * 0.5, 2.75);
    addBox(haiden, 3.0, 1.3, 0.3, vermilionMat, 0, baseY + 2.55 + 0.65, 2.75);

    // Sliding lattice shoji double doors
    const makeDoorLeaf = (x: number, z: number) => {
      const leaf = new pc.Entity('DoorLeaf');
      leaf.setLocalPosition(x, baseY + 1.25, z);
      addBox(leaf, 1.44, 2.48, 0.07, shojiGlowMat, 0, 0, 0, false);
      for (const mx of [-0.66, 0, 0.66]) {
        addBox(leaf, 0.06, 2.48, 0.10, vermilionMat, mx, 0, 0, false);
      }
      for (const my of [-1.2, -0.4, 0.4, 1.2]) {
        addBox(leaf, 1.44, 0.06, 0.10, vermilionMat, 0, my, 0, false);
      }
      haiden.addChild(leaf);
      return leaf;
    };
    leftLeaf = makeDoorLeaf(-0.7, 2.77);
    rightLeaf = makeDoorLeaf(0.7, 2.73);

    // Interior sacred mirror altar & glowing andon lanterns
    addBox(haiden, 4.6, 0.36, 1.8, cedarMat, 0, baseY + 0.18, -2.25, false);
    addBox(haiden, 3.2, 0.72, 1.05, vermilionMat, 0, baseY + 0.72, -2.4, false);
    addCyl(haiden, 0.44, 0.07, agedGoldMat, 0, baseY + 1.65, -2.45, false).setLocalEulerAngles(90, 0, 0);
    for (const s of [-1, 1]) {
      addBox(haiden, 0.32, 0.75, 0.32, shojiGlowMat, s * 2.8, baseY + 0.52, -2.0, false);
    }

    // Interior warm sanctuary light
    interiorLight = new pc.Entity('HaidenInteriorLight');
    interiorLight.addComponent('light', {
      type: 'point',
      color: new pc.Color(1.0, 0.62, 0.23),
      intensity: 3.2,
      range: 18,
      castShadows: false,
    });
    interiorLight.setLocalPosition(0, baseY + 2.4, -0.4);
    haiden.addChild(interiorLight);

    // Porch columns, glowing chōchin lanterns, suzu bell, shimenawa & shide, saisen-bako
    for (const s of [-1, 1]) {
      addCyl(haiden, 0.2, wallH + 0.1, vermilionMat, s * 2.35, baseY + wallH * 0.5, 4.25);
      const chochin = new pc.Entity();
      chochin.addComponent('render', { type: 'sphere', material: shojiGlowMat, castShadows: false });
      chochin.setLocalScale(0.42, 0.64, 0.42);
      chochin.setLocalPosition(s * 2.35, baseY + wallH - 0.95, 4.45);
      haiden.addChild(chochin);
    }
    addBox(haiden, 5.6, 0.34, 0.34, vermilionMat, 0, baseY + wallH - 0.22, 4.25);
    addBox(haiden, 1.45, 0.85, 0.78, cedarMat, 2.45, baseY + 0.45, 3.65);

    const bell = new pc.Entity('SuzuBell');
    bell.addComponent('render', { type: 'sphere', material: bronzeMat, castShadows: true });
    bell.setLocalScale(0.56, 0.52, 0.56);
    bell.setLocalPosition(0, baseY + wallH - 0.62, 4.1);
    haiden.addChild(bell);

    // Braided shimenawa rope + 5 white zigzag shide pendants
    for (let i = 0; i < 9; i++) {
      const u = i / 8;
      const sx = lerp(-2.2, 2.2, u);
      const sag = Math.sin(u * Math.PI) * 0.42;
      const r = lerp(0.08, 0.22, Math.sin(u * Math.PI));
      const seg = new pc.Entity();
      seg.addComponent('render', { type: 'sphere', material: strawMat, castShadows: false });
      seg.setLocalScale(0.65, r * 2, r * 2);
      seg.setLocalPosition(sx, baseY + wallH - 0.55 - sag, 4.46);
      haiden.addChild(seg);
      if (i >= 2 && i <= 6) {
        addBox(haiden, 0.12, 0.42, 0.02, shideMat, sx, baseY + wallH - 0.95 - sag, 4.54, false);
      }
    }

    // Sweeping dark-tiled Irimoya pitched roof + exposed timber rafters + main ridge
    const roofY = baseY + wallH + 0.05;
    for (const side of [-1, 1]) {
      const slope = addBox(haiden, 17.0, 0.22, 7.6, roofTileMat, 0, roofY + 1.5, side * 3.15);
      slope.setLocalEulerAngles(side * 25, 0, 0);
    }
    addBox(haiden, 15.0, 0.16, 10.4, cedarMat, 0, roofY - 0.05, -0.15, false);
    addBox(haiden, 11.4, 0.48, 0.55, blackLacquerMat, 0, roofY + 3.15, -0.15);
    for (const s of [-1, 1]) {
      addBox(haiden, 0.34, 0.72, 0.65, blackLacquerMat, s * 5.8, roofY + 3.25, -0.15);
      const cap = new pc.Entity();
      cap.addComponent('render', { type: 'sphere', material: agedGoldMat, castShadows: false });
      cap.setLocalScale(0.26, 0.26, 0.26);
      cap.setLocalPosition(s * 5.85, roofY + 3.65, -0.15);
      haiden.addChild(cap);
    }
    // Exposed overhanging rafters (taruki)
    for (let i = 0; i < 16; i++) {
      const rx = lerp(-7.8, 7.8, i / 15);
      addBox(haiden, 0.11, 0.12, 2.3, cedarMat, rx, roofY - 0.06, 5.4, false).setLocalEulerAngles(14, 0, 0);
    }

    app.root.addChild(haiden);

    // Walkable veranda & front stairs
    registerWalkableZone({ minX: -6.8, maxX: 6.8, minZ: -36.3, maxZ: -27.25, getY: () => COURTYARD_Y + 1.18, surface: 'wood' });
    registerWalkableZone({
      minX: -2.0,
      maxX: 2.0,
      minZ: -27.3,
      maxZ: -25.5,
      getY: (_x, z) => COURTYARD_Y + clamp((-25.6 - z) / 1.7, 0, 1) * 1.18,
      surface: 'wood',
    });

    // Sanctuary perimeter wall colliders
    spatialHash.addBox({ minX: -5.3, maxX: 5.3, minZ: -35.4, maxZ: -35.1 }, 'core');
    spatialHash.addBox({ minX: -5.35, maxX: -5.05, minZ: -35.3, maxZ: -29.0 }, 'core');
    spatialHash.addBox({ minX: 5.05, maxX: 5.35, minZ: -35.3, maxZ: -29.0 }, 'core');
    spatialHash.addBox({ minX: -5.3, maxX: -1.45, minZ: -29.2, maxZ: -28.9 }, 'core');
    spatialHash.addBox({ minX: 1.45, maxX: 5.3, minZ: -29.2, maxZ: -28.9 }, 'core');
  }

  return {
    door: {
      pos: doorWorldPos,
      label: 'Haiden Main Sanctuary',
      isOpen: () => doorIsOpen,
      toggle: (onSlide) => {
        doorIsOpen = !doorIsOpen;
        doorManual = true;
        onSlide?.();
      },
    },
    update: (dt: number, camPos: Vec3Like, shrineGlow: number, onAutoSlide?: () => void) => {
      shojiGlowMat.emissiveIntensity = shrineGlow;
      if (interiorLight.light) {
        interiorLight.light.intensity = 2.6 * shrineGlow;
      }

      const dist = Math.hypot(camPos.x - doorWorldPos.x, camPos.z - doorWorldPos.z);
      if (dist > 6.5) doorManual = false;
      if (!doorManual) {
        if (!doorIsOpen && dist < 2.85 && Math.abs(camPos.y - doorWorldPos.y) < 3.0) {
          doorIsOpen = true;
          onAutoSlide?.();
        } else if (doorIsOpen && dist > 6.2) {
          doorIsOpen = false;
        }
      }

      const target = doorIsOpen ? 1 : 0;
      doorOpenAmt += (target - doorOpenAmt) * (1 - Math.exp(-7.5 * Math.min(dt, 0.05)));
      if (Math.abs(target - doorOpenAmt) < 0.004) doorOpenAmt = target;

      leftLeaf.setLocalPosition(-0.7 - doorOpenAmt * 1.32, 1.17 + 1.25, 2.77);
      rightLeaf.setLocalPosition(0.7 + doorOpenAmt * 1.32, 1.17 + 1.25, 2.73);
      doorCollider.active = doorOpenAmt < 0.55;
    },
  };
}
