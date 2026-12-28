import * as pc from 'playcanvas';
import { ResourceRegistry } from './ResourceRegistry';

export interface ParsedHdrImage {
  width: number;
  height: number;
  /** Raw 4-byte RGBE pixels (compatible with PlayCanvas TEXTURETYPE_RGBE). */
  rgbeData: Uint8Array;
}

/**
 * Pure TypeScript Radiance HDR (.hdr / RGBE) parser supporting standard
 * run-length encoded (new-style adaptive RLE) and uncompressed scanlines.
 */
export function parseRadianceHdr(buffer: ArrayBuffer): ParsedHdrImage {
  const bytes = new Uint8Array(buffer);
  let pos = 0;

  const readLine = (): string => {
    let line = '';
    while (pos < bytes.length) {
      const ch = bytes[pos++];
      if (ch === 10) break; // '\n'
      if (ch !== 13) line += String.fromCharCode(ch);
    }
    return line;
  };

  // Parse header until empty line
  while (pos < bytes.length) {
    const line = readLine();
    if (line.length === 0) break;
  }

  // Resolution line: e.g. "-Y 512 +X 1024"
  const resLine = readLine();
  const match = /-Y\s+(\d+)\s+\+X\s+(\d+)/.exec(resLine);
  if (!match) {
    throw new Error(`Unsupported HDR resolution header: "${resLine}"`);
  }
  const height = parseInt(match[1], 10);
  const width = parseInt(match[2], 10);
  const rgbeData = new Uint8Array(width * height * 4);
  const scanline = new Uint8Array(width * 4);

  for (let y = 0; y < height; y++) {
    if (pos + 4 > bytes.length) break;
    const b0 = bytes[pos];
    const b1 = bytes[pos + 1];
    const b2 = bytes[pos + 2];
    const b3 = bytes[pos + 3];

    // New-style adaptive RLE scanline
    if (b0 === 2 && b1 === 2 && ((b2 << 8) | b3) === width) {
      pos += 4;
      for (let ch = 0; ch < 4; ch++) {
        let x = 0;
        while (x < width && pos < bytes.length) {
          const code = bytes[pos++];
          if (code > 128) {
            const runLen = code - 128;
            const val = bytes[pos++];
            for (let k = 0; k < runLen && x < width; k++, x++) {
              scanline[x * 4 + ch] = val;
            }
          } else {
            for (let k = 0; k < code && x < width; k++, x++) {
              scanline[x * 4 + ch] = bytes[pos++];
            }
          }
        }
      }
    } else {
      // Uncompressed scanline
      for (let i = 0; i < width * 4 && pos < bytes.length; i++) {
        scanline[i] = bytes[pos++];
      }
    }

    // Flip vertically into WebGL/WebGPU texture coordinate space
    const dstOffset = (height - 1 - y) * width * 4;
    rgbeData.set(scanline, dstOffset);
  }

  return { width, height, rgbeData };
}

/**
 * Fetches a verified CC0 Radiance .hdr equirectangular image and pre-filters it
 * into a PlayCanvas PMREM EnvAtlas for physically-based specular & diffuse IBL.
 */
export async function loadHdrEnvAtlas(
  device: pc.GraphicsDevice,
  url: string,
  registry: ResourceRegistry
): Promise<pc.Texture | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const parsed = parseRadianceHdr(buf);

    const srcTex = new pc.Texture(device, {
      name: `HdrSrc_${url}`,
      width: parsed.width,
      height: parsed.height,
      format: pc.PIXELFORMAT_RGBA8,
      type: pc.TEXTURETYPE_RGBE,
      mipmaps: false,
      minFilter: pc.FILTER_LINEAR,
      magFilter: pc.FILTER_LINEAR,
      addressU: pc.ADDRESS_REPEAT,
      addressV: pc.ADDRESS_CLAMP_TO_EDGE,
      levels: [parsed.rgbeData],
    });
    srcTex.upload();

    const atlas = pc.EnvLighting.generateAtlas(srcTex);
    srcTex.destroy();
    return registry.trackTexture(atlas);
  } catch {
    return null;
  }
}

/**
 * Synchronous procedural fallback EnvAtlas used on frame 0 while the real
 * Poly Haven CC0 .hdr files stream in asynchronously (or if offline).
 */
export function createFallbackEnvAtlas(
  device: pc.GraphicsDevice,
  registry: ResourceRegistry,
  mood: 'day' | 'golden' | 'night'
): pc.Texture {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, h);
  if (mood === 'day') {
    grad.addColorStop(0.0, '#2a5a96');
    grad.addColorStop(0.42, '#9ec3e2');
    grad.addColorStop(0.52, '#d8e3eb');
    grad.addColorStop(0.60, '#3e4e3a');
    grad.addColorStop(1.0, '#1c261c');
  } else if (mood === 'golden') {
    grad.addColorStop(0.0, '#1e3a5e');
    grad.addColorStop(0.38, '#7e8fa2');
    grad.addColorStop(0.50, '#e8a86e');
    grad.addColorStop(0.58, '#3a4232');
    grad.addColorStop(1.0, '#181e16');
  } else {
    grad.addColorStop(0.0, '#081020');
    grad.addColorStop(0.45, '#192a46');
    grad.addColorStop(0.55, '#22344e');
    grad.addColorStop(1.0, '#0b1018');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);

  const src = new pc.Texture(device, {
    width: w,
    height: h,
    format: pc.PIXELFORMAT_RGBA8,
    mipmaps: false,
    minFilter: pc.FILTER_LINEAR,
    magFilter: pc.FILTER_LINEAR,
    addressU: pc.ADDRESS_REPEAT,
    addressV: pc.ADDRESS_CLAMP_TO_EDGE,
    srgb: true,
  });
  src.setSource(c);
  const atlas = pc.EnvLighting.generateAtlas(src);
  src.destroy();
  return registry.trackTexture(atlas);
}
