import type * as pc from 'playcanvas';
import { ResourceRegistryStats } from '../types';

/**
 * Tracks all allocated PlayCanvas GPU resources so disposal is deterministic,
 * leak-free, and observable via live performance diagnostics.
 */
export class ResourceRegistry {
  private readonly textures = new Set<pc.Texture>();
  private readonly meshes = new Set<pc.Mesh>();
  private readonly materials = new Set<pc.Material>();
  private readonly vertexBuffers = new Set<pc.VertexBuffer>();

  trackTexture<T extends pc.Texture>(tex: T): T {
    this.textures.add(tex);
    return tex;
  }

  trackMesh<T extends pc.Mesh>(mesh: T): T {
    this.meshes.add(mesh);
    return mesh;
  }

  trackMaterial<T extends pc.Material>(mat: T): T {
    this.materials.add(mat);
    return mat;
  }

  trackVertexBuffer<T extends pc.VertexBuffer>(vb: T): T {
    this.vertexBuffers.add(vb);
    return vb;
  }

  getStats(): ResourceRegistryStats {
    return {
      textures: this.textures.size,
      meshes: this.meshes.size,
      materials: this.materials.size,
      vertexBuffers: this.vertexBuffers.size,
    };
  }

  disposeAll(): void {
    for (const vb of this.vertexBuffers) vb.destroy();
    for (const m of this.meshes) m.destroy();
    for (const mat of this.materials) mat.destroy();
    for (const t of this.textures) t.destroy();
    this.vertexBuffers.clear();
    this.meshes.clear();
    this.materials.clear();
    this.textures.clear();
  }
}
