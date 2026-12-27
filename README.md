# Kiri-no-Mori Shrine (霧の森神社) — PlayCanvas Streaming Engine (Phase 2)

A free-roaming 3D Japanese mountain shrine and massive procedural open-world engine built with **PlayCanvas Engine**, **strict TypeScript**, and **Vite** — supporting **4, 16, and 64 km²** streamed worlds at 60 FPS on integrated laptop GPUs.

> **Branch note:** This `feat/playcanvas-foundation` branch implements Phases 1–2 of the PlayCanvas migration. The original Three.js implementation remains preserved untouched on `main`.

## Architecture & Features

- **Massive World Streaming Engine (`src/world/WorldStreamingEngine.ts`, `StreamingPlanner.ts`, `ChunkWorker.ts`, `ChunkGenerator.ts`)**:
  - **Active `128 m` Chunk Streaming**: Supports **4 km²** (`256` cells), **16 km²** (`1,024` cells), and **64 km²** (`4,096` cells) procedural test worlds (`?world=4|16|64`), keeping the core `256 m` (`2×2` cell) shrine sanctuary seamlessly stitched into the surrounding mountain forest.
  - **Fixed-Capacity GPU Object Pooling**: Pre-allocates `56` reusable chunk slots (terrain meshes + dynamic instancing vertex buffers) once at startup for zero runtime GPU buffer allocations and flat memory usage.
  - **Web Worker Generation**: Off-main-thread deterministic terrain height/normal/vertex-color generation and cedar/maple/boulder placement with zero-copy `Transferable` buffers and bounded in-flight concurrency.
  - **Adaptive LOD & Distant Horizon**: `LOD0` (`24×24` terrain + full instanced foliage + spatial-hash colliders), `LOD1` (`12×12` + medium foliage), `LOD2` (`6×6` + sparse distant trees), plus a low-cost `400–1,900 m` distant mountain horizon ring.
  - **Floating-Origin Rebasing**: Shifts `WorldRoot` and local camera coordinates every `512 m` of travel to preserve FP32 rendering precision across `±4,000 m`.
  - **Predictive Loading & Streamed Collision**: Velocity-prioritized mount ordering and per-cell `SpatialHashGrid` collider insertion (`LOD0`) and eviction (`removeCell`) on chunk unload.
- **Graphics, Batching & Diagnostics (`src/graphics/`)**:
  - **WebGL2 default** with optional **WebGPU** (`?api=webgpu`) and automatic WebGL2 fallback.
  - **Static Mesh Batching**: Core shrine architecture and stone lanterns are batched via PlayCanvas's `BatchManager` (cutting shrine draw calls from `846` to `~218–265`).
  - **`AdaptiveQualityGovernor`**: EMA frame-time resolution scaling (`0.65×–1.0×`) with 60 Hz VSync-aware hysteresis, cooldown, and occlusion-spike filtering (`?adaptive=0` locks native `1.0×`).
  - **`DiagnosticsTracker` & `ResourceRegistry`**: Live FPS, avg/p95 frame times, per-frame draw calls, active scene triangle count (accounting for hardware instancing), JS heap, colliders, GPU resource counts, and streaming stats (toggle with `P` or `?diag=1`).
- **Core Shrine Sanctuary, Controls & Audio**:
  - Original Kiri-no-Mori Shrine preserved with full visual/functional parity: Misty Dawn / Golden Hour / Twilight presets, Grand Torii + `霧の森神社` plaque, 14 Senbon Torii, 60-step staircase, arched vermilion bridge, koi pond + 12 koi, 18 carved lanterns + 4-light pool, alpha-cutout maples & bamboo groves, enterable Haiden pavilion with interactive sliding doors (`E`), Walk/Fly modes (`F`), 5 viewpoints (`1`–`5`), mobile 360° joystick, and Web Audio ambient soundscape (`M`).

## URL Parameters

| Parameter | Effect |
| --- | --- |
| `?world=4\|16\|64` | Select procedural world area in km² (default `64`) |
| `?api=webgpu` | Request WebGPU backend (falls back to WebGL2 if unavailable) |
| `?diag=1` | Open the live performance, triangle, streaming & GPU resource overlay |
| `?adaptive=0` | Disable adaptive resolution scaling (lock `1.0×` native resolution) |

## Development & Verification

```bash
npm install
npm run dev          # Local Vite dev server
npm run typecheck    # Strict TypeScript check (tsc --noEmit)
npm test             # Vitest unit tests (boundaries, stitching, LOD, spatial hash, adaptive quality)
npm run build        # Strict typecheck + production Vite + Web Worker bundle
npm start            # Preview production build
```

## Phased Roadmap

1. **Phase 1 (Complete)**: Modular PlayCanvas TypeScript architecture, strict typing + Vitest, adaptive resolution governor, resource registry, diagnostics HUD, and core shrine parity.
2. **Phase 2 (Complete — Current)**: Active `128 m` chunk streaming (`4/16/64 km²`), fixed-capacity GPU object pooling, Web Worker terrain/vegetation generation, floating-origin rebasing, distant horizon ring, static mesh batching, streamed spatial-hash collision, and accurate triangle diagnostics.
3. **Phase 3**: Procedural multi-biome landmarks (`Chozuya`, `Pagoda`, mountain trails, waterfalls), custom vertex wind shaders, and dynamic weather/seasons.
4. **Phase 4**: Cross-browser & mobile device validation, bundle code-splitting, and final review before merging `feat/playcanvas-foundation` to `main`.
