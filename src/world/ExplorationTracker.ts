import { REGIONAL_VIEWPOINTS, RegionId, SEVEN_REGION_MANIFEST } from './WorldManifest';

export interface DiscoverySite {
  id: string;
  name: string;
  regionId: RegionId;
  x: number;
  z: number;
  radius: number;
  kind: 'landmark' | 'hidden';
}

export interface ExplorationSnapshot {
  discoveredIds: string[];
  discoveredCount: number;
  totalCount: number;
  percent: number;
}

/**
 * Tracks discovery of all 7 Regional Landmarks + 7 Hidden Exploration Sites (14 total).
 * Pure, deterministic, and serializable for SaveSystem persistence.
 */
export class ExplorationTracker {
  readonly sites: readonly DiscoverySite[];
  private readonly discovered = new Set<string>();

  constructor(initialDiscoveredIds: string[] = []) {
    const list: DiscoverySite[] = [];
    for (const reg of SEVEN_REGION_MANIFEST.regions) {
      const vp = REGIONAL_VIEWPOINTS[reg.id];
      list.push({
        id: `landmark:${reg.id}`,
        name: vp.labelEn,
        regionId: reg.id,
        x: vp.position.x,
        z: vp.position.z,
        radius: 55,
        kind: 'landmark',
      });
      list.push({
        id: `hidden:${reg.id}`,
        name: vp.hiddenLandmark.name,
        regionId: reg.id,
        x: vp.hiddenLandmark.x,
        z: vp.hiddenLandmark.z,
        radius: 30,
        kind: 'hidden',
      });
    }
    this.sites = list;
    for (const id of initialDiscoveredIds) {
      if (this.sites.some((s) => s.id === id)) {
        this.discovered.add(id);
      }
    }
  }

  /**
   * Checks player position against undiscovered sites and returns any newly discovered sites.
   */
  update(wx: number, wz: number): DiscoverySite[] {
    const newlyFound: DiscoverySite[] = [];
    for (const site of this.sites) {
      if (this.discovered.has(site.id)) continue;
      if (Math.hypot(wx - site.x, wz - site.z) <= site.radius) {
        this.discovered.add(site.id);
        newlyFound.push(site);
      }
    }
    return newlyFound;
  }

  reset(): void {
    this.discovered.clear();
  }

  getSnapshot(): ExplorationSnapshot {
    const total = this.sites.length;
    const count = this.discovered.size;
    return {
      discoveredIds: [...this.discovered],
      discoveredCount: count,
      totalCount: total,
      percent: Math.round((count / Math.max(1, total)) * 100),
    };
  }
}
