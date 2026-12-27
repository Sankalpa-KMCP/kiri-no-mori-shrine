import * as pc from 'playcanvas';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { SpatialHashGrid } from './SpatialHash';
import {
  COURTYARD_Y,
  SUMMIT_Y,
  TEAHOUSE_Y,
  VILLAGE_Y,
  WATER_LEVEL,
  getTerrainHeight,
  registerWalkableZone,
} from './TerrainMath';
import {
  createArchMaterialPalette,
  createChozuya,
  createEmaRack,
  createHiddenCaveGrotto,
  createInariGrove,
  createKomainu,
  createThreeTierPagoda,
  createTimberPavilion,
} from './ModularAssets';

export interface RestoredLandmarksHandle {
  update: (time: number) => void;
}

/**
 * Restores all original Kiri-no-Mori Shrine landmarks from `main` in their exact
 * iconic locations inside the 256 m Core Sanctuary footprint:
 * - Roofed Chozuya purification pavilion, Ema rack, and Komainu guardian lions
 * - Three-Tiered Vermilion Pagoda (Sanjū-no-tō), Sacred Cedar (Go-Shimboku),
 *   Summit Overlook Deck & Rear Stone Staircase
 * - Inari Fox Sub-Shrine Grove & Hillside Viewing Teahouse
 * - Monzen-machi Mountain Village (Matcha Teahouse, Omamori Shop, Onsen Bathhouse, Well)
 * - Eastern Cliff Waterfall cascading into the Koi Pond
 */
export function buildRestoredLandmarks(
  app: pc.Application,
  textures: ProceduralTextureLibrary,
  registry: ResourceRegistry,
  spatialHash: SpatialHashGrid
): RestoredLandmarksHandle {
  const mats = createArchMaterialPalette(textures, registry);

  // 1. Courtyard Roofed Chozuya (8.2, COURTYARD_Y, -21.4)
  const chozuya = createChozuya(mats);
  chozuya.setLocalPosition(8.2, COURTYARD_Y, -21.4);
  app.root.addChild(chozuya);
  spatialHash.addBox({ minX: 6.1, maxX: 10.3, minZ: -23.0, maxZ: -19.8 }, 'core');

  // 2. Courtyard Ema Prayer Plaque Rack (-8.2, COURTYARD_Y, -21.4)
  const ema = createEmaRack(mats);
  ema.setLocalPosition(-8.2, COURTYARD_Y, -21.4);
  ema.setLocalEulerAngles(0, 22, 0);
  app.root.addChild(ema);
  spatialHash.addCircle({ x: -8.2, z: -21.4, radius: 1.55 }, 'core');

  // 3. Pair of Komainu Guardian Lions flanking top of steps (±3.55, COURTYARD_Y, -16.9)
  for (const side of [-1, 1]) {
    const k = createKomainu(mats);
    k.setLocalPosition(side * 3.55, COURTYARD_Y, -16.9);
    k.setLocalEulerAngles(0, side < 0 ? 18 : -18, 0);
    app.root.addChild(k);
    spatialHash.addCircle({ x: side * 3.55, z: -16.9, radius: 0.9 }, 'core');
  }

  // 4. Three-Tiered Vermilion Pagoda on Northern Summit (-10.5, SUMMIT_Y, -56.5)
  const pagoda = createThreeTierPagoda(mats);
  pagoda.setLocalPosition(-10.5, SUMMIT_Y, -56.5);
  app.root.addChild(pagoda);
  spatialHash.addBox({ minX: -14.2, maxX: -6.8, minZ: -60.2, maxZ: -52.8 }, 'core');

  // 5. Ancient Sacred Cedar (Go-Shimboku) on Summit (10.5, SUMMIT_Y, -55.5)
  const sacredCedar = new pc.Entity('SacredCedar');
  sacredCedar.setLocalPosition(10.5, SUMMIT_Y, -55.5);
  const trunk = new pc.Entity();
  trunk.addComponent('render', { type: 'cylinder', material: mats.darkTimber, castShadows: true, receiveShadows: true });
  trunk.setLocalPosition(0, 8.5, 0);
  trunk.setLocalScale(2.1, 17.0, 2.1);
  sacredCedar.addChild(trunk);
  // Shimenawa rope ring & white shide streamers around sacred trunk
  const rope = new pc.Entity();
  rope.addComponent('render', { type: 'cylinder', material: mats.bronze, castShadows: false });
  rope.setLocalPosition(0, 2.4, 0);
  rope.setLocalScale(2.35, 0.36, 2.35);
  sacredCedar.addChild(rope);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const shide = new pc.Entity();
    shide.addComponent('render', { type: 'box', material: mats.paperWhite, castShadows: false });
    shide.setLocalPosition(Math.cos(a) * 1.22, 1.95, Math.sin(a) * 1.22);
    shide.setLocalScale(0.14, 0.55, 0.04);
    shide.setLocalEulerAngles(0, (-a * 180) / Math.PI + 90, 0);
    sacredCedar.addChild(shide);
  }
  // Towering canopy tiers
  const cedarGreen = registry.trackMaterial(new pc.StandardMaterial());
  cedarGreen.diffuse = new pc.Color(0.18, 0.30, 0.20);
  cedarGreen.gloss = 0.14;
  cedarGreen.update();
  for (let t = 0; t < 3; t++) {
    const tier = new pc.Entity();
    tier.addComponent('render', { type: 'cone', material: cedarGreen, castShadows: true });
    tier.setLocalPosition(0, 11.5 + t * 3.8, 0);
    tier.setLocalScale(7.2 - t * 1.5, 5.5, 7.2 - t * 1.5);
    sacredCedar.addChild(tier);
  }
  app.root.addChild(sacredCedar);
  spatialHash.addCircle({ x: 10.5, z: -55.5, radius: 1.45 }, 'core');

  // 6. Summit Overlook Deck (Miharashi-dai) & Rear Stone Staircase (z = -38..-47.4)
  const deck = new pc.Entity('SummitOverlookDeck');
  deck.setLocalPosition(0, SUMMIT_Y, -47.4);
  const deckFloor = new pc.Entity();
  deckFloor.addComponent('render', { type: 'box', material: mats.cedar, castShadows: true, receiveShadows: true });
  deckFloor.setLocalPosition(0, 0.12, 0);
  deckFloor.setLocalScale(8.4, 0.24, 5.2);
  deck.addChild(deckFloor);
  for (const sz of [2.5, -2.5]) {
    if (sz < 0) continue; // Open north side toward summit plaza
    const rail = new pc.Entity();
    rail.addComponent('render', { type: 'box', material: mats.vermilion, castShadows: true });
    rail.setLocalPosition(0, 1.05, sz);
    rail.setLocalScale(8.4, 0.14, 0.14);
    deck.addChild(rail);
  }
  app.root.addChild(deck);
  registerWalkableZone({
    minX: -4.2,
    maxX: 4.2,
    minZ: -50.0,
    maxZ: -44.8,
    getY: () => SUMMIT_Y + 0.24,
    surface: 'wood',
  });

  // Rear stone staircase connecting Haiden courtyard (z=-37.5, y=COURTYARD_Y) to Summit (z=-45, y=SUMMIT_Y)
  const rearStairs = new pc.Entity('RearSummitStairs');
  const numSteps = 18;
  for (let i = 0; i < numSteps; i++) {
    const t = i / (numSteps - 1);
    const sz = -37.5 - t * 7.5;
    const sy = COURTYARD_Y + t * (SUMMIT_Y - COURTYARD_Y);
    const st = new pc.Entity();
    st.addComponent('render', { type: 'box', material: mats.stone, castShadows: true, receiveShadows: true });
    st.setLocalPosition(0, sy, sz);
    st.setLocalScale(3.6, 0.34, 0.52);
    rearStairs.addChild(st);
  }
  app.root.addChild(rearStairs);
  registerWalkableZone({
    minX: -1.85,
    maxX: 1.85,
    minZ: -45.2,
    maxZ: -37.2,
    getY: (_x, z) => {
      const t = Math.max(0, Math.min(1, (-37.5 - z) / 7.5));
      return COURTYARD_Y + t * (SUMMIT_Y - COURTYARD_Y) + 0.18;
    },
    surface: 'stone',
  });

  // 7. Inari Fox Sub-Shrine Grove (17.5, COURTYARD_Y, -28.5)
  const inari = createInariGrove(mats);
  inari.setLocalPosition(17.5, getTerrainHeight(17.5, -28.5), -28.5);
  inari.setLocalEulerAngles(0, -68, 0);
  app.root.addChild(inari);
  spatialHash.addBox({ minX: 15.8, maxX: 19.6, minZ: -30.5, maxZ: -26.5 }, 'core');

  // 8. Hillside Viewing Teahouse overlooking Koi Pond (-21.5, TEAHOUSE_Y, 12.2)
  const teahouse = createTimberPavilion(mats, {
    name: 'ViewingTeahouse',
    width: 6.4,
    depth: 5.2,
    height: 3.1,
    hasNoren: false,
  });
  teahouse.setLocalPosition(-21.5, TEAHOUSE_Y, 12.2);
  teahouse.setLocalEulerAngles(0, 34, 0);
  app.root.addChild(teahouse);
  spatialHash.addBox({ minX: -24.8, maxX: -18.2, minZ: 9.2, maxZ: 15.2 }, 'core');

  // 9. Monzen-machi Mountain Village (South District, z = 62..94)
  const matchaShop = createTimberPavilion(mats, {
    name: 'VillageMatchaTeahouse',
    width: 7.4,
    depth: 5.6,
    height: 3.2,
    hasNoren: true,
  });
  matchaShop.setLocalPosition(-14.5, VILLAGE_Y + 0.1, 68.0);
  matchaShop.setLocalEulerAngles(0, 90, 0);
  app.root.addChild(matchaShop);
  spatialHash.addBox({ minX: -17.6, maxX: -11.4, minZ: 64.2, maxZ: 71.8 }, 'core');

  const charmShop = createTimberPavilion(mats, {
    name: 'VillageOmamoriShop',
    width: 7.0,
    depth: 5.2,
    height: 3.1,
    hasNoren: true,
  });
  charmShop.setLocalPosition(14.5, VILLAGE_Y + 0.1, 68.0);
  charmShop.setLocalEulerAngles(0, -90, 0);
  app.root.addChild(charmShop);
  spatialHash.addBox({ minX: 11.6, maxX: 17.4, minZ: 64.4, maxZ: 71.6 }, 'core');

  const onsen = createTimberPavilion(mats, {
    name: 'VillageMountainOnsen',
    width: 8.2,
    depth: 6.0,
    height: 3.3,
    hasOnsenPool: true,
  });
  onsen.setLocalPosition(-15.0, VILLAGE_Y + 0.1, 88.0);
  onsen.setLocalEulerAngles(0, 90, 0);
  app.root.addChild(onsen);
  spatialHash.addBox({ minX: -18.4, maxX: -11.2, minZ: 83.8, maxZ: 92.2 }, 'core');

  // Village Stone Well (0, VILLAGE_Y, 80.5)
  const well = new pc.Entity('VillageWell');
  well.setLocalPosition(0, VILLAGE_Y + 0.1, 80.5);
  const wellRim = new pc.Entity();
  wellRim.addComponent('render', { type: 'cylinder', material: mats.stone, castShadows: true });
  wellRim.setLocalPosition(0, 0.55, 0);
  wellRim.setLocalScale(1.75, 1.1, 1.75);
  well.addChild(wellRim);
  const wellWater = new pc.Entity('PondWater_Well');
  wellWater.addComponent('render', { type: 'cylinder', material: mats.water, castShadows: false });
  wellWater.setLocalPosition(0, 0.92, 0);
  wellWater.setLocalScale(1.42, 0.05, 1.42);
  well.addChild(wellWater);
  app.root.addChild(well);
  spatialHash.addCircle({ x: 0, z: 80.5, radius: 1.05 }, 'core');

  // 10. Eastern Cliff Waterfall cascading into the Koi Pond (14.5, 21.5)
  const wfRoot = new pc.Entity('PondWater_ShrineWaterfall');
  wfRoot.setLocalPosition(14.6, WATER_LEVEL, 21.4);
  wfRoot.setLocalEulerAngles(0, -82, 0);
  const wfSheet = new pc.Entity('PondWater_WaterfallSheet');
  wfSheet.addComponent('render', { type: 'box', material: mats.waterfall, castShadows: false, receiveShadows: false });
  wfSheet.setLocalPosition(0, 3.6, 0);
  wfSheet.setLocalScale(2.6, 7.6, 0.18);
  wfSheet.setLocalEulerAngles(14, 0, 0);
  wfRoot.addChild(wfSheet);

  const foamMat = registry.trackMaterial(new pc.StandardMaterial());
  foamMat.diffuse = new pc.Color(0.92, 0.96, 0.98);
  foamMat.emissive = new pc.Color(0.45, 0.55, 0.58);
  foamMat.emissiveIntensity = 0.5;
  foamMat.opacity = 0.62;
  foamMat.blendType = pc.BLEND_NORMAL;
  foamMat.depthWrite = false;
  foamMat.update();

  const foamPool = new pc.Entity('PondWater_WaterfallFoam');
  foamPool.addComponent('render', { type: 'cylinder', material: foamMat, castShadows: false });
  foamPool.setLocalPosition(0, 0.06, 0.95);
  foamPool.setLocalScale(3.6, 0.08, 2.2);
  wfRoot.addChild(foamPool);
  app.root.addChild(wfRoot);

  // 11. Hidden Eastern Waterfall Grotto (secret shrine cave tucked beside the cliff falls)
  const grotto = createHiddenCaveGrotto(mats, 'HiddenWaterfallGrotto');
  grotto.setLocalPosition(14.5, WATER_LEVEL + 0.1, 24.4);
  grotto.setLocalEulerAngles(0, -108, 0);
  app.root.addChild(grotto);

  return {
    update: (time: number) => {
      // Animate cascading waterfall & gentle basin shimmer
      mats.waterfall.normalMapOffset.y = -time * 1.45;
      mats.waterfall.normalMapOffset.x = Math.sin(time * 0.7) * 0.08;
      mats.water.normalMapOffset.x = time * 0.03;
      mats.water.normalMapOffset.y = time * 0.02;
      const pulse = 1.0 + Math.sin(time * 3.8) * 0.06;
      foamPool.setLocalScale(3.6 * pulse, 0.08, 2.2 * pulse);
    },
  };
}
