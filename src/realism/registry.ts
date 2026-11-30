import type { AssetDir } from "./assets";

/**
 * The Atlas 3D asset registry (production pipeline pilot, Khaneil 2026-11-30): every Realism Engine model the app
 * ships, with its category, folder, level of detail per view, real-world size source, and where its interaction anchors
 * come from. Plain data; the build reports (assets/<dir>/build.json) hold triangles, bytes and material slots, and
 * assets/LICENSES.json holds each folder's source and licence. registry.test.ts fails when a GLB is added without an
 * entry, an entry points at a missing file, or a model's material slot isn't in the material library.
 *
 * Conventions every asset follows (docs/realism-engine/pipeline.md):
 * - metres, +y up, the model's front faces -z (where a person sitting or working looks), origin on the floor at its
 *   footprint's centre (architectural modules: at the start of the module, running along +x);
 * - named material slots from the shared kit (assets/realism-kit/kit.py MATS), swapped at run time for the app's
 *   library (materials.ts); no embedded textures, AO baked into vertex colours, KHR_mesh_quantization;
 * - `lod1` is the cutaway and Performance model; city views draw the building's own exterior, never these.
 */
export type AssetCategory = "architecture" | "furniture" | "technology" | "lighting" | "vegetation" | "people";
export interface AssetEntry {
  dir: AssetDir;
  category: AssetCategory;
  /** Plain words: what it is. */
  what: string;
  /** The far model drawn in the cutaway and on Performance, when there is one. */
  lod1?: string;
  /** Drawn in the floor cutaway (else only inside the room). */
  cutaway: boolean;
  /** The plan.json that gives its dimensions. */
  dims: string;
  /** Where a figure's approach, sit and stand points come from (Agent Interaction Engine). */
  anchors?: string;
}

export const ASSET_REGISTRY: Record<string, AssetEntry> = {
  // Strategy Center: the design standard.
  shell: { dir: "strategy-center", category: "architecture", what: "Strategy Center shell: stone floor, door, limestone screen surround, slat ceiling, coves, downlights, sconces, rug", cutaway: false, dims: "assets/strategy-center/plan.json" },
  table: { dir: "strategy-center", category: "furniture", what: "Walnut boat-shaped conference table with steel legs and seat pads", cutaway: true, dims: "assets/strategy-center/plan.json" },
  table_planting: { dir: "strategy-center", category: "vegetation", what: "The table trough's planting", cutaway: false, dims: "assets/strategy-center/plan.json" },
  exec_chair: { dir: "strategy-center", category: "furniture", what: "High-back leather and mesh executive chair", lod1: "exec_chair_lod1", cutaway: true, dims: "assets/strategy-center/plan.json", anchors: "chairAnchors (strategyCenterPlan.ts)" },
  exec_chair_lod1: { dir: "strategy-center", category: "furniture", what: "Executive chair, far model", cutaway: true, dims: "assets/strategy-center/plan.json", anchors: "chairAnchors (strategyCenterPlan.ts)" },
  screen_frame: { dir: "strategy-center", category: "technology", what: "Presentation wall bezel and walnut credenza", cutaway: true, dims: "assets/strategy-center/plan.json" },
  planter_tree: { dir: "strategy-center", category: "vegetation", what: "Olive tree in a tapered planter", cutaway: true, dims: "assets/strategy-center/plan.json" },
  // Mission Control.
  mc_shell: { dir: "mission-control", category: "architecture", what: "Mission Control shell", cutaway: false, dims: "assets/mission-control/plan.json" },
  workstation: { dir: "mission-control", category: "technology", what: "Walnut workstation with triple monitors", cutaway: true, dims: "assets/mission-control/plan.json", anchors: "deskAnchors (missionControlPlan.ts)" },
  task_chair: { dir: "mission-control", category: "furniture", what: "Mesh task chair", lod1: "task_chair_lod1", cutaway: true, dims: "assets/mission-control/plan.json", anchors: "deskAnchors (missionControlPlan.ts)" },
  task_chair_lod1: { dir: "mission-control", category: "furniture", what: "Task chair, far model", cutaway: true, dims: "assets/mission-control/plan.json", anchors: "deskAnchors (missionControlPlan.ts)" },
  ops_wall_frame: { dir: "mission-control", category: "technology", what: "Curved five-panel operations wall frame", cutaway: false, dims: "assets/mission-control/plan.json" },
  // The building's shared furniture.
  lounge_chair: { dir: "cc-furniture", category: "furniture", what: "Cognac leather lounge chair in a walnut shell", cutaway: true, dims: "assets/cc-furniture/plan.json", anchors: "seats in roomLayouts.ts" },
  sofa: { dir: "cc-furniture", category: "furniture", what: "Three-seat forest fabric sofa", cutaway: true, dims: "assets/cc-furniture/plan.json", anchors: "seats in roomLayouts.ts" },
  coffee_table: { dir: "cc-furniture", category: "furniture", what: "Walnut coffee table with limestone inlay", cutaway: true, dims: "assets/cc-furniture/plan.json" },
  side_table: { dir: "cc-furniture", category: "furniture", what: "Round walnut side table", cutaway: true, dims: "assets/cc-furniture/plan.json" },
  bookshelf: { dir: "cc-furniture", category: "furniture", what: "Walnut bookcase with bronze shelf edges", lod1: "bookshelf_lod1", cutaway: true, dims: "assets/cc-furniture/plan.json" },
  bookshelf_lod1: { dir: "cc-furniture", category: "furniture", what: "Bookcase, far model", cutaway: true, dims: "assets/cc-furniture/plan.json" },
  reading_table: { dir: "cc-furniture", category: "furniture", what: "Walnut reading table with bronze lamps", cutaway: true, dims: "assets/cc-furniture/plan.json" },
  reception_desk: { dir: "cc-furniture", category: "furniture", what: "Fluted walnut and limestone reception desk", cutaway: true, dims: "assets/cc-furniture/plan.json" },
  // The architectural kit.
  wall_panel: { dir: "atlas-kit", category: "architecture", what: "Fluted walnut acoustic wall panel, 0.3 m module", cutaway: false, dims: "assets/atlas-kit/plan.json" },
  window_bay: { dir: "atlas-kit", category: "architecture", what: "Curtain-wall bay on the exterior pane grid, 2.8 m module", cutaway: false, dims: "assets/atlas-kit/plan.json" },
  ceiling_light: { dir: "atlas-kit", category: "lighting", what: "Recessed linear LED, 1.2 m module", cutaway: false, dims: "assets/atlas-kit/plan.json" },
  // The floor cutaway's architecture (Nov 30, Blender pass): the Strategy Center's walls, glass and door at the cut height.
  partition_low: { dir: "atlas-kit", category: "architecture", what: "Fluted walnut partition, both faces, brass-edged cap at the cut, 0.3 m module", cutaway: true, dims: "assets/atlas-kit/plan.json" },
  glazing_low: { dir: "atlas-kit", category: "architecture", what: "A room's outer glass on the exterior pane grid, graphite mullions, sill and head, 2.8 m module", cutaway: true, dims: "assets/atlas-kit/plan.json" },
  glass_front_low: { dir: "atlas-kit", category: "architecture", what: "Atrium-side glass front in graphite mullions on a bronze shoe, 1.4 m module", cutaway: true, dims: "assets/atlas-kit/plan.json" },
  door_low: { dir: "atlas-kit", category: "architecture", what: "Bronze-framed double glass door with pull handles (the Strategy Center's door)", cutaway: true, dims: "assets/atlas-kit/plan.json" },
  // Command Center NPCs (Nov 30): Higgsfield z_image photo + sam_3_3d mesh, decimated and colour-baked by build_cc_people.py.
  npc_a: { dir: "cc-people", category: "people", what: "NPC base person (man, 30s, navy blazer), generic and fictional", cutaway: true, dims: "assets/cc-people/plan.json" },
  npc_b: { dir: "cc-people", category: "people", what: "NPC base person (woman, 40s, charcoal dress and cardigan), generic and fictional", cutaway: true, dims: "assets/cc-people/plan.json" },
  npc_c: { dir: "cc-people", category: "people", what: "NPC base person (woman, 20s, forest green sweater), generic and fictional", cutaway: true, dims: "assets/cc-people/plan.json" },
  npc_d: { dir: "cc-people", category: "people", what: "NPC base person (man, 60s, camel sweater), generic and fictional", cutaway: true, dims: "assets/cc-people/plan.json" },
  npc_e: { dir: "cc-people", category: "people", what: "NPC base person (woman, 30s, black trouser suit), generic and fictional", cutaway: true, dims: "assets/cc-people/plan.json" },
  npc_f: { dir: "cc-people", category: "people", what: "NPC base person (man, 20s, grey hoodie), generic and fictional", cutaway: true, dims: "assets/cc-people/plan.json" },
  // Service rooms and the car park (Nov 30, Blender pass 2).
  wc_cubicle: { dir: "cc-service", category: "furniture", what: "Walnut WC cubicle with a bronze pull, WC and cistern", cutaway: true, dims: "assets/cc-service/plan.json" },
  vanity: { dir: "cc-service", category: "furniture", what: "Limestone vanity on a walnut cabinet, two basins, mirror with an LED line", cutaway: true, dims: "assets/cc-service/plan.json" },
  storage_shelf: { dir: "cc-service", category: "furniture", what: "Walnut storage shelving with archive boxes", cutaway: true, dims: "assets/cc-service/plan.json" },
  server_rack: { dir: "cc-service", category: "technology", what: "Graphite server rack with status LEDs", cutaway: true, dims: "assets/cc-service/plan.json" },
  coffee_machine: { dir: "cc-service", category: "technology", what: "Coffee point: walnut cabinet, limestone top, graphite espresso machine (an interactive object)", cutaway: true, dims: "assets/cc-service/plan.json", anchors: "commandCenterObjects.ts (Interaction Engine)" },
  sedan: { dir: "cc-service", category: "furniture", what: "Simple low-poly sedan for the car park", cutaway: true, dims: "assets/cc-service/plan.json" },
  area_rug: { dir: "atlas-kit", category: "furniture", what: "Low-pile rug with a forest felt border, under seating groups", cutaway: true, dims: "assets/atlas-kit/plan.json" },
};
