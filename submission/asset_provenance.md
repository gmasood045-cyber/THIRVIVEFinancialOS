# Asset provenance

| Asset | Origin | License |
|---|---|---|
| All 3D geometry (city, Cash Core, flows, Lab worlds, HQ office, people) | Original procedural code in `src/world`, `src/lab`, `src/hq` (merged BufferGeometry, instancing) | Project code |
| Textures (facades, roofs, asphalt, grass, soil, wood, plaza, glass) | Generated at runtime on `<canvas>` in `src/world/textures.ts` | Project code |
| Lighting environment | drei `<Environment>` with procedural `<Lightformer>` panels. No HDR file is downloaded. | MIT (drei) |
| Icons | lucide-react | ISC |
| Fonts | Inter, IBM Plex Sans Arabic, JetBrains Mono via Google Fonts | SIL OFL 1.1 |
| Solver | HiGHS via npm `highs` 1.16.0 (WebAssembly) | MIT |
| 3D runtime | three 0.187, @react-three/fiber 9, @react-three/drei 10, postprocessing | MIT |
| Favicon | Scaffold default | Project |
| Reference images (city, HQ, boardroom, Neon, WareTrack, Design 7) | Supplied by the user | Used only as visual references. No pixels are included in the app. |

No downloaded GLB/GLTF models, stock photos or AI-generated images are used in the application.
