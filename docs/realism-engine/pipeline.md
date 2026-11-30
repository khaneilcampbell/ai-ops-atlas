# Atlas 3D production pipeline

How a model or texture gets from Blender (or a CC0 library) into Atlas. Pilot: the Strategy Center, Nov 30 2026.
The Strategy Center is the design standard; everything else in the Command Center reuses its materials, sizes
and components.

## Tools (audited Nov 30)

| Tool | Where | State |
|---|---|---|
| Blender 5.3.0 | Khaneil's Mac, `/Applications/Blender.app` (not on PATH) | Works headless (`--background --python`), glTF exporter available |
| `bpy` 5.3.0 Python module | cloud sessions (`pip install bpy`) | Same build scripts run here |
| Blender MCP (live editing) | Claude app on the Mac, Blender Lab "MCP" add-on 1.0.3 | Connected Nov 30 (starts with Blender, port 9876). Used to review builds; nothing shipped is edited by hand |
| three 0.187, @react-three/fiber 8.18, drei 9.122, postprocessing 6.39 | `package.json` | Unchanged, nothing upgraded |
| Pillow | Python | Texture resizing (`build_textures.py`) |
| gltf-transform, meshoptimizer, Draco, KTX2/Basis | none | Not installed on purpose: see "Compression" |

## Folders

- **Editable sources**: `assets/<set>/` holds `plan.json` (every dimension), `build_<set>.py` (the Blender script),
  the saved `.blend` and `build.json` (triangles, bytes, material slots and input fingerprints). Shared code is in
  `assets/realism-kit/` (`kit.py`: Piece helpers, materials, AO bake, export; `quantize_glb.py`;
  `build_textures.py`). Texture sources are in `assets/textures-src/<slot>/` with a `SOURCE.json` each.
- **Production files**: `public/models/<set>/*.glb` and `public/textures/<slot>/<map>-<size>.jpg`. These are only
  ever written by the scripts.
- **Sets**: `strategy-center` (the standard), `mission-control`, `cc-furniture` (the building's shared furniture),
  `atlas-kit` (architectural components: `wall_panel` 0.3 m, `window_bay` 2.8 m, `ceiling_light` 1.2 m, and the floor
  cutaway's `partition_low` 0.3 m, `glazing_low` 2.8 m, `glass_front_low` 1.4 m, `door_low` and `area_rug`).
- **Review scene**: `assets/command-center/build_review.py` builds a `.blend` of the whole building from the app's own
  layouts (`src/realism/reviewScene.test.ts` writes them) and GLBs, with a camera per floor. It is for review only.
- **Registry**: `src/realism/registry.ts` lists every model's category, folder, far model (LOD1), whether the
  cutaway draws it, its plan and where its interaction anchors come from.
- **Licences**: `assets/LICENSES.json`, written by `build_textures.py`.

## Conventions

- Metres, +y up. Furniture faces -z (the way a person sitting or working looks), with its origin on the floor at the
  centre of its footprint. Architectural modules start at their origin and run along +x, with their face toward -z.
  A room lays modules along a run with `kitRun`, stretched by under 3% so the run fills exactly (the window bays keep
  the room's own pane grid).
- Material slots are named (`walnut`, `limestone`, `stone_floor`, `leather`, `fabric`, `bronze`, `graphite`, `led`
  and others, listed in kit.py `MATS`). The app swaps them for its library (`src/realism/materials.ts`), so one
  change restyles every asset. There are no embedded textures; AO is baked into vertex colours.
- UVs are box-projected at `uvScale` metres per 0..1 (32 m for the Strategy Center, its kit and furniture; 64 m for
  Mission Control), so a texture covers the same real size everywhere.
- Levels of detail: the room draws LOD0; the floor cutaway and the Performance preset draw `*_lod1` where one exists
  (chairs, bookcase). City views draw the building's exterior, never interior models.
- Budgets: under 20k triangles a model (a test checks this), a set's GLBs under its test budget (Strategy 900 KB,
  furniture 300 KB).

## Steps

1. **Model**: add a function to the set's `build_<set>.py` using `kit.Piece` (box, cyl, wall, grid and the rest), with
   sizes from `plan.json`.
2. **Build**: `python assets/<set>/build_<set>.py` (cloud) or
   `/Applications/Blender.app/Contents/MacOS/Blender --background --python assets/<set>/build_<set>.py` (Mac). It
   bakes AO, exports, quantizes and updates `build.json`.
3. **Textures** (only when adding a set): download the 1K JPG set from Poly Haven or ambientCG through their
   official APIs into `assets/textures-src/<slot>/` with a `SOURCE.json`, then run
   `python3 assets/realism-kit/build_textures.py`. Bind a material to it in `PHOTO_BINDINGS` (materials.ts).
4. **Register**: add the name to its list in `src/realism/assets.tsx` and an entry in `src/realism/registry.ts`.
5. **Place**: put it in the room's layout (`src/realism/roomLayouts.ts`). Seats and desks get their anchors from
   `chairAnchors`/`deskAnchors`, so figures can approach, sit and stand.
6. **Check**: `npx vitest run src/realism src/views/office` (registry, licences, fingerprints, budgets, layouts),
   then the screenshot specs (`STRATEGY_SHOTS=1`, `CCR_SHOTS=1`; see docs/visual-testing.md), which also print draw
   calls, triangles and load time.

## Compression and the CSP

The app's Content Security Policy (`public/_headers`, `tauri.conf.json`) allows images only from its own origin and
data: URLs, and blocks WebAssembly. So:
- geometry uses KHR_mesh_quantization (`quantize_glb.py`), which three.js reads without a decoder. Draco and
  Meshopt need WebAssembly decoders and aren't used;
- textures are plain JPEG files on the app's origin, loaded by `THREE.TextureLoader`. KTX2/Basis needs WebAssembly
  and isn't used. Sizes: 512 on Balanced, 1024 on Cinematic, none on Performance (code-drawn grain);
- loading is lazy: models load when their room or the cutaway opens (`useGLTF` caches them), and photo textures load
  only inside the immersive rooms.

## Pilot results (Nov 30)

- The executive chair (with its far model and anchors), the walnut conference table and the planter were already
  built on this pipeline and are registered as they are; the pilot's new components are the wall panel, the window
  bay and the linear ceiling light.
- The Strategy Center's fluted walls, window mullions and linear LED lines now come from the kit (`strategyArchitecture`
  in roomLayouts.ts). They sit in the same positions as before, and the shell no longer builds them. The chair keeps
  its `chairAnchors`.
- CC0 photo textures: walnut (ambientCG Wood051), travertine (Travertine009), black marble (Marble016), linen
  (Poly Haven rough_linen), leather (Poly Haven brown_leather), concrete (Concrete046, not used yet) and brushed metal
  (Metal009). 4.5 MB in production, both sizes; a room downloads at most one size.
- Measured with SwiftShader at 1512 (before → after):

  | Preset | Draw calls | Triangles | Shader programs |
  |---|---|---|---|
  | Performance | 120 → 125 | 463k → 467k | 61 → 61 |
  | Balanced | 124 → 129 | 494k → 498k | 66 → 67 |
  | Cinematic | 125 → 130 | 494k → 498k | 127 → 129 |

  The kit adds 5 draws (one per material, instanced) and 3,700 triangles. Entering the room takes 19.4 s → 23.9 s on
  the software renderer, which includes downloading and decoding the photo textures. Frame rate can't be measured
  meaningfully under SwiftShader; a Mac reading is still to do.
