import * as pc from 'playcanvas';
import { ActiveWeatherType, SeasonType, Vec3Like } from '../types';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { getWalkHeight, getWaterSurfaceAt } from './TerrainMath';
import { RegionId } from './WorldManifest';
import { clamp, mulberry32 } from '../utils/Noise';
import {
  ALL_WILDLIFE_SPECIES,
  WILDLIFE_SPECIES_CATALOG,
  WildlifeBehavior,
  WildlifeSpecies,
  evaluateGroundBehavior,
  pickGroundSpeciesForHabitat,
  resolveActiveInsectMode,
} from './WildlifeRules';

const GROUND_POOL_DESKTOP = 14;
const GROUND_POOL_MOBILE = 8;
const BIRD_COUNT_DESKTOP = 36;
const BIRD_COUNT_MOBILE = 20;
const FISH_COUNT = 40;
const INSECT_COUNT = 54;

interface PooledGroundAnimal {
  id: number;
  species: 'deer' | 'fox' | 'macaque' | 'rabbit';
  behavior: WildlifeBehavior;
  root: pc.Entity;
  body: pc.Entity;
  head: pc.Entity;
  legs: pc.Entity[];
  contactShadow: pc.Entity;
  x: number;
  y: number;
  z: number;
  yaw: number;
  phase: number;
  lodTick: number;
}

interface BirdAgent {
  angle: number;
  radius: number;
  heightOff: number;
  speed: number;
  wingPhase: number;
  cx: number;
  cz: number;
}

interface FishAgent {
  angle: number;
  radius: number;
  depthOff: number;
  speed: number;
  cx: number;
  cz: number;
}

interface InsectAgent {
  ox: number;
  oy: number;
  oz: number;
  cachedGroundY: number;
  phase: number;
  speed: number;
}

export interface WildlifeSnapshot {
  observedSpecies: WildlifeSpecies[];
  observedCount: number;
  totalSpecies: number;
  activeGroundAnimals: number;
  activeBirds: number;
  activeFish: number;
  activeInsectMode: 'butterfly' | 'firefly' | 'none';
  fleeingCount: number;
}

/**
 * Pooled Living Wildlife & Ecosystem Engine:
 * - Fixed-capacity pooled ground animals (deer, foxes, macaques, rabbits) recycled
 *   seamlessly by region habitat as the player explores the 64 km² world.
 * - Single-draw-call GPU instanced flocking birds, underwater fish schools, and
 *   daytime butterflies / twilight-night glowing fireflies.
 * - Distance-based Animation LOD (< 45 m full, 45–110 m half-rate, > 110 m coarse).
 * - Automatic wildlife observation tracking persisted in SaveSystem.
 */
export class WildlifeSystem {
  private readonly root: pc.Entity;
  private readonly groundPool: PooledGroundAnimal[] = [];
  private readonly speciesMats: Record<'deer' | 'fox' | 'macaque' | 'rabbit', pc.StandardMaterial>;
  private readonly contactShadowMat: pc.StandardMaterial;

  // Instanced flocking birds (1 draw call)
  private readonly birds: BirdAgent[] = [];
  private readonly birdData: Float32Array;
  private readonly birdVb: pc.VertexBuffer;
  private readonly birdEnt: pc.Entity;

  // Instanced fish schools (1 draw call)
  private readonly fish: FishAgent[] = [];
  private readonly fishData: Float32Array;
  private readonly fishVb: pc.VertexBuffer;
  private readonly fishEnt: pc.Entity;

  // Instanced butterflies / glowing fireflies (1 draw call)
  private readonly insects: InsectAgent[] = [];
  private readonly insectData: Float32Array;
  private readonly insectVb: pc.VertexBuffer;
  private readonly insectMat: pc.StandardMaterial;
  private readonly insectEnt: pc.Entity;
  private activeInsectMode: 'butterfly' | 'firefly' | 'none' = 'butterfly';

  private readonly observed = new Set<WildlifeSpecies>();
  private readonly rand = mulberry32(99173);
  private readonly newlyObservedBuf: WildlifeSpecies[] = [];
  private frameCounter = 0;

  private readonly tmpMat = new pc.Mat4();
  private readonly tmpPos = new pc.Vec3();
  private readonly tmpRot = new pc.Quat();
  private readonly tmpScl = new pc.Vec3();

  constructor(
    app: pc.Application,
    worldRoot: pc.Entity,
    registry: ResourceRegistry,
    isMobile: boolean,
    initialObserved: string[] = []
  ) {
    const device = app.graphicsDevice;
    this.root = new pc.Entity('WildlifeRoot');
    worldRoot.addChild(this.root);

    for (const s of initialObserved) {
      if (ALL_WILDLIFE_SPECIES.includes(s as WildlifeSpecies)) {
        this.observed.add(s as WildlifeSpecies);
      }
    }

    const mkMat = (r: number, g: number, b: number, gloss = 0.16) => {
      const m = registry.trackMaterial(new pc.StandardMaterial());
      m.diffuse = new pc.Color(r, g, b);
      m.gloss = gloss;
      m.update();
      return m;
    };

    this.speciesMats = {
      deer: mkMat(0.56, 0.39, 0.24),
      fox: mkMat(0.82, 0.34, 0.12),
      macaque: mkMat(0.46, 0.41, 0.37),
      rabbit: mkMat(0.84, 0.80, 0.74),
    };

    this.contactShadowMat = registry.trackMaterial(new pc.StandardMaterial());
    this.contactShadowMat.diffuse = new pc.Color(0.04, 0.05, 0.06);
    this.contactShadowMat.useLighting = false;
    this.contactShadowMat.opacity = 0.30;
    this.contactShadowMat.blendType = pc.BLEND_NORMAL;
    this.contactShadowMat.depthWrite = false;
    this.contactShadowMat.update();

    // 1. Pre-allocate pooled ground animals (zero runtime entity creation)
    const groundCount = isMobile ? GROUND_POOL_MOBILE : GROUND_POOL_DESKTOP;
    for (let i = 0; i < groundCount; i++) {
      const sp = pickGroundSpeciesForHabitat('kiri_no_mori', 'autumn', i);
      const animal = this.createPooledAnimal(i, sp);
      // Seed around initial sanctuary clearing & nearby woods
      const a = (i / groundCount) * Math.PI * 2;
      const dist = 16 + (i % 4) * 14;
      animal.x = Math.cos(a) * dist;
      animal.z = 12 + Math.sin(a) * dist;
      animal.y = getWalkHeight(animal.x, animal.z);
      animal.root.setLocalPosition(animal.x, animal.y, animal.z);
      this.root.addChild(animal.root);
      this.groundPool.push(animal);
    }

    const instFormat = pc.VertexFormat.getDefaultInstancingFormat(device);

    // 2. Single-draw-call Instanced Flocking Birds
    const birdCount = isMobile ? BIRD_COUNT_MOBILE : BIRD_COUNT_DESKTOP;
    const birdMesh = registry.trackMesh(
      pc.Mesh.fromGeometry(device, new pc.ConeGeometry({ baseRadius: 0.22, peakRadius: 0, height: 0.52, capSegments: 4 }))
    );
    const birdMat = mkMat(0.18, 0.20, 0.24, 0.2);
    this.birdData = new Float32Array(birdCount * 16);
    this.birdVb = registry.trackVertexBuffer(
      new pc.VertexBuffer(device, instFormat, birdCount, {
        usage: pc.BUFFER_DYNAMIC,
        data: this.birdData.buffer as ArrayBuffer,
      })
    );
    const birdMi = new pc.MeshInstance(birdMesh, birdMat);
    birdMi.cull = false;
    birdMi.setInstancing(this.birdVb);
    this.birdEnt = new pc.Entity('FlockingBirds');
    this.birdEnt.addComponent('render', { meshInstances: [birdMi], castShadows: false, receiveShadows: false });
    this.root.addChild(this.birdEnt);

    for (let i = 0; i < birdCount; i++) {
      this.birds.push({
        angle: this.rand() * Math.PI * 2,
        radius: 18 + this.rand() * 48,
        heightOff: 14 + this.rand() * 18,
        speed: 0.24 + this.rand() * 0.2,
        wingPhase: this.rand() * Math.PI * 2,
        cx: 0,
        cz: 0,
      });
    }

    // 3. Single-draw-call Instanced Fish Schools
    const fishMesh = registry.trackMesh(
      pc.Mesh.fromGeometry(device, new pc.SphereGeometry({ radius: 0.16, latitudeBands: 4, longitudeBands: 6 }))
    );
    const fishMat = mkMat(0.76, 0.84, 0.86, 0.65);
    this.fishData = new Float32Array(FISH_COUNT * 16);
    this.fishVb = registry.trackVertexBuffer(
      new pc.VertexBuffer(device, instFormat, FISH_COUNT, {
        usage: pc.BUFFER_DYNAMIC,
        data: this.fishData.buffer as ArrayBuffer,
      })
    );
    const fishMi = new pc.MeshInstance(fishMesh, fishMat);
    fishMi.cull = false;
    fishMi.setInstancing(this.fishVb);
    this.fishEnt = new pc.Entity('FishSchools');
    this.fishEnt.addComponent('render', { meshInstances: [fishMi], castShadows: false, receiveShadows: false });
    this.root.addChild(this.fishEnt);

    for (let i = 0; i < FISH_COUNT; i++) {
      this.fish.push({
        angle: this.rand() * Math.PI * 2,
        radius: 3.5 + this.rand() * 16,
        depthOff: 0.45 + this.rand() * 1.4,
        speed: 0.32 + this.rand() * 0.24,
        cx: i < 20 ? -540 : 1350,
        cz: i < 20 ? 2100 : 2910,
      });
    }

    // 4. Single-draw-call Instanced Butterflies & Glowing Fireflies
    const insectMesh = registry.trackMesh(
      pc.Mesh.fromGeometry(device, new pc.PlaneGeometry({ halfExtents: new pc.Vec2(0.08, 0.08) }))
    );
    this.insectMat = registry.trackMaterial(new pc.StandardMaterial());
    this.insectMat.diffuse = new pc.Color(0.98, 0.88, 0.42);
    this.insectMat.emissive = new pc.Color(0.95, 0.90, 0.35);
    this.insectMat.emissiveIntensity = 1.6;
    this.insectMat.cull = pc.CULLFACE_NONE;
    this.insectMat.update();

    this.insectData = new Float32Array(INSECT_COUNT * 16);
    this.insectVb = registry.trackVertexBuffer(
      new pc.VertexBuffer(device, instFormat, INSECT_COUNT, {
        usage: pc.BUFFER_DYNAMIC,
        data: this.insectData.buffer as ArrayBuffer,
      })
    );
    const insectMi = new pc.MeshInstance(insectMesh, this.insectMat);
    insectMi.cull = false;
    insectMi.setInstancing(this.insectVb);
    this.insectEnt = new pc.Entity('ButterfliesAndFireflies');
    this.insectEnt.addComponent('render', { meshInstances: [insectMi], castShadows: false, receiveShadows: false });
    this.root.addChild(this.insectEnt);

    for (let i = 0; i < INSECT_COUNT; i++) {
      this.insects.push({
        ox: (this.rand() - 0.5) * 36,
        oy: 0.9 + this.rand() * 3.2,
        oz: (this.rand() - 0.5) * 36,
        cachedGroundY: 0,
        phase: this.rand() * Math.PI * 2,
        speed: 0.7 + this.rand() * 0.8,
      });
    }
  }

  private createPooledAnimal(id: number, species: 'deer' | 'fox' | 'macaque' | 'rabbit'): PooledGroundAnimal {
    const root = new pc.Entity(`Wildlife_${id}`);
    const mat = this.speciesMats[species];
    const body = new pc.Entity();
    body.addComponent('render', { type: 'box', material: mat, castShadows: true });
    const head = new pc.Entity();
    head.addComponent('render', { type: 'box', material: mat, castShadows: false });
    root.addChild(body);
    root.addChild(head);

    const legs: pc.Entity[] = [];
    for (let i = 0; i < 4; i++) {
      const leg = new pc.Entity();
      leg.addComponent('render', { type: 'cylinder', material: mat, castShadows: false });
      root.addChild(leg);
      legs.push(leg);
    }

    const contactShadow = new pc.Entity('ContactShadow');
    contactShadow.addComponent('render', { type: 'cylinder', material: this.contactShadowMat, castShadows: false, receiveShadows: false });
    contactShadow.setLocalPosition(0, 0.02, 0);
    contactShadow.setLocalScale(0.75, 0.015, 1.15);
    root.addChild(contactShadow);

    const animal: PooledGroundAnimal = {
      id,
      species,
      behavior: 'grazing',
      root,
      body,
      head,
      legs,
      contactShadow,
      x: 0,
      y: 0,
      z: 0,
      yaw: this.rand() * Math.PI * 2,
      phase: this.rand() * Math.PI * 2,
      lodTick: id % 2,
    };
    this.applySpeciesGeometry(animal, species);
    return animal;
  }

  private applySpeciesGeometry(a: PooledGroundAnimal, species: 'deer' | 'fox' | 'macaque' | 'rabbit'): void {
    a.species = species;
    const mat = this.speciesMats[species];
    if (a.body.render) a.body.render.material = mat;
    if (a.head.render) a.head.render.material = mat;
    for (const l of a.legs) if (l.render) l.render.material = mat;

    if (species === 'deer') {
      a.body.setLocalPosition(0, 0.95, 0);
      a.body.setLocalScale(0.46, 0.44, 1.15);
      a.head.setLocalPosition(0, 1.48, -0.62);
      a.head.setLocalScale(0.24, 0.30, 0.42);
      const lc: Array<[number, number]> = [[-0.16, -0.4], [0.16, -0.4], [-0.16, 0.4], [0.16, 0.4]];
      a.legs.forEach((l, i) => { l.setLocalPosition(lc[i][0], 0.42, lc[i][1]); l.setLocalScale(0.1, 0.85, 0.1); });
    } else if (species === 'fox') {
      a.body.setLocalPosition(0, 0.45, 0);
      a.body.setLocalScale(0.32, 0.28, 0.78);
      a.head.setLocalPosition(0, 0.62, -0.46);
      a.head.setLocalScale(0.22, 0.20, 0.34);
      const lc: Array<[number, number]> = [[-0.12, -0.26], [0.12, -0.26], [-0.12, 0.26], [0.12, 0.26]];
      a.legs.forEach((l, i) => { l.setLocalPosition(lc[i][0], 0.22, lc[i][1]); l.setLocalScale(0.08, 0.44, 0.08); });
    } else if (species === 'macaque') {
      a.body.setLocalPosition(0, 0.56, 0);
      a.body.setLocalScale(0.38, 0.48, 0.42);
      a.head.setLocalPosition(0, 0.92, -0.14);
      a.head.setLocalScale(0.26, 0.26, 0.26);
      const lc: Array<[number, number]> = [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]];
      a.legs.forEach((l, i) => { l.setLocalPosition(lc[i][0], 0.22, lc[i][1]); l.setLocalScale(0.09, 0.44, 0.09); });
    } else {
      // Mountain Hare (rabbit)
      a.body.setLocalPosition(0, 0.24, 0);
      a.body.setLocalScale(0.24, 0.22, 0.40);
      a.head.setLocalPosition(0, 0.40, -0.20);
      a.head.setLocalScale(0.18, 0.22, 0.20);
      const lc: Array<[number, number]> = [[-0.08, -0.12], [0.08, -0.12], [-0.08, 0.12], [0.08, 0.12]];
      a.legs.forEach((l, i) => { l.setLocalPosition(lc[i][0], 0.10, lc[i][1]); l.setLocalScale(0.06, 0.20, 0.06); });
    }
  }

  resetObservations(): void {
    this.observed.clear();
  }

  setContactShadowsEnabled(enabled: boolean): void {
    for (const a of this.groundPool) {
      a.contactShadow.enabled = enabled;
    }
  }

  getSnapshot(): WildlifeSnapshot {
    let fleeing = 0;
    for (const a of this.groundPool) if (a.behavior === 'fleeing') fleeing++;
    return {
      observedSpecies: [...this.observed],
      observedCount: this.observed.size,
      totalSpecies: ALL_WILDLIFE_SPECIES.length,
      activeGroundAnimals: this.groundPool.length,
      activeBirds: this.birds.length,
      activeFish: this.fish.length,
      activeInsectMode: this.activeInsectMode,
      fleeingCount: fleeing,
    };
  }

  /**
   * Advances pooled ground wildlife (with Animation LOD & habitat recycling),
   * flocking birds, underwater fish schools, butterflies/fireflies, and returns
   * any newly observed wildlife species for discovery toasts & SaveSystem.
   */
  update(
    dt: number,
    elapsedTime: number,
    camWorldPos: Vec3Like,
    regionId: RegionId,
    season: SeasonType,
    weather: ActiveWeatherType,
    timeHours: number
  ): WildlifeSpecies[] {
    const cDt = clamp(dt, 0, 0.05);
    this.frameCounter++;
    this.newlyObservedBuf.length = 0;
    const observe = (sp: WildlifeSpecies) => {
      if (!this.observed.has(sp)) {
        this.observed.add(sp);
        this.newlyObservedBuf.push(sp);
      }
    };

    // 1. Pooled Ground Wildlife (Habitat Recycling + Behavior FSM + Animation LOD)
    for (let i = 0; i < this.groundPool.length; i++) {
      const a = this.groundPool[i];
      const dxP = a.x - camWorldPos.x;
      const dzP = a.z - camWorldPos.z;
      const distP = Math.hypot(dxP, dzP);

      // Recycle far-away pooled animals smoothly into current region habitat
      if (distP > 145) {
        const ang = this.rand() * Math.PI * 2;
        const rad = 28 + this.rand() * 56;
        const nx = camWorldPos.x + Math.cos(ang) * rad;
        const nz = camWorldPos.z + Math.sin(ang) * rad;
        if (getWaterSurfaceAt(nx, nz) === null) {
          const nextSp = pickGroundSpeciesForHabitat(regionId, season, this.frameCounter + i);
          if (nextSp !== a.species) this.applySpeciesGeometry(a, nextSp);
          a.x = nx;
          a.z = nz;
          a.y = getWalkHeight(nx, nz);
          a.yaw = this.rand() * Math.PI * 2;
        }
        continue;
      }

      // Animation LOD: half-rate update beyond 45 m
      if (distP > 45 && (this.frameCounter + a.lodTick) % 2 !== 0) continue;

      if (distP < 24) observe(a.species);

      const phaseVal = (Math.sin(elapsedTime * 0.18 + a.phase) + 1) * 0.5;
      a.behavior = evaluateGroundBehavior(a.species, distP, weather, timeHours, phaseVal);
      const info = WILDLIFE_SPECIES_CATALOG[a.species];

      let spd = 0;
      if (a.behavior === 'fleeing') {
        a.yaw = Math.atan2(-dxP, -dzP);
        spd = info.fleeSpeed;
      } else if (a.behavior === 'foraging') {
        a.yaw += Math.sin(elapsedTime * 0.6 + a.phase) * 0.7 * cDt;
        spd = info.baseSpeed;
      } else if (a.behavior === 'grazing') {
        spd = info.baseSpeed * 0.25;
      }

      if (spd > 0.05) {
        const nx = a.x - Math.sin(a.yaw) * spd * cDt;
        const nz = a.z - Math.cos(a.yaw) * spd * cDt;
        if (getWaterSurfaceAt(nx, nz) === null) {
          a.x = nx;
          a.z = nz;
          a.y = getWalkHeight(nx, nz);
        } else {
          a.yaw += Math.PI * 0.65;
        }
      }

      const hop = a.species === 'rabbit' && spd > 0.5 ? Math.abs(Math.sin(elapsedTime * 11 + a.phase)) * 0.22 : 0;
      a.root.setLocalPosition(a.x, a.y + hop, a.z);
      a.root.setLocalEulerAngles(0, (a.yaw * 180) / Math.PI, 0);

      // Full limb animation only within 45 m (Animation LOD)
      if (distP < 45) {
        const swing = spd > 0.2 ? Math.sin(elapsedTime * (a.behavior === 'fleeing' ? 14 : 7) + a.phase) * 28 : 0;
        a.legs[0].setLocalEulerAngles(swing, 0, 0);
        a.legs[1].setLocalEulerAngles(-swing, 0, 0);
        a.legs[2].setLocalEulerAngles(-swing, 0, 0);
        a.legs[3].setLocalEulerAngles(swing, 0, 0);
        // Grazing head nod
        const grazePitch = a.behavior === 'grazing' ? -30 + Math.sin(elapsedTime * 2.5 + a.phase) * 8 : 0;
        a.head.setLocalEulerAngles(grazePitch, 0, 0);
      }
    }

    // 2. Flocking Birds (1 GPU instanced draw call; 30 Hz staggered upload, 1 terrain sample/frame)
    const birdHidden = weather === 'storm';
    this.birdEnt.enabled = !birdHidden;
    if (!birdHidden) {
      observe('bird');
      const birdStepDt = cDt * 2;
      if (this.frameCounter % 2 === 0 || this.frameCounter <= 2) {
        const baseBirdY = Math.max(camWorldPos.y + 8, getWalkHeight(camWorldPos.x, camWorldPos.z) + 12);
        for (let i = 0; i < this.birds.length; i++) {
          const b = this.birds[i];
          b.angle += b.speed * birdStepDt;
          const bx = camWorldPos.x + Math.cos(b.angle) * b.radius;
          const bz = camWorldPos.z + Math.sin(b.angle) * b.radius;
          const by = baseBirdY + (b.heightOff - 12) + Math.sin(elapsedTime * 2.2 + b.wingPhase) * 1.4;
          const yawDeg = ((-b.angle) * 180) / Math.PI;
          const flap = 1.0 + Math.sin(elapsedTime * 12 + b.wingPhase) * 0.35;
          this.tmpPos.set(bx, by, bz);
          this.tmpRot.setFromEulerAngles(90, yawDeg, 0);
          this.tmpScl.set(1.8 * flap, 1.0, 0.35);
          this.tmpMat.setTRS(this.tmpPos, this.tmpRot, this.tmpScl);
          this.birdData.set(this.tmpMat.data, i * 16);
        }
        const locked = new Float32Array(this.birdVb.lock() as ArrayBuffer);
        locked.set(this.birdData);
        this.birdVb.unlock();
      }
    }

    // 3. Fish Schools (distance-culled when > 260 m from Lake Kagami & Harbor; 30 Hz upload)
    const distLake = Math.hypot(camWorldPos.x - (-540), camWorldPos.z - 2100);
    const distHarbor = Math.hypot(camWorldPos.x - 1350, camWorldPos.z - 2910);
    const nearFishSchools = distLake < 260 || distHarbor < 260;
    const nearWater = nearFishSchools ? getWaterSurfaceAt(camWorldPos.x, camWorldPos.z) : null;
    if (nearWater !== null) observe('fish');
    this.fishEnt.enabled = nearFishSchools;
    if (nearFishSchools && (this.frameCounter % 2 === 1 || this.frameCounter <= 2)) {
      const fishStepDt = cDt * 2;
      for (let i = 0; i < this.fish.length; i++) {
        const f = this.fish[i];
        f.angle += f.speed * fishStepDt;
        const fx = f.cx + Math.cos(f.angle) * f.radius;
        const fz = f.cz + Math.sin(f.angle) * f.radius;
        const wY = i < 20 ? 4.2 : 0.0;
        this.tmpPos.set(fx, wY - f.depthOff, fz);
        this.tmpRot.setFromEulerAngles(0, (-f.angle * 180) / Math.PI, 0);
        this.tmpScl.set(0.75, 0.7, 2.2);
        this.tmpMat.setTRS(this.tmpPos, this.tmpRot, this.tmpScl);
        this.fishData.set(this.tmpMat.data, i * 16);
      }
      const fLock = new Float32Array(this.fishVb.lock() as ArrayBuffer);
      fLock.set(this.fishData);
      this.fishVb.unlock();
    }

    // 4. Butterflies (Spring/Summer Day) & Glowing Fireflies (Twilight/Night)
    // Staggered terrain height refresh + 30 Hz GPU upload cuts terrain samples by ~87%
    const nextInsect = resolveActiveInsectMode(season, weather, timeHours);
    if (nextInsect !== this.activeInsectMode) {
      this.activeInsectMode = nextInsect;
      if (nextInsect === 'firefly') {
        this.insectMat.diffuse.set(0.85, 1.0, 0.45);
        this.insectMat.emissive.set(0.78, 1.0, 0.32);
        this.insectMat.emissiveIntensity = 2.4;
        this.insectMat.update();
      } else if (nextInsect === 'butterfly') {
        this.insectMat.diffuse.set(0.98, 0.78, 0.34);
        this.insectMat.emissive.set(0.45, 0.32, 0.14);
        this.insectMat.emissiveIntensity = 0.6;
        this.insectMat.update();
      }
    }
    this.insectEnt.enabled = nextInsect !== 'none';
    if (nextInsect !== 'none') {
      observe(nextInsect);
      if (this.frameCounter % 2 === 1 || this.frameCounter <= 2) {
        const bucket = (this.frameCounter >> 1) & 7;
        for (let i = 0; i < this.insects.length; i++) {
          const ins = this.insects[i];
          const ix = camWorldPos.x + ins.ox + Math.sin(elapsedTime * ins.speed + ins.phase) * 2.2;
          const iz = camWorldPos.z + ins.oz + Math.cos(elapsedTime * ins.speed * 0.8 + ins.phase) * 2.2;
          if ((i & 7) === bucket || this.frameCounter <= 2) {
            ins.cachedGroundY = getWalkHeight(ix, iz);
          }
          const iy = ins.cachedGroundY + ins.oy + Math.sin(elapsedTime * 2.4 + ins.phase) * 0.45;
          const pulse = nextInsect === 'firefly' ? 0.55 + 0.55 * Math.sin(elapsedTime * 4.5 + ins.phase) : 1.0;
          this.tmpPos.set(ix, iy, iz);
          this.tmpRot.setFromEulerAngles(elapsedTime * 120 + i * 21, elapsedTime * 80 + i * 17, 0);
          this.tmpScl.set(pulse, pulse, pulse);
          this.tmpMat.setTRS(this.tmpPos, this.tmpRot, this.tmpScl);
          this.insectData.set(this.tmpMat.data, i * 16);
        }
        const iLock = new Float32Array(this.insectVb.lock() as ArrayBuffer);
        iLock.set(this.insectData);
        this.insectVb.unlock();
      }
    }

    return this.newlyObservedBuf;
  }
}
