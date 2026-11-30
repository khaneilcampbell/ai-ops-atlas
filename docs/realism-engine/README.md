# Atlas Realism Engine

Khaneil, 2026-11-29: move Atlas's 3D toward near-photorealistic architectural visualization without losing the
Atlas look, its live operational data or its performance. First pilot: **Atlas Strategy Center**, an executive
boardroom on Floor 2 of Atlas Command Center, behind **Settings > Labs** (off by default).

Visual target: Khaneil's three boardroom references (project files `ai-ops-atlas/strategy-center/reference/`):
panoramic glass and daylight (1), walnut walls, warm coves and a business intelligence wall (2), dark polished stone
and black-and-cognac leather chairs at dusk (3).

## 1. Audit: what Atlas already had

| Area | What exists | How the Realism Engine uses it |
|---|---|---|
| Renderer | React Three Fiber 8, three r187, drei, @react-three/postprocessing, Vite, Tauri | Unchanged. No new runtime dependency. |
| Frame pacing and power | `lib/power.ts` (Balanced, Automatic, Battery saver, Best), `map3d/pacer.tsx` (on-demand frames, shadow redraw rate) | The Strategy Center uses the same `FramePacer` and power profile. |
| Quality governor | `lib/governor.ts` sheds pixel ratio and shadow size when frames run slow | Its level also caps the graphics preset (section 4). |
| Perf budget | `visual/perf.visual.ts`, budget 800 draws / 1.2M triangles / 80 programs / 8 MB geometry per map frame, checked on every PR | Untouched: the pilot adds nothing to the map frame. |
| Buildings and interiors | `galleriaPlan.ts` (Command Center = the Galleria shape, units per floor), `GalleriaInterior.tsx`, `Map.tsx` routes interiors by office id, lazy chunks | The boardroom is the Briefing room unit `F3-play`, at that unit's size. Routed as office id `strategy-center`, its own lazy chunk. |
| Blender | `assets/office-kit/build_office_kit.py` (vertex-coloured furniture GLBs, instanced by `KitPieces.tsx`), `assets/business-operations-hq/` | Same pattern, extended with PBR material slots, UVs, baked occlusion and quantization. |
| Agents and data | Catalog + registry (`registry/`), identities and portraits, `agentStatuses`, Task Center (`tasks/store.ts`), Command Center mission + n8n runs (`commandCenter/mission.ts`, `n8n/runs.ts`) | Read-only inputs for seats and the presentation wall. No n8n, database or write path changes. |
| Content Security Policy | `script-src 'self'`, `img-src 'self' data:`, Tauri `connect-src ipc:` | Decides the asset format (section 3). |

## 2. Architecture

```
assets/strategy-center/
  plan.json                    one source of truth: room, windows, table, seats, screen (metres)
  build_strategy_center.py     Blender (app or `bpy` module): models, materials, UVs, Cycles AO bake, GLB export
  quantize_glb.py              KHR_mesh_quantization rewrite (numpy only)
  build.json                   triangles, bytes, materials per asset + input fingerprints (test-checked)
public/models/strategy-center/*.glb   7 quantized GLBs, 637 KB total (1,109 KB before quantization)
src/realism/
  strategyCenterPlan.ts        reads plan.json; seats; seat assignment from the registry
  graphics.ts                  Performance / Balanced / Cinematic specs, effectivePreset(), useGraphics()
  materials.ts                 PBR material library + code-drawn walnut, stone and rug textures
  assets.tsx                   cached GLB loading (useGLTF), instanced drawing, preloading
  presentationWall.ts          wall data model from live inputs + canvas renderer
src/lib/flags.ts               Labs feature flags (local preference, `?labs=` for previews)
src/views/office/StrategyCenter.tsx   the scene and its UI
```

The scene is a normal Atlas interior: `Map.tsx` lazy-loads it when the office id is `strategy-center`, so none of
its code or models load unless someone walks in. Way in: Command Center interior, Floor 2 (or All floors), **Enter
Atlas Strategy Center**, or click the Briefing room label. Hovering the button preloads the GLBs.

## 3. Asset pipeline (Blender automation)

1. Edit `plan.json` (dimensions) or `build_strategy_center.py` (shapes, materials).
2. Run `python assets/strategy-center/build_strategy_center.py` with `pip install bpy` (Blender 4.2+ as a Python
   module, no app needed; this is how the cloud builds them), or with the Blender app:
   `/Applications/Blender.app/Contents/MacOS/Blender --background --python assets/strategy-center/build_strategy_center.py`.
3. It builds each asset with bmesh, assigns named PBR materials, box-projects UVs in metres, bakes Cycles ambient
   occlusion into vertex colours (the shell bakes with the table as an occluder, for contact darkening), exports GLB,
   quantizes it, and writes `build.json` and `strategy-center.blend`.
4. `npm test` fails if `plan.json` or either script changed without a rebuild, if a GLB isn't quantized, embeds
   an image, exceeds its triangle budget, or names a material the app doesn't define.

Why this format, given the CSP:

- **Baked light in vertex colours, not lightmap textures.** A GLB's embedded images load through `blob:` URLs,
  which `img-src 'self' data:` blocks. Vertex AO costs no files and nothing at run time.
- **Code-drawn textures.** Walnut grain, stone veining and rug pile are drawn on a canvas at the preset's size
  (256 / 512 / 1024). Zero download bytes, and the GPU texture budget scales with the preset.
- **Quantization, not Draco or Meshopt.** Both decoders need WebAssembly or workers from `blob:`, which
  `script-src 'self'` blocks. `KHR_mesh_quantization` (16-bit positions and UVs, 8-bit normals and colours) needs no
  decoder in three.js and keeps the data small on the GPU too. It cut the Strategy Center's GLBs by 43% (raw 1,109 KB, now 637 KB).
- **GPU texture compression (KTX2/Basis)** needs a WebAssembly transcoder, so it is not used. Enabling it would mean
  adding `'wasm-unsafe-eval'` to the CSP, a security change for Khaneil to decide, not part of this pilot.

External tools: **Blender** (already used for the office kit and Business Operations HQ) and its Python module
`bpy` for headless builds. Nothing new ships in the app or `package.json`.

## 4. Graphics presets

Settings > Performance and battery > **Graphics quality**, and a picker inside the Strategy Center.

| | Performance | Balanced (default) | Cinematic |
|---|---|---|---|
| Chairs | LOD1 (80 triangles) | LOD0 (1,512) | LOD0 |
| Table planting, corner trees | off, 1 tree | on, 3 trees | on, 3 trees |
| Real-time shadows | off (baked AO only) | 1024 | 2048 |
| Contact shadows | off | on, drawn once | on, drawn once |
| Studio environment (reflections) | off | on, built from Lightformers | on |
| Mirror floor | off | off | on |
| Post (AO, bloom, filmic, SMAA) | off | off | on |
| Textures | 256 | 512 | 1024 |
| Pixel ratio cap | 1 | 1.5 | 2 |

The preset in effect is capped, never raised: Battery saver draws Performance, phone-sized screens draw at most
Balanced, and the existing quality governor caps at Balanced (level 2) or Performance (level 3) after it has already
shed pixels. The Performance setting and the governor are reused, not duplicated.

## 5. Interactive objects

- **Assigned seats** (`assignSeats`): Khaneil at the head of the table facing the wall; each essential role's
  lead agent (`essentialRoles.ts`) and then the Command Center mission team, alternating sides outward from the head.
  Only live AI agents in the catalog get a chair; a retired one leaves an open seat. Each chair and its name tag
  opens a card with the agent's portrait, role, live status and open task count, with **Open agent** and
  **Open Task Center**.
- **Presentation wall**: Overview, Task Center, Agents and Mission views, drawn from `useTasks()`, the registry's
  statuses and the Command Center mission's n8n state. A figure Atlas doesn't have shows as "Not connected". Its
  card opens the Task Center or the Command Center tab.
- **Meeting system**: Atlas has no meeting runtime yet (the organizational mission system is being built in another
  thread). The wall's model (`wallModel`) and the seat model are plain functions, so a meeting agenda from that
  system can plug in as one more wall view without touching the 3D code.
- Everything is read-only. No write actions, n8n calls or database writes were added.

## 6. Implementation plan

| Phase | Scope | Status |
|---|---|---|
| 0 | Audit, baselines, references | Done (this PR) |
| 1 | Pipeline (Blender, bake, quantize, budgets), material library, presets, flag, Strategy Center | Done (this PR), behind Labs |
| 2 | Khaneil's review on his Mac; tune chairs (more sculpted shells), city view, lighting per reference | Next |
| 3 | Seat figures in each agent's own look; meeting agenda view once the mission system lands | After Phase 2 |
| 4 | Reuse the kit and materials in one more interior (Business Operations HQ or the Command Center floors), each building's exterior updated in the same PR | After Khaneil picks |
| 5 | Decide on CSP `'wasm-unsafe-eval'` for KTX2 textures and Meshopt (security call) | Khaneil's decision |

## 7. Performance validation

Measured in Chromium with software WebGL (SwiftShader) at 1512 by 945, pixel ratio 1, day, by
`STRATEGY_SHOTS=1 npx playwright test -c visual/local-chromium.config.ts strategy-center`. Counts come from three.js's
renderer and compare across machines; frame times on software WebGL are only comparable within this table (a Mac's
GPU is many times faster).

See section 8 for the numbers.

## 8. Command Center flagship (Nov 30)

Khaneil, 2026-11-30: make Atlas Command Center the flagship of the Realism Engine, inside and out, without changing
its footprint, wings, atrium, floors, room ids or agent assignments. Behind **Settings > Labs > Atlas Command Center
realism** (`?labs=commandCenterRealism`), off by default.

### Audit (what the building had)

| Part | Before | Files |
|---|---|---|
| Exterior | Ivory slabs, bronze fins, green-gray glass texture, dotted rope lights, glass dome, a sign hard-coded "ATLAS GALLERIA" | `map3d/Galleria.tsx`, `galleriaPlan.ts` |
| Rooms | 30 units over 4 floors, every room and its furniture drawn as coloured boxes by one shared fit-out, so the map's Inside cutaway and Enter building match | `galleriaPlan.ts` (units), `office/galleriaFitout.ts`, `GalleriaInterior.tsx` |
| Agents | The Command Center's AI agents seated at desk grids, from the catalog | `office/commandCenterInteriorPlan.ts` |
| Atrium | Steel funnel column with gridshell ribs, escalators, glass balustrade | `GalleriaInterior.tsx` (Atrium, Runs) |
| Realistic rooms | Strategy Center only | `views/office/StrategyCenter.tsx`, `src/realism/` |

### Floors (Khaneil's decision, Nov 30)

| Level | Rooms (ids unchanged) |
|---|---|
| Floor 2 | **Mission Control** (F3-market, agent workstations and the operations wall), **Agent workstations** (F3-office), **Strategy Center** (F3-play, was Briefing room), meeting, review and quiet rooms |
| Floor 1 | Knowledge Repository and Output Library (unchanged) |
| Ground | Command Center lobby, **Reception and atrium lounge** (F1-market), **Organization directory** (F1-fashion), **Collaboration room** (F1-watches), **Workspace administration** (F1-jewellery), café, break room, visitor desk |
| Basement | Parking, server and technical rooms, archive (unchanged) |

The agents' desks moved from Ground to Floor 2 (`CC_DESK_ROOMS`). Incidents and alerts are part of Mission Control.

### Design system

`src/realism/designSystem.ts`: forest, brass, walnut, graphite, glass, warm-white LED. One skin function
(`map3d/commandCenterSkin.ts`) gives the exterior and the cutaway the same colours, so a change outside is a change
inside. The material library gains graphite, mesh fabric and forest felt; the Blender kit uses the same names.

### Shared code (extracted, not copied)

- `assets/realism-kit/kit.py`: Blender pieces, materials, AO bake, export, quantization and build reports, used by the
  Strategy Center and Mission Control scripts (and the next rooms).
- `src/realism/stage.tsx`: `RealismCanvas` (pixel ratio, shadows, tone mapping, post by preset), `StudioEnvironment`,
  `useLiveAtlas` (statuses, tasks, wall model), `AgentCard`, `GraphicsPicker`.
- `src/realism/assets.tsx`: one loader for every room's GLB folder; Mission Control reuses the Strategy Center's tree.

### Mission Control (pilot workspace)

The Floor 2 east hall at its own outline (`assets/mission-control/plan.json`, tested against `galleriaPlan.ts`).
21 walnut and graphite workstations stand on the same desk grid the cutaway draws; each Command Center agent sits at
the desk `seatCommandCenterAgents` gives them in every view. Their two monitors show the agent's name, role and
registry status, and its open Task Center tasks (one shared screen atlas; a desk with no agent stays dark). The
operations wall on the atrium side shows the same live wall views as the Strategy Center. Clicking a desk, chair,
screen or name tag opens the agent card (Open agent, Open Task Center). Nothing in the room starts a workflow.

### Exterior prototype

Graphite slab edges and mullions, forest-green glass, walnut accent fins, the rope lights become a thin brass trim
line that glows warm-white at night, graphite dome ribs, and the forecourt sign shows the building's own name on a
forest ground. Footprint, wings, entrances, roads and agent paths are unchanged, and it adds no triangles or draws:
only materials and textures change.

### Architectural Realism Overhaul, milestone 1: exterior and shared materials (Nov 30)

Khaneil's brief "Atlas Command Center — Architectural Realism Overhaul": a realistic flagship headquarters with the
same footprint, height, floors, atrium, roof concept, orientation, rooms and agents. Milestone 1 is the repository
audit (above), the exterior and the shared material library. Still behind Labs > Atlas Command Center realism.

**Material library** (`src/realism/ccMaterials.ts`, hook `useCcMaterials.ts`): curtain-wall glass (colour, roughness and
night-glow maps; mullions, transom, a dark spandrel at each floor and a lit office drawn behind the glass), the same
glass seen from the cutaway (clear, same grid), brushed bronze fins, a graphite slab band with a bronze reveal,
graphite columns, bronze canopy and door frames, door glass, recessed downlights, trailing planting (alpha cut-out),
roof membrane, segmented skylight and a forest stone plinth. Every texture is drawn in code at the preset's size
(256, 512 or 1024): the CSP blocks blob: images and the WebAssembly that compressed GPU textures need. Colour maps
are sRGB, roughness and masks are data. The metals and glass reflect a sky drawn in code (an equirectangular
canvas that three pre-filters per renderer), because the map has no environment unless City realism is on. One set
per texture size is shared by the map and the cutaway and freed when the last user closes. Physically plausible
values are held in `CC_MATERIAL_SPECS` and tested.

**Facade** (`src/views/map3d/commandCenterFacade.ts`, pure, drawn by `Galleria.tsx`): everything hangs off an edge
the building already has, so nothing moves. A dark metal band on every slab edge; graphite columns behind the
ground-floor glass; planting spilling over the terrace lips in patches; the lobby entrance where the interior's
front door is (GALLERIA_DOOR), with a cantilevered bronze canopy, framed double glass doors, pull handles and
canopy downlights, and the Floor 1 fins in front of it left out so it reads as an opening; recessed downlights in
every soffit, lit at night; a stone plinth under the sign. The fins become dark anodized bronze with a few per cent
of variation between them. The skylight gets a ribbed meridian every 3 points and a ring beam every 2 rings.

**Inside matches outside**: the cutaway uses the same library objects (glass, fins, skylight, band round the slab
edges) and the same mullion spacing (`GLASS_PANE_M`, 2.8 m) and skylight ribs (`commandCenterSkin`), and a test fails
if either side stops reading them.

**Measured** (SwiftShader, Balanced, 1512 x 945, the default map view, Command Center selected): 373 draw calls and
808.5k triangles before, 380 and 825k after (+7 calls, +2%). Shader programs 75 to 91 (the new materials). Generated
textures at 512: about 3 MB of GPU memory. FPS is not meaningful under SwiftShader; measure on the Mac with the
preview.

**Not done yet, honestly**: no GLB furniture or vehicles were added (none were needed for the exterior); Low, Balanced,
High and Ultra map to the existing Performance, Balanced and Cinematic presets (there is no fourth level yet); the
interior rooms beyond Strategy Center and Mission Control, the basement, the atrium balustrades and the cutaway's
section edges are later phases. No paid or external assets were used.

### Architectural Realism Overhaul, milestone 2: Strategy Center and Mission Control (Nov 30)

Brief sections 5 and 6. Both rooms keep their layout, seat count, desk count, presentation wall and live Atlas data;
the models are rebuilt by the same Blender scripts (`assets/strategy-center/`, `assets/mission-control/`) on the shared
kit, so `plan.json` stays the single source of every dimension the app reads.

**Strategy Center** (`build_strategy_center.py`): walnut table with a real edge profile (eased top arris, undercut
drip edge) swept round the table outline, charcoal trapezoid legs with a spine, and at every seat a leather writing
pad, a tablet on a stand and a flip-up power lid with a bronze rim. Executive chairs rebuilt: five tapered chrome
spokes on twin-wheel casters, gas-lift shroud, tilt mechanism, a leather cushion with a waterfall front, a graphite
frame with a mesh back, lumbar pad, headrest and adjustable arms (the far LOD matches). Walls are walnut slats on a
black acoustic backing with two charcoal reveal lines and a shadow-gap skirting; a bronze-framed door. The ceiling
gets recessed linear LED channels and downlights along the walls; four wall sconces. The presentation wall sits in a
limestone surround with a dark recess, LED halo strips, a thin bronze bezel and a walnut credenza with a stone top.
Planters are tapered with a charcoal foot and rim, pebbles and a three-limbed tree. Floor-to-ceiling glass uses the
exterior's 2.8 m mullion grid and a physical glass material that reflects the code-drawn sky (or the room's
environment when one is set).

**Mission Control** (`build_mission_control.py`): every desk now has three monitors on one bar arm, the outer two
turned in towards the user, a felt privacy screen with a graphite cap and an LED task light, a cable tray, keyboard,
mouse and dock. New ergonomic task chair. The operations wall is a segmented curve: five flat panels on an arc with
the middle where the wall was and the ends brought 0.45 m forward, mullions at each joint, a brass hairline and a
walnut credenza. Each panel shows its own slice of the live wall texture. LED ceiling channels replace the cove bars.
Each monitor shows real data from the desk's agent: the agent and its state, its open tasks, and its recently
completed tasks (or "Nothing completed yet"); nothing is invented.

**Interaction anchors** (`chairAnchors()` in `strategyCenterPlan.ts`, `deskAnchors()` in `missionControlPlan.ts`): every
chair and desk has seat, approach (behind the chair), stand (beside it) and exit points plus the facing angle and seat
height, for the Agent Interaction Engine. Tests check that every point is inside the room, off the table and clear of
the other chairs or desks; a desk in a corner steps out on its other side.

**Shared materials** (`materials.ts`): LED diffuser (unlit, brighter at night), limestone (drawn in code), black
acoustic felt, tablet glass, charcoal metal, physical glass, and brushed roughness on bronze and graphite. A test reads
the kit's material list and fails if the app's library is missing any of them.

**Measured** (baked builds, `build.json`): Strategy Center models 637 KB to 856 KB (the asset budget test moves from
800 KB to 900 KB), shell 13.7k triangles, every other model under 6k. Mission Control models 434 KB to 485 KB, shell
10.2k triangles, each desk 804 and each chair 988. Room probes (SwiftShader, 1512, Balanced,
including the city outside the glass): Strategy Center 114 to 124 draw calls, 485.7k to 494.0k triangles; Mission
Control 122 to 140 calls, 453.6k to 463.6k triangles. Generated textures at 512 grow from 4.2 MB to 6.1 MB (limestone,
brushed metal roughness, sky). Shader programs unchanged or fewer. Cinematic frame time under SwiftShader unchanged
(32 ms Strategy, 66 to 69 ms Mission); measure real frame rates on the Mac.

**Not done, honestly**: chairs are rigid (no tilt or swivel animation); window reflections are an environment map,
not screen-space or ray-traced reflections; the tablets show a dark glass face, not live content; the brief's fourth
quality level is still not there. No paid or external assets were used.

### Architectural Realism Overhaul, milestone 3: one building in every view, Floor 2 (Nov 30)

Khaneil's brief "Unified Architectural Realism and Design Consistency": the exterior, the floor cutaway and the room
interiors must show the same building, with the Strategy Center as the design source of truth. This milestone fixes
the disconnect on Floor 2.

**One layout per room** (`src/realism/roomLayouts.ts`): `strategyLayout`, `missionLayout`, `workstationsLayout`,
`meetingLayout`, `reviewLayout` and `quietLayout` list every model, where it stands and the seats, in room metres on the
Galleria plan (origin at the unit's vertex average, +x toward the atrium). The immersive rooms (`StrategyCenter.tsx`,
`MissionControl.tsx`) and the cutaway (`CutawayRooms.tsx`) both draw these lists, so a chair or desk is in the same
place in every view. A test proves each piece lands where `toIn` puts the same plan point.

**Cutaway** (`GalleriaInterior.tsx`, Labs > Atlas Command Center realism): Floor 2's Strategy Center, Mission Control,
agent workstations, meeting room, review room and quiet room draw their real models (far chairs, no table planting)
instead of coloured boxes, at the cutaway's scale. The GLBs are the ones the rooms use, so entering a room downloads
nothing new. Those rooms get walnut walls (kept low so the furniture shows from above), dark stone floors and graphite
columns; corridors are pale limestone. Agents sit in their own chairs. The room buttons move under the title on
phones, where they used to cover the floor buttons.

**Shared furniture library** (`assets/cc-furniture/`, new Blender build on the shared kit): lounge chair (cognac
leather in a walnut shell), three-seat sofa (forest fabric on a walnut plinth), coffee table (walnut, limestone inlay)
and side table. 145 KB in total, each under 2k triangles.

**Measured** (SwiftShader, 1512, Balanced, Floor 2 cutaway with the city): 135 to 246 draw calls, 403k to 454k
triangles, shader programs 72 to 83, heap 62 to 64 MB. The extra calls are one per material per model (instanced);
merging the cutaway's furniture into one draw per material is the next optimisation if the Mac needs it.

**Not done yet**: WCs and storage, the atrium balustrades and the stair core are still the old boxes; the Strategy
Center is a 14 by 10 m rectangle in a slightly skewed unit, so its end wall sits up to a metre past the unit's outline
in the cutaway; the map's own Inside cutaway still draws boxes; desk screens in the cutaway are dark. Floor 1, the
ground floor and the basement are next.

### Next steps

1. Khaneil reviews the exterior and the two rooms.
2. Atrium: sculpture, glass balustrades, planting, directory and floor controls.
3. Roll the kit out room by room: agent workstations, meeting/review/quiet rooms, reception, library, basement.
4. Entrances with sliding glass doors and the plaza; Floor overview cutaway in the same materials.

## Milestone 4: Floor 1, the ground floor, the basement and the atrium (Nov 30)

The rest of the building now uses the same layouts and furniture as Floor 2 (`buildingLayouts` in
`src/realism/roomLayouts.ts` lists every furnished room by floor; the cutaway draws whichever floor is shown).

- **New shared pieces** (`assets/cc-furniture/`): walnut bookcase with bronze shelf edges and rows of books, a far
  bookcase (`bookshelf_lod1`, 168 triangles instead of 1,120, used in the cutaway), walnut reading table with bronze
  lamps, and a fluted walnut and limestone reception desk. The library is about 267 KB.
- **Floor 1**: Knowledge Repository stacks (bookcases back to back), reading room (reading tables, four chairs each),
  Output Library rooms and document inventory (review terminals among bookcases).
- **Ground floor**: reception desk and four lounge groups off the atrium, workstations in the directory and
  administration offices, reading tables in the collaboration and break rooms, café tables with lounge chairs, and
  the visitor desk. Rooms are placed by `gridIn`, which keeps every footprint inside the irregular unit outlines.
- **Basement**: sealed concrete floor with darker bays, concrete columns with forest-green wayfinding bands and a
  brass edge, yellow wheel stops, linear lights over the drive aisles and green exit signs (`basementDetail`, all in
  the floor's one instanced draw).
- **Atrium**: the balustrade gets a bronze shoe and a wide walnut handrail.
- Walnut rooms' floors are the Strategy Center's polished stone, one step lighter (`#4a4f53`) so they read from above.

**Measured** (SwiftShader, 1512, Balanced, cutaway with the city; before → after):
Floor 1 87 → 140 calls, 402k → 436k triangles; ground 90 → 147 calls, 401k → 438k; basement 79 → 79, 395k → 396k;
all floors 340 → 408 calls, 487k → 560k; Floor 2 unchanged at 246 calls. Programs 73 → 78, heap about +1 MB.

**Not done yet**: WCs and storage rooms are still plain boxes (no sanitary fittings modelled); the parked cars are
still boxes; the stair core is unchanged; the map's own Inside cutaway still draws boxes.

## Milestone 5: the 3D production pipeline (Nov 30)

The Blender-to-Atlas workflow, the asset registry, the licence manifest and the CC0 photo textures are written up in
[pipeline.md](pipeline.md). Pilot: the Strategy Center's walls, windows and linear lights now come from the shared
architectural kit (`assets/atlas-kit`), and its wood, stone, leather, fabric and metal wear photographic textures on
Balanced and Cinematic.

## Milestone 6: every room in the Strategy Center's architecture, with Blender (Nov 30)

Khaneil: "use blender to turn Atlas command center to look like the strategy center", then "finish up using blender".
The prompt and audit are in [command-center-strategy-look.md](command-center-strategy-look.md).

- **Blender pieces** (built by the scripts, never by hand): `assets/atlas-kit` gains the cutaway's walnut partition,
  outer glazing on the 2.8 m pane grid, atrium glass front on a bronze shoe, bronze double door and a rug;
  `assets/cc-service` (new) builds the walnut WC cubicle, limestone vanity, walnut storage shelving, server rack and a
  low-poly sedan.
- **Every furnished room**, the WCs, storage, lobby, deliveries, server room, archive and car park included, takes its
  walls from its outline (`ccArchitecture.ts`): atrium side glass with the door in the middle, outer edges glass,
  the rest walnut. Polished stone floors (concrete in the basement), rugs under seating, sedans in the bays the box
  cutaway parked cars in. The stair is limestone with walnut stringers and a brass rail.
- **Exterior**: the lit office behind the curtain-wall glass shows the walnut flutes and brass line.
- **Draws**: the cutaway now draws each model once per floor (`floorFurniture`), not once per room.
- **Review**: `assets/command-center/build_review.py` builds a `.blend` of the whole building from the app's layouts
  and GLBs, a camera per floor.

**Measured** (SwiftShader, 1512, Balanced; #563/#564 → this):

| View | Draw calls | Triangles |
|---|---|---|
| Floor 2 | 246 → 210 | 455k → 510k |
| Floor 1 | 140 → 136 | 436k → 491k |
| Ground | 147 → 155 | 438k → 551k |
| Basement | 79 → 90 | 396k → 495k |
| All floors | 408 → 387 | 560k → 882k |
| City map | 572 → 572 | unchanged |

**Not done yet**: the map's quick Inside view (`centerCutawayPlan.ts`) still draws boxes, since it is part of every map
frame's draw budget; Mission Control's room still builds its own walls in its Blender script (same walnut and
graphite, not yet the kit modules); WCs have no sanitary detail beyond the WC, cistern and basins.

## Milestone 7: NPCs, walking, seated agents and the consistency audit (Nov 30)

- **NPCs** (`assets/cc-people`, `NpcCrowd.tsx`): six generic base people (Higgsfield photo + mesh, 6.9 credits in all),
  decimated and colour-baked by `build_cc_people.py`, which also rigs them with a scripted rig and bakes three poses
  (`stride_l`, `stride_r`, `sit`) as morph targets. Every roaming person is labelled NPC with its activity.
- **Walking** (`npcWalk.ts`): stride phase by distance covered (no foot sliding), eased and rate-capped turns, per-NPC
  pace, settling to standing at stops, spacing between people, escalator riders standing. Instanced morph targets: one
  draw per base person.
- **Seated agents**: the desk agents are the same people in the sit pose on their chairs, in their own colours and names.
- **Audit** ([command-center-consistency-audit.md](command-center-consistency-audit.md), `consistencyAudit.test.ts`):

  | Finding | Fix |
  |---|---|
  | Gallery strollers and lobby visitors walked through the new glass fronts and walls (68 crossings) | The gallery walk keeps 0.6 m clear of rooms at full resolution; visitors use the lobby's door; the entrance lobby is an open hall again. 0 crossings, tested |
  | Walkers drawn 1.2x, taller than the doors and the seated agents | One scale for people and furniture (the cutaway's) |
  | Room furniture's feet 7 cm inside the raised stone floor | Furniture and seated agents stand on it; the basement stays on its concrete |
  | Near-miss colours: stair rail, stringer, atrium rail and shoe, cutaway walls and columns, facade flutes | All from `designSystem.ts` |
  | Capsule figures flashed while the people loaded | No stand-in |

  **Left, with reasons**: the map's quick Inside view keeps its small box figures and furniture (it renders in every map
  frame, so it needs its own low-detail design); Mission Control's room still builds its own walls in its Blender script
  (same materials); the Strategy Center's 14 by 10 m room still overhangs its slightly skewed unit by up to a metre; the
  cutaway's lighting is the map's own (one sun), not the rooms' 3000 K key and cool fill.
