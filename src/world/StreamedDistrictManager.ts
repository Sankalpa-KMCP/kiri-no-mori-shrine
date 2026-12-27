import * as pc from 'playcanvas';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { SpatialHashGrid } from './SpatialHash';
import {
  DistrictDefinition,
  LAKE_WATER_LEVEL,
  SEA_LEVEL,
  SEVEN_REGION_MANIFEST,
} from './WorldManifest';
import { BridgeCrossing, getBridgeCrossings } from './RoadAndRiverNetwork';
import { registerWalkableZone, removeWalkableZones } from './TerrainMath';
import {
  ArchMaterialPalette,
  createArchMaterialPalette,
  createChozuya,
  createEmaRack,
  createEnterableBuilding,
  createHiddenCaveGrotto,
  createInariGrove,
  createKomainu,
  createMarketStall,
  createThreeTierPagoda,
  createTimberPavilion,
  createTraditionalBoat,
  createZenMossGarden,
} from './ModularAssets';

interface StreamedDistrictRuntime {
  def: DistrictDefinition;
  root: pc.Entity | null;
  batchMis: pc.MeshInstance[];
  mounted: boolean;
}

interface StreamedBridgeRuntime {
  def: BridgeCrossing;
  root: pc.Entity | null;
  mounted: boolean;
}

function addBox(
  parent: pc.Entity,
  mat: pc.StandardMaterial,
  pos: [number, number, number],
  scale: [number, number, number],
  rot: [number, number, number] = [0, 0, 0]
): pc.Entity {
  const e = new pc.Entity();
  e.addComponent('render', { type: 'box', material: mat, castShadows: true, receiveShadows: true });
  e.setLocalPosition(pos[0], pos[1], pos[2]);
  e.setLocalScale(scale[0], scale[1], scale[2]);
  if (rot[0] || rot[1] || rot[2]) e.setLocalEulerAngles(rot[0], rot[1], rot[2]);
  parent.addChild(e);
  return e;
}

function addCyl(
  parent: pc.Entity,
  mat: pc.StandardMaterial,
  pos: [number, number, number],
  scale: [number, number, number]
): pc.Entity {
  const e = new pc.Entity();
  e.addComponent('render', { type: 'cylinder', material: mat, castShadows: true, receiveShadows: true });
  e.setLocalPosition(pos[0], pos[1], pos[2]);
  e.setLocalScale(scale[0], scale[1], scale[2]);
  parent.addChild(e);
  return e;
}

/**
 * Manages lazy-mounted, distance-streamed handcrafted regional districts across all 6
 * outer regions + 5 automatic road×river arched bridges:
 * - Enterable furnished buildings with open doorways & raised floor WalkableZones
 * - Walkable castle staircases, elevated keep ramparts, wooden piers & oriented river bridges
 * - Hidden caves, zen moss gardens, coastal sea-arch shrine & moored wooden boats
 * - Automatic PlayCanvas static batching per district (reparented under district root)
 * - Clean SpatialHashGrid & WalkableZone registration/eviction on mount/unmount
 */
export class StreamedDistrictManager {
  private readonly mats: ArchMaterialPalette;
  private readonly districtsRoot: pc.Entity;
  private readonly districts: StreamedDistrictRuntime[];
  private readonly bridges: StreamedBridgeRuntime[];

  constructor(
    private readonly app: pc.Application,
    worldRoot: pc.Entity,
    textures: ProceduralTextureLibrary,
    registry: ResourceRegistry,
    private readonly spatialHash: SpatialHashGrid
  ) {
    this.mats = createArchMaterialPalette(textures, registry);
    this.districtsRoot = new pc.Entity('StreamedDistrictsRoot');
    worldRoot.addChild(this.districtsRoot);

    this.districts = SEVEN_REGION_MANIFEST.districts
      .filter((d) => d.streamRadius > 0)
      .map((def) => ({ def, root: null, batchMis: [], mounted: false }));

    this.bridges = getBridgeCrossings().map((def) => ({ def, root: null, mounted: false }));
  }

  getActiveDistrictIds(): string[] {
    return this.districts.filter((d) => d.mounted).map((d) => d.def.id);
  }

  getActiveBridgeCount(): number {
    let n = 0;
    for (const b of this.bridges) if (b.mounted) n++;
    return n;
  }

  update(camWorldX: number, camWorldZ: number): void {
    // 1. Stream outer handcrafted regional districts
    for (const d of this.districts) {
      const dist = Math.hypot(camWorldX - d.def.centerX, camWorldZ - d.def.centerZ);
      const shouldMount = dist <= d.def.streamRadius;
      const shouldUnmount = dist > d.def.streamRadius + 96;

      if (shouldMount && !d.mounted) {
        if (!d.root) {
          d.root = this.buildDistrictEntity(d.def);
          this.districtsRoot.addChild(d.root);
          d.batchMis = this.batchDistrictStaticMeshes(d.root, d.def.id);
        }
        d.root.enabled = true;
        for (const mi of d.batchMis) mi.visible = true;
        d.mounted = true;
        this.registerDistrictPhysics(d.def);
      } else if (shouldUnmount && d.mounted) {
        if (d.root) d.root.enabled = false;
        for (const mi of d.batchMis) mi.visible = false;
        d.mounted = false;
        const key = `district:${d.def.id}`;
        this.spatialHash.removeCell(key);
        removeWalkableZones(key);
      }
    }

    // 2. Stream automatic road×river arched bridges with walkable elevated decks
    for (const b of this.bridges) {
      const dist = Math.hypot(camWorldX - b.def.x, camWorldZ - b.def.z);
      if (dist <= 420 && !b.mounted) {
        if (!b.root) {
          b.root = this.buildBridgeEntity(b.def);
          this.districtsRoot.addChild(b.root);
        }
        b.root.enabled = true;
        b.mounted = true;
        this.registerBridgeWalkable(b.def);
      } else if (dist > 510 && b.mounted) {
        if (b.root) b.root.enabled = false;
        b.mounted = false;
        removeWalkableZones(`bridge:${b.def.id}`);
      }
    }
  }

  /**
   * Batches primitives inside a newly constructed district using PlayCanvas dynamic
   * batching (`dynamic = true`) so all batched sub-parts move atomically with WorldRoot
   * across floating-origin rebases while toggling visibility cleanly on unmount.
   */
  private batchDistrictStaticMeshes(districtRoot: pc.Entity, districtId: string): pc.MeshInstance[] {
    const batcher = this.app.batcher;
    if (!batcher) return [];
    const group = batcher.addGroup(`District_${districtId}`, true, 140);

    const visit = (node: pc.GraphNode) => {
      const name = node.name || '';
      if (!name.startsWith('PondWater') && node instanceof pc.Entity && node.render) {
        const mis = node.render.meshInstances ?? [];
        if (mis.length > 0 && !mis.some((mi) => Boolean(mi.instancingData))) {
          node.render.batchGroupId = group.id;
        }
      }
      for (const child of node.children) visit(child);
    };

    visit(districtRoot);

    const prevCount =
      (batcher as unknown as { _batchList?: unknown[] })._batchList?.length ?? 0;
    batcher.generate([group.id]);

    const addedMis: pc.MeshInstance[] = [];
    const batchList = (batcher as unknown as { _batchList?: Array<{ meshInstance?: pc.MeshInstance }> })._batchList;
    if (batchList) {
      for (let i = prevCount; i < batchList.length; i++) {
        const mi = batchList[i]?.meshInstance;
        if (mi) addedMis.push(mi);
      }
    }
    return addedMis;
  }

  private buildDistrictEntity(def: DistrictDefinition): pc.Entity {
    const root = new pc.Entity(`District_${def.id}`);
    root.setLocalPosition(def.centerX, def.terraceY, def.centerZ);
    const m = this.mats;

    if (def.kind === 'bamboo_village') {
      // Region 2: Kaze-no-Mura — Enterable Bamboo Tea House, Craft Workshop, Chozuya, Market Stall & Hidden Zen Garden
      const tea = createEnterableBuilding(m, {
        name: 'BambooTeaHouse',
        width: 9.2,
        depth: 6.4,
        height: 3.4,
        interior: 'teahouse',
        hasNoren: true,
      });
      tea.setLocalPosition(-10, 0, -6);
      root.addChild(tea);

      const craft = createTimberPavilion(m, { name: 'BambooWorkshop', width: 8.2, depth: 5.8, height: 3.2, hasNoren: true });
      craft.setLocalPosition(13, 0, -5);
      craft.setLocalEulerAngles(0, -18, 0);
      root.addChild(craft);

      const stall = createMarketStall(m, 'TeaMarketStall');
      stall.setLocalPosition(2, 0, 8);
      stall.setLocalEulerAngles(0, -12, 0);
      root.addChild(stall);

      const chozuya = createChozuya(m);
      chozuya.setLocalPosition(-10, 0, 10);
      root.addChild(chozuya);

      // Hidden Sunken Zen Moss Garden tucked west of the village
      const zen = createZenMossGarden(m, 'SunkenZenGarden');
      zen.setLocalPosition(-38, 0.1, 20);
      root.addChild(zen);
    } else if (def.kind === 'castle_ruins') {
      // Region 3: Kuroki Castle Ruins — Walkable Stone Rampart Staircase, Citadel Keep, 3-Tier Pagoda & Hidden Cliff Altar
      addBox(root, m.stone, [0, 2.2, 0], [22, 4.4, 22]);
      addBox(root, m.darkStone, [0, 4.5, 0], [20.5, 0.35, 20.5]);
      // Walkable southern stone staircase ascending to the +4.65 m keep deck
      for (let i = 0; i < 12; i++) {
        const t = i / 11;
        addBox(root, m.stone, [0, 0.35 + t * 4.15, 16.5 - t * 5.6], [4.2, 0.4, 0.65]);
      }
      const pagoda = createThreeTierPagoda(m);
      pagoda.setLocalPosition(0, 4.65, -2.5);
      root.addChild(pagoda);
      // Ruined bastion walls & ema war-memorial rack
      addBox(root, m.stone, [-14, 1.8, 12], [6, 3.6, 2.2]);
      addBox(root, m.stone, [14, 1.8, 12], [6, 3.6, 2.2]);
      const ema = createEmaRack(m);
      ema.setLocalPosition(-8, 4.65, 6.5);
      root.addChild(ema);

      // Hidden Kannon Cliff Cave Altar tucked NW of the castle keep
      const cave = createHiddenCaveGrotto(m, 'KannonCliffAltar');
      cave.setLocalPosition(-32, 0, -24);
      cave.setLocalEulerAngles(0, 38, 0);
      root.addChild(cave);
    } else if (def.kind === 'summit_shrine') {
      // Region 4: Hakurei Okumiya — Enterable Alpine Summit Shrine, Grand Torii, Komainu, Lookout & Hidden Cairn
      const hall = createEnterableBuilding(m, {
        name: 'OkumiyaHall',
        width: 9.0,
        depth: 6.6,
        height: 3.6,
        interior: 'shrine',
      });
      hall.setLocalPosition(0, 0, -6);
      root.addChild(hall);

      addCyl(root, m.vermilion, [-2.6, 3.2, 10], [0.46, 6.4, 0.46]);
      addCyl(root, m.vermilion, [2.6, 3.2, 10], [0.46, 6.4, 0.46]);
      addBox(root, m.vermilion, [0, 6.4, 10], [7.6, 0.42, 0.56]);
      addBox(root, m.vermilion, [0, 5.3, 10], [6.4, 0.28, 0.34]);
      for (const sx of [-3.4, 3.4]) {
        const k = createKomainu(m);
        k.setLocalPosition(sx, 0, 4.5);
        root.addChild(k);
      }

      // Hidden Glacial Meteorite Torii & Stone Cairn on eastern ridge
      addCyl(root, m.vermilion, [28, 2.0, -26], [0.28, 4.0, 0.28]);
      addCyl(root, m.vermilion, [32, 2.0, -26], [0.28, 4.0, 0.28]);
      addBox(root, m.vermilion, [30, 4.0, -26], [5.2, 0.28, 0.36]);
      addBox(root, m.darkStone, [30, 0.65, -28.5], [2.0, 1.3, 2.0]);
    } else if (def.kind === 'cliff_temple') {
      // Region 5: Yamabushi Gorge — Enterable Kakezukuri Cliff Temple on stilts + Hidden Hermit Cave
      for (const sx of [-6, -2, 2, 6]) {
        for (const sz of [-4, 0, 4]) {
          addCyl(root, m.darkTimber, [sx, -4.5, sz], [0.45, 9.0, 0.45]);
        }
      }
      const temple = createEnterableBuilding(m, {
        name: 'KakezukuriTemple',
        width: 11.4,
        depth: 7.6,
        height: 4.0,
        interior: 'temple',
      });
      root.addChild(temple);

      const inari = createInariGrove(m);
      inari.setLocalPosition(-16, 0, 4);
      inari.setLocalEulerAngles(0, 45, 0);
      root.addChild(inari);

      const cave = createHiddenCaveGrotto(m, 'HermitMeditationCave');
      cave.setLocalPosition(30, 0, 22);
      cave.setLocalEulerAngles(0, -135, 0);
      root.addChild(cave);
    } else if (def.kind === 'floating_torii') {
      // Region 6: Lake Kagami — Enterable Mizu-no-Miya Island Shrine, Walkable Pier, Moored Boats & Floating Grand Torii
      const shrine = createEnterableBuilding(m, {
        name: 'LakeIslandShrine',
        width: 9.2,
        depth: 6.8,
        height: 3.6,
        interior: 'shrine',
      });
      root.addChild(shrine);

      const waterRelY = LAKE_WATER_LEVEL - def.terraceY;
      // Giant Floating Vermilion Grand Torii standing in open Lake Kagami waters (+128 m east of island center)
      addCyl(root, m.vermilion, [128, waterRelY + 4.8, -5.2], [0.78, 12.0, 0.78]);
      addCyl(root, m.vermilion, [128, waterRelY + 4.8, 5.2], [0.78, 12.0, 0.78]);
      addBox(root, m.vermilion, [128, waterRelY + 10.8, 0], [0.95, 0.72, 15.2]);
      addBox(root, m.vermilion, [128, waterRelY + 8.8, 0], [0.65, 0.48, 13.0]);

      // Walkable wooden landing pier extending into open lake waters (+76..+106 m) & moored boat
      addBox(root, m.cedar, [91, waterRelY + 0.55, 0], [32, 0.35, 4.0]);
      const boat1 = createTraditionalBoat(m, 'LakeBoat_1');
      boat1.setLocalPosition(100, waterRelY + 0.05, 5.4);
      boat1.setLocalEulerAngles(0, 78, 0);
      root.addChild(boat1);

      // Hidden Submerged Ruin Torii Tops emerging in southern cove
      addBox(root, m.stone, [32, waterRelY + 0.85, 42], [4.6, 0.4, 0.45]);
      addCyl(root, m.stone, [30.2, waterRelY + 0.1, 42], [0.38, 1.6, 0.38]);
      addCyl(root, m.stone, [33.8, waterRelY + 0.1, 42], [0.38, 1.6, 0.38]);
    } else if (def.kind === 'harbor_town') {
      // Region 7: Shio-no-Ura Harbor — Enterable Harbor Ryokan, Fish Market, Stalls, Lighthouse, Walkable Ferry Pier & Boats
      const inn = createEnterableBuilding(m, {
        name: 'HarborRyokan',
        width: 10.4,
        depth: 6.8,
        height: 3.8,
        interior: 'ryokan',
        hasNoren: true,
      });
      inn.setLocalPosition(-15, 0, -10);
      root.addChild(inn);

      const market = createTimberPavilion(m, { name: 'FishMarketHall', width: 9.5, depth: 6.2, height: 3.4, hasNoren: true });
      market.setLocalPosition(14, 0, -8);
      root.addChild(market);

      const stall1 = createMarketStall(m, 'HarborStall_1');
      stall1.setLocalPosition(-12, 0, 8);
      root.addChild(stall1);

      const stall2 = createMarketStall(m, 'HarborStall_2');
      stall2.setLocalPosition(11, 0, 8);
      root.addChild(stall2);

      // Stone Coastal Lighthouse Tower
      addCyl(root, m.stone, [26, 3.5, 16], [4.2, 7.0, 4.2]);
      addCyl(root, m.plaster, [26, 10.5, 16], [2.9, 8.0, 2.9]);
      addCyl(root, m.shojiGlow, [26, 15.2, 16], [2.2, 1.8, 2.2]);
      addBox(root, m.roofTile, [26, 16.6, 16], [3.4, 0.6, 3.4]);

      // Walkable 52 m Wooden Ferry Pier + two moored coastal boats
      addBox(root, m.cedar, [0, -1.8, 42], [5.6, 0.4, 52]);
      for (let z = 20; z <= 64; z += 8) {
        addCyl(root, m.darkTimber, [-2.4, -3.5, z], [0.32, 3.6, 0.32]);
        addCyl(root, m.darkTimber, [2.4, -3.5, z], [0.32, 3.6, 0.32]);
      }
      const seaRelY = SEA_LEVEL - def.terraceY;
      const boatA = createTraditionalBoat(m, 'HarborBoat_A');
      boatA.setLocalPosition(-6.4, seaRelY + 0.05, 48);
      root.addChild(boatA);
      const boatB = createTraditionalBoat(m, 'HarborBoat_B');
      boatB.setLocalPosition(6.4, seaRelY + 0.05, 56);
      boatB.setLocalEulerAngles(0, 175, 0);
      root.addChild(boatB);

      // Hidden Tide-Pool Sea-Arch Shrine east of the harbor
      const seaArch = createHiddenCaveGrotto(m, 'TidePoolSeaArch');
      seaArch.setLocalPosition(46, seaRelY + 0.5, 36);
      seaArch.setLocalEulerAngles(0, -60, 0);
      root.addChild(seaArch);
    }

    return root;
  }

  /**
   * Helper: registers split wall colliders leaving the 2.6 m front doorway OPEN
   * plus an elevated WalkableZone for the raised interior floor & entry steps.
   */
  private registerEnterablePhysics(
    key: string,
    wx: number,
    wy: number,
    wz: number,
    width: number,
    depth: number
  ): void {
    const hw = width * 0.5;
    const hd = depth * 0.5;
    const doorHalf = 1.3;
    // Back, left, right walls
    this.spatialHash.addBox({ minX: wx - hw, maxX: wx + hw, minZ: wz - hd - 0.25, maxZ: wz - hd + 0.25 }, key);
    this.spatialHash.addBox({ minX: wx - hw - 0.25, maxX: wx - hw + 0.25, minZ: wz - hd, maxZ: wz + hd }, key);
    this.spatialHash.addBox({ minX: wx + hw - 0.25, maxX: wx + hw + 0.25, minZ: wz - hd, maxZ: wz + hd }, key);
    // Front wall split around open doorway
    this.spatialHash.addBox({ minX: wx - hw, maxX: wx - doorHalf, minZ: wz + hd - 0.2, maxZ: wz + hd + 0.2 }, key);
    this.spatialHash.addBox({ minX: wx + doorHalf, maxX: wx + hw, minZ: wz + hd - 0.2, maxZ: wz + hd + 0.2 }, key);

    // Raised interior floor & front steps WalkableZone
    registerWalkableZone(
      {
        minX: wx - hw + 0.2,
        maxX: wx + hw - 0.2,
        minZ: wz - hd + 0.2,
        maxZ: wz + hd + 1.2,
        getY: (_x, z) => {
          if (z > wz + hd) {
            const t = Math.max(0, Math.min(1, (wz + hd + 1.2 - z) / 1.2));
            return wy + t * 0.74;
          }
          return wy + 0.74;
        },
        surface: 'wood',
      },
      key
    );
  }

  private registerDistrictPhysics(def: DistrictDefinition): void {
    const key = `district:${def.id}`;
    this.spatialHash.removeCell(key);
    removeWalkableZones(key);

    const cx = def.centerX;
    const cy = def.terraceY;
    const cz = def.centerZ;

    if (def.kind === 'bamboo_village') {
      this.registerEnterablePhysics(key, cx - 10, cy, cz - 6, 9.2, 6.4);
      this.spatialHash.addBox({ minX: cx + 8.5, maxX: cx + 17.5, minZ: cz - 8.2, maxZ: cz - 1.8 }, key);
      this.spatialHash.addCircle({ x: cx - 10, z: cz + 10, radius: 2.2 }, key);
    } else if (def.kind === 'castle_ruins') {
      // Walkable southern castle staircase + elevated +4.65 m keep deck
      registerWalkableZone(
        {
          minX: cx - 2.3,
          maxX: cx + 2.3,
          minZ: cz + 10.6,
          maxZ: cz + 17.0,
          getY: (_x, z) => {
            const t = Math.max(0, Math.min(1, (cz + 16.8 - z) / 6.0));
            return cy + t * 4.68;
          },
          surface: 'stone',
        },
        key
      );
      registerWalkableZone(
        {
          minX: cx - 10.6,
          maxX: cx + 10.6,
          minZ: cz - 10.6,
          maxZ: cz + 10.8,
          getY: () => cy + 4.68,
          surface: 'stone',
        },
        key
      );
      // Pagoda footprint collider atop keep
      this.spatialHash.addBox({ minX: cx - 3.6, maxX: cx + 3.6, minZ: cz - 6.1, maxZ: cz + 1.1 }, key);
    } else if (def.kind === 'summit_shrine') {
      this.registerEnterablePhysics(key, cx, cy, cz - 6, 9.0, 6.6);
      this.spatialHash.addCircle({ x: cx - 2.6, z: cz + 10, radius: 0.45 }, key);
      this.spatialHash.addCircle({ x: cx + 2.6, z: cz + 10, radius: 0.45 }, key);
    } else if (def.kind === 'cliff_temple') {
      this.registerEnterablePhysics(key, cx, cy, cz, 11.4, 7.6);
    } else if (def.kind === 'floating_torii') {
      this.registerEnterablePhysics(key, cx, cy, cz, 9.2, 6.8);
      // Walkable wooden landing pier over open Lake Kagami waters
      registerWalkableZone(
        {
          minX: cx + 75,
          maxX: cx + 107,
          minZ: cz - 2.2,
          maxZ: cz + 2.2,
          getY: () => LAKE_WATER_LEVEL + 0.74,
          surface: 'wood',
        },
        key
      );
    } else if (def.kind === 'harbor_town') {
      this.registerEnterablePhysics(key, cx - 15, cy, cz - 10, 10.4, 6.8);
      this.spatialHash.addBox({ minX: cx + 9.0, maxX: cx + 19.0, minZ: cz - 11.4, maxZ: cz - 4.6 }, key);
      this.spatialHash.addCircle({ x: cx + 26, z: cz + 16, radius: 2.5 }, key);
      // Walkable 52 m wooden ferry pier extending into the Shio-no-Ura Sea
      registerWalkableZone(
        {
          minX: cx - 2.9,
          maxX: cx + 2.9,
          minZ: cz + 16,
          maxZ: cz + 68,
          getY: () => cy - 1.58,
          surface: 'wood',
        },
        key
      );
    }
  }

  private buildBridgeEntity(def: BridgeCrossing): pc.Entity {
    const root = new pc.Entity(`StreamedBridge_${def.id}`);
    root.setLocalPosition(def.x, LAKE_WATER_LEVEL + 0.9, def.z);
    root.setLocalEulerAngles(0, (def.yawRad * 180) / Math.PI, 0);
    const m = this.mats;

    addBox(root, m.cedar, [0, 0.4, 0], [def.width, 0.32, def.length]);
    addBox(root, m.vermilion, [-def.width * 0.48, 1.15, 0], [0.18, 0.16, def.length]);
    addBox(root, m.vermilion, [def.width * 0.48, 1.15, 0], [0.18, 0.16, def.length]);
    for (let z = -def.length * 0.45; z <= def.length * 0.46; z += def.length * 0.3) {
      addCyl(root, m.darkTimber, [-def.width * 0.42, -1.8, z], [0.35, 4.4, 0.35]);
      addCyl(root, m.darkTimber, [def.width * 0.42, -1.8, z], [0.35, 4.4, 0.35]);
    }
    return root;
  }

  /**
   * Registers an oriented elevated WalkableZone for a streamed road×river bridge
   * so players in Walk mode traverse smoothly over rivers without dropping to the riverbed.
   */
  private registerBridgeWalkable(def: BridgeCrossing): void {
    const owner = `bridge:${def.id}`;
    removeWalkableZones(owner);
    const halfLen = def.length * 0.54;
    const halfW = def.width * 0.54;
    const rBound = Math.hypot(halfLen, halfW) + 1.0;
    const cosY = Math.cos(-def.yawRad);
    const sinY = Math.sin(-def.yawRad);
    const deckBaseY = LAKE_WATER_LEVEL + 1.48;

    registerWalkableZone(
      {
        minX: def.x - rBound,
        maxX: def.x + rBound,
        minZ: def.z - rBound,
        maxZ: def.z + rBound,
        getY: (wx, wz) => {
          const dx = wx - def.x;
          const dz = wz - def.z;
          const lx = dx * cosY - dz * sinY;
          const lz = dx * sinY + dz * cosY;
          if (Math.abs(lx) > halfW || Math.abs(lz) > halfLen) return Number.NaN;
          const arch = Math.cos((lz / halfLen) * Math.PI * 0.5) * 0.25;
          return deckBaseY + Math.max(0, arch);
        },
        surface: 'wood',
      },
      owner
    );
  }

  dispose(): void {
    for (const d of this.districts) {
      const key = `district:${d.def.id}`;
      this.spatialHash.removeCell(key);
      removeWalkableZones(key);
    }
    for (const b of this.bridges) {
      removeWalkableZones(`bridge:${b.def.id}`);
    }
  }
}
