import * as pc from 'playcanvas';
import { DiagnosticsSnapshot, GraphicsApi, StreamingStatsSnapshot } from '../types';
import { ResourceRegistry } from './ResourceRegistry';

interface PerformanceWithMemory extends Performance {
  memory?: { usedJSHeapSize: number };
}

/**
 * Lightweight rolling-window performance, triangle, streaming, and GPU resource
 * diagnostics tracker with optional live HUD overlay (toggled via 'P').
 */
export class DiagnosticsTracker {
  private readonly ring = new Float32Array(120);
  private ringCount = 0;
  private ringIdx = 0;
  private lastUiUpdateMs = 0;
  private visible = false;
  private prevDrawCalls = 0;
  private lastFrameDrawCalls = 0;
  private readonly panelEl = document.getElementById('diagnostics-panel');

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.panelEl?.classList.toggle('hidden', !visible);
  }

  isVisible(): boolean {
    return this.visible;
  }

  toggle(): boolean {
    this.setVisible(!this.visible);
    return this.visible;
  }

  recordFrame(frameMs: number): void {
    this.ring[this.ringIdx] = frameMs;
    this.ringIdx = (this.ringIdx + 1) % this.ring.length;
    if (this.ringCount < this.ring.length) this.ringCount++;
  }

  recordRenderStats(app: pc.Application): void {
    const gd = app.graphicsDevice as unknown as {
      _drawCallsPerFrame?: number;
    };
    const curDraws = gd._drawCallsPerFrame ?? 0;
    this.lastFrameDrawCalls = curDraws >= this.prevDrawCalls ? curDraws - this.prevDrawCalls : curDraws;
    this.prevDrawCalls = curDraws;
  }

  /**
   * Computes accurate active triangle count directly from PlayCanvas's active
   * scene MeshInstances, accounting for hardware instancing counts and visibility.
   */
  private computeSceneTriangles(app: pc.Application): number {
    const layers = app.scene?.layers?.layerList ?? [];
    let total = 0;
    const seen = new Set<pc.MeshInstance>();

    const visitList = (list: pc.MeshInstance[] | undefined) => {
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        const mi = list[i];
        if (!mi || !mi.visible || seen.has(mi)) continue;
        if (mi.node && !mi.node.enabled) continue;
        seen.add(mi);
        const prim = mi.mesh?.primitive?.[0];
        if (!prim || prim.count <= 0) continue;
        if (prim.type !== pc.PRIMITIVE_TRIANGLES) continue;
        const baseTris = Math.floor(prim.count / 3);
        const instCount = (mi.instancingData as { count?: number } | null)?.count ?? 1;
        total += baseTris * Math.max(0, instCount);
      }
    };

    for (let l = 0; l < layers.length; l++) {
      const layer = layers[l];
      if (!layer || !layer.enabled) continue;
      visitList(layer.meshInstances);
    }
    return total;
  }

  getSnapshot(
    app: pc.Application,
    backend: GraphicsApi,
    renderScale: number,
    activeColliders: number,
    resources: ResourceRegistry,
    streaming: StreamingStatsSnapshot | null = null
  ): DiagnosticsSnapshot {
    const n = Math.max(1, this.ringCount);
    let sum = 0;
    const copy: number[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const v = this.ring[i];
      sum += v;
      copy[i] = v;
    }
    copy.sort((a, b) => a - b);
    const avgMs = sum / n;
    const p95Ms = copy[Math.min(n - 1, Math.floor(n * 0.95))] ?? avgMs;
    const perfMem = (performance as PerformanceWithMemory).memory;
    const heapMB = perfMem ? +(perfMem.usedJSHeapSize / (1024 * 1024)).toFixed(1) : null;
    const gd = app.graphicsDevice;
    const appStats = app.stats as unknown as {
      drawCalls?: { total?: number };
    } | undefined;
    const drawCalls = appStats?.drawCalls?.total || this.lastFrameDrawCalls;
    const triangles = this.computeSceneTriangles(app);

    return {
      fps: +(1000 / Math.max(0.001, avgMs)).toFixed(1),
      avgFrameMs: +avgMs.toFixed(2),
      p95FrameMs: +p95Ms.toFixed(2),
      backend,
      renderScale: +renderScale.toFixed(2),
      resolution: `${gd.width}x${gd.height}`,
      drawCalls,
      triangles,
      heapMB,
      activeColliders,
      resources: resources.getStats(),
      streaming,
    };
  }

  updateUI(
    nowMs: number,
    app: pc.Application,
    backend: GraphicsApi,
    renderScale: number,
    activeColliders: number,
    resources: ResourceRegistry,
    streaming: StreamingStatsSnapshot | null = null
  ): void {
    if (!this.visible || !this.panelEl) return;
    if (nowMs - this.lastUiUpdateMs < 250) return;
    this.lastUiUpdateMs = nowMs;

    const s = this.getSnapshot(app, backend, renderScale, activeColliders, resources, streaming);
    const lines = [
      `<div><b>${s.backend.toUpperCase()}</b> · ${s.resolution} (${Math.round(s.renderScale * 100)}%)</div>`,
      `<div>FPS: <b>${s.fps}</b> · avg ${s.avgFrameMs}ms · p95 ${s.p95FrameMs}ms</div>`,
      `<div>Draw calls: ${s.drawCalls} · Tris: ${(s.triangles / 1000).toFixed(1)}k</div>`,
      `<div>Heap: ${s.heapMB !== null ? `${s.heapMB} MB` : 'n/a'} · Colliders: ${s.activeColliders}</div>`,
      `<div>GPU Res: ${s.resources.textures} tex · ${s.resources.meshes} mesh · ${s.resources.vertexBuffers} vb</div>`,
    ];
    if (s.streaming) {
      const st = s.streaming;
      lines.push(
        `<div>World ${st.worldAreaKm2}km² · Chunks: ${st.activeChunks}/${st.pooledSlotsTotal} · Rebases: ${st.originRebases}</div>`
      );
    }
    this.panelEl.innerHTML = lines.join('');
  }
}
