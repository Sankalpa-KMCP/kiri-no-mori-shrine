import * as pc from 'playcanvas';
import { ActiveWeatherType, SeasonType, Vec3Like } from '../types';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { SpatialHashGrid } from './SpatialHash';
import { getWalkHeight } from './TerrainMath';
import { clamp } from '../utils/Noise';
import {
  NpcActivity,
  NpcDefinition,
  NpcDialogueContext,
  REGIONAL_NPCS,
  buildNpcDialogue,
  evaluateNpcSchedule,
} from './NpcRules';

const NPC_POOL_DESKTOP = 12;
const NPC_POOL_MOBILE = 7;

interface PooledNpcEntity {
  slotIndex: number;
  npc: NpcDefinition;
  activity: NpcActivity;
  root: pc.Entity;
  torso: pc.Entity;
  trim: pc.Entity;
  head: pc.Entity;
  hat: pc.Entity;
  staff: pc.Entity;
  leftArm: pc.Entity;
  rightArm: pc.Entity;
  leftLeg: pc.Entity;
  rightLeg: pc.Entity;
  contactShadow: pc.Entity;
  coatMat: pc.StandardMaterial;
  trimMat: pc.StandardMaterial;
  x: number;
  y: number;
  z: number;
  yaw: number;
  moving: boolean;
  phase: number;
  lastTargetWp: number;
}

export interface NpcInteractionInfo {
  id: string;
  name: string;
  titleJp: string;
  role: NpcDefinition['role'];
  settlementName: string;
  activity: NpcActivity;
  distance: number;
}

export interface NpcSnapshot {
  activeSlots: number;
  visibleCount: number;
  totalNpcs: number;
  metNpcIds: string[];
  metCount: number;
  nearestNpc: NpcInteractionInfo | null;
  activities: Record<string, NpcActivity>;
}

/**
 * Pooled Living Settlements & Regional Inhabitants System (Phase 10):
 * - Fixed-capacity articulated NPC pool (12 desktop / 7 mobile, zero runtime GPU allocations).
 * - Deterministic daily schedules (working, strolling, socializing, sheltering, resting)
 *   driven by time-of-day, weather, and season for persistent settlement activity across streaming.
 * - SpatialHashGrid obstacle avoidance & gentle NPC-to-NPC separation.
 * - Simulation LOD (< 45 m full animation + avoidance, 45–110 m half-rate, > 110 m parked/culled).
 * - Contextual player conversations & persisted met-NPC tracking.
 */
export class NpcSystem {
  private readonly root: pc.Entity;
  private readonly pool: PooledNpcEntity[] = [];
  private readonly metNpcs = new Set<string>();
  private readonly skinMat: pc.StandardMaterial;
  private readonly hatMat: pc.StandardMaterial;
  private readonly staffMat: pc.StandardMaterial;
  private readonly contactShadowMat: pc.StandardMaterial;
  private frameCounter = 0;
  private nearestInfo: NpcInteractionInfo | null = null;
  private lastCtx: NpcDialogueContext = {
    season: 'autumn',
    weather: 'clear',
    timeHours: 10,
    activity: 'working',
    discoveredLandmarks: 0,
    observedWildlife: 0,
  };

  constructor(
    _app: pc.Application,
    worldRoot: pc.Entity,
    registry: ResourceRegistry,
    private readonly spatialHash: SpatialHashGrid,
    isMobile: boolean,
    initialMetNpcs: string[] = []
  ) {
    this.root = new pc.Entity('LivingSettlementNpcs');
    worldRoot.addChild(this.root);

    for (const id of initialMetNpcs) {
      if (REGIONAL_NPCS.some((n) => n.id === id)) {
        this.metNpcs.add(id);
      }
    }

    const mkMat = (r: number, g: number, b: number, gloss = 0.16) => {
      const m = registry.trackMaterial(new pc.StandardMaterial());
      m.diffuse = new pc.Color(r, g, b);
      m.gloss = gloss;
      m.update();
      return m;
    };

    this.skinMat = mkMat(0.91, 0.78, 0.66, 0.14);
    this.hatMat = mkMat(0.76, 0.64, 0.42, 0.12);
    this.staffMat = mkMat(0.42, 0.30, 0.18, 0.15);

    this.contactShadowMat = registry.trackMaterial(new pc.StandardMaterial());
    this.contactShadowMat.diffuse = new pc.Color(0.04, 0.05, 0.06);
    this.contactShadowMat.useLighting = false;
    this.contactShadowMat.opacity = 0.34;
    this.contactShadowMat.blendType = pc.BLEND_NORMAL;
    this.contactShadowMat.depthWrite = false;
    this.contactShadowMat.update();

    const poolCount = isMobile ? NPC_POOL_MOBILE : NPC_POOL_DESKTOP;
    for (let i = 0; i < poolCount; i++) {
      const def = REGIONAL_NPCS[i % REGIONAL_NPCS.length];
      const ent = this.createPooledNpc(i, def, registry);
      this.root.addChild(ent.root);
      this.pool.push(ent);
    }
  }

  private createPooledNpc(slotIndex: number, def: NpcDefinition, registry: ResourceRegistry): PooledNpcEntity {
    const root = new pc.Entity(`NpcSlot_${slotIndex}`);
    const coatMat = registry.trackMaterial(new pc.StandardMaterial());
    coatMat.diffuse = new pc.Color(def.coatColor[0], def.coatColor[1], def.coatColor[2]);
    coatMat.gloss = 0.15;
    coatMat.update();

    const trimMat = registry.trackMaterial(new pc.StandardMaterial());
    trimMat.diffuse = new pc.Color(def.trimColor[0], def.trimColor[1], def.trimColor[2]);
    trimMat.gloss = 0.18;
    trimMat.update();

    const torso = new pc.Entity('Torso');
    torso.addComponent('render', { type: 'cylinder', material: coatMat, castShadows: true });
    torso.setLocalPosition(0, 0.96, 0);
    torso.setLocalScale(0.46, 0.88, 0.36);

    const trim = new pc.Entity('Obi');
    trim.addComponent('render', { type: 'cylinder', material: trimMat, castShadows: false });
    trim.setLocalPosition(0, 0.72, 0);
    trim.setLocalScale(0.50, 0.24, 0.40);

    const head = new pc.Entity('Head');
    head.addComponent('render', { type: 'sphere', material: this.skinMat, castShadows: false });
    head.setLocalPosition(0, 1.54, 0);
    head.setLocalScale(0.32, 0.34, 0.32);

    const hat = new pc.Entity('KasaHat');
    hat.addComponent('render', { type: 'cone', material: this.hatMat, castShadows: false });
    hat.setLocalPosition(0, 1.74, 0);
    hat.setLocalScale(0.86, 0.28, 0.86);
    hat.enabled = def.hasHat;

    const staff = new pc.Entity('Staff');
    staff.addComponent('render', { type: 'cylinder', material: this.staffMat, castShadows: false });
    staff.setLocalPosition(0.34, 0.92, -0.14);
    staff.setLocalScale(0.045, 1.82, 0.045);
    staff.enabled = def.hasStaff;

    const leftArm = new pc.Entity('ArmL');
    leftArm.addComponent('render', { type: 'box', material: coatMat, castShadows: false });
    leftArm.setLocalPosition(-0.29, 1.05, 0);
    leftArm.setLocalScale(0.13, 0.56, 0.13);

    const rightArm = new pc.Entity('ArmR');
    rightArm.addComponent('render', { type: 'box', material: coatMat, castShadows: false });
    rightArm.setLocalPosition(0.29, 1.05, 0);
    rightArm.setLocalScale(0.13, 0.56, 0.13);

    const leftLeg = new pc.Entity('LegL');
    leftLeg.addComponent('render', { type: 'cylinder', material: trimMat, castShadows: false });
    leftLeg.setLocalPosition(-0.12, 0.34, 0);
    leftLeg.setLocalScale(0.14, 0.68, 0.14);

    const rightLeg = new pc.Entity('LegR');
    rightLeg.addComponent('render', { type: 'cylinder', material: trimMat, castShadows: false });
    rightLeg.setLocalPosition(0.12, 0.34, 0);
    rightLeg.setLocalScale(0.14, 0.68, 0.14);

    const contactShadow = new pc.Entity('ContactShadow');
    contactShadow.addComponent('render', { type: 'cylinder', material: this.contactShadowMat, castShadows: false, receiveShadows: false });
    contactShadow.setLocalPosition(0, 0.025, 0);
    contactShadow.setLocalScale(0.72, 0.015, 0.72);

    root.addChild(torso);
    root.addChild(trim);
    root.addChild(head);
    root.addChild(hat);
    root.addChild(staff);
    root.addChild(leftArm);
    root.addChild(rightArm);
    root.addChild(leftLeg);
    root.addChild(rightLeg);
    root.addChild(contactShadow);

    const wp0 = def.waypoints[0];
    const y0 = getWalkHeight(wp0.x, wp0.z);
    root.setLocalPosition(wp0.x, y0, wp0.z);

    return {
      slotIndex,
      npc: def,
      activity: 'working',
      root,
      torso,
      trim,
      head,
      hat,
      staff,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      contactShadow,
      coatMat,
      trimMat,
      x: wp0.x,
      y: y0,
      z: wp0.z,
      yaw: 0,
      moving: false,
      phase: slotIndex * 1.17,
      lastTargetWp: 0,
    };
  }

  private reassignSlot(slot: PooledNpcEntity, def: NpcDefinition, wpIndex: 0 | 1 | 2 | 3): void {
    slot.npc = def;
    slot.coatMat.diffuse.set(def.coatColor[0], def.coatColor[1], def.coatColor[2]);
    slot.coatMat.update();
    slot.trimMat.diffuse.set(def.trimColor[0], def.trimColor[1], def.trimColor[2]);
    slot.trimMat.update();
    slot.hat.enabled = def.hasHat;
    slot.staff.enabled = def.hasStaff;

    const wp = def.waypoints[wpIndex];
    slot.x = wp.x;
    slot.z = wp.z;
    slot.y = getWalkHeight(wp.x, wp.z);
    slot.lastTargetWp = wpIndex;
    slot.root.setLocalPosition(slot.x, slot.y, slot.z);
  }

  resetMetNpcs(): void {
    this.metNpcs.clear();
  }

  setContactShadowsEnabled(enabled: boolean): void {
    for (const s of this.pool) {
      s.contactShadow.enabled = enabled;
    }
  }

  getNearestInteractable(): NpcInteractionInfo | null {
    return this.nearestInfo;
  }

  /**
   * Initiates a contextual conversation with the nearest interactable NPC
   * (or a specified NPC id), marking them as met for SaveSystem persistence.
   */
  talkToNearest(
    discoveredLandmarks: number,
    observedWildlife: number,
    explicitId?: string
  ): { npc: NpcDefinition; activity: NpcActivity; text: string; newlyMet: boolean } | null {
    const targetId = explicitId ?? this.nearestInfo?.id;
    if (!targetId) return null;
    const slot = this.pool.find((s) => s.npc.id === targetId && s.root.enabled);
    const npc = slot?.npc ?? REGIONAL_NPCS.find((n) => n.id === targetId);
    if (!npc) return null;

    const activity = slot?.activity ?? this.lastCtx.activity;
    const newlyMet = !this.metNpcs.has(npc.id);
    this.metNpcs.add(npc.id);
    const text = buildNpcDialogue(npc, {
      ...this.lastCtx,
      activity,
      discoveredLandmarks,
      observedWildlife,
    });
    return { npc, activity, text, newlyMet };
  }

  getSnapshot(): NpcSnapshot {
    let visibleCount = 0;
    const activities: Record<string, NpcActivity> = {};
    for (let i = 0; i < this.pool.length; i++) {
      const s = this.pool[i];
      if (s.root.enabled) {
        visibleCount++;
        activities[s.npc.id] = s.activity;
      }
    }
    return {
      activeSlots: this.pool.length,
      visibleCount,
      totalNpcs: REGIONAL_NPCS.length,
      metNpcIds: [...this.metNpcs],
      metCount: this.metNpcs.size,
      nearestNpc: this.nearestInfo,
      activities,
    };
  }

  update(
    dt: number,
    elapsedTime: number,
    camWorldPos: Vec3Like,
    season: SeasonType,
    weather: ActiveWeatherType,
    timeHours: number
  ): void {
    const cDt = clamp(dt, 0, 0.05);
    this.frameCounter++;
    this.lastCtx.season = season;
    this.lastCtx.weather = weather;
    this.lastCtx.timeHours = timeHours;

    // Every 30 frames (~0.5 s), assign mobile/limited pool slots to the closest regional NPCs
    if (this.pool.length < REGIONAL_NPCS.length && (this.frameCounter % 30 === 1 || this.frameCounter <= 2)) {
      const ranked = REGIONAL_NPCS.map((def) => {
        const wp0 = def.waypoints[0];
        return { def, dist: Math.hypot(wp0.x - camWorldPos.x, wp0.z - camWorldPos.z) };
      }).sort((a, b) => a.dist - b.dist);

      for (let i = 0; i < this.pool.length; i++) {
        const wanted = ranked[i].def;
        if (this.pool[i].npc.id !== wanted.id) {
          const sched = evaluateNpcSchedule(wanted.role, timeHours, weather, season, 0.5);
          this.reassignSlot(this.pool[i], wanted, sched.waypointIndex);
        }
      }
    }

    let bestInfo: NpcInteractionInfo | null = null;
    let bestDist = 4.6;

    for (let i = 0; i < this.pool.length; i++) {
      const s = this.pool[i];
      const dxP = s.x - camWorldPos.x;
      const dzP = s.z - camWorldPos.z;
      const distP = Math.hypot(dxP, dzP);

      // Cull & hibernate distant settlement NPCs (> 165 m) — zero draw calls, deterministic schedule resume
      if (distP > 165) {
        if (s.root.enabled) s.root.enabled = false;
        // Snap deterministically to scheduled waypoint when player returns later
        if (this.frameCounter % 45 === i % 45) {
          const phase = (Math.sin(elapsedTime * 0.08 + s.phase) + 1) * 0.5;
          const sched = evaluateNpcSchedule(s.npc.role, timeHours, weather, season, phase);
          s.activity = sched.activity;
          if (sched.waypointIndex !== s.lastTargetWp) {
            const wp = s.npc.waypoints[sched.waypointIndex];
            s.x = wp.x;
            s.z = wp.z;
            s.y = getWalkHeight(wp.x, wp.z);
            s.lastTargetWp = sched.waypointIndex;
            s.root.setLocalPosition(s.x, s.y, s.z);
          }
        }
        continue;
      }

      if (!s.root.enabled) s.root.enabled = true;

      // Simulation LOD: half-rate beyond 45 m
      const stepMul = distP > 45 ? 2 : 1;
      if (distP > 45 && (this.frameCounter + i) % 2 !== 0) continue;

      const stepDt = cDt * stepMul;
      const phaseVal = (Math.sin(elapsedTime * 0.08 + s.phase) + 1) * 0.5;
      const sched = evaluateNpcSchedule(s.npc.role, timeHours, weather, season, phaseVal);
      s.activity = sched.activity;
      s.lastTargetWp = sched.waypointIndex;
      const targetWp = s.npc.waypoints[sched.waypointIndex];

      const toX = targetWp.x - s.x;
      const toZ = targetWp.z - s.z;
      const distWp = Math.hypot(toX, toZ);

      if (distWp > 0.65) {
        s.moving = true;
        const inv = 1 / distWp;
        let nx = s.x + toX * inv * sched.speed * stepDt;
        let nz = s.z + toZ * inv * sched.speed * stepDt;

        // Gentle NPC-to-NPC social spacing
        for (let j = 0; j < this.pool.length; j++) {
          if (j === i || !this.pool[j].root.enabled) continue;
          const ox = nx - this.pool[j].x;
          const oz = nz - this.pool[j].z;
          const od = Math.hypot(ox, oz);
          if (od > 0.01 && od < 1.35) {
            const push = (1.35 - od) * 0.35;
            nx += (ox / od) * push;
            nz += (oz / od) * push;
          }
        }

        // SpatialHashGrid obstacle avoidance (trees, buildings, walls)
        const resolved = this.spatialHash.resolveHorizontal(nx, nz, 0.42);
        s.x = resolved.x;
        s.z = resolved.z;
        s.y = getWalkHeight(s.x, s.z);
        s.yaw = Math.atan2(-toX, -toZ);
      } else {
        s.moving = false;
        // Turn gently to face nearby player during conversation/proximity or face plaza
        if (distP < 6.5) {
          s.yaw = Math.atan2(dxP, dzP);
        }
      }

      s.root.setLocalPosition(s.x, s.y, s.z);
      s.root.setLocalEulerAngles(0, (s.yaw * 180) / Math.PI, 0);

      // Shared procedural limb & conversation animations (full detail < 45 m)
      if (distP < 45) {
        if (s.moving) {
          const swing = Math.sin(elapsedTime * 6.5 + s.phase) * 26;
          s.leftLeg.setLocalEulerAngles(swing, 0, 0);
          s.rightLeg.setLocalEulerAngles(-swing, 0, 0);
          s.leftArm.setLocalEulerAngles(-swing * 0.75, 0, 0);
          s.rightArm.setLocalEulerAngles(swing * 0.75, 0, 0);
          s.head.setLocalEulerAngles(0, 0, 0);
        } else {
          s.leftLeg.setLocalEulerAngles(0, 0, 0);
          s.rightLeg.setLocalEulerAngles(0, 0, 0);
          const idleSway = Math.sin(elapsedTime * 2.1 + s.phase) * (s.activity === 'socializing' ? 12 : 5);
          s.leftArm.setLocalEulerAngles(idleSway, 0, 0);
          s.rightArm.setLocalEulerAngles(-idleSway * 0.6, 0, 0);
          const nod = s.activity === 'socializing' || distP < 5.5
            ? Math.sin(elapsedTime * 3.0 + s.phase) * 7
            : 0;
          s.head.setLocalEulerAngles(nod, 0, 0);
        }
      }

      if (distP < bestDist) {
        bestDist = distP;
        bestInfo = {
          id: s.npc.id,
          name: s.npc.name,
          titleJp: s.npc.titleJp,
          role: s.npc.role,
          settlementName: s.npc.settlementName,
          activity: s.activity,
          distance: Number(distP.toFixed(2)),
        };
      }
    }

    this.nearestInfo = bestInfo;
  }
}
