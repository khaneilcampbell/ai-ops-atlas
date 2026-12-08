import type { Domain, EdgeKind, GraphEdge, GraphNode, IntelGraph, NodeKind, Truth } from "./types";

// Read-only questions over a built graph: neighbours, dependency chains for highlighting, search,
// filters and the inspector's sections. Pure functions; views call them.

export interface GraphIndex {
  graph: IntelGraph;
  byId: ReadonlyMap<string, GraphNode>;
  out: ReadonlyMap<string, GraphEdge[]>;
  in: ReadonlyMap<string, GraphEdge[]>;
}

export function indexGraph(graph: IntelGraph): GraphIndex {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const out = new Map<string, GraphEdge[]>();
  const inn = new Map<string, GraphEdge[]>();
  for (const e of graph.edges) {
    out.set(e.from, [...(out.get(e.from) ?? []), e]);
    inn.set(e.to, [...(inn.get(e.to) ?? []), e]);
  }
  return { graph, byId, out, in: inn };
}

/** The node a catalog id (agent or automation) maps to, for deep links from Flows and Agents. */
export function nodeForCatalogId(ix: GraphIndex, catalogId: string): GraphNode | null {
  return ix.graph.nodes.find((n) => n.ref === catalogId && (n.kind === "agent" || n.kind === "automation" || n.kind === "n8n-workflow" || n.kind === "github-action")) ?? null;
}

/**
 * Upstream = what this node needs (it depends on, reads from, reports to, is maintained by…).
 * Downstream = what relies on it. Edge direction already says who acts on whom; for a few kinds the
 * dependency runs against the arrow (an agent that maintains an automation is upstream of it).
 */
const AGAINST: ReadonlySet<EdgeKind> = new Set(["maintains", "orchestrates", "approves", "validates", "produces-knowledge-for", "triggers", "delegates-to", "hands-off-to"]);

export function upstreamEdges(ix: GraphIndex, id: string): GraphEdge[] {
  return [...(ix.out.get(id) ?? []).filter((e) => !AGAINST.has(e.kind)), ...(ix.in.get(id) ?? []).filter((e) => AGAINST.has(e.kind))];
}
export function downstreamEdges(ix: GraphIndex, id: string): GraphEdge[] {
  return [...(ix.in.get(id) ?? []).filter((e) => !AGAINST.has(e.kind)), ...(ix.out.get(id) ?? []).filter((e) => AGAINST.has(e.kind))];
}
const other = (e: GraphEdge, id: string) => (e.from === id ? e.to : e.from);
export const upstream = (ix: GraphIndex, id: string) => upstreamEdges(ix, id).map((e) => other(e, id));
export const downstream = (ix: GraphIndex, id: string) => downstreamEdges(ix, id).map((e) => other(e, id));

/** Every node reachable from `id` one way, breadth first, up to `depth` hops. */
export function closure(ix: GraphIndex, id: string, dir: "up" | "down", depth = 3): Set<string> {
  const seen = new Set<string>([id]);
  let frontier = [id];
  for (let d = 0; d < depth && frontier.length; d++) {
    const next: string[] = [];
    for (const n of frontier) for (const m of dir === "up" ? upstream(ix, n) : downstream(ix, n)) {
      if (seen.has(m)) continue;
      seen.add(m);
      next.push(m);
    }
    frontier = next;
  }
  return seen;
}

/** The nodes and edges to highlight when a node is selected: its direct neighbours plus dependency chains. */
export function highlight(ix: GraphIndex, id: string, depth = 2): { nodes: Set<string>; edges: Set<string> } {
  const up = closure(ix, id, "up", depth);
  const down = closure(ix, id, "down", depth);
  const nodes = new Set([...up, ...down]);
  for (const e of [...(ix.out.get(id) ?? []), ...(ix.in.get(id) ?? [])]) {
    nodes.add(e.from);
    nodes.add(e.to);
  }
  const chain = (e: GraphEdge) => e.from === id || e.to === id || (up.has(e.from) && up.has(e.to)) || (down.has(e.from) && down.has(e.to));
  return { nodes, edges: new Set(ix.graph.edges.filter(chain).map((e) => e.id)) };
}

export interface GraphFilter {
  kinds?: readonly NodeKind[];
  truths?: readonly Truth[];
  domains?: readonly Domain[];
  text?: string;
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

/** Nodes matching a filter; text matches label, ref or purpose. */
export function filterNodes(graph: IntelGraph, f: GraphFilter): GraphNode[] {
  const q = f.text ? norm(f.text.trim()) : "";
  return graph.nodes.filter(
    (n) =>
      (!f.kinds?.length || f.kinds.includes(n.kind)) &&
      (!f.truths?.length || f.truths.includes(n.truth)) &&
      (!f.domains?.length || f.domains.includes(n.domain)) &&
      (!q || norm(`${n.label} ${n.ref} ${n.purpose ?? ""}`).includes(q)),
  );
}

/** The graph limited to some nodes, keeping only edges whose both ends stay. */
export function subgraph(graph: IntelGraph, keep: ReadonlySet<string>): IntelGraph {
  return { ...graph, nodes: graph.nodes.filter((n) => keep.has(n.id)), edges: graph.edges.filter((e) => keep.has(e.from) && keep.has(e.to)) };
}

export function countBy<K extends string>(items: readonly { [k: string]: unknown }[], key: string): Record<K, number> {
  const out = {} as Record<K, number>;
  for (const i of items) {
    const k = i[key] as K;
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** Everything the node inspector shows (brief §5), grouped. */
export interface Inspection {
  node: GraphNode;
  owner: GraphNode | null;
  upstream: { edge: GraphEdge; node: GraphNode }[];
  downstream: { edge: GraphEdge; node: GraphNode }[];
  agents: GraphNode[];
  workflows: GraphNode[];
  memory: GraphNode[];
  objectives: GraphNode[];
  /** Latest evidence among the node and its edges. */
  lastVerifiedAt: string | null;
}

export function inspect(ix: GraphIndex, id: string): Inspection | null {
  const node = ix.byId.get(id);
  if (!node) return null;
  const pair = (edges: GraphEdge[]) => edges.map((edge) => ({ edge, node: ix.byId.get(other(edge, id))! })).filter((p) => p.node);
  const up = pair(upstreamEdges(ix, id));
  const down = pair(downstreamEdges(ix, id));
  const near = [...up, ...down].map((p) => p.node);
  const uniq = (ns: GraphNode[]) => [...new Map(ns.map((n) => [n.id, n])).values()];
  const kinds = (ks: NodeKind[]) => uniq(near.filter((n) => ks.includes(n.kind)));
  const times = [node.lastEvidenceAt, ...[...up, ...down].map((p) => (p.edge.truth === "verified" ? p.edge.at : null))].filter((t): t is string => !!t).sort();
  return {
    node,
    owner: node.owner ? ix.byId.get(node.owner) ?? null : null,
    upstream: up,
    downstream: down,
    agents: kinds(["agent"]),
    workflows: kinds(["automation", "n8n-workflow", "github-action"]),
    memory: kinds(["memory-store", "knowledge-source"]),
    objectives: kinds(["objective"]),
    lastVerifiedAt: times.pop() ?? null,
  };
}
