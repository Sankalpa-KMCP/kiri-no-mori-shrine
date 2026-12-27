import { Vec3Like } from '../types';
import { clamp } from '../utils/Noise';
import { CustomMapMarker } from '../utils/SaveSystem';
import { getTerrainHeight } from '../world/TerrainMath';
import { sampleBiome } from '../world/Biomes';
import { WORLD_SPLINES } from '../world/RoadAndRiverNetwork';
import {
  LAKE_WATER_LEVEL,
  REGIONAL_VIEWPOINTS,
  RegionId,
  SEA_LEVEL,
  SEVEN_REGION_MANIFEST,
} from '../world/WorldManifest';

export interface WorldMapCallbacks {
  onFastTravelRegion: (regionId: RegionId) => void;
  onFastTravelCoords: (wx: number, wz: number) => void;
  onMarkersChange?: (markers: CustomMapMarker[]) => void;
}

/**
 * Interactive zoomable 64 km² topographic World Map overlay:
 * - Pre-renders deterministic mountain-to-sea terrain, Lake Kagami, Shio-no-Ura Sea,
 *   and connected road/river splines onto an offscreen canvas on first open.
 * - Supports zoom (1×–4.5×), drag-pan, live player position & heading arrow,
 *   clickable 7-region fast-travel pins, and arbitrary click-to-travel.
 */
export class WorldMapController {
  private readonly overlayEl = document.getElementById('world-map-overlay');
  private readonly canvas = document.getElementById('world-map-canvas') as HTMLCanvasElement | null;
  private readonly ctx = this.canvas?.getContext('2d') ?? null;
  private readonly regionListEl = document.getElementById('map-region-list');
  private readonly zoomLabelEl = document.getElementById('map-zoom-label');

  private terrainBitmap: HTMLCanvasElement | null = null;
  private visible = false;
  private zoom = 1.0;
  private panX = 0; // World meters offset from (0,0)
  private panZ = 0;
  private dragging = false;
  private dragMoved = false;
  private lastPx = 0;
  private lastPy = 0;

  private readonly halfWorld = 4000; // 64 km² = [-4000, +4000]
  private customMarkers: CustomMapMarker[] = [];
  private pinMode = false;

  constructor(private readonly callbacks: WorldMapCallbacks, initialMarkers: CustomMapMarker[] = []) {
    this.customMarkers = [...initialMarkers];
    this.buildRegionButtons();
    this.bindEvents();
  }

  getCustomMarkers(): CustomMapMarker[] {
    return [...this.customMarkers];
  }

  addCustomMarker(x: number, z: number, label?: string): CustomMapMarker {
    const marker: CustomMapMarker = {
      id: `m_${Date.now()}_${this.customMarkers.length}`,
      x: Math.round(x),
      z: Math.round(z),
      label: label ?? `Waypoint ${this.customMarkers.length + 1}`,
    };
    this.customMarkers.push(marker);
    this.callbacks.onMarkersChange?.(this.getCustomMarkers());
    return marker;
  }

  clearCustomMarkers(): void {
    this.customMarkers = [];
    this.callbacks.onMarkersChange?.([]);
  }

  isVisible(): boolean {
    return this.visible;
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.overlayEl?.classList.toggle('hidden', !v);
    if (v && !this.terrainBitmap) {
      this.terrainBitmap = this.bakeTerrainBitmap();
    }
  }

  toggle(): boolean {
    this.setVisible(!this.visible);
    return this.visible;
  }

  setZoom(nextZoom: number): void {
    this.zoom = clamp(nextZoom, 1.0, 4.5);
    if (this.zoomLabelEl) {
      this.zoomLabelEl.textContent = `${this.zoom.toFixed(1)}×`;
    }
  }

  getZoom(): number {
    return this.zoom;
  }

  private buildRegionButtons(): void {
    if (!this.regionListEl) return;
    this.regionListEl.innerHTML = '';
    for (const reg of SEVEN_REGION_MANIFEST.regions) {
      const btn = document.createElement('button');
      btn.className = 'map-region-btn';
      btn.dataset.region = reg.id;
      btn.innerHTML = `<b>${reg.nameJp}</b><span>${reg.nameEn}</span>`;
      btn.addEventListener('click', () => {
        this.callbacks.onFastTravelRegion(reg.id);
        this.setVisible(false);
      });
      this.regionListEl.appendChild(btn);
    }
  }

  private bindEvents(): void {
    document.getElementById('btn-map-close')?.addEventListener('click', () => this.setVisible(false));
    document.getElementById('btn-map-zoom-in')?.addEventListener('click', () => this.setZoom(this.zoom + 0.5));
    document.getElementById('btn-map-zoom-out')?.addEventListener('click', () => this.setZoom(this.zoom - 0.5));
    document.getElementById('btn-map-reset')?.addEventListener('click', () => {
      this.panX = 0;
      this.panZ = 0;
      this.setZoom(1.0);
    });
    const pinBtn = document.getElementById('btn-map-pin-mode');
    pinBtn?.addEventListener('click', () => {
      this.pinMode = !this.pinMode;
      pinBtn.classList.toggle('active', this.pinMode);
    });
    document.getElementById('btn-map-clear-pins')?.addEventListener('click', () => {
      this.clearCustomMarkers();
    });

    if (!this.canvas) return;
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.setZoom(this.zoom + (e.deltaY < 0 ? 0.35 : -0.35));
      },
      { passive: false }
    );

    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.dragMoved = false;
      this.lastPx = e.clientX;
      this.lastPy = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.dragging || !this.visible || !this.canvas) return;
      const dx = e.clientX - this.lastPx;
      const dy = e.clientY - this.lastPy;
      if (Math.hypot(dx, dy) > 4) this.dragMoved = true;
      this.lastPx = e.clientX;
      this.lastPy = e.clientY;
      const rect = this.canvas.getBoundingClientRect();
      const metersPerPx = (this.halfWorld * 2) / (Math.max(1, rect.width) * this.zoom);
      this.panX = clamp(this.panX - dx * metersPerPx, -this.halfWorld, this.halfWorld);
      this.panZ = clamp(this.panZ - dy * metersPerPx, -this.halfWorld, this.halfWorld);
    });

    window.addEventListener('pointerup', () => {
      this.dragging = false;
    });

    this.canvas.addEventListener('click', (e) => {
      if (this.dragMoved || !this.canvas) return;
      const rect = this.canvas.getBoundingClientRect();
      const sx = ((e.clientX - rect.left) / rect.width) * this.canvas.width;
      const sy = ((e.clientY - rect.top) / rect.height) * this.canvas.height;
      const { wx, wz } = this.screenToWorld(sx, sy);

      // Shift+Click or mobile '+ Pin' mode places a custom waypoint marker
      if (e.shiftKey || this.pinMode) {
        this.addCustomMarker(wx, wz);
        return;
      }

      // Snap to nearest regional landmark pin if clicked within ~360 m / zoom
      const hitRadius = 380 / this.zoom;
      for (const reg of SEVEN_REGION_MANIFEST.regions) {
        const vp = REGIONAL_VIEWPOINTS[reg.id];
        if (Math.hypot(wx - vp.position.x, wz - vp.position.z) < hitRadius) {
          this.callbacks.onFastTravelRegion(reg.id);
          this.setVisible(false);
          return;
        }
      }

      // Otherwise fast-travel directly to the clicked world coordinate
      this.callbacks.onFastTravelCoords(
        clamp(wx, -this.halfWorld + 32, this.halfWorld - 32),
        clamp(wz, -this.halfWorld + 32, this.halfWorld - 32)
      );
      this.setVisible(false);
    });
  }

  private worldToScreen(wx: number, wz: number): { sx: number; sy: number } {
    const w = this.canvas?.width ?? 512;
    const h = this.canvas?.height ?? 512;
    const scale = (w / (this.halfWorld * 2)) * this.zoom;
    return {
      sx: w * 0.5 + (wx - this.panX) * scale,
      sy: h * 0.5 + (wz - this.panZ) * scale,
    };
  }

  private screenToWorld(sx: number, sy: number): { wx: number; wz: number } {
    const w = this.canvas?.width ?? 512;
    const h = this.canvas?.height ?? 512;
    const scale = (w / (this.halfWorld * 2)) * this.zoom;
    return {
      wx: this.panX + (sx - w * 0.5) / scale,
      wz: this.panZ + (sy - h * 0.5) / scale,
    };
  }

  private bakeTerrainBitmap(): HTMLCanvasElement {
    const size = 256;
    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    const octx = off.getContext('2d')!;
    const img = octx.createImageData(size, size);
    const data = img.data;

    for (let py = 0; py < size; py++) {
      const wz = (py / (size - 1) - 0.5) * this.halfWorld * 2;
      for (let px = 0; px < size; px++) {
        const wx = (px / (size - 1) - 0.5) * this.halfWorld * 2;
        const y = getTerrainHeight(wx, wz);
        const b = sampleBiome(wx, wz, y);

        let r = 46;
        let g = 74;
        let bl = 52;
        if (b.coastSeaMask > 0.25 && y < SEA_LEVEL + 0.1) {
          r = 22; g = 62; bl = 92;
        } else if (b.lakeMask > 0.2 && y < LAKE_WATER_LEVEL + 0.1) {
          r = 28; g = 92; bl = 98;
        } else if (b.biome === 'alpine_peaks') {
          const s = clamp((y - 38) / 28, 0, 1);
          r = Math.round(92 + s * 135);
          g = Math.round(96 + s * 135);
          bl = Math.round(100 + s * 138);
        } else if (b.biome === 'maple_grove') {
          r = 148; g = 68; bl = 42;
        } else if (b.biome === 'bamboo_valley') {
          r = 52; g = 108; bl = 56;
        } else if (b.biome === 'coastal_shore') {
          r = 146; g = 132; bl = 98;
        }

        // Subtle topographic contour shading
        const contour = Math.floor(y / 8) % 2 === 0 ? 1.0 : 0.92;
        const idx = (py * size + px) * 4;
        data[idx] = Math.min(255, Math.round(r * contour));
        data[idx + 1] = Math.min(255, Math.round(g * contour));
        data[idx + 2] = Math.min(255, Math.round(bl * contour));
        data[idx + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    return off;
  }

  render(playerPos: Vec3Like, playerYaw: number): void {
    if (!this.visible || !this.ctx || !this.canvas || !this.terrainBitmap) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    ctx.fillStyle = '#0e171f';
    ctx.fillRect(0, 0, w, h);

    // Draw zoomed/panned terrain bitmap
    const tl = this.worldToScreen(-this.halfWorld, -this.halfWorld);
    const br = this.worldToScreen(this.halfWorld, this.halfWorld);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.terrainBitmap, tl.sx, tl.sy, br.sx - tl.sx, br.sy - tl.sy);

    // Draw connected river & road splines
    for (const sp of WORLD_SPLINES) {
      ctx.beginPath();
      for (let i = 0; i < sp.points.length; i++) {
        const pt = this.worldToScreen(sp.points[i].x, sp.points[i].z);
        if (i === 0) ctx.moveTo(pt.sx, pt.sy);
        else ctx.lineTo(pt.sx, pt.sy);
      }
      if (sp.kind === 'river') {
        ctx.strokeStyle = 'rgba(72, 178, 198, 0.85)';
        ctx.lineWidth = Math.max(2, 2.2 * this.zoom);
      } else if (sp.kind === 'road') {
        ctx.strokeStyle = 'rgba(232, 214, 170, 0.85)';
        ctx.lineWidth = Math.max(1.5, 1.6 * this.zoom);
      } else {
        ctx.strokeStyle = 'rgba(218, 190, 140, 0.65)';
        ctx.lineWidth = 1.2;
      }
      ctx.stroke();
    }

    // Draw 7 Regional Landmark Pins
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const reg of SEVEN_REGION_MANIFEST.regions) {
      const vp = REGIONAL_VIEWPOINTS[reg.id];
      const { sx, sy } = this.worldToScreen(vp.position.x, vp.position.z);
      ctx.fillStyle = reg.id === 'kiri_no_mori' ? '#ef4444' : '#f59e0b';
      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = 'rgba(10, 14, 18, 0.78)';
      const label = reg.nameJp;
      const tw = ctx.measureText(label).width + 10;
      ctx.fillRect(sx - tw * 0.5, sy - 24, tw, 15);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(label, sx, sy - 13);
    }

    // Draw Custom Waypoint Markers (cyan/gold diamonds)
    for (const m of this.customMarkers) {
      const { sx, sy } = this.worldToScreen(m.x, m.z);
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 6);
      ctx.lineTo(sx + 6, sy);
      ctx.lineTo(sx, sy + 6);
      ctx.lineTo(sx - 6, sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Draw Live Player Position & Facing Arrow
    const p = this.worldToScreen(playerPos.x, playerPos.z);
    ctx.save();
    ctx.translate(p.sx, p.sy);
    ctx.rotate(-playerYaw);
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Renders the compact live HUD Minimap centered on the player (reuses the baked terrain bitmap).
   */
  renderMinimap(miniCanvas: HTMLCanvasElement, playerPos: Vec3Like, playerYaw: number): void {
    const ctx = miniCanvas.getContext('2d');
    if (!ctx) return;
    if (!this.terrainBitmap) {
      this.terrainBitmap = this.bakeTerrainBitmap();
    }
    const w = miniCanvas.width;
    const h = miniCanvas.height;
    const viewRadius = 520; // Shows 1,040 m × 1,040 m local neighborhood
    const pxPerMeter = w / (viewRadius * 2);

    ctx.fillStyle = '#0c141b';
    ctx.fillRect(0, 0, w, h);

    // Draw local crop of the baked 64 km² terrain bitmap
    const bm = this.terrainBitmap;
    const uCenter = (playerPos.x + this.halfWorld) / (this.halfWorld * 2);
    const vCenter = (playerPos.z + this.halfWorld) / (this.halfWorld * 2);
    const uSpan = (viewRadius * 2) / (this.halfWorld * 2);
    ctx.drawImage(
      bm,
      (uCenter - uSpan * 0.5) * bm.width,
      (vCenter - uSpan * 0.5) * bm.height,
      uSpan * bm.width,
      uSpan * bm.height,
      0,
      0,
      w,
      h
    );

    // Draw nearby regional & custom markers
    for (const m of this.customMarkers) {
      const dx = (m.x - playerPos.x) * pxPerMeter;
      const dz = (m.z - playerPos.z) * pxPerMeter;
      if (Math.abs(dx) < w * 0.5 && Math.abs(dz) < h * 0.5) {
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(w * 0.5 + dx - 3, h * 0.5 + dz - 3, 6, 6);
      }
    }
    for (const reg of SEVEN_REGION_MANIFEST.regions) {
      const vp = REGIONAL_VIEWPOINTS[reg.id];
      const dx = (vp.position.x - playerPos.x) * pxPerMeter;
      const dz = (vp.position.z - playerPos.z) * pxPerMeter;
      if (Math.abs(dx) < w * 0.48 && Math.abs(dz) < h * 0.48) {
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(w * 0.5 + dx, h * 0.5 + dz, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Center player heading arrow
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.rotate(-playerYaw);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
