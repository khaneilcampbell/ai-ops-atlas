import { projectRepositories, LANDMARK_REPOSITORIES, RETIRED_REPOSITORIES, OFF_MAP_PROJECTS } from "../catalog/projects";
import { towerRing } from "./map3d/roads";
import { CITY_SCALE } from "./map3d/cityScale";
import { orderToolsForWorkflow, workflowToolSpots } from "./toolWorkflowLayout";
import { districtLabel, districtOf, districtRank } from "../catalog/organization";
import { servicesOf, type ServiceUse } from "../catalog/roles";
import type { Agent, Catalog, Project, Status } from "../catalog/types";

// Isometric projection: one grid unit is TW px across and TH px down per axis.
export const TW = 48;
export const TH = 24;
/** Grid units between neighboring districts, and between neighborhoods. */
export const GAP = 2.25;
/** These project sites share Commerce-sized land and one district selection rim. */
export const OPERATIONS_DISTRICTS = new Set(["intelligence-hub", "ai-ops-atlas", "commerce-pipeline"]);
const GROUP_GAP = 4.5;
/** Security Operations Center sits this far south of Business Operations HQ's front, so its plaza road meets the street grid. */
const SOC_LAKE_STEP = 2.5;
/** Nov 25: the Security & Infrastructure Center is back on its reserve parcel in the south, freeing the lake parcel by the campus. */
const SOC_BACK_SOUTH = true;
/** Grid units per lot in the area for repositories without a manifest. */
const STRAY_STEP = 3;

export function iso(gx: number, gy: number) {
  return { x: (gx - gy) * TW, y: (gx + gy) * TH };
}

export type GroupBy = "none" | "district" | "status" | "tag";

export interface Lot {
  agent: Agent;
  gx: number;
  gy: number;
  size: number;
  height: number;
}

/** A kiosk for an outside service that the project's manifests name. */
export interface Kiosk {
  service: ServiceUse;
  gx: number;
  gy: number;
  size: number;
}

export interface District {
  project: Project;
  group: string;
  ox: number;
  oy: number;
  size: number;
  hq: { gx: number; gy: number; size: number; height: number };
  /** Reserved outdoor worker lots; all registered workers now live inside. */
  lots: Lot[];
  /** All registered agents and automations work inside this project building. */
  crew: Agent[];
  kiosks: Kiosk[];
}

export interface Stray {
  name: string;
  gx: number;
  gy: number;
  size: number;
  height: number;
}

/** Open ground: either the lot for repositories with no manifest, or an empty park. */
export interface Park {
  /** Walkway id, shared with {@link Walk.from} and {@link Walk.to}. */
  id: string;
  ox: number;
  oy: number;
  w: number;
  h: number;
  /** Repositories with no manifest, shown as plain buildings in this lot. */
  strays: Stray[];
  /** Plain lawn where a project building stood before it was taken off the map. */
  vacant?: true;
}

/**
 * Projects that stay registered (agents, Mission Control, search) but have no building on the map.
 * Skyline's district was removed to make space (2026-11-08). Three more towers were removed on
 * 2026-11-09, and each keeps its land, so every other building, road and bridge keeps its place.
 */
export { OFF_MAP_PROJECTS } from "../catalog/projects";
/** Removed towers on the city's edge: their land becomes a plain lawn lot. */
export const VACANT_LOTS: ReadonlySet<string> = new Set(["vacant-lot-west", "career-optimizer"]);
/**
 * Removed towers in the middle of the city: the streets and bridges that link their neighbors run
 * through the lot, so it keeps its streets and paving and only the building goes.
 */
export const CLEARED_LOTS: ReadonlySet<string> = new Set(["benjaire-ops"]);

/**
 * Lots of removed towers whose manifest is gone too. Career Applications' repository
 * (khaneilcampbell/career-application-system) was deleted on GitHub and its catalog file removed
 * (Khaneil, 2026-11-10), but its land stays a vacant lot so no other building moves. Each entry holds only
 * what the layout reads: the lot's size comes from a district with nothing in it (5 across, as
 * before), its groupings from the old manifest, and it goes right after `after` in catalog order.
 */
const RETIRED_LOTS: { after: string; project: Project }[] = [
  {
    // Benjaire Dashboard no longer exists (Khaneil, 2026-11-12). Its cleared lot keeps its streets.
    after: "benjaire-site",
    project: {
      id: "benjaire-ops",
      name: "Benjaire Dashboard",
      summary: "Removed: the dashboard no longer exists.",
      status: "active",
      repository: "",
      tags: ["benjaire", "cloudflare", "d1", "dashboard"],
      district: "business-operations",
      links: [],
      agentIds: [],
    },
  },
  {
    after: "benjaire-ops",
    project: {
      id: "career-optimizer",
      name: "Career Applications",
      summary: "Removed: the repository was deleted on GitHub.",
      status: "active",
      repository: "",
      tags: ["claude", "career", "human-in-the-loop"],
      district: "career-portfolio",
      links: [],
      agentIds: [],
    },
  },
  {
    // A removed project (Khaneil, 2026-11-12: everything about it left Atlas). Only its empty lot is
    // kept, so no other building moves; its tags keep the lot in the same place in every grouping.
    after: "intelligence-hub",
    project: {
      id: "vacant-lot-west",
      name: "Vacant lot",
      summary: "Removed project.",
      status: "active",
      repository: "",
      tags: ["itsm", "dashboard"],
      district: "security-infrastructure",
      links: [],
      agentIds: [],
    },
  },
];

/** Names of the removed towers that keep a lot, for lists of everything on the map. */
export const RETIRED_LOT_NAMES: Readonly<Record<string, string>> = Object.fromEntries(RETIRED_LOTS.map((l) => [l.project.id, l.project.name]));

/**
 * The catalog's projects with any missing {@link RETIRED_LOTS} put back in their old place. A project
 * with the same id or name back in the catalog takes the land instead, so it is never laid out twice.
 */
function withRetiredLots(projects: Project[]): Project[] {
  const out = [...projects];
  for (const { after, project } of RETIRED_LOTS) {
    if (out.some(p => p.id === project.id || p.name === project.name)) continue;
    const at = out.findIndex(p => p.id === after);
    out.splice(at < 0 ? out.length : at + 1, 0, project);
  }
  return out;
}

/**
 * Puts removed-tower lots back when the live catalog dropped them. A repository GitHub reports deleted
 * or archived takes its project out of the live catalog, and with it the lot that holds the city in
 * place, so every district repacked (2026-11-10: career-application-system gone moved Atlas Stadium
 * away from Atlas Airport in the installed app). These lots never draw a building, so their
 * repository's state must not change the map.
 */
export function keepRemovedLots(live: Catalog, full: Catalog): Catalog {
  const have = new Set(live.projects.map(p => p.id));
  const lost = full.projects.filter(p => (VACANT_LOTS.has(p.id) || CLEARED_LOTS.has(p.id)) && !have.has(p.id));
  if (!lost.length) return live;
  const ids = new Set(lost.map(p => p.id));
  const order = new Map(full.projects.map((p, i) => [p.id, i]));
  const projects = [...live.projects, ...lost].sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
  return { ...live, projects, agents: [...live.agents, ...full.agents.filter(a => ids.has(a.projectId))] };
}

/** A labelled block of districts when the map is grouped. */
export interface Neighborhood {
  key: string;
  label: string;
  count: number;
  ox: number;
  oy: number;
  w: number;
  h: number;
  /** Where the group's name stands: the back edge of its back-most building's district, in grid units. */
  anchor?: { x: number; y: number };
}

/** A walkway on the meadow between two neighboring islands, along one grid axis. */
export interface Walk {
  from: string;
  to: string;
  axis: "x" | "y";
  /** Start (on the near island's edge) and end (on the far island's edge) in grid units. */
  a: { gx: number; gy: number };
  b: { gx: number; gy: number };
}

/** A patch of the low meadow that islands sit on. Patches in one neighborhood touch, so they read as one landmass. */
export interface Meadow {
  ox: number;
  oy: number;
  w: number;
  h: number;
}

export interface Layout {
  districts: District[];
  /**
   * Districts whose tower was removed but whose streets stay, because the city's roads run through
   * them (see CLEARED_LOTS). The scene lays their streets and paving and draws no building.
   */
  cleared?: District[];
  parks: Park[];
  neighborhoods: Neighborhood[];
  walks: Walk[];
  meadows: Meadow[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

/**
 * Ring of building slots around the central HQ. Slots far to the left and right on screen fill
 * first, then front before back, so a small district keeps its labels clear of the HQ label.
 */

export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967295;
}

/** Ring width for a district: m=3 gives 8 lots, m=4 gives 12, m=5 gives 16. */
function ringFor(count: number) {
  let m = 3;
  while (4 * (m - 1) < count) m++;
  return m;
}

/** A district is sized for the houses and kiosks around its headquarters, so small projects stay compact. */
export function districtSize(lotCount: number, projectId?: string) {
  const fit = lotCount === 0 ? 5 : ringFor(lotCount) * 2.5;
  return Math.max(fit, (projectId && DISTRICT_MIN_SIZE[projectId]) || 0);
}

/**
 * Districts widened past what their houses and kiosks need, to fit a custom-built headquarters
 * and its grounds. The Commerce district holds the teardrop tower and its garden podium
 * (Khaneil, 2026-11-01: "expand district landscape to fit design"). The Intelligence Hub district has
 * about twice its usual land (7.5 across, from 5: 2.25x the area, the nearest step on the grid),
 * and its building widens with it by the usual HQ share (Khaneil, 2026-11-08: "expand intelligence hub
 * district size land mass 2x bigger"). Sizes stay on the 2.5 grid.
 */
export const DISTRICT_MIN_SIZE: Record<string, number> = { "commerce-pipeline": 10, "intelligence-hub": 7.5, "portfolio-site": 7.5 };

/**
 * The headquarters' share of a district's width, where a custom-built HQ needs more ground than
 * the usual 0.26: the Commerce tower's podium is the whole teardrop site, half as wide again as
 * the tower (Khaneil, 2026-11-01). Roads, paths and the plaza re-route round the bigger footprint.
 */
export const DISTRICT_HQ_SHARE: Record<string, number> = { "commerce-pipeline": 0.36 };
const MATCH_OPERATIONS_WIDTH = new Set(["ai-ops-atlas", "benjaire-site", "portfolio-site", "github-profile", "soc-lab"]);

/**
 * What stands in a district: AI agents inside the headquarters, a house per automation, a kiosk per
 * outside service. An agent that is off on purpose (`alerts.not_running`, such as a draft waiting
 * for Khaneil's OK) adds no kiosk, so registering it doesn't move the city; its kiosk appears once it runs.
 */
function residents(agents: Agent[]) {
  return { crew: agents, houses: [] as Agent[], services: orderToolsForWorkflow(servicesOf(agents.filter(a => !a.alerts?.notRunning))) };
}

interface Box {
  w: number;
  h: number;
}

/**
 * Shelf packing in grid space: boxes go left to right (down-right on screen) in rows of
 * roughly equal width, so any number of districts forms a compact diamond. Within a row,
 * smaller boxes sit toward the front, nearest the viewer.
 */
type Placed<T> = T & { x: number; y: number; cy: number; ch: number };

function shelf<T extends Box>(items: T[], gap: number): { placed: Placed<T>[]; w: number; h: number } {
  if (!items.length) return { placed: [], w: 0, h: 0 };
  const area = items.reduce((s, b) => s + (b.w + gap) * (b.h + gap), 0);
  const target = Math.max(Math.sqrt(area) * 1.05, ...items.map((b) => b.w));
  const placed: Placed<T>[] = [];
  let x = 0;
  let y = 0;
  let rowH = 0;
  let row: Placed<T>[] = [];
  let width = 0;
  const closeRow = () => {
    for (const p of row) {
      p.y = y + (rowH - p.h);
      p.cy = y;
      p.ch = rowH;
    }
    y += rowH + gap;
    row = [];
    x = 0;
    rowH = 0;
  };
  for (const b of items) {
    if (row.length && x + b.w > target) closeRow();
    const p = { ...b, x, y: 0, cy: 0, ch: 0 };
    row.push(p);
    placed.push(p);
    x += b.w + gap;
    width = Math.max(width, x - gap);
    rowH = Math.max(rowH, b.h);
  }
  const h = y + rowH;
  closeRow();
  return { placed, w: width, h };
}

const STATUS_ORDER: Status[] = ["attention", "active", "idle", "paused", "retired"];
const STATUS_GROUP: Record<Status, string> = { attention: "Needs attention", active: "Active", idle: "Idle", paused: "Paused", retired: "Retired" };

function groupOf(p: Project, by: GroupBy, agents: Agent[]): { key: string; label: string; rank: number } {
  if (by === "district") {
    const d = districtOf(p, agents).value;
    return { key: `d:${d}`, label: districtLabel(d), rank: districtRank(d) };
  }
  if (by === "status") return { key: `s:${p.status}`, label: STATUS_GROUP[p.status], rank: STATUS_ORDER.indexOf(p.status) };
  if (by === "tag") {
    const t = p.tags[0];
    return t ? { key: `t:${t}`, label: t, rank: 0 } : { key: "t:", label: "Untagged", rank: 1 };
  }
  return { key: "all", label: "", rank: 0 };
}

export function layoutMap(catalog: Catalog, uncataloged: string[] = [], groupBy: GroupBy = "none"): Layout {
  const registered = new Set([...LANDMARK_REPOSITORIES,...RETIRED_REPOSITORIES,...catalog.projects.flatMap(p => projectRepositories(p, catalog.agents))]);
  uncataloged = [...new Set(uncataloged)].filter(name => !registered.has(name));
  const agentsByProject = new Map<string, Agent[]>();
  for (const a of catalog.agents) agentsByProject.set(a.projectId, [...(agentsByProject.get(a.projectId) ?? []), a]);

  // Bucket projects into neighborhoods, then pack each neighborhood on its own.
  const buckets = new Map<string, { label: string; rank: number; projects: Project[] }>();
  // Off-map projects have no building (see OFF_MAP_PROJECTS). A removed tower keeps its land as a
  // vacant lot in every grouping, so the rest of the city, its roads and its traffic stay as they were.
  const vacant = (p: Project) => VACANT_LOTS.has(p.id);
  const kept = (p: Project) => !OFF_MAP_PROJECTS.has(p.id) || vacant(p) || CLEARED_LOTS.has(p.id);
  const projects = withRetiredLots(catalog.projects);
  for (const p of projects.filter(kept)) {
    const g = groupOf(p, groupBy, catalog.agents);
    const b = buckets.get(g.key) ?? { label: g.label, rank: g.rank, projects: [] };
    b.projects.push(p);
    buckets.set(g.key, b);
  }
  const ordered = [...buckets.entries()].sort(([ka, a], [kb, b]) => a.rank - b.rank || a.label.localeCompare(b.label) || ka.localeCompare(kb));

  type Item = Box & { project?: Project; park?: true; vacant?: string };
  const blocks: (Box & { key: string; label: string; count: number; inner: ReturnType<typeof shelf<Item>>; strays?: string[] })[] = ordered.map(([key, b],blockIndex) => {
    const items: Item[] = b.projects
      .map((project): Item & { fit: number } => {
        const r = residents(agentsByProject.get(project.id) ?? []);
        // Portfolio grows into the free space to its east and south in the complete city.
        // Keep the established shelf cells so protected landmarks and Commons stay anchored.
        const s = districtSize(r.houses.length + r.services.length, project.id === "portfolio-site" ? undefined : project.id);
        const fit = districtSize(r.houses.length + r.services.length);
        return vacant(project) ? { vacant: project.id, w: s, h: s, fit } : { project, w: s, h: s, fit };
      })
      // Largest first packs tighter; ties keep catalog order. A widened district keeps the place its
      // houses and kiosks give it, so it grows where it stands and its neighbors step aside.
      .sort((a, c) => c.fit - a.fit);
    // An empty park keeps the "room for the next project" corner of the original map (the open lot).
    if (blockIndex === ordered.length-1 && projects.length < 40) items.push({ park: true, w: 12, h: 9 });
    const inner = shelf(items, GAP);
    return { key, label: b.label, count: b.projects.filter(p => !OFF_MAP_PROJECTS.has(p.id)).length, inner, w: inner.w, h: inner.h };
  });
  if (uncataloged.length) {
    const cols = Math.ceil(Math.sqrt(uncataloged.length * 1.5));
    const rows = Math.ceil(uncataloged.length / cols);
    const w = Math.max(cols * STRAY_STEP, 7.5);
    const h = Math.max(rows * STRAY_STEP, 5);
    blocks.push({ key: "uncataloged", label: "Not in the catalog yet", count: uncataloged.length, inner: { placed: [], w, h }, strays: uncataloged, w, h });
  }

  // Districts share one landmass: the usual street gap between them, and walkways across, so
  // roads, bridges and street-routed connections reach every district. Other groupings stay apart.
  const joined = groupBy === "district";
  const outer = shelf(blocks, joined ? GAP : GROUP_GAP);
  const rects: { id: string; x: number; y: number; w: number; h: number }[] = [];
  const districts: District[] = [];
  const cleared: District[] = [];
  const parks: Park[] = [];
  const neighborhoods: Neighborhood[] = [];
  const meadows: Meadow[] = [];
  const walks: Walk[] = [];
  const g2 = GAP / 2;

  for (const blk of outer.placed) {
    neighborhoods.push({ key: blk.key, label: blk.label, count: blk.count, ox: blk.x, oy: blk.y, w: blk.w, h: blk.h });
    if (blk.strays) {
      meadows.push({ ox: blk.x - g2, oy: blk.y - g2, w: blk.w + GAP, h: blk.h + GAP });
      const cols = Math.max(1, Math.round(blk.w / STRAY_STEP));
      const size = STRAY_STEP * 0.42;
      parks.push({
        id: `strays:${blk.key}`,
        ox: blk.x,
        oy: blk.y,
        w: blk.w,
        h: blk.h,
        strays: blk.strays.map((name, k) => ({
          name,
          gx: blk.x + ((k % cols) + 0.5) * STRAY_STEP - size / 2,
          gy: blk.y + (Math.floor(k / cols) + 0.5) * STRAY_STEP - size / 2,
          size,
          height: 30 + Math.round(hash(name) * 20),
        })),
      });
      continue;
    }
    // Each island's meadow fills its whole shelf cell plus half the gap, so neighbors' patches meet.
    for (const it of blk.inner.placed) meadows.push({ ox: blk.x + it.x - g2, oy: blk.y + it.cy - g2, w: it.w + GAP, h: it.ch + GAP });
    const lotId = (it: Item) => it.vacant ? `park:vacant:${it.vacant}` : `park:${blk.key}`;
    // Grow only within the established city envelope; filtered layouts retain their fallback.
    const edgeX = Math.max(...outer.placed.map(b => b.x + b.w));
    const edgeY = Math.max(...outer.placed.map(b => b.y + b.h));
    const parcelSize = (it: Placed<Item>) => {
      if (it.project?.id !== "portfolio-site") return it.w;
      const size = Math.max(it.w, DISTRICT_MIN_SIZE["portfolio-site"]);
      return blk.x + it.x + size <= edgeX && blk.y + it.y + size <= edgeY ? size : it.w;
    };
    const own = blk.inner.placed.map((it) => ({ id: it.project?.id ?? lotId(it), x: blk.x + it.x, y: blk.y + it.y, w: parcelSize(it), h: it.project ? parcelSize(it) : it.h }));
    if (joined) rects.push(...own);
    else walks.push(...walkways(own));
    for (const it of blk.inner.placed) {
      const ox = blk.x + it.x;
      const oy = blk.y + it.y;
      if (it.park) {
        parks.push({ id: `park:${blk.key}`, ox, oy, w: it.w, h: it.h, strays: [] });
        continue;
      }
      if (it.vacant) {
        parks.push({ id: lotId(it), ox, oy, w: it.w, h: it.h, strays: [], vacant: true });
        continue;
      }
      const project = it.project!;
      const agents = agentsByProject.get(project.id) ?? [];
      const { crew, houses, services } = residents(agents);
      const n = houses.length + services.length;
      const size = parcelSize(it);
      const m = n ? ringFor(n) : 2;
      const operationsWidth = districtSize(0, "intelligence-hub") * .34;
      const hqSize = Math.max(n ? size * (DISTRICT_HQ_SHARE[project.id] ?? 0.26) : size * 0.34, MATCH_OPERATIONS_WIDTH.has(project.id) ? operationsWidth : 0);
      // Keep widened headquarters clear of the existing front approaches. The three
      // standard towers use a .92 scene footprint: half their added rendered depth is .46.
      const hqSetback = project.id === "ai-ops-atlas" ? .35 : ["portfolio-site", "github-profile", "soc-lab"].includes(project.id) ? (hqSize - (n ? size * .26 : size * .34)) * .46 : 0;
      const lotSize = (size / m) * 0.52;
      const spots = n ? workflowToolSpots(n, size) : [];
      (CLEARED_LOTS.has(project.id) ? cleared : districts).push({
        project,
        group: blk.key,
        ox,
        oy,
        size,
        // Taller towers for busier projects, from the real agent count.
        hq: { gx: ox + size / 2 - hqSize / 2, gy: oy + size / 2 - hqSize / 2 - hqSetback, size: hqSize, height: ["benjaire-site", "github-profile", "intelligence-hub", "benjaire-ops", "soc-lab", "portfolio-site"].includes(project.id) ? 112 : 64 + Math.min(agents.length, 12) * 3 },
        lots: houses.map((a, k) => ({
          agent: a,
          gx: ox + spots[k].gx - lotSize / 2,
          gy: oy + spots[k].gy - lotSize / 2,
          size: lotSize,
          height: 26 + Math.round(hash(a.id) * 22),
        })),
        crew,
        // Kiosks take the slots after the houses, and a smaller footprint.
        kiosks: services.map((service, k) => {
          const s = spots[houses.length + k];
          const ks = lotSize * 0.72;
          return { service, gx: ox + s.gx - ks / 2, gy: oy + s.gy - ks / 2, size: ks };
        }),
      });
    }
  }

  // Reuse the equal-sized cleared central parcel; keep the meadow grid and landmark anchors.
  if (joined) {
    const hub = districts.find(d => d.project.id === "ai-ops-atlas");
    const center = cleared.find(d => d.project.id === "benjaire-ops");
    const campusComplete = ["benjaire-site", "commerce-pipeline", "intelligence-hub", "soc-lab", "portfolio-site", "github-profile"].every(id => districts.some(d => d.project.id === id));
    // Keep the proven fallback packing when repository filtering removes part of this campus.
    if (hub && center && campusComplete && projects.some(p => p.id === "vacant-lot-west") && hub.size === center.size) {
      const dx = center.ox - hub.ox, dy = center.oy - hub.oy;
      const move = (d: District, x: number, y: number) => {
        d.ox += x; d.oy += y; d.hq.gx += x; d.hq.gy += y;
        for (const lot of [...d.lots, ...d.kiosks]) { lot.gx += x; lot.gy += y; }
        const rect = rects.find(r => r.id === d.project.id);
        if (rect) { rect.x += x; rect.y += y; }
      };
      move(hub, dx, dy); move(center, -dx, -dy);
      const commerce = districts.find(d => d.project.id === "commerce-pipeline")!;
      const operations = districts.find(d => d.project.id === "intelligence-hub")!;
      // Retain the old public streets and Portfolio's bridge when their buildings move.
      for (const d of [hub, operations]) {
        const id = `street-reserve:${d.project.id}`;
        cleared.push({ ...d, project: { ...d.project, id }, hq: { ...d.hq }, lots: [], crew: [], kiosks: [] });
        rects.push({ id, x: d.ox, y: d.oy, w: d.size, h: d.size });
      }
      const resize = (d: District, x: number, y: number, cx: number, cz: number) => {
        move(d, cx - (d.hq.gx + d.hq.size / 2), cz - (d.hq.gy + d.hq.size / 2));
        d.ox = x; d.oy = y; d.size = commerce.size;
        Object.assign(rects.find(r => r.id === d.project.id)!, { x, y, w: d.size, h: d.size });
      };
      const northRoad = (d: District) => towerRing({ x: d.hq.gx + d.hq.size / 2, z: d.hq.gy + d.hq.size / 2,
        size: d.hq.size * (d.project.id === "ai-ops-atlas" ? 1.02 : .92) * CITY_SCALE.hq.footprint }, d.hq.size * 1.25 + 1)!;
      // The existing east shoreline clears both Marketing and Galleria; keep Commerce in place.
      const x = Math.max(...meadows.map(m => m.ox + m.w)) + .35, y = commerce.oy;
      const hubLane = northRoad(hub), commerceLane = northRoad(commerce);
      const hubZ = (hub.hq.gy + hub.hq.size / 2) + commerceLane.z0 - hubLane.z0;
      resize(hub, x, y, x + commerce.size / 2, hubZ);
      resize(operations, x + GAP, y + commerce.size + GAP, x + GAP + commerce.size / 2, y + commerce.size * 1.5 + GAP);
      // Security Operations Center stands on the lake west of Business Operations HQ, one street
      // gap away (Khaneil, 2026-11-24). Its old parcel stays as land, so streets and neighbours keep their place.
      const soc = districts.find(d => d.project.id === "soc-lab")!, business = districts.find(d => d.project.id === "benjaire-site")!;
      const reserve = "street-reserve:soc-lab";
      cleared.push({ ...soc, project: { ...soc.project, id: reserve }, hq: { ...soc.hq }, lots: [], crew: [], kiosks: [] });
      rects.push({ id: reserve, x: soc.ox, y: soc.oy, w: soc.size, h: soc.size });
      move(soc, business.ox - GAP - soc.size - soc.ox, business.oy + SOC_LAKE_STEP - soc.oy);
      // Ground under the new parcel, from Business Operations HQ's front to the canal, so no pond or bare pit is left round it.
      // It stays inside the city's west edge, so the airport and everything planned off that edge keep their place.
      const west = Math.max(soc.ox - g2, Math.min(...meadows.map(m => m.ox)));
      meadows.push({ ox: west, oy: business.oy - g2, w: business.ox - g2 - west, h: soc.oy + soc.size + GAP - business.oy });
      // Nov 25 (Khaneil, "move these buildings to make space for the design", for the AI Engineering Center campus): the
      // Security & Infrastructure Center goes back to its own reserve parcel on the island's south side, with its
      // agents, records and streets. The lake parcel it leaves keeps its ground and streets as a free reserve lot.
      if (SOC_BACK_SOUTH) {
        const reserveLot = cleared.find(d => d.project.id === reserve)!, rect = rects.find(r => r.id === reserve)!;
        const back = { x: reserveLot.ox - soc.ox, y: reserveLot.oy - soc.oy }, lake = { ox: soc.ox, oy: soc.oy, hq: { ...soc.hq } };
        move(soc, back.x, back.y);
        reserveLot.ox = lake.ox; reserveLot.oy = lake.oy; reserveLot.hq = lake.hq;
        Object.assign(rect, { x: lake.ox, y: lake.oy });
      }
    }
  }

  if (joined) {
    const relocated = cleared.some(d => d.project.id === "street-reserve:ai-ops-atlas");
    // Operations joins Command Center locally; a new cross-city bridge would occupy GitHub's podium.
    walks.push(...walkways(rects.filter(r => !relocated || r.id !== "intelligence-hub")));
    if (relocated) walks.push(...walkways(rects.filter(r => r.id === "ai-ops-atlas" || r.id === "intelligence-hub")));
  }

  // Districts can move after packing (Command Center to the centre, the equal operations parcels),
  // so each group's outline and name follow where its buildings stand now, not the packed block.
  if (joined) fitNeighborhoods(neighborhoods, districts);

  const boxes = [...[...districts, ...cleared].map((d) => ({ ox: d.ox, oy: d.oy, w: d.size, h: d.size })), ...parks, ...meadows];
  const corners = boxes.flatMap((d) => [iso(d.ox, d.oy), iso(d.ox + d.w, d.oy), iso(d.ox, d.oy + d.h), iso(d.ox + d.w, d.oy + d.h)]);
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  return {
    districts,
    cleared,
    parks,
    neighborhoods,
    walks,
    meadows,
    bounds: xs.length ? { minX: Math.min(...xs), minY: Math.min(...ys) - 120, maxX: Math.max(...xs), maxY: Math.max(...ys) + 90 } : { minX: -200, minY: -200, maxX: 200, maxY: 200 },
  };
}

/**
 * Joins each island to its nearest neighbor down-right on screen (+x) and down-left (+y), when the two
 * share enough edge for a path. That gives every neighborhood a connected street grid without crossings.
 */
function walkways(rs: { id: string; x: number; y: number; w: number; h: number }[]): Walk[] {
  const out: Walk[] = [];
  const MIN = 1.2;
  for (const a of rs) {
    type Near = { r: (typeof rs)[number]; gap: number; mid: number };
    let bx: Near | null = null;
    let by: Near | null = null;
    for (const r of rs) {
      if (r === a) continue;
      const oy = Math.min(a.y + a.h, r.y + r.h) - Math.max(a.y, r.y);
      const gx = r.x - (a.x + a.w);
      if (gx >= 0 && oy >= MIN && (!bx || gx < bx.gap)) bx = { r, gap: gx, mid: Math.max(a.y, r.y) + oy / 2 };
      const ox = Math.min(a.x + a.w, r.x + r.w) - Math.max(a.x, r.x);
      const gy = r.y - (a.y + a.h);
      if (gy >= 0 && ox >= MIN && (!by || gy < by.gap)) by = { r, gap: gy, mid: Math.max(a.x, r.x) + ox / 2 };
    }
    if (bx) out.push({ from: a.id, to: bx.r.id, axis: "x", a: { gx: a.x + a.w, gy: bx.mid }, b: { gx: bx.r.x, gy: bx.mid } });
    if (by) out.push({ from: a.id, to: by.r.id, axis: "y", a: { gx: by.mid, gy: a.y + a.h }, b: { gx: by.mid, gy: by.r.y } });
  }
  return out;
}

/** Deterministic tree spots along a lot's edges, away from the building ring. */
export function treeSpots(key: string, ox: number, oy: number, w: number, count: number, h = w) {
  const out: { gx: number; gy: number; r: number }[] = [];
  for (let i = 0; i < count; i++) {
    const t = hash(`${key}:${i}`);
    const u = hash(`${key}:${i}:u`);
    const edge = i % 4;
    const len = edge % 2 === 0 ? w : h;
    const along = 0.4 + t * (len - 0.8);
    const inset = 0.25 + u * 0.15;
    const gx = edge === 0 ? along : edge === 1 ? w - inset : edge === 2 ? along : inset;
    const gy = edge === 0 ? inset : edge === 1 ? along : edge === 2 ? h - inset : along;
    out.push({ gx: ox + gx, gy: oy + gy, r: 7 + hash(`${key}:${i}:r`) * 4 });
  }
  return out;
}

export const FRAMEWORK_COLORS: [RegExp, string, string][] = [
  [/crewai/i, "#b86a4b", "CrewAI"],
  [/claude|anthropic/i, "#d1b06c", "Claude"],
  [/actions/i, "#6e8a62", "GitHub Actions"],
  [/splunk/i, "#5f8f86", "Splunk"],
  [/n8n/i, "#b56a7a", "n8n"],
  [/shell/i, "#8a7a63", "Shell"],
  [/python/i, "#5d7891", "Python"],
];

export function frameworkColor(framework: string) {
  return FRAMEWORK_COLORS.find(([re]) => re.test(framework))?.[1] ?? "#8f9a8c";
}

// ── Label placement ─────────────────────────────────

export interface LabelBox {
  id: string;
  /** Center x and vertical extent in world (unscaled map) units. */
  x: number;
  top: number;
  bottom: number;
  w: number;
  /** Lower draws first and wins collisions. */
  priority: number;
  /** Vertical offsets to try, in order, when the preferred spot is taken. */
  alts?: number[];
  /**
   * Stacked over another label (placed before it, by priority): it moves with that label when that
   * one is nudged, and drops into that label's own spot (by `drop`) when that one couldn't be shown.
   */
  over?: { id: string; drop: number };
}

/**
 * Greedy placement: labels are taken in priority order. Each tries its preferred spot, then its
 * alternatives, and is hidden only when every spot overlaps a label already placed. A coarse grid
 * keeps this near linear for hundreds of labels. Returns the chosen vertical offset per shown label.
 *
 * `prev` is the last placement. While the camera moves, a label that was shown keeps its spot and
 * needs only half the padding to stay, so labels at the edge of a collision don't flicker on and
 * off or hop between spots from one frame to the next.
 */
export function placeLabels(boxes: LabelBox[], pad = 4, prev?: ReadonlyMap<string, number>): Map<string, number> {
  const CELL = 160;
  const grid = new Map<string, LabelBox[]>();
  const shown = new Map<string, number>();
  const cells = (b: LabelBox) => {
    const out: string[] = [];
    for (let cx = Math.floor((b.x - b.w / 2 - pad) / CELL); cx <= Math.floor((b.x + b.w / 2 + pad) / CELL); cx++)
      for (let cy = Math.floor((b.top - pad) / CELL); cy <= Math.floor((b.bottom + pad) / CELL); cy++) out.push(`${cx},${cy}`);
    return out;
  };
  const hits = (a: LabelBox, b: LabelBox, gap: number) =>
    Math.abs(a.x - b.x) * 2 < a.w + b.w + gap * 2 && a.top < b.bottom + gap && b.top < a.bottom + gap;
  for (const b of [...boxes].sort((p, q) => p.priority - q.priority)) {
    const was = prev?.get(b.id);
    const base = b.over ? (shown.has(b.over.id) ? shown.get(b.over.id)! : b.over.drop) : 0;
    const spots = [...new Set([base, 0, ...(b.alts ?? [])])];
    for (const dy of was === undefined ? spots : [was, ...spots.filter((s) => s !== was)]) {
      const c = { ...b, top: b.top + dy, bottom: b.bottom + dy };
      const keys = cells(c);
      const gap = dy === was ? pad / 2 : pad;
      if (keys.some((k) => grid.get(k)?.some((o) => hits(c, o, gap)))) continue;
      shown.set(b.id, dy);
      for (const k of keys) grid.set(k, [...(grid.get(k) ?? []), c]);
      break;
    }
  }
  return shown;
}

/**
 * Fit each group to the districts that have a building in it: the outline is their bounding box and
 * the name stands on the back edge of the back-most one, so it always sits over one of its own
 * buildings. A group with no building (a vacant lot only) keeps its packed block.
 */
export function fitNeighborhoods(neighborhoods: Neighborhood[], districts: readonly Pick<District, "group" | "ox" | "oy" | "size">[]) {
  for (const n of neighborhoods) {
    const own = districts.filter((d) => d.group === n.key);
    if (!own.length) continue;
    const x0 = Math.min(...own.map((d) => d.ox)), y0 = Math.min(...own.map((d) => d.oy));
    Object.assign(n, { ox: x0, oy: y0, w: Math.max(...own.map((d) => d.ox + d.size)) - x0, h: Math.max(...own.map((d) => d.oy + d.size)) - y0 });
    const back = [...own].sort((a, b) => a.oy - b.oy || a.ox - b.ox)[0];
    n.anchor = { x: back.ox + back.size / 2, y: back.oy };
  }
}

/**
 * Where a group's name sits on the map: behind the back-most district whose building is still drawn (Nov 29: a project
 * whose tower left the map, such as Benjaire's own tower now inside Business Operations Center, no longer pulls the
 * label onto its empty lot). Falls back to the group's own anchor when none of its towers is drawn.
 */
export function groupLabelAnchor(n: Pick<Neighborhood, "key" | "ox" | "oy" | "w" | "anchor">, districts: readonly Pick<District, "group" | "ox" | "oy" | "size" | "project">[], drawn: ReadonlySet<string>) {
  const own = districts.filter((d) => d.group === n.key && drawn.has(d.project.id)).sort((a, b) => a.oy - b.oy || a.ox - b.ox);
  return own.length ? { x: own[0].ox + own[0].size / 2, y: own[0].oy } : (n.anchor ?? { x: n.ox + n.w / 2, y: n.oy });
}

/** Rough width of label text; good enough to keep pills from touching. */
export function textWidth(text: string, fontSize: number, serif = false) {
  return text.length * fontSize * (serif ? 0.5 : 0.55);
}
