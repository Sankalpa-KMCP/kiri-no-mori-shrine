# Asset Provenance & Licensing Registry

All external visual assets integrated into **Kiri-no-Mori Shrine** are verified free, legally reusable, and tracked here for full provenance.

## Phase 11A — Physically Based HDRI Environment Maps (IBL)

| Local File | Original Asset Name | Source Platform | Authors | License | Resolution | MD5 Checksum | In-Engine Usage |
| --- | --- | --- | --- | --- | :---: | --- | --- |
| `public/assets/hdri/day_puresky_1k.hdr` | Kloofendal 48d Partly Cloudy (Pure Sky) | [Poly Haven](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | Greg Zaal, Jarod Guest | **CC0 1.0 Universal** (Public Domain) | `1024×512` Radiance `.hdr` | `c69498687e876bf68d2a8b8a62234eb9` | Daytime (`08:30–15:30`) PMREM `EnvAtlas` IBL |
| `public/assets/hdri/golden_puresky_1k.hdr` | Kloppenheim 02 (Pure Sky) | [Poly Haven](https://polyhaven.com/a/kloppenheim_02_puresky) | Greg Zaal, Jarod Guest | **CC0 1.0 Universal** (Public Domain) | `1024×512` Radiance `.hdr` | `283ef04d37153527e5407df494eaf339` | Dawn (`05:30–08:30`) & Golden Hour (`15:30–19:00`) PMREM `EnvAtlas` IBL |
| `public/assets/hdri/night_dikhololo_1k.hdr` | Dikhololo Night | [Poly Haven](https://polyhaven.com/a/dikhololo_night) | Greg Zaal | **CC0 1.0 Universal** (Public Domain) | `1024×512` Radiance `.hdr` | `4a760813214ec4d97da8e1739bb616a5` | Twilight & Night (`19:00–05:30`) PMREM `EnvAtlas` IBL |

## Phase 11B — Photogrammetry PBR Surface Materials (`1024×1024` Albedo + OpenGL Normal + Packed ARM [AO/Roughness/Metallic])

| Local Prefix (`public/assets/pbr/`) | Original Asset Name | Source Platform | Authors | License | Combined Size (3 maps) | In-Engine Usage |
| --- | --- | --- | --- | --- | ---: | --- |
| `mossy_rock_*` | Mossy Rock | [Poly Haven](https://polyhaven.com/a/mossy_rock) | Rob Tuytel | **CC0 1.0 Universal** | `2,976 KB` | Mossy granite stone paths, boulders, plinths, lanterns, terrain moss layer |
| `rock_face_*` | Rock Face | [Poly Haven](https://polyhaven.com/a/rock_face) | Greg Zaal, Dario Barresi | **CC0 1.0 Universal** | `2,277 KB` | Triplanar steep cliff rock & Yamabushi Gorge / Hakurei alpine faces |
| `forest_soil_*` | Brown Mud Leaves 01 | [Poly Haven](https://polyhaven.com/a/brown_mud_leaves_01) | Rob Tuytel | **CC0 1.0 Universal** | `3,561 KB` | Forest floor soil, damp leaf litter & mountain trails |
| `stone_pavers_*` | Cobblestone Floor 08 | [Poly Haven](https://polyhaven.com/a/cobblestone_floor_08) | Rob Tuytel | **CC0 1.0 Universal** | `1,745 KB` | Courtyard terrace pavers, village squares & approach masonry |
| `coast_sand_*` | Coast Sand 01 | [Poly Haven](https://polyhaven.com/a/coast_sand_01) | Rob Tuytel | **CC0 1.0 Universal** | `2,705 KB` | Lake Kagami shoreline & Shio-no-Ura coastal beach sand |
| `hinoki_timber_*` | Dark Wood | [Poly Haven](https://polyhaven.com/a/dark_wood) | Dario Barresi, Dimitrios Savva, Rico Cilliers | **CC0 1.0 Universal** | `1,678 KB` | Haiden sanctuary timber, village architecture & furnished interiors |
| `cedar_bark_*` | Bark Brown 02 | [Poly Haven](https://polyhaven.com/a/bark_brown_02) | Rob Tuytel | **CC0 1.0 Universal** | `1,863 KB` | Ancient *Sugi* cedar trunks & exposed forest root clutter |
| `kawara_roof_*` | Roof Slates 02 | [Poly Haven](https://polyhaven.com/a/roof_slates_02) | Rob Tuytel | **CC0 1.0 Universal** | `1,468 KB` | Japanese *kawara* slate roof tiles across shrines, pagodas & settlements |
| `castle_stone_*` | Stone Wall | [Poly Haven](https://polyhaven.com/a/stone_wall) | Dario Barresi, Charlotte Baglioni | **CC0 1.0 Universal** | `2,535 KB` | Kuroki Castle Ruins, retaining walls & weathered shrine masonry |

*Total Phase 11B Photogrammetry PBR Footprint: `20.32 MB` across `27` `1024×1024` maps (automatically downscaled to `512×512` on mobile devices via `AssetCompression.ts`).*

### License Summary (CC0 1.0 Universal)
- Commercial and non-commercial use permitted without fee or subscription.
- Modification, compression, transcoding (e.g. RGBE → PMREM `EnvAtlas`), and redistribution inside software bundles permitted.
- Attribution is not legally required under CC0, though original Poly Haven authors are credited above as professional practice.
