import * as pc from 'playcanvas';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';

export interface ArchMaterialPalette {
  vermilion: pc.StandardMaterial;
  cedar: pc.StandardMaterial;
  darkTimber: pc.StandardMaterial;
  stone: pc.StandardMaterial;
  darkStone: pc.StandardMaterial;
  roofTile: pc.StandardMaterial;
  plaster: pc.StandardMaterial;
  bronze: pc.StandardMaterial;
  shojiGlow: pc.StandardMaterial;
  redCloth: pc.StandardMaterial;
  paperWhite: pc.StandardMaterial;
  water: pc.StandardMaterial;
  waterfall: pc.StandardMaterial;
}

export function createArchMaterialPalette(
  textures: ProceduralTextureLibrary,
  registry: ResourceRegistry
): ArchMaterialPalette {
  const mkPBR = (
    set: { map: pc.Texture; normalMap: pc.Texture; roughnessMap: pc.Texture },
    tint: [number, number, number],
    gloss: number,
    tile = 1
  ) => {
    const m = registry.trackMaterial(new pc.StandardMaterial());
    m.diffuse = new pc.Color(...tint);
    m.diffuseMap = set.map;
    m.normalMap = set.normalMap;
    m.glossMap = set.roughnessMap;
    m.glossInvert = true;
    m.gloss = gloss;
    if (tile !== 1) {
      m.diffuseMapTiling = new pc.Vec2(tile, tile);
      m.normalMapTiling = new pc.Vec2(tile, tile);
    }
    m.update();
    return m;
  };

  const plaster = registry.trackMaterial(new pc.StandardMaterial());
  plaster.diffuse = new pc.Color(0.88, 0.85, 0.78);
  plaster.gloss = 0.08;
  plaster.update();

  const bronze = registry.trackMaterial(new pc.StandardMaterial());
  bronze.diffuse = new pc.Color(0.58, 0.45, 0.22);
  bronze.metalness = 0.78;
  bronze.useMetalness = true;
  bronze.gloss = 0.65;
  bronze.update();

  const shojiGlow = registry.trackMaterial(new pc.StandardMaterial());
  shojiGlow.diffuse = new pc.Color(0.95, 0.86, 0.65);
  shojiGlow.emissive = new pc.Color(1.0, 0.76, 0.36);
  shojiGlow.emissiveIntensity = 1.25;
  shojiGlow.gloss = 0.1;
  shojiGlow.update();

  const redCloth = registry.trackMaterial(new pc.StandardMaterial());
  redCloth.diffuse = new pc.Color(0.78, 0.14, 0.10);
  redCloth.gloss = 0.12;
  redCloth.update();

  const paperWhite = registry.trackMaterial(new pc.StandardMaterial());
  paperWhite.diffuse = new pc.Color(0.95, 0.94, 0.90);
  paperWhite.cull = pc.CULLFACE_NONE;
  paperWhite.gloss = 0.08;
  paperWhite.update();

  const water = registry.trackMaterial(new pc.StandardMaterial());
  water.diffuse = new pc.Color(0.08, 0.26, 0.24);
  water.normalMap = textures.waterNormal;
  water.normalMapTiling = new pc.Vec2(3, 3);
  water.gloss = 0.85;
  water.opacity = 0.84;
  water.blendType = pc.BLEND_NORMAL;
  water.update();

  const waterfall = registry.trackMaterial(new pc.StandardMaterial());
  waterfall.diffuse = new pc.Color(0.78, 0.90, 0.94);
  waterfall.emissive = new pc.Color(0.32, 0.44, 0.48);
  waterfall.emissiveIntensity = 0.55;
  waterfall.normalMap = textures.waterNormal;
  waterfall.normalMapTiling = new pc.Vec2(2, 6);
  waterfall.opacity = 0.74;
  waterfall.blendType = pc.BLEND_NORMAL;
  waterfall.cull = pc.CULLFACE_NONE;
  waterfall.depthWrite = false;
  waterfall.update();

  return {
    vermilion: mkPBR(textures.vermilionLacquer, [0.95, 0.95, 0.95], 0.55),
    cedar: mkPBR(textures.cedarTimber, [0.9, 0.9, 0.9], 0.22),
    darkTimber: mkPBR(textures.cedarTimber, [0.46, 0.40, 0.36], 0.18),
    stone: mkPBR(textures.mossyGranite, [0.9, 0.9, 0.9], 0.16),
    darkStone: mkPBR(textures.darkStone, [0.85, 0.85, 0.85], 0.18),
    roofTile: mkPBR(textures.roofTiles, [0.9, 0.9, 0.9], 0.32, 2),
    plaster,
    bronze,
    shojiGlow,
    redCloth,
    paperWhite,
    water,
    waterfall,
  };
}

function addPart(
  parent: pc.Entity,
  type: 'box' | 'cylinder' | 'cone' | 'sphere',
  mat: pc.StandardMaterial,
  pos: [number, number, number],
  scale: [number, number, number],
  rot: [number, number, number] = [0, 0, 0],
  castShadows = true,
  name = ''
): pc.Entity {
  const e = new pc.Entity(name);
  e.addComponent('render', { type, material: mat, castShadows, receiveShadows: true });
  e.setLocalPosition(pos[0], pos[1], pos[2]);
  e.setLocalScale(scale[0], scale[1], scale[2]);
  if (rot[0] || rot[1] || rot[2]) e.setLocalEulerAngles(rot[0], rot[1], rot[2]);
  parent.addChild(e);
  return e;
}

/**
 * Detailed Three-Tiered Vermilion Pagoda (Sanjū-no-tō) with granite podium,
 * vermilion corner pillars, white plaster cores, overhanging dark-tiled roofs, and bronze sōrin spire.
 */
export function createThreeTierPagoda(mats: ArchMaterialPalette): pc.Entity {
  const root = new pc.Entity('ThreeTierPagoda');
  // Granite podium & steps
  addPart(root, 'box', mats.stone, [0, 0.85, 0], [7.2, 1.7, 7.2]);
  addPart(root, 'box', mats.darkStone, [0, 1.78, 0], [6.8, 0.18, 6.8]);
  addPart(root, 'box', mats.stone, [0, 0.45, 3.9], [2.4, 0.9, 1.0]);

  const tiers = [
    { baseY: 1.85, bodyW: 4.5, bodyH: 3.1, roofW: 7.4, roofH: 1.15 },
    { baseY: 5.55, bodyW: 3.6, bodyH: 2.6, roofW: 6.2, roofH: 1.05 },
    { baseY: 8.75, bodyW: 2.8, bodyH: 2.2, roofW: 5.1, roofH: 1.0 },
  ];

  for (const t of tiers) {
    // White plaster core + timber framing
    addPart(root, 'box', mats.plaster, [0, t.baseY + t.bodyH * 0.5, 0], [t.bodyW, t.bodyH, t.bodyW]);
    const h = t.bodyW * 0.5;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addPart(root, 'cylinder', mats.vermilion, [sx * h, t.baseY + t.bodyH * 0.5, sz * h], [0.28, t.bodyH + 0.1, 0.28]);
      }
    }
    // Vermilion balcony rail
    addPart(root, 'box', mats.vermilion, [0, t.baseY + 0.18, h + 0.35], [t.bodyW + 0.8, 0.18, 0.12]);
    addPart(root, 'box', mats.vermilion, [0, t.baseY + 0.18, -(h + 0.35)], [t.bodyW + 0.8, 0.18, 0.12]);
    addPart(root, 'box', mats.vermilion, [h + 0.35, t.baseY + 0.18, 0], [0.12, 0.18, t.bodyW + 0.8]);
    addPart(root, 'box', mats.vermilion, [-(h + 0.35), t.baseY + 0.18, 0], [0.12, 0.18, t.bodyW + 0.8]);

    // Overhanging dark-tiled square pyramid roof + underside soffit
    const roofY = t.baseY + t.bodyH;
    addPart(root, 'box', mats.darkTimber, [0, roofY + 0.08, 0], [t.roofW * 0.94, 0.16, t.roofW * 0.94]);
    addPart(root, 'cone', mats.roofTile, [0, roofY + t.roofH * 0.65, 0], [t.roofW * 1.12, t.roofH, t.roofW * 1.12], [0, 45, 0]);
  }

  // Bronze sōrin spire & dew basin
  const topY = 12.1;
  addPart(root, 'box', mats.bronze, [0, topY, 0], [0.75, 0.35, 0.75]);
  addPart(root, 'cylinder', mats.bronze, [0, topY + 2.1, 0], [0.14, 4.2, 0.14]);
  for (let r = 0; r < 5; r++) {
    addPart(root, 'cylinder', mats.bronze, [0, topY + 0.75 + r * 0.45, 0], [0.42 - r * 0.04, 0.08, 0.42 - r * 0.04]);
  }
  addPart(root, 'sphere', mats.bronze, [0, topY + 4.25, 0], [0.34, 0.42, 0.34]);

  return root;
}

/**
 * Roofed Chozuya purification pavilion with mossy granite trough, emerald water & bamboo spout.
 */
export function createChozuya(mats: ArchMaterialPalette): pc.Entity {
  const root = new pc.Entity('Chozuya');
  addPart(root, 'box', mats.darkStone, [0, 0.12, 0], [4.2, 0.24, 3.2]);
  for (const sx of [-1.55, 1.55]) {
    for (const sz of [-1.05, 1.05]) {
      addPart(root, 'cylinder', mats.stone, [sx, 0.35, sz], [0.34, 0.3, 0.34]);
      addPart(root, 'cylinder', mats.vermilion, [sx, 1.85, sz], [0.22, 2.8, 0.22]);
    }
  }
  // Timber beams & curved tiled roof
  addPart(root, 'box', mats.darkTimber, [0, 3.25, 0], [3.6, 0.22, 2.6]);
  addPart(root, 'box', mats.roofTile, [0, 3.75, 0.9], [4.9, 0.16, 2.3], [24, 0, 0]);
  addPart(root, 'box', mats.roofTile, [0, 3.75, -0.9], [4.9, 0.16, 2.3], [-24, 0, 0]);
  addPart(root, 'box', mats.darkTimber, [0, 4.22, 0], [5.05, 0.22, 0.24]);

  // Carved stone water basin (tsukubai) + water surface + bamboo spout
  addPart(root, 'box', mats.stone, [0, 0.65, 0], [2.1, 0.85, 1.25]);
  addPart(root, 'box', mats.water, [0, 1.09, 0], [1.75, 0.05, 0.92], [0, 0, 0], false, 'PondWater_Chozuya');
  addPart(root, 'cylinder', mats.cedar, [0, 1.32, -0.58], [0.09, 1.9, 0.09], [0, 0, 90]);
  return root;
}

/**
 * Carved mossy granite Komainu guardian lion statue on a stepped pedestal.
 */
export function createKomainu(mats: ArchMaterialPalette): pc.Entity {
  const root = new pc.Entity('Komainu');
  addPart(root, 'box', mats.darkStone, [0, 0.2, 0], [1.45, 0.4, 1.45]);
  addPart(root, 'box', mats.stone, [0, 0.72, 0], [1.15, 0.68, 1.15]);
  // Seated lion torso, chest, head & mane
  addPart(root, 'box', mats.stone, [0, 1.42, -0.05], [0.68, 0.75, 0.82]);
  addPart(root, 'sphere', mats.stone, [0, 1.95, 0.14], [0.62, 0.58, 0.62]);
  addPart(root, 'sphere', mats.darkStone, [0, 1.92, -0.02], [0.72, 0.66, 0.52]);
  addPart(root, 'cylinder', mats.stone, [-0.2, 1.32, 0.3], [0.16, 0.52, 0.16]);
  addPart(root, 'cylinder', mats.stone, [0.2, 1.32, 0.3], [0.16, 0.52, 0.16]);
  return root;
}

/**
 * Roofed Ema wooden prayer plaque rack.
 */
export function createEmaRack(mats: ArchMaterialPalette): pc.Entity {
  const root = new pc.Entity('EmaRack');
  addPart(root, 'cylinder', mats.darkTimber, [-1.4, 1.15, 0], [0.14, 2.3, 0.14]);
  addPart(root, 'cylinder', mats.darkTimber, [1.4, 1.15, 0], [0.14, 2.3, 0.14]);
  addPart(root, 'box', mats.cedar, [0, 1.85, 0], [2.9, 0.1, 0.1]);
  addPart(root, 'box', mats.cedar, [0, 1.25, 0], [2.9, 0.1, 0.1]);
  addPart(root, 'box', mats.roofTile, [0, 2.42, 0.25], [3.5, 0.1, 0.75], [22, 0, 0]);
  addPart(root, 'box', mats.roofTile, [0, 2.42, -0.25], [3.5, 0.1, 0.75], [-22, 0, 0]);
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 8; i++) {
      const px = -1.1 + i * 0.31;
      const py = 1.65 - row * 0.55;
      addPart(root, 'box', i % 3 === 0 ? mats.vermilion : mats.plaster, [px, py, 0.04], [0.21, 0.16, 0.03], [0, 0, (i % 2 ? 1 : -1) * 4], false);
    }
  }
  return root;
}

/**
 * Inari Fox Sub-Shrine Grove with 3 miniature vermilion torii, cedar Hokora & 2 Kitsune statues.
 */
export function createInariGrove(mats: ArchMaterialPalette): pc.Entity {
  const root = new pc.Entity('InariGrove');
  for (let i = 0; i < 3; i++) {
    const gz = 5.4 - i * 1.9;
    addPart(root, 'cylinder', mats.vermilion, [-0.85, 1.25, gz], [0.14, 2.5, 0.14]);
    addPart(root, 'cylinder', mats.vermilion, [0.85, 1.25, gz], [0.14, 2.5, 0.14]);
    addPart(root, 'box', mats.vermilion, [0, 2.52, gz], [2.3, 0.16, 0.2]);
    addPart(root, 'box', mats.vermilion, [0, 2.15, gz], [1.95, 0.11, 0.14]);
  }
  // Small cedar Hokora sanctuary
  addPart(root, 'box', mats.stone, [0, 0.35, -1.6], [2.8, 0.7, 2.4]);
  addPart(root, 'box', mats.cedar, [0, 1.55, -1.6], [2.1, 1.7, 1.7]);
  addPart(root, 'box', mats.shojiGlow, [0, 1.45, -0.72], [0.85, 1.1, 0.08], [0, 0, 0], false);
  addPart(root, 'box', mats.roofTile, [0, 2.7, -1.05], [3.2, 0.14, 1.5], [26, 0, 0]);
  addPart(root, 'box', mats.roofTile, [0, 2.7, -2.15], [3.2, 0.14, 1.5], [-26, 0, 0]);

  // Pair of Kitsune fox statues with red bibs
  for (const sx of [-1.35, 1.35]) {
    addPart(root, 'box', mats.stone, [sx, 0.38, 0.2], [0.7, 0.76, 0.7]);
    addPart(root, 'cone', mats.stone, [sx, 1.12, 0.2], [0.46, 0.75, 0.46]);
    addPart(root, 'box', mats.redCloth, [sx, 1.18, 0.4], [0.3, 0.26, 0.08]);
  }
  return root;
}

/**
 * Reusable traditional Japanese timber pavilion (teahouse, village shop, or onsen bathhouse).
 */
export function createTimberPavilion(
  mats: ArchMaterialPalette,
  opts: { name: string; width: number; depth: number; height: number; hasOnsenPool?: boolean; hasNoren?: boolean }
): pc.Entity {
  const { name, width, depth, height, hasOnsenPool = false, hasNoren = false } = opts;
  const root = new pc.Entity(name);
  addPart(root, 'box', mats.stone, [0, 0.3, 0], [width + 0.8, 0.6, depth + 0.8]);
  addPart(root, 'box', mats.cedar, [0, 0.66, 0], [width + 0.5, 0.14, depth + 0.5]);

  // Timber walls & glowing shoji facade
  addPart(root, 'box', mats.darkTimber, [0, 0.72 + height * 0.5, -depth * 0.45], [width, height, 0.22]);
  addPart(root, 'box', mats.darkTimber, [-width * 0.46, 0.72 + height * 0.5, 0], [0.22, height, depth * 0.9]);
  addPart(root, 'box', mats.darkTimber, [width * 0.46, 0.72 + height * 0.5, 0], [0.22, height, depth * 0.9]);
  addPart(root, 'box', mats.shojiGlow, [0, 0.72 + height * 0.46, depth * 0.42], [width * 0.72, height * 0.78, 0.12], [0, 0, 0], false);

  // Corner pillars
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addPart(root, 'cylinder', mats.vermilion, [sx * width * 0.48, 0.72 + height * 0.5, sz * depth * 0.48], [0.22, height + 0.1, 0.22]);
    }
  }

  // Pitched dark-tiled roof
  const roofBase = 0.72 + height;
  const halfSpan = depth * 0.68;
  addPart(root, 'box', mats.roofTile, [0, roofBase + 0.65, halfSpan * 0.48], [width + 2.2, 0.18, halfSpan * 1.15], [24, 0, 0]);
  addPart(root, 'box', mats.roofTile, [0, roofBase + 0.65, -halfSpan * 0.48], [width + 2.2, 0.18, halfSpan * 1.15], [-24, 0, 0]);
  addPart(root, 'box', mats.darkTimber, [0, roofBase + 1.28, 0], [width + 2.35, 0.24, 0.26]);

  if (hasNoren) {
    for (let i = -2; i <= 2; i++) {
      addPart(root, 'box', mats.redCloth, [i * 0.75, 0.72 + height * 0.74, depth * 0.52], [0.58, 0.72, 0.05], [0, 0, 0], false);
    }
  }

  if (hasOnsenPool) {
    addPart(root, 'box', mats.stone, [0, 0.55, depth * 0.78], [width * 0.75, 0.72, 2.6]);
    addPart(root, 'box', mats.water, [0, 0.94, depth * 0.78], [width * 0.65, 0.05, 2.2], [0, 0, 0], false, 'PondWater_Onsen');
  }

  return root;
}

/**
 * Enterable traditional Japanese building with open front doorway, raised timber floor,
 * entry steps, and furnished interior (tatami mats, tea table/cushions OR sacred altar & bell,
 * glowing andon floor lanterns, and overhanging dark-tiled roof).
 */
export function createEnterableBuilding(
  mats: ArchMaterialPalette,
  opts: {
    name: string;
    width: number;
    depth: number;
    height: number;
    interior: 'teahouse' | 'shrine' | 'temple' | 'ryokan';
    hasNoren?: boolean;
  }
): pc.Entity {
  const { name, width, depth, height, interior, hasNoren = false } = opts;
  const root = new pc.Entity(name);
  const floorY = 0.72;
  const doorW = 2.6;

  // Stone foundation, raised timber floor & front entry steps
  addPart(root, 'box', mats.stone, [0, 0.3, 0], [width + 0.9, 0.6, depth + 0.9]);
  addPart(root, 'box', mats.cedar, [0, 0.66, 0], [width + 0.6, 0.14, depth + 0.6]);
  addPart(root, 'box', mats.stone, [0, 0.2, depth * 0.5 + 0.7], [3.2, 0.4, 0.9]);
  addPart(root, 'box', mats.stone, [0, 0.48, depth * 0.5 + 0.3], [3.0, 0.36, 0.7]);

  // Back & side walls (solid)
  const wallMidY = floorY + height * 0.5;
  addPart(root, 'box', mats.darkTimber, [0, wallMidY, -depth * 0.47], [width, height, 0.22]);
  addPart(root, 'box', mats.darkTimber, [-width * 0.47, wallMidY, 0], [0.22, height, depth * 0.94]);
  addPart(root, 'box', mats.darkTimber, [width * 0.47, wallMidY, 0], [0.22, height, depth * 0.94]);

  // Front wall split around an OPEN 2.6 m walkable doorway!
  const sideW = Math.max(0.8, (width - doorW) * 0.5);
  const sideOffset = doorW * 0.5 + sideW * 0.5;
  addPart(root, 'box', mats.shojiGlow, [-sideOffset, wallMidY, depth * 0.47], [sideW, height * 0.85, 0.14], [0, 0, 0], false);
  addPart(root, 'box', mats.shojiGlow, [sideOffset, wallMidY, depth * 0.47], [sideW, height * 0.85, 0.14], [0, 0, 0], false);
  // Lintel beam above open doorway
  addPart(root, 'box', mats.darkTimber, [0, floorY + height - 0.32, depth * 0.47], [doorW + 0.4, 0.64, 0.24]);

  // Vermilion or dark timber corner columns
  const colMat = interior === 'shrine' || interior === 'temple' ? mats.vermilion : mats.darkTimber;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addPart(root, 'cylinder', colMat, [sx * width * 0.48, wallMidY, sz * depth * 0.48], [0.24, height + 0.1, 0.24]);
    }
  }

  // Overhanging pitched tiled roof
  const roofBase = floorY + height;
  const halfSpan = depth * 0.68;
  addPart(root, 'box', mats.roofTile, [0, roofBase + 0.68, halfSpan * 0.48], [width + 2.4, 0.18, halfSpan * 1.16], [24, 0, 0]);
  addPart(root, 'box', mats.roofTile, [0, roofBase + 0.68, -halfSpan * 0.48], [width + 2.4, 0.18, halfSpan * 1.16], [-24, 0, 0]);
  addPart(root, 'box', mats.darkTimber, [0, roofBase + 1.32, 0], [width + 2.55, 0.24, 0.28]);

  // Interior woven tatami floor mat
  addPart(root, 'box', mats.plaster, [0, floorY + 0.03, -0.2], [width - 1.2, 0.06, depth - 1.4], [0, 0, 0], false);

  // Furnished interior tailored by building role
  if (interior === 'teahouse' || interior === 'ryokan') {
    for (const tx of [-width * 0.24, width * 0.24]) {
      // Low chabudai tea table + teapot + floor cushions (zabuton)
      addPart(root, 'box', mats.darkTimber, [tx, floorY + 0.42, -0.5], [1.65, 0.09, 1.15]);
      addPart(root, 'cylinder', mats.bronze, [tx, floorY + 0.56, -0.5], [0.22, 0.18, 0.22]);
      addPart(root, 'box', mats.redCloth, [tx, floorY + 0.1, -1.45], [0.68, 0.09, 0.68], [0, 0, 0], false);
      addPart(root, 'box', mats.redCloth, [tx, floorY + 0.1, 0.45], [0.68, 0.09, 0.68], [0, 0, 0], false);
    }
    // Glowing andon floor lantern against back wall
    addPart(root, 'box', mats.darkTimber, [0, floorY + 0.45, -depth * 0.36], [0.46, 0.9, 0.46]);
    addPart(root, 'box', mats.shojiGlow, [0, floorY + 0.55, -depth * 0.36], [0.38, 0.62, 0.38], [0, 0, 0], false);
  } else {
    // Sacred Shrine / Temple Altar, golden mirror (shinkyō), offering box & glowing paper lamps
    addPart(root, 'box', mats.darkTimber, [0, floorY + 0.55, -depth * 0.32], [3.2, 1.1, 1.15]);
    addPart(root, 'cylinder', mats.bronze, [0, floorY + 1.55, -depth * 0.32], [0.62, 0.08, 0.62], [90, 0, 0]);
    addPart(root, 'box', mats.cedar, [0, floorY + 0.48, depth * 0.14], [1.75, 0.85, 0.85]);
    for (const lx of [-2.2, 2.2]) {
      addPart(root, 'box', mats.shojiGlow, [lx, floorY + 0.72, -depth * 0.32], [0.44, 0.78, 0.44], [0, 0, 0], false);
    }
  }

  if (hasNoren) {
    for (let i = -1; i <= 1; i++) {
      addPart(root, 'box', mats.redCloth, [i * 0.82, floorY + height - 0.85, depth * 0.51], [0.68, 0.65, 0.05], [0, 0, 0], false);
    }
  }

  return root;
}

/**
 * Moored traditional wooden Japanese fishing / ferry boat (Wasen).
 */
export function createTraditionalBoat(mats: ArchMaterialPalette, name = 'WoodenBoat'): pc.Entity {
  const root = new pc.Entity(name);
  addPart(root, 'box', mats.cedar, [0, 0.25, 0], [1.8, 0.42, 6.2]);
  addPart(root, 'cone', mats.cedar, [0, 0.42, 3.7], [1.8, 1.6, 1.8], [90, 0, 0]);
  addPart(root, 'box', mats.darkTimber, [-0.88, 0.58, 0], [0.12, 0.38, 6.0]);
  addPart(root, 'box', mats.darkTimber, [0.88, 0.58, 0], [0.12, 0.38, 6.0]);
  addPart(root, 'box', mats.darkTimber, [0, 0.52, -1.2], [1.65, 0.1, 0.45]);
  addPart(root, 'box', mats.darkTimber, [0, 0.52, 1.2], [1.65, 0.1, 0.45]);
  // Hanging bow lantern
  addPart(root, 'cylinder', mats.darkTimber, [0, 1.25, 2.6], [0.08, 1.5, 0.08]);
  addPart(root, 'sphere', mats.shojiGlow, [0, 1.65, 2.85], [0.34, 0.42, 0.34], [0, 0, 0], false);
  return root;
}

/**
 * Hidden rocky cave grotto / cliff shrine alcove with stone Jizō statue & glowing lantern.
 */
export function createHiddenCaveGrotto(mats: ArchMaterialPalette, name = 'HiddenCave'): pc.Entity {
  const root = new pc.Entity(name);
  // Natural mossy boulder arch forming recessed cave mouth
  addPart(root, 'sphere', mats.stone, [-2.4, 1.8, 0], [2.8, 3.8, 3.6]);
  addPart(root, 'sphere', mats.stone, [2.4, 1.8, 0], [2.8, 3.8, 3.6]);
  addPart(root, 'sphere', mats.darkStone, [0, 3.7, -0.4], [5.8, 2.2, 4.2]);
  addPart(root, 'box', mats.darkStone, [0, 1.8, -2.0], [5.4, 3.8, 1.0]);
  // Recessed stone Jizō / Kannon altar + red bib + warm glowing offering lamp
  addPart(root, 'box', mats.stone, [0, 0.4, -0.8], [1.6, 0.8, 1.2]);
  addPart(root, 'cylinder', mats.stone, [0, 1.25, -0.8], [0.46, 0.95, 0.46]);
  addPart(root, 'sphere', mats.stone, [0, 1.85, -0.8], [0.48, 0.48, 0.48]);
  addPart(root, 'box', mats.redCloth, [0, 1.48, -0.54], [0.36, 0.28, 0.06], [0, 0, 0], false);
  addPart(root, 'box', mats.shojiGlow, [-1.1, 0.95, -0.4], [0.35, 0.55, 0.35], [0, 0, 0], false);
  addPart(root, 'box', mats.shojiGlow, [1.1, 0.95, -0.4], [0.35, 0.55, 0.35], [0, 0, 0], false);
  return root;
}

/**
 * Sunken Zen moss & raked-gravel garden (Kare-sansui) with miniature stone pagoda.
 */
export function createZenMossGarden(mats: ArchMaterialPalette, name = 'ZenGarden'): pc.Entity {
  const root = new pc.Entity(name);
  addPart(root, 'box', mats.plaster, [0, 0.08, 0], [11.5, 0.16, 8.5], [0, 0, 0], false);
  addPart(root, 'box', mats.darkStone, [0, 0.22, 4.3], [12.0, 0.32, 0.35]);
  addPart(root, 'box', mats.darkStone, [0, 0.22, -4.3], [12.0, 0.32, 0.35]);
  addPart(root, 'sphere', mats.stone, [-2.8, 0.65, -1.2], [1.8, 1.2, 1.4]);
  addPart(root, 'sphere', mats.stone, [2.6, 0.55, 1.0], [1.4, 0.95, 1.2]);
  // Miniature 3-tier stone lantern pagoda
  addPart(root, 'cylinder', mats.stone, [0, 0.8, 0], [0.55, 1.4, 0.55]);
  addPart(root, 'box', mats.shojiGlow, [0, 1.75, 0], [0.46, 0.46, 0.46], [0, 0, 0], false);
  addPart(root, 'cone', mats.darkStone, [0, 2.3, 0], [1.45, 0.65, 1.45], [0, 45, 0]);
  return root;
}

/**
 * Open-air wooden village / harbor market stall with awning & wooden crates.
 */
export function createMarketStall(mats: ArchMaterialPalette, name = 'MarketStall'): pc.Entity {
  const root = new pc.Entity(name);
  for (const sx of [-1.8, 1.8]) {
    for (const sz of [-1.0, 1.0]) {
      addPart(root, 'cylinder', mats.darkTimber, [sx, 1.25, sz], [0.12, 2.5, 0.12]);
    }
  }
  addPart(root, 'box', mats.redCloth, [0, 2.55, 0], [4.2, 0.12, 2.6], [12, 0, 0]);
  addPart(root, 'box', mats.cedar, [0, 0.78, 0.4], [3.6, 0.16, 1.0]);
  addPart(root, 'box', mats.darkTimber, [-1.1, 0.42, -0.35], [0.85, 0.65, 0.75]);
  addPart(root, 'box', mats.cedar, [0.95, 0.42, -0.35], [0.85, 0.65, 0.75]);
  addPart(root, 'sphere', mats.shojiGlow, [-1.6, 2.05, 1.15], [0.28, 0.36, 0.28], [0, 0, 0], false);
  addPart(root, 'sphere', mats.shojiGlow, [1.6, 2.05, 1.15], [0.28, 0.36, 0.28], [0, 0, 0], false);
  return root;
}

/**
 * Single merged bamboo culm + leafy crown mesh for 1-draw-call instanced bamboo valleys.
 */
export function createMergedBambooMesh(device: pc.GraphicsDevice, registry: ResourceRegistry): pc.Mesh {
  const pos: number[] = [];
  const norm: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];

  // Slender segmented bamboo stalk (0..8.5m)
  const segs = 5;
  const r = 0.075;
  const h = 8.4;
  for (let iy = 0; iy <= 1; iy++) {
    const y = iy * h;
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
      norm.push(Math.cos(a), 0, Math.sin(a));
      uvs.push(s / segs, iy * 5);
    }
  }
  const stride = segs + 1;
  for (let s = 0; s < segs; s++) {
    const a = s;
    const b = s + 1;
    const c = stride + s;
    const d = stride + s + 1;
    idx.push(a, c, b, b, c, d);
  }

  // Two crossed upper foliage blades (y = 5.4..8.8m)
  const baseV = pos.length / 3;
  const angles = [0, Math.PI * 0.5];
  for (let p = 0; p < angles.length; p++) {
    const c = Math.cos(angles[p]);
    const s = Math.sin(angles[p]);
    const hw = 1.15;
    const b = baseV + p * 4;
    pos.push(
      -hw * c, 5.6, -hw * s,
      hw * c, 5.6, hw * s,
      hw * c, 8.8, hw * s,
      -hw * c, 8.8, -hw * s
    );
    norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }

  const mesh = registry.trackMesh(new pc.Mesh(device));
  mesh.setPositions(pos);
  mesh.setNormals(norm);
  mesh.setUvs(0, uvs);
  mesh.setIndices(idx);
  mesh.update(pc.PRIMITIVE_TRIANGLES);
  return mesh;
}

/**
 * Single merged vermilion wayside Torii gate mesh for 1-draw-call instanced trail landmarks.
 */
export function createMergedWaysideToriiMesh(device: pc.GraphicsDevice, registry: ResourceRegistry): pc.Mesh {
  const boxes: Array<[number, number, number, number, number, number]> = [
    [-1.65, 2.1, 0, 0.28, 4.2, 0.28], // Left pillar
    [1.65, 2.1, 0, 0.28, 4.2, 0.28],  // Right pillar
    [0, 4.18, 0, 4.6, 0.28, 0.36],    // Kasagi top lintel
    [0, 3.45, 0, 3.9, 0.18, 0.22],    // Nuki tie beam
    [0, 3.82, 0, 0.22, 0.58, 0.22],   // Center strut
  ];

  const pos: number[] = [];
  const norm: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];

  for (const [cx, cy, cz, sx, sy, sz] of boxes) {
    const geom = new pc.BoxGeometry({ halfExtents: new pc.Vec3(sx * 0.5, sy * 0.5, sz * 0.5) });
    const vBase = pos.length / 3;
    for (let i = 0; i < geom.positions.length; i += 3) {
      pos.push(geom.positions[i] + cx, geom.positions[i + 1] + cy, geom.positions[i + 2] + cz);
    }
    if (geom.normals) for (const n of geom.normals) norm.push(n);
    if (geom.uvs) for (const u of geom.uvs) uvs.push(u);
    if (geom.indices) for (const id of geom.indices) idx.push(id + vBase);
  }

  const mesh = registry.trackMesh(new pc.Mesh(device));
  mesh.setPositions(pos);
  mesh.setNormals(norm);
  mesh.setUvs(0, uvs);
  mesh.setIndices(idx);
  mesh.update(pc.PRIMITIVE_TRIANGLES);
  return mesh;
}
