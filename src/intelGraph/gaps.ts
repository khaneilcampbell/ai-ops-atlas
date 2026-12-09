import { indexGraph, type GraphIndex } from "./query";
import type { GraphNode, IntelGraph } from "./types";

// Intelligence gap detector (brief §10): rules over the built graph that point at a component and
// say what is missing. Read-only: it recommends, it never creates a workflow or changes a record.
// A rule that needs a source the graph didn't read reports nothing rather than guessing.

export const GAP_KINDS = [
  "agent-without-workflow",
  "workflow-without-owner",
  "workflow-without-objective",
  "agent-without-objective",
  "objective-without-agent",
  "agent-without-memory",
  "missing-verification",
  "unused-skill",
  "unverified-integration",
  "not-in-catalog",
  "missing-feedback-loop",
  "isolated",
] as const;
export type GapKind = (typeof GAP_KINDS)[number];

export const GAP_INFO: Record<GapKind, { title: string; fix: string; severity: "high" | "medium" | "low" }> = {
  "agent-without-workflow": { title: "Agent with no workflow", fix: "Give it an owned automation or n8n workflow, or mark it planned.", severity: "medium" },
  "workflow-without-owner": { title: "Workflow with no accountable owner", fix: "Set owned_by to the agent responsible for it in the catalog.", severity: "high" },
  "workflow-without-objective": { title: "Workflow serving no objective", fix: "Add it to a contract play that serves a goal, or retire it.", severity: "medium" },
  "agent-without-objective": { title: "Agent with no objective", fix: "Add the goals it serves to its mission contract.", severity: "medium" },
  "objective-without-agent": { title: "Objective with no assigned agent", fix: "Name a coordinating agent for it.", severity: "high" },
  "agent-without-memory": { title: "Agent with no memory access", fix: "Grant memory.retrieve if its work needs past context.", severity: "low" },
  "missing-verification": { title: "Running without verification", fix: "Name who verifies its deliverable in the contract.", severity: "medium" },
  "unused-skill": { title: "Skill granted to no agent", fix: "Grant it where it's needed, or remove it.", severity: "low" },
  "unverified-integration": { title: "Integration Atlas can't verify", fix: "Add a read-only check, or record a verified run that uses it.", severity: "low" },
  "not-in-catalog": { title: "Switched on in n8n, not in Atlas", fix: "Add a catalog entry with its owner and an n8n workflow link.", severity: "high" },
  "missing-feedback-loop": { title: "Results never become knowledge", fix: "Let it propose memory (memory.propose_operational) or file its report in the Library.", severity: "low" },
  isolated: { title: "Disconnected component", fix: "Link it to the agent, workflow or service it belongs to.", severity: "low" },
};

export interface Gap {
  kind: GapKind;
  nodeId: string;
  label: string;
  detail: string;
}

const WORKFLOW = new Set(["automation", "n8n-workflow", "github-action"]);

export function detectGaps(graph: IntelGraph, ix: GraphIndex = indexGraph(graph)): Gap[] {
  const gaps: Gap[] = [];
  const add = (kind: GapKind, n: GraphNode, detail: string) => gaps.push({ kind, nodeId: n.id, label: n.label, detail });
  const out = (id: string) => ix.out.get(id) ?? [];
  const inn = (id: string) => ix.in.get(id) ?? [];
  const n8nRead = graph.sources.some((s) => s.id === "n8n" && s.state === "connected");

  for (const n of graph.nodes) {
    const o = out(n.id);
    const i = inn(n.id);
    // A skill agent works under its lead (owner), who is accountable for objectives and workflows.
    if (n.kind === "agent" && n.truth !== "proposed" && !n.owner) {
      if (!o.some((e) => e.kind === "maintains" || (e.kind === "depends-on" && ix.byId.get(e.to)?.ref === "n8n"))) add("agent-without-workflow", n, "Owns no automation and runs no n8n workflow of its own.");
      if (!o.some((e) => e.kind === "contributes-to")) add("agent-without-objective", n, "Serves no goal in its contract or a Benjaire objective.");
      if (!o.some((e) => (e.kind === "retrieves-context-from" || e.kind === "reads-from") && ix.byId.get(e.to)?.kind === "memory-store")) add("agent-without-memory", n, "No memory.retrieve grant.");
      if (!o.some((e) => e.kind === "writes-to" && ix.byId.get(e.to)?.kind === "memory-store")) add("missing-feedback-loop", n, "Nothing it learns is written back to memory.");
    }
    if (WORKFLOW.has(n.kind)) {
      const uncatalogued = n.provenance.every((p) => p.source === "n8n");
      if (uncatalogued) add("not-in-catalog", n, "Switched on in n8n; no catalog entry links it.");
      else if (!n.owner) add("workflow-without-owner", n, "No owned_by agent.");
      if (!uncatalogued && !o.some((e) => e.kind === "contributes-to")) add("workflow-without-objective", n, "Not in any contract play or objective.");
      if (n8nRead && (n.truth === "verified" || n.truth === "executing") && !n.owner) add("missing-verification", n, "Runs, but no agent is accountable for checking its results.");
    }
    if (n.kind === "objective" && !i.some((e) => e.kind === "contributes-to" && ix.byId.get(e.from)?.kind === "agent")) add("objective-without-agent", n, "No agent contributes to it.");
    if (n.kind === "skill" && !i.some((e) => e.kind === "executes")) add("unused-skill", n, "Granted to no catalog agent, and not a Khaneil-only skill.");
    if (n.kind === "integration" && n.truth !== "verified") add("unverified-integration", n, n.truthReason);
    if (!o.length && !i.length && n.kind !== "skill") add("isolated", n, "No relationship in any source.");
  }
  return gaps;
}

/** Gaps grouped by kind, worst first, for the System Health view and the audit. */
export function gapSummary(gaps: readonly Gap[]): { kind: GapKind; count: number }[] {
  const order: Record<string, number> = { high: 0, medium: 1, low: 2 };
  const counts = new Map<GapKind, number>();
  for (const g of gaps) counts.set(g.kind, (counts.get(g.kind) ?? 0) + 1);
  return [...counts.entries()].map(([kind, count]) => ({ kind, count })).sort((a, b) => order[GAP_INFO[a.kind].severity] - order[GAP_INFO[b.kind].severity] || b.count - a.count);
}

/** Gaps grouped by kind, worst first, each with its parts, for the System Health view. */
export function gapGroups(gaps: readonly Gap[]): { kind: GapKind; severity: "high" | "medium" | "low"; title: string; fix: string; items: Gap[] }[] {
  return gapSummary(gaps).map(({ kind }) => ({ kind, ...GAP_INFO[kind], items: gaps.filter((g) => g.kind === kind) }));
}
