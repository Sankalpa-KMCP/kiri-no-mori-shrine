# Kiri-no-Mori Shrine (霧の森神社) — PlayCanvas Foundation (Phase 1)

A free-roaming 3D Japanese mountain shrine and misty forest environment built with **PlayCanvas Engine**, **strict TypeScript**, and **Vite** — architected for low-end laptops and future **64 km²+** streamed open-world expansion.

> **Branch note:** This `feat/playcanvas-foundation` branch implements Phase 1 of the PlayCanvas migration. The original Three.js implementation remains preserved untouched on `main`.

## Architecture & Features

- **Graphics & Backends (`src/graphics/`)**:
  - **WebGL2 default** with optional **WebGPU** (`?api=webgpu`) and automatic WebGL2 fallback.
  - **`AdaptiveQualityGovernor`**: EMA frame-time resolution scaling (`0.65×–1.0×`) with hysteresis and cooldown to sustain smooth framerates on integrated GPUs (`?adaptive=0` disables scaling for fixed-resolution benchmarks).
  - **`ResourceRegistry`**: Tracks all GPU textures, meshes, materials, and vertex buffers for deterministic disposal during future world-cell streaming.
  - **`DiagnosticsTracker`**: Live rolling-window FPS, avg/p95 frame times, per-frame draw calls, JS heap, collider count, and GPU resource counts (toggle with `P` or `?diag=1`).
- **World & Open-World Foundation (`src/world/`)**:
  - **`TerrainMath`**: Engine-agnostic deterministic terrain height, bridge arch, koi pond, courtyard, and walkable-zone math.
  - **`SpatialHashGrid`**: O(1) cell-keyed AABB collision grid supporting dynamic insertion and cell-level eviction.
  - **`WorldStreamingPlanner`**: Deterministic `128 m` cell streaming planner for **64 km²** (`8,000 m × 8,000 m`, `3,969` cells) with a 49-cell active LOD0/LOD1/LOD2 window and `512 m` floating-origin rebase threshold.
  - **Core Shrine Sanctuary**: Sculpted mountainside terrain with vertex coloring, Grand Entrance Torii with `霧の森神社` plaque, 14 curved Senbon Torii gates, 60-step instanced granite staircase and flagstone sandō, arched vermilion bridge (`Taikobashi`), normal-mapped koi pond with lily pads and 12 swimming koi, 18 carved stone lanterns with a 4-light dynamic pool, instanced cedars, alpha-cutout autumn maples and bamboo groves, drifting maple leaves, and an enterable Haiden pavilion with interactive sliding lattice doors (`E`).
- **Atmosphere, Controls & Audio (`src/scene/`, `src/controls/`, `src/audio/`, `src/ui/`)**:
  - **Misty Dawn**, **Golden Hour**, and **Blue-Hour Twilight** presets with smooth blending, procedural sky dome, exponential fog, volumetric sunbeams, and PlayCanvas `CameraFrame` HDR Bloom + ACES tone mapping.
  - First-person Walk and Free-Fly modes (`F`), 5 scenic viewpoints (`1`–`5`), collapsible HUD (`H`), mobile floating 360° analog joystick, and procedural Web Audio ambient soundscape (`M`).

## URL Parameters

| Parameter | Effect |
| --- | --- |
| `?api=webgpu` | Request WebGPU backend (falls back to WebGL2 if unavailable) |
| `?diag=1` | Open the live performance & GPU resource diagnostics overlay on load |
| `?adaptive=0` | Disable adaptive resolution scaling (lock `1.0×` native resolution) |

## Development & Verification

```bash
npm install
npm run dev          # Local Vite dev server
npm run typecheck    # Strict TypeScript check (tsc --noEmit)
npm test             # Vitest unit tests (Noise, TerrainMath, SpatialHash, StreamingPlanner, AdaptiveQuality)
npm run build        # Strict typecheck + production Vite bundle
npm start            # Preview production build
```

## Phased Roadmap

1. **Phase 1 (Current — `feat/playcanvas-foundation`)**: Modular PlayCanvas TypeScript architecture, strict typing + Vitest tests, adaptive resolution governor, resource registry, diagnostics HUD, 64 km² streaming planner, and full visual/functional parity for the core shrine sanctuary.
2. **Phase 2**: Active chunk streaming loop (`128 m` cells), floating-origin rebasing (`512 m`), and fixed-capacity GPU object pooling.
3. **Phase 3**: Procedural multi-biome terrain & landmark expansion beyond the core valley, LOD vegetation meshes, and dynamic weather/seasons.
4. **Phase 4**: Extended 30-minute soak testing, memory-leak verification across cell transitions, and production merge/release.
