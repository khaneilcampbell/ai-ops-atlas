import type { Agent } from "../catalog/types";
import { contractOf, goalForAutomation, playForAutomation } from "./agentContracts";
import { PLAY_INDEX, type PlayAttribution } from "./playIndex.data";

export { PLAY_INDEX, type PlayAttribution };

// Run attribution (mission contracts step 2): which contract play, and which single goal, a recorded run
// of an automation belongs to. The site's run recorder can't parse the catalog (Vite-only imports), so it
// reads PLAY_INDEX, a plain copy kept in playIndex.data.ts; a test fails when it drifts from the catalog
// contracts, and `UPDATE_PLAY_INDEX=1 npx vitest run src/missions/playIndex.test.ts` rewrites it. A run is attributed only when exactly one
// play runs the automation; otherwise it stays unattributed rather than guessed. Attribution says which
// goal a run worked for, never that the goal moved.

/** The attribution of every automation that exactly one contract play names, by catalog id. */
export function playIndexOf(agents: readonly Agent[]): Record<string, PlayAttribution> {
  const ids = new Set<string>();
  for (const a of agents) for (const p of contractOf(a)?.plays ?? []) for (const id of p.runs) ids.add(id);
  const out: Record<string, PlayAttribution> = {};
  for (const id of [...ids].sort()) {
    const hit = playForAutomation(agents, id);
    if (hit) out[id] = { agentId: hit.agentId, play: hit.play.key, goal: goalForAutomation(agents, id) };
  }
  return out;
}

/** The input_ref a run carries: play:<agent>/<play key>. */
export const playRefOf = (a: PlayAttribution) => `play:${a.agentId}/${a.play}`;
