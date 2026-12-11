import type { Agent } from "../catalog/types";
import { contractOf, goalForAutomation, handoffEdges, playForAutomation } from "./agentContracts";
import { HANDOFF_INDEX, type HandoffTarget } from "./handoffIndex.data";
import { PLAY_INDEX, type PlayAttribution } from "./playIndex.data";

export { HANDOFF_INDEX, PLAY_INDEX, type HandoffTarget, type PlayAttribution };

// Run attribution (mission contracts step 2): which contract play, and which single goal, a recorded run
// of an automation belongs to. The site's run recorder can't parse the catalog (Vite-only imports), so it
// reads PLAY_INDEX, a plain copy kept in playIndex.data.ts; a test fails when it drifts from the catalog
// contracts, and `UPDATE_PLAY_INDEX=1 npx vitest run src/missions/playIndex.test.ts` rewrites it. A run is attributed only when exactly one
// play runs the automation; otherwise it stays unattributed rather than guessed. Attribution says which
// goal a run worked for, never that the goal moved. Since 2026-12-11 only strategic plays carry a goal;
// routine work (standing, maintenance, incident) is recorded against its play alone.

/** The attribution of every automation that exactly one contract play names, by catalog id. */
export function playIndexOf(agents: readonly Agent[]): Record<string, PlayAttribution> {
  const ids = new Set<string>();
  for (const a of agents) for (const p of contractOf(a)?.plays ?? []) for (const id of p.runs) ids.add(id);
  const out: Record<string, PlayAttribution> = {};
  for (const id of [...ids].sort()) {
    const hit = playForAutomation(agents, id);
    // Only strategic plays credit a goal (Khaneil, 2026-12-11): standing, maintenance and incident runs
    // keep their play reference but never count as work toward a goal.
    if (hit) out[id] = { agentId: hit.agentId, play: hit.play.key, kind: hit.play.kind, goal: hit.play.kind === "strategic" ? goalForAutomation(agents, id) : null };
  }
  return out;
}

/** The input_ref a run carries: play:<agent>/<play key>. */
export const playRefOf = (a: PlayAttribution) => `play:${a.agentId}/${a.play}`;

/** The plays each play hands to (handoffs, 2026-12-06), keyed "agent/play", for the run recorder. */
export function handoffIndexOf(agents: readonly Agent[]): Record<string, HandoffTarget[]> {
  const plays = new Map(agents.flatMap((a) => (contractOf(a)?.plays ?? []).map((p): [string, typeof p] => [`${a.id}/${p.key}`, p])));
  const out: Record<string, HandoffTarget[]> = {};
  for (const [from, to] of handoffEdges(agents).sort(([a, b], [c, d]) => a.localeCompare(c) || b.localeCompare(d))) {
    const p = plays.get(to);
    if (!p) continue;
    const [agentId, play] = to.split("/");
    (out[from] ??= []).push({ agentId, play, title: p.title, goal: p.kind === "strategic" && p.serves.length === 1 ? p.serves[0] : null });
  }
  return out;
}
