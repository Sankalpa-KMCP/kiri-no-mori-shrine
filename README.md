# Kiri-no-Mori Shrine (霧の森神社) — Advanced Lighting & Graphics Foundation (Phase 11A)

A free-roaming 3D Japanese mountain-to-sea open world built with **PlayCanvas Engine**, **strict TypeScript**, and **Vite** — featuring **physically based Poly Haven CC0 HDRI environment lighting (dynamic day/golden/night `EnvAtlas` IBL), 1–4 cascade Cascaded Shadow Maps (CSM), SSAO, ACES filmic tone mapping, natural color grading, restrained HDR bloom, grounded contact shadows, 5 scalable graphics presets (`Low`, `Medium`, `High`, `Ultra`, `Cinematic`), pooled living settlements & 12 regional NPCs, pooled living wildlife (`8` species), 3rd-person cameras (`C`), rideable horses, boats, coastal ferry, mountain ropeway, live minimap, save/load persistence, dynamic weather & four seasons, and 24h day/night cycle** across a **`64 km²` playable world** framed by a **`256 km²` hierarchical landscape**.

> **Branch note:** This `feat/playcanvas-foundation` branch implements Phases 1–11A of the PlayCanvas migration & AAA visual foundation. The original Three.js implementation remains preserved untouched on `main`. See [docs/ASSET_PROVENANCE.md](docs/ASSET_PROVENANCE.md) for verified CC0 asset provenance.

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
- **Seven-Region World Infrastructure (`src/world/WorldManifest.ts`, `RoadAndRiverNetwork.ts`, `MacroTerrainRenderer.ts`, `StreamedDistrictManager.ts`)**:
  - **Coherent Mountain-to-Sea Geography**: Northern **Hakurei Alpine Peaks** & **Yamabushi Gorge** → Central **Kiri-no-Mori Sanctuary**, **Take-no-Sato Bamboo Valley**, & **Momiji Highland Pass** → Southern **Lake Kagami** caldera lake & **Shio-no-Ura Coastline / Inland Sea**.
  - **Streamed Handcrafted Districts**: Lazy-mounted, distance-streamed regional settlements and landmarks (**Kaze-no-Mura Bamboo Village**, **Kuroki Castle Ruins**, **Okumiya Summit Shrine**, **Kakezukuri Cliff Temple**, **Mizu-no-Miya Floating Torii & Island Shrine**, **Shio-no-Ura Harbor Town & Lighthouse**) with automatic `SpatialHashGrid` collider registration and eviction.
  - **Connected Road, Trail, River & Bridge Network**: Deterministic spline *Kaidō* highway, pilgrimage trails, Yamabushi & Momiji rivers, and `5` automatically placed arched vermilion river bridges.
  - **Hierarchical `256 km²` Surrounding Landscape**: Quantized `512 m` macro-terrain skirt (`430 m – 8,000 m`) + `16 × 16 km` Inland Sea plane keeping distant alpine peaks and ocean coastlines visible from anywhere in the `64 km²` playable world.
- **Multi-Biome Open World & Restored Landmarks (`src/world/Biomes.ts`, `ModularAssets.ts`, `RestoredLandmarks.ts`)**:
  - **Seamless Cross-LOD Terrain Stitching**: `4.5 m` extruded vertical perimeter skirts along all 4 chunk edges eliminate `LOD0↔LOD1` and `LOD1↔LOD2` T-junction sky cracks.
  - **Five Biomes**: `shrine_sanctuary`, `cedar_forest`, `bamboo_valley` (instanced bamboo culms & foliage), `maple_grove`, and snow-dusted `alpine_peaks`.
  - **Mountain Trails, Rivers, Waterfalls & Ponds**: Sinuous pilgrimage trails with wayside vermilion Torii gates, carved river valleys, natural ponds, and animated cliff waterfalls.
  - **Restored Core Shrine Landmarks**: Three-Tiered Vermilion Pagoda (`Sanjū-no-tō`), Ancient Sacred Cedar (`Go-Shimboku`), Summit Overlook Deck & Rear Staircase, Roofed `Chozuya` purification pavilion, `Ema` prayer plaque rack, `Komainu` guardian lions, `Inari` fox sub-shrine grove, Hillside Viewing Teahouse, `Monzen-machi` Mountain Village (Matcha Teahouse, Omamori Shop, Mountain Onsen, Village Well), and Eastern Cliff Waterfall.
- **Core Shrine Sanctuary, Controls & Audio**:
  - Original Kiri-no-Mori Shrine preserved with full visual/functional parity: Misty Dawn / Golden Hour / Twilight presets, Grand Torii + `霧の森神社` plaque, 14 Senbon Torii, 60-step staircase, arched vermilion bridge, koi pond + 12 koi, 18 carved lanterns + 4-light pool, alpha-cutout maples & bamboo groves, enterable Haiden pavilion with interactive sliding doors (`E`), Walk/Fly modes (`F`), 5 viewpoints (`1`–`5`), mobile 360° joystick, and Web Audio ambient soundscape (`M`).

## URL Parameters

| Parameter | Effect |
| --- | --- |
| `?world=4\|16\|64\|256\|1024` | Select playable world area in km² (default `64`) |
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
2. **Phase 2 (Complete)**: Active `128 m` chunk streaming (`4/16/64 km²`), fixed-capacity GPU object pooling, Web Worker terrain/vegetation generation, floating-origin rebasing, distant horizon ring, static mesh batching, streamed spatial-hash collision, and accurate triangle diagnostics.
3. **Phase 3 (Complete)**: Seamless cross-LOD skirted terrain, 5 biomes, mountain trails, rivers, waterfalls, natural ponds, restored core landmarks & pagodas, modular Japanese asset builders, and foliage wind animation.
4. **Phase 4 (Complete)**: Unified 7-region `WorldManifest`, coherent mountain-to-sea geography, Lake Kagami & Shio-no-Ura coastline, connected spline roads/rivers/bridges, `256 km²` hierarchical macro-terrain, lazy-streamed handcrafted districts, and `1,024 km²`-ready boundary architecture.
5. **Phase 5 (Complete)**: Detailed non-repetitive settlements across all 7 regions, enterable furnished buildings with open doorways, walkable arched river bridges, elevated castle stairs/keep/piers, hidden caves/gardens/ruins, moored traditional boats, regional viewpoints, and floating-origin-safe district batching.
6. **Phase 6 (Complete)**: Jumping, gravity & reliable ground detection (`Space` / mobile `Jump`), swimming, diving & underwater rendering (`Ctrl`/`Q`), interactive zoomable 64 km² World Map with fast travel (`G` / mobile `Map`), GPU vertex-displacement wind shader (`WindMaterial.ts`), reflective double-sided water & shoreline foam, and fixed Lake Kagami pier viewpoint.
7. **Phase 7 (Complete)**: Continuous 24h day/night cycle, dynamic sky clouds, regional auto-weather & manual controls, all four seasons with fixed-capacity GPU precipitation, wet surfaces/puddles, snow accumulation, lightning & weather audio.
8. **Phase 8 (Complete)**: Rideable Kiso-uma horses, controllable wooden boats, scheduled coastal passenger ferry, Hakurei mountain ropeway stations & gondola, steep-slope climbing, circular HUD minimap & custom waypoint markers, 14-site landmark discovery tracking, localStorage save/load persistence, dedicated white-pink 5-petal Sakura blossom texture, regional rain puddles, and context-aware mobile `Ride` controls.
9. **Phase 9 (Complete)**: Pooled region-specific wildlife & ecosystems (`8` species: Sika deer, Red Kitsune fox, Japanese snow macaque, mountain hare, flocking birds, fish schools, butterflies, and glowing twilight fireflies) with grazing/foraging/resting/fleeing/sheltering AI, Animation LOD & wildlife observation tracking; optional 3rd-person player (Pilgrim Traveler Avatar) & vehicle cameras (`C`); visible twin ropeway suspension cables & `12` mountain support pylons; context-aware mobile `Dive` button & World Map `+ Pin` / `Clear` touch controls; and Vite vendor + lazy-chunk code-splitting.
10. **Phase 10 (Complete)**: Pooled living settlements & `12` regional inhabitants (`NpcRules.ts`, `NpcSystem.ts`) covering shrine attendants, merchants, fishermen, villagers, and travelling pilgrims across all 7 regions with daily schedules, `SpatialHashGrid` obstacle avoidance, weather/night building sheltering, contextual conversations (`T` / tap), persisted `metNpcIds`, bounded per-frame chunk-upload throttling, wildlife 30 Hz / distance-culled optimization eliminating sub-30 FPS drops, and accurate desktop vs. mobile classification (`Device.ts`).
11. **Phase 11A (Complete)**: Physically based HDRI environment lighting (`HdrLoader.ts` + 3 verified Poly Haven CC0 1K `.hdr` skies in `public/assets/hdri/`), dynamic day/golden/night `EnvAtlas` IBL, 1–4 cascade Cascaded Shadow Maps (`1024–4096 px`, PCF3/PCF5), `CameraFrame` SSAO + ACES filmic tone mapping + natural color grading + restrained HDR bloom, grounded character/wildlife contact shadows, 5-tier scalable graphics presets (`Low / Medium / High / Ultra / Cinematic`), and `docs/ASSET_PROVENANCE.md`.
12. **Phase 11B (Complete — Current)**: Verified Poly Haven CC0 1K photogrammetry PBR materials (`27` maps across `9` material sets: mossy rock, cliff rock, forest soil, stone pavers, coast sand, hinoki timber, cedar bark, *kawara* roof slates, castle stone) with packed ARM (AO/Roughness/Metallic) sampling, KTX2/Meshopt runtime loader (`AssetCompression.ts`), height-blended multilayer terrain shader with triplanar cliff projection & dual-scale anti-tiling (`TerrainPbrShader.ts`), GPU-instanced mossy rock & root ground clutter, shadow-caster culling, and `CameraFrame.update()` deduplication.
