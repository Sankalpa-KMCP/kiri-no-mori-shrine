import type * as pc from 'playcanvas';
import { DiagnosticsSnapshot, GraphicsApi } from '../types';
import { ResourceRegistry } from './ResourceRegistry';

interface PerformanceWithMemory extends Performance {
  memory?: { usedJSHeapSize: number };
}

/**
 * Lightweight rolling-window performance & resource diagnostics tracker
 * with optional live HUD overlay (toggled via 'P').
 */
export class DiagnosticsTracker {
  private readonly ring = new Float32Array(120);
  private ringCount = 0;
  private ringIdx = 0;
  private lastUiUpdateMs = 0;
  private visible = false;
  private prevDrawCalls = 0;
  private lastFrameDrawCalls = 0;
  private prevPrims = 0;
  private lastFrameTriangles = 0;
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
      _primsPerFrame?: number[];
    };
    const curDraws = gd._drawCallsPerFrame ?? 0;
    const curPrims = gd._primsPerFrame?.[4] ?? 0;
    this.lastFrameDrawCalls = curDraws >= this.prevDrawCalls ? curDraws - this.prevDrawCalls : curDraws;
    this.lastFrameTriangles = curPrims >= this.prevPrims ? curPrims - this.prevPrims : curPrims;
    this.prevDrawCalls = curDraws;
    this.prevPrims = curPrims;
  }

  getSnapshot(
    app: pc.Application,
    backend: GraphicsApi,
    renderScale: number,
    activeColliders: number,
    resources: ResourceRegistry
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
      frame?: { triangles?: number };
    } | undefined;
    const drawCalls = appStats?.drawCalls?.total || this.lastFrameDrawCalls;
    const triangles = appStats?.frame?.triangles || this.lastFrameTriangles;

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
    };
  }

  updateUI(
    nowMs: number,
    app: pc.Application,
    backend: GraphicsApi,
    renderScale: number,
    activeColliders: number,
    resources: ResourceRegistry
  ): void {
    if (!this.visible || !this.panelEl) return;
    if (nowMs - this.lastUiUpdateMs < 250) return;
    this.lastUiUpdateMs = nowMs;

    const s = this.getSnapshot(app, backend, renderScale, activeColliders, resources);
    this.panelEl.innerHTML = [
      `<div><b>${s.backend.toUpperCase()}</b> · ${s.resolution} (${Math.round(s.renderScale * 100)}%)</div>`,
      `<div>FPS: <b>${s.fps}</b> · avg ${s.avgFrameMs}ms · p95 ${s.p95FrameMs}ms</div>`,
      `<div>Draw calls: ${s.drawCalls} · Tris: ${(s.triangles / 1000).toFixed(1)}k</div>`,
      `<div>Heap: ${s.heapMB !== null ? `${s.heapMB} MB` : 'n/a'} · Colliders: ${s.activeColliders}</div>`,
      `<div>GPU Res: ${s.resources.textures} tex · ${s.resources.meshes} mesh · ${s.resources.vertexBuffers} vb</div>`,
    ].join('');
  }
}
