import * as pc from 'playcanvas';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { SpatialHashGrid } from './SpatialHash';
import {
  DistrictDefinition,
  LAKE_WATER_LEVEL,
  SEVEN_REGION_MANIFEST,
} from './WorldManifest';
import { BridgeCrossing, getBridgeCrossings } from './RoadAndRiverNetwork';
import {
  ArchMaterialPalette,
  createArchMaterialPalette,
  createChozuya,
  createKomainu,
  createThreeTierPagoda,
  createTimberPavilion,
} from './ModularAssets';

interface StreamedDistrictRuntime {
  def: DistrictDefinition;
  root: pc.Entity | null;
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
 * Manages lazy-mounted, distance-streamed handcrafted regional districts (6 outer districts
 * from SEVEN_REGION_MANIFEST) and automatic road×river arched bridges.
 * - Zero startup cost for distant districts; entities are built on first visit, cached,
 *   and enabled/disabled cleanly while inserting/evicting SpatialHashGrid colliders.
 * - Parented under WorldRoot so floating-origin rebasing shifts all districts atomically.
 */
export class StreamedDistrictManager {
  private readonly mats: ArchMaterialPalette;
  private readonly districtsRoot: pc.Entity;
  private readonly districts: StreamedDistrictRuntime[];
  private readonly bridges: StreamedBridgeRuntime[];

  constructor(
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
      .map((def) => ({ def, root: null, mounted: false }));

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
      const shouldUnmount = dist > d.def.streamRadius + 96; // Hysteresis prevents thrashing

      if (shouldMount && !d.mounted) {
        if (!d.root) {
          d.root = this.buildDistrictEntity(d.def);
          this.districtsRoot.addChild(d.root);
        }
        d.root.enabled = true;
        d.mounted = true;
        this.registerDistrictColliders(d.def);
      } else if (shouldUnmount && d.mounted) {
        if (d.root) d.root.enabled = false;
        d.mounted = false;
        this.spatialHash.removeCell(`district:${d.def.id}`);
      }
    }

    // 2. Stream automatic road×river arched bridges
    for (const b of this.bridges) {
      const dist = Math.hypot(camWorldX - b.def.x, camWorldZ - b.def.z);
      if (dist <= 420 && !b.mounted) {
        if (!b.root) {
          b.root = this.buildBridgeEntity(b.def);
          this.districtsRoot.addChild(b.root);
        }
        b.root.enabled = true;
        b.mounted = true;
      } else if (dist > 510 && b.mounted) {
        if (b.root) b.root.enabled = false;
        b.mounted = false;
      }
    }
  }

  private buildDistrictEntity(def: DistrictDefinition): pc.Entity {
    const root = new pc.Entity(`District_${def.id}`);
    root.setLocalPosition(def.centerX, def.terraceY, def.centerZ);
    const m = this.mats;

    if (def.kind === 'bamboo_village') {
      // Kaze-no-Mura Bamboo Craft & Tea Village
      const tea = createTimberPavilion(m, { name: 'TeaHall', width: 9.0, depth: 6.2, height: 3.4, hasNoren: true });
      tea.setLocalPosition(-12, 0, -6);
      tea.setLocalEulerAngles(0, 20, 0);
      root.addChild(tea);

      const craft = createTimberPavilion(m, { name: 'BambooWorkshop', width: 8.2, depth: 5.8, height: 3.2, hasNoren: true });
      craft.setLocalPosition(12, 0, -4);
      craft.setLocalEulerAngles(0, -18, 0);
      root.addChild(craft);

      const chozuya = createChozuya(m);
      chozuya.setLocalPosition(0, 0, 8);
      root.addChild(chozuya);
    } else if (def.kind === 'castle_ruins') {
      // Kuroki Castle Ruins: Mossy Ishigaki stone ramparts + Five-Tier/Three-Tier Crimson Pagoda
      addBox(root, m.stone, [0, 2.2, 0], [22, 4.4, 22]);
      addBox(root, m.darkStone, [0, 4.5, 0], [20.5, 0.35, 20.5]);
      const pagoda = createThreeTierPagoda(m);
      pagoda.setLocalPosition(0, 4.65, 0);
      root.addChild(pagoda);
      // Stone watchtower bastion walls
      addBox(root, m.stone, [-14, 1.8, 12], [6, 3.6, 2.2]);
      addBox(root, m.stone, [14, 1.8, 12], [6, 3.6, 2.2]);
    } else if (def.kind === 'summit_shrine') {
      // Hakurei Okumiya Summit Shrine
      const hall = createTimberPavilion(m, { name: 'OkumiyaHall', width: 8.8, depth: 6.4, height: 3.6 });
      hall.setLocalPosition(0, 0, -6);
      root.addChild(hall);
      // Summit Vermilion Torii
      addCyl(root, m.vermilion, [-2.6, 3.2, 10], [0.46, 6.4, 0.46]);
      addCyl(root, m.vermilion, [2.6, 3.2, 10], [0.46, 6.4, 0.46]);
      addBox(root, m.vermilion, [0, 6.4, 10], [7.6, 0.42, 0.56]);
      addBox(root, m.vermilion, [0, 5.3, 10], [6.4, 0.28, 0.34]);
      for (const sx of [-3.4, 3.4]) {
        const k = createKomainu(m);
        k.setLocalPosition(sx, 0, 4.5);
        root.addChild(k);
      }
    } else if (def.kind === 'cliff_temple') {
      // Kakezukuri Cliff-Hanging Timber Temple on tall cedar stilts
      for (const sx of [-6, -2, 2, 6]) {
        for (const sz of [-4, 0, 4]) {
          addCyl(root, m.darkTimber, [sx, -4.5, sz], [0.45, 9.0, 0.45]);
        }
      }
      const temple = createTimberPavilion(m, { name: 'CliffTempleHall', width: 12.0, depth: 8.0, height: 4.0 });
      root.addChild(temple);
    } else if (def.kind === 'floating_torii') {
      // Lake Kagami Mizu-no-Miya Island Shrine + Iconic Floating Vermilion Grand Torii in Lake
      const shrine = createTimberPavilion(m, { name: 'LakeIslandShrine', width: 9.2, depth: 6.8, height: 3.6 });
      root.addChild(shrine);

      // Giant Floating Torii standing in Lake Kagami waters east of the islet
      const waterRelY = LAKE_WATER_LEVEL - def.terraceY;
      addCyl(root, m.vermilion, [72, waterRelY + 4.8, -5.2], [0.78, 12.0, 0.78]);
      addCyl(root, m.vermilion, [72, waterRelY + 4.8, 5.2], [0.78, 12.0, 0.78]);
      addBox(root, m.vermilion, [72, waterRelY + 10.8, 0], [0.95, 0.72, 15.2]);
      addBox(root, m.vermilion, [72, waterRelY + 8.8, 0], [0.65, 0.48, 13.0]);
      // Wooden landing pier
      addBox(root, m.cedar, [44, waterRelY + 0.55, 0], [26, 0.35, 3.6]);
    } else if (def.kind === 'harbor_town') {
      // Shio-no-Ura Harbor Town: Coastal Timber Warehouses, Lighthouse & Wooden Ferry Pier
      const inn = createTimberPavilion(m, { name: 'HarborInn', width: 10.5, depth: 7.0, height: 3.8, hasNoren: true });
      inn.setLocalPosition(-16, 0, -10);
      root.addChild(inn);

      const market = createTimberPavilion(m, { name: 'FishMarket', width: 9.5, depth: 6.2, height: 3.4, hasNoren: true });
      market.setLocalPosition(14, 0, -8);
      root.addChild(market);

      // Coastal Stone Lighthouse Tower
      addCyl(root, m.stone, [26, 3.5, 16], [4.2, 7.0, 4.2]);
      addCyl(root, m.plaster, [26, 10.5, 16], [2.9, 8.0, 2.9]);
      addCyl(root, m.shojiGlow, [26, 15.2, 16], [2.2, 1.8, 2.2]);
      addBox(root, m.roofTile, [26, 16.6, 16], [3.4, 0.6, 3.4]);

      // Wooden Ferry Pier extending south into the Shio-no-Ura Inland Sea
      addBox(root, m.cedar, [0, -1.8, 42], [5.4, 0.4, 52]);
      for (let z = 20; z <= 64; z += 8) {
        addCyl(root, m.darkTimber, [-2.3, -3.5, z], [0.32, 3.6, 0.32]);
        addCyl(root, m.darkTimber, [2.3, -3.5, z], [0.32, 3.6, 0.32]);
      }
    }

    return root;
  }

  private registerDistrictColliders(def: DistrictDefinition): void {
    const key = `district:${def.id}`;
    this.spatialHash.removeCell(key);
    if (def.kind === 'castle_ruins') {
      this.spatialHash.addBox(
        { minX: def.centerX - 11.2, maxX: def.centerX + 11.2, minZ: def.centerZ - 11.2, maxZ: def.centerZ + 11.2 },
        key
      );
    } else if (def.kind === 'harbor_town') {
      this.spatialHash.addCircle({ x: def.centerX + 26, z: def.centerZ + 16, radius: 2.6 }, key);
      this.spatialHash.addBox(
        { minX: def.centerX - 21.5, maxX: def.centerX - 10.5, minZ: def.centerZ - 13.8, maxZ: def.centerZ - 6.2 },
        key
      );
    } else {
      this.spatialHash.addCircle({ x: def.centerX, z: def.centerZ, radius: 4.5 }, key);
    }
  }

  private buildBridgeEntity(def: BridgeCrossing): pc.Entity {
    const root = new pc.Entity(`StreamedBridge_${def.id}`);
    root.setLocalPosition(def.x, LAKE_WATER_LEVEL + 0.9, def.z);
    root.setLocalEulerAngles(0, (def.yawRad * 180) / Math.PI, 0);
    const m = this.mats;

    // Arched vermilion timber bridge deck & handrails
    addBox(root, m.cedar, [0, 0.4, 0], [def.width, 0.32, def.length]);
    addBox(root, m.vermilion, [-def.width * 0.48, 1.15, 0], [0.18, 0.16, def.length]);
    addBox(root, m.vermilion, [def.width * 0.48, 1.15, 0], [0.18, 0.16, def.length]);
    for (let z = -def.length * 0.45; z <= def.length * 0.46; z += def.length * 0.3) {
      addCyl(root, m.darkTimber, [-def.width * 0.42, -1.8, z], [0.35, 4.4, 0.35]);
      addCyl(root, m.darkTimber, [def.width * 0.42, -1.8, z], [0.35, 4.4, 0.35]);
    }
    return root;
  }

  dispose(): void {
    for (const d of this.districts) {
      this.spatialHash.removeCell(`district:${d.def.id}`);
    }
  }
}
