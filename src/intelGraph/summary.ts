import { GAP_INFO, gapSummary, type Gap } from "./gaps";
import type { IntelGraph, NodeKind } from "./types";

// The plain answers and the lifecycle counts above the Explorer, read from the built graph and its
// gaps. Every number is a count of nodes or edges that exist; nothing is estimated.

export interface Answer {
  eyebrow: string;
  headline: string;
  detail: string;
  attention?: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function explorerAnswers(graph: IntelGraph, gaps: readonly Gap[]): Answer[] {
  const parts = graph.nodes.filter((n) => n.kind !== "control-plane");
  const proven = parts.filter((n) => n.truth === "verified" || n.truth === "executing").length;
  const failed = parts.filter((n) => n.truth === "failed").length;
  const unknown = parts.filter((n) => n.truth === "unknown").length;
  const connected = graph.sources.filter((s) => s.state === "connected");
  const top = gapSummary(gaps)[0];
  return [
    {
      eyebrow: "How Atlas fits together",
      headline: `${plural(parts.length, "part")}, ${plural(graph.edges.length, "link")}`,
      detail: `Read from ${connected.map((s) => s.label).join(", ") || "no source yet"}.`,
    },
    {
      eyebrow: "What's proven working",
      headline: proven ? `${proven} proven by a record` : "Nothing proven yet",
      detail: failed ? `${plural(failed, "part")} failing; ${unknown} with no evidence either way.` : `${unknown} with no evidence either way; nothing failing.`,
      attention: failed > 0,
    },
    {
      eyebrow: "What needs you",
      headline: gaps.length ? plural(gaps.length, "gap") : "No gaps",
      detail: top ? `Most: ${GAP_INFO[top.kind].title} (${top.count}).` : "Every part has an owner, a goal and a link.",
      attention: gaps.length > 0,
    },
  ];
}

/** Objective → agents → workflows → memory → proven, from real counts (brief §5 lifecycle strip). */
export interface LifecycleStep {
  label: string;
  count: number;
  sub: string;
}

export function lifecycle(graph: IntelGraph): LifecycleStep[] {
  const of = (...k: NodeKind[]) => graph.nodes.filter((n) => k.includes(n.kind));
  const live = (ns: { truth: string }[]) => ns.filter((n) => n.truth === "verified" || n.truth === "executing").length;
  const objectives = of("objective");
  const agents = of("agent");
  const flows = of("automation", "n8n-workflow", "github-action");
  const memory = of("memory-store", "knowledge-source");
  const stores = of("database", "infrastructure");
  return [
    { label: "Goals", count: objectives.length, sub: `${objectives.filter((o) => graph.edges.some((e) => e.to === o.id && e.kind === "contributes-to")).length} with agents` },
    { label: "Agents", count: agents.length, sub: `${live(agents)} proven` },
    { label: "Workflows", count: flows.length, sub: `${live(flows)} proven` },
    { label: "Memory", count: memory.length, sub: `${live(memory)} proven` },
    { label: "Platform", count: stores.length, sub: `${live(stores)} proven` },
  ];
}
