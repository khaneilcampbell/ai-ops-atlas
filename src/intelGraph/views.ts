import { VIEW_H, VIEW_W, type Point } from "./layout";
import type { GraphIndex } from "./query";
import type { EdgeKind, GraphEdge, GraphNode, IntelGraph, NodeKind } from "./types";

// The Explorer's focused views (brief §5) as columns over the same graph: which nodes sit in each
// column, which relationships the view draws, and a deterministic layout that shows the most
// connected nodes, or, with a node picked, that node's neighbours first. Pure; the view draws it.

export type ViewId = "agents" | "memory" | "flows" | "missions";

export interface ColumnSpec {
  label: string;
  match: (n: GraphNode) => boolean;
}

export interface ViewSpec {
  id: ViewId;
  label: string;
  /** One line under the title: what this view answers. */
  question: string;
  columns: ColumnSpec[];
  edges: readonly EdgeKind[];
}

const kinds = (...k: NodeKind[]) => (n: GraphNode) => k.includes(n.kind);
const WORKFLOW_KINDS: NodeKind[] = ["automation", "n8n-workflow", "github-action"];

export const VIEW_SPECS: Record<ViewId, ViewSpec> = {
  agents: {
    id: "agents",
    label: "Agent Network",
    question: "Who leads, who reports to whom, who hands work to whom, and which skills each agent uses.",
    columns: [
      { label: "Departments", match: kinds("department") },
      { label: "Lead agents", match: (n) => n.kind === "agent" && !n.owner },
      { label: "Skill agents", match: (n) => n.kind === "agent" && !!n.owner },
      { label: "Skills", match: kinds("skill") },
    ],
    edges: ["orchestrates", "reports-to", "hands-off-to", "delegates-to", "validates", "executes"],
  },
  memory: {
    id: "memory",
    label: "Memory & Knowledge",
    question: "Who reads and writes memory, where knowledge comes from, and what stores it.",
    columns: [
      { label: "Agents and workflows", match: (n) => n.kind === "agent" || n.kind === "control-plane" || WORKFLOW_KINDS.includes(n.kind) },
      { label: "Memory and knowledge", match: kinds("memory-store", "knowledge-source") },
      { label: "Where it is kept", match: kinds("database", "infrastructure") },
    ],
    edges: ["retrieves-context-from", "reads-from", "writes-to", "produces-knowledge-for", "depends-on"],
  },
  flows: {
    id: "flows",
    label: "Execution Flows",
    question: "Which agent runs which workflow, what each one needs to run, and where approvals sit.",
    columns: [
      { label: "Approvals", match: kinds("approval") },
      { label: "Agents", match: kinds("agent") },
      { label: "Workflows", match: kinds(...WORKFLOW_KINDS) },
      { label: "Runs on", match: kinds("infrastructure", "integration", "repository") },
    ],
    edges: ["approves", "maintains", "depends-on", "triggers", "hands-off-to"],
  },
  missions: {
    id: "missions",
    label: "Mission Intelligence",
    question: "Which goals are served by which agents and workflows, and which missions and tasks the agents are running.",
    columns: [
      { label: "Goals", match: kinds("objective") },
      { label: "Agents", match: kinds("agent") },
      { label: "Missions and tasks", match: kinds("mission", "task") },
      { label: "Workflows", match: kinds(...WORKFLOW_KINDS) },
    ],
    edges: ["contributes-to", "maintains", "depends-on", "orchestrates", "delegates-to", "executes"],
  },
};

export const ROWS = 13;
export const LANE_BOX = { w: 200, h: 30 };
const TOP = 70;

export interface LaneColumn {
  label: string;
  x: number;
  total: number;
  hidden: number;
  rows: { node: GraphNode; at: Point }[];
}

export interface LaneLayout {
  columns: LaneColumn[];
  edges: GraphEdge[];
  /** Node id → where it is drawn. */
  at: ReadonlyMap<string, Point>;
}

/** The nodes of each column, the view's edges among them, and where each shown node is drawn. */
export function laneLayout(spec: ViewSpec, ix: GraphIndex, selected: string | null, rows = ROWS): LaneLayout {
  const graph = ix.graph;
  const colOf = new Map<string, number>();
  const members = spec.columns.map((c, i) => {
    const ns = graph.nodes.filter((n) => !colOf.has(n.id) && c.match(n));
    ns.forEach((n) => colOf.set(n.id, i));
    return ns;
  });
  const kindsDrawn = new Set(spec.edges);
  const inView = graph.edges.filter((e) => kindsDrawn.has(e.kind) && colOf.has(e.from) && colOf.has(e.to) && e.from !== e.to);
  const degree = new Map<string, number>();
  for (const e of inView) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }
  const near = new Set<string>();
  if (selected && colOf.has(selected)) {
    near.add(selected);
    for (const e of inView) {
      if (e.from === selected) near.add(e.to);
      if (e.to === selected) near.add(e.from);
    }
  }
  const step = Math.min(48, (VIEW_H - TOP - 30) / Math.max(rows - 1, 1));
  const gap = spec.columns.length > 1 ? (VIEW_W - LANE_BOX.w - 40) / (spec.columns.length - 1) : 0;
  const at = new Map<string, Point>();
  const columns = members.map((ns, i) => {
    const sorted = [...ns].sort((a, b) => Number(near.has(b.id)) - Number(near.has(a.id)) || (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || a.label.localeCompare(b.label));
    const shown = sorted.slice(0, rows);
    const x = Math.round(20 + LANE_BOX.w / 2 + i * gap);
    const list = shown.map((node, r) => {
      const p = { x, y: Math.round(TOP + r * step) };
      at.set(node.id, p);
      return { node, at: p };
    });
    return { label: spec.columns[i].label, x, total: ns.length, hidden: ns.length - shown.length, rows: list };
  });
  return { columns, edges: inView.filter((e) => at.has(e.from) && at.has(e.to)), at };
}

/** The Explorer views a node appears in, for "see it in" links in the inspector. */
export function viewsWith(node: GraphNode): ViewId[] {
  return (Object.keys(VIEW_SPECS) as ViewId[]).filter((v) => VIEW_SPECS[v].columns.some((c) => c.match(node)));
}

/** Nodes of a kind set in a graph, for counts above a view. */
export function viewCounts(spec: ViewSpec, graph: IntelGraph): { label: string; total: number; proven: number }[] {
  const taken = new Set<string>();
  return spec.columns.map((c) => {
    const ns = graph.nodes.filter((n) => !taken.has(n.id) && c.match(n));
    ns.forEach((n) => taken.add(n.id));
    return { label: c.label, total: ns.length, proven: ns.filter((n) => n.truth === "verified" || n.truth === "executing").length };
  });
}
