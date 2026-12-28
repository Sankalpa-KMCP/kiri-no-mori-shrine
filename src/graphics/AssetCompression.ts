import * as pc from 'playcanvas';

export interface CompressionCapabilities {
  ktx2Initialized: boolean;
  meshoptInitialized: boolean;
  maxPbrResolution: 512 | 1024;
  upgradedTextureCount: number;
}

let ktx2Ready = false;
let meshoptReady = false;

/**
 * Initializes PlayCanvas native KTX2 (Basis Universal) and Meshopt decoders
 * when local WASM glue/binaries are staged, falling back gracefully to
 * browser-native compressed WebP/JPEG textures without stalling boot.
 */
export function initAssetCompression(): void {
  if (!ktx2Ready && typeof pc.basisInitialize === 'function') {
    try {
      pc.basisInitialize({
        glueUrl: '/assets/wasm/basis.wasm.js',
        wasmUrl: '/assets/wasm/basis.wasm.wasm',
        fallbackUrl: '/assets/wasm/basis.js',
        lazyInit: true,
      });
      ktx2Ready = true;
    } catch {
      ktx2Ready = false;
    }
  }
  if (!meshoptReady && typeof pc.meshoptInitialize === 'function') {
    try {
      pc.meshoptInitialize({
        url: '/assets/wasm/meshopt_decoder.wasm',
      });
      meshoptReady = true;
    } catch {
      meshoptReady = false;
    }
  }
}

export function getCompressionStatus(isMobile: boolean, upgradedTextureCount: number): CompressionCapabilities {
  return {
    ktx2Initialized: ktx2Ready,
    meshoptInitialized: meshoptReady,
    maxPbrResolution: isMobile ? 512 : 1024,
    upgradedTextureCount,
  };
}

/**
 * Asynchronously loads a verified CC0 photogrammetry image and uploads it
 * in-place into an existing PlayCanvas pc.Texture (zero extra GPU handle
 * allocations, automatic 512 px VRAM cap on mobile devices).
 */
export async function upgradeTextureFromUrl(
  tex: pc.Texture,
  url: string,
  maxResolution: number
): Promise<boolean> {
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);

    let source: ImageBitmap | HTMLCanvasElement = bitmap;
    if (bitmap.width > maxResolution || bitmap.height > maxResolution) {
      const c = document.createElement('canvas');
      c.width = Math.min(bitmap.width, maxResolution);
      c.height = Math.min(bitmap.height, maxResolution);
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, c.width, c.height);
        source = c;
      }
      bitmap.close();
    }

    tex.setSource(source);
    if (source instanceof ImageBitmap) {
      source.close();
    }
    return true;
  } catch {
    return false;
  }
}
