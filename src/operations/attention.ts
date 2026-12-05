import { isArchived, isInactive, SKILL_OF } from "../catalog/essentialRoles";
import { isAiAgent } from "../catalog/roles";
import type { Agent } from "../catalog/types";

// What is waiting on Khaneil: failing entries, drafts to publish and inactive AI agents. The one
// definition behind Team's "Waiting on you", the Roster's "Needs you" and Operational Intelligence's
// pending decisions, so all three show the same number. Moved here from views/agents/teamModel.ts
// (2026-12-05) so domain code can read it too.

export interface NeedsYou {
  kind: "failing" | "inactive" | "draft";
  id: string;
  /** Agent whose desk the item belongs to: the entry itself, or an automation's owner. */
  agent: string;
  title: string;
  detail: string;
  link: { label: string; url: string } | null;
}

export const isDraft = (a: Pick<Agent, "status" | "trigger">) => a.status === "paused" && /\bdraft\b/i.test(a.trigger ?? "");
export const n8nLink = (a: Pick<Agent, "links">) => a.links?.find((l) => /n8n/i.test(l.label)) ?? null;

/** `failingOf(id)` is true when the entry's latest finished run failed. */
export function needsYou(agents: Agent[], failingOf: (id: string) => boolean): NeedsYou[] {
  const needs: NeedsYou[] = [];
  for (const a of agents) {
    if (isArchived(a)) continue;
    const agent = isAiAgent(a) ? (SKILL_OF.get(a.id) ?? a.id) : (a.ownedBy ?? a.id);
    if (failingOf(a.id)) needs.push({ kind: "failing", id: a.id, agent, title: `${a.name} is failing`, detail: "Last run failed", link: n8nLink(a) });
    else if (isDraft(a)) needs.push({ kind: "draft", id: a.id, agent, title: `Publish ${a.name}`, detail: "Draft in n8n, paused until you publish it", link: n8nLink(a) });
    else if (isAiAgent(a) && isInactive(a)) needs.push({ kind: "inactive", id: a.id, agent, title: `${a.name} is inactive`, detail: "Reactivate or archive it", link: null });
  }
  const order = { failing: 0, draft: 1, inactive: 2 };
  return needs.sort((x, y) => order[x.kind] - order[y.kind]);
}
