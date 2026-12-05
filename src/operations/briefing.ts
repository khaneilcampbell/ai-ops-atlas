import { ESSENTIAL_ROLES } from "../catalog/essentialRoles";
import type { Agent, Catalog } from "../catalog/types";
import type { BriefingItem } from "../executive/briefing";
import { n8nWorkflowIds } from "../n8n/links";
import type { OpsSnapshot } from "./canonical";
import type { IntegrityFinding } from "./integrity";
import { identityFor } from "../registry/identity";
import { isAiAgent } from "../catalog/roles";

// Yusuf Demir's operational briefing (Phase 6). The Chief of Staff (catalog agent-operations-lead) reads
// the canonical snapshot and the integrity findings, both already computed, and ranks what matters. It
// queries no agent and calls no model (the Anthropic spend limit is reached until Jan 1, and none is
// needed). Every line cites the record it came from. Recommendations are suggestions: anything that
// publishes, reassigns, pays or messages someone waits for Khaneil, as `needsApproval` says.

export const CHIEF_OF_STAFF = "agent-operations-lead";

export interface Recommendation extends BriefingItem {
  /** True when acting on it changes something outside Atlas or an agent's duties: Khaneil decides. */
  needsApproval: boolean;
}

export interface OpsBriefing {
  generatedAt: string;
  author: typeof CHIEF_OF_STAFF;
  /** The three plain answers at the top of the Journey layout. */
  answers: { health: { tone: "good" | "warn" | "bad" | "unknown"; text: string }; running: string; needsYou: string };
  escalations: BriefingItem[];
  blocked: BriefingItem[];
  overdue: BriefingItem[];
  underused: BriefingItem[];
  redundant: BriefingItem[];
  workload: (BriefingItem & { team: string })[];
  recommendations: Recommendation[];
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function operationsBriefing(snap: OpsSnapshot, findings: readonly IntegrityFinding[], catalog: Pick<Catalog, "agents">): OpsBriefing {
  const byId = new Map(catalog.agents.map((a) => [a.id, a]));
  // People are named as Khaneil knows them (Yusuf Demir, Leila...), with the catalog name as a fallback.
  const name = (id: string) => (!byId.has(id) ? id : isAiAgent(byId.get(id)!) ? identityFor(id, catalog.agents).name : byId.get(id)!.name);
  const failed = snap.problems.filter((e) => e.state === "failed");
  const stale = snap.problems.filter((e) => e.state === "stale");
  const badSources = snap.sources.filter((s) => s.status === "unauthorized" || s.status === "unavailable" || s.status === "stale");
  const critical = findings.filter((f) => f.severity === "critical");

  const tone = critical.length || failed.length ? "bad" : stale.length || badSources.length ? "warn" : snap.verifiedAgents + snap.verifiedAutomations ? "good" : "unknown";
  const healthText = tone === "bad"
    ? `${plural(failed.length, "failed workload")}${critical.length ? ` and ${plural(critical.length, "count error")}` : ""} need attention.`
    : tone === "warn"
      ? `Nothing has failed. ${stale.length ? `${plural(stale.length, "scheduled job")} overdue` : ""}${stale.length && badSources.length ? "; " : ""}${badSources.length ? `${plural(badSources.length, "data source")} not fresh` : ""}.`
      : tone === "good"
        ? "No failures, nothing overdue, and the data sources are fresh."
        : "Atlas has no current run evidence yet, so health is unknown, not good.";

  const escalations: BriefingItem[] = failed.map((e) => ({ text: `${e.name}: ${e.reason}`, ref: e.evidence?.url ?? e.id }));
  const blocked: BriefingItem[] = [
    ...snap.entries.filter((e) => e.state === "awaiting_approval").map((e) => ({ text: `${e.name} is waiting for your approval.`, ref: e.id })),
    ...snap.needsYou.filter((n) => n.kind === "draft").map((n) => ({ text: n.title, ref: n.link?.url ?? n.id })),
  ];
  const overdue: BriefingItem[] = stale.map((e) => ({ text: `${e.name}: ${e.reason}`, ref: e.evidence?.url ?? e.id }));

  // Active AI agents with no distinct run of their own or their automations' in the last 7 days.
  const underused: BriefingItem[] = snap.entries
    .filter((e) => e.kind === "agent" && e.state !== "inactive" && e.state !== "archived" && e.runs7d.ok + e.runs7d.failed === 0 && e.state !== "running")
    .map((e) => ({ text: `${e.name}: no run in the last 7 days of records (${e.cadence.label}).`, ref: e.id }));

  // The same n8n workflow linked from more than one current entry: two owners for one job.
  const byWorkflow = new Map<string, Agent[]>();
  for (const a of catalog.agents) {
    if (a.status === "retired") continue;
    for (const id of n8nWorkflowIds(a)) byWorkflow.set(id, [...(byWorkflow.get(id) ?? []), a]);
  }
  const redundant: BriefingItem[] = [...byWorkflow].filter(([, list]) => list.length > 1).map(([id, list]) => ({ text: `n8n workflow ${id} is listed under ${list.map((a) => a.name).join(" and ")}.`, ref: id }));

  const workload = snap.teams.map((t) => ({
    team: t.id,
    text: `${t.name}: ${t.label}; ${t.runs7d.ok} successful and ${t.runs7d.failed} failed runs in the records for 7 days.`,
    ref: `team:${t.id}`,
  }));

  const recommendations: Recommendation[] = [];
  for (const e of failed) recommendations.push({ text: `Ask ${name(e.owner ?? e.id)} to fix ${e.name} and run it again.`, ref: e.evidence?.url ?? e.id, needsApproval: false });
  for (const f of findings.filter((x) => x.check === "catalog-drift")) recommendations.push({ text: `${f.title}. ${f.remedy}`, ref: f.link ?? f.subject, needsApproval: /publish|switch/i.test(f.remedy) });
  for (const f of findings.filter((x) => x.check === "owner-inactive")) {
    const ownerId = byId.get(f.subject)?.ownedBy ?? "";
    const team = ESSENTIAL_ROLES.find((r) => r.agents.includes(ownerId) && r.agents[0] !== ownerId);
    recommendations.push({ text: `${name(f.subject)} is live but its owner ${name(ownerId)} is inactive. Suggest moving it to ${team ? name(team.agents[0]) : "an active agent"}, or reactivating ${name(ownerId)}.`, ref: f.subject, needsApproval: true });
  }
  for (const f of findings.filter((x) => x.check === "not-in-catalog")) recommendations.push({ text: `${f.title}. Add it to its owner's catalog entry.`, ref: f.link ?? f.subject, needsApproval: false });
  for (const s of badSources) recommendations.push({ text: `${s.label} is ${s.status}: ${s.detail}`, ref: `source:${s.id}`, needsApproval: s.status === "unauthorized" });

  const running = `${snap.verifiedAgents} of ${snap.population.agents} AI agents and ${snap.verifiedAutomations} of ${snap.population.automations} automations verified by a current run. ${plural(snap.executions.running, "run")} in progress now; ${snap.executions.succeeded24h} succeeded and ${snap.executions.failed24h} failed in 24 hours.`;
  const waiting = snap.needsYou.length + blocked.filter((b) => !snap.needsYou.some((n) => b.ref === (n.link?.url ?? n.id))).length;
  const needsYou = waiting ? `${plural(waiting, "decision")} waiting on you${failed.length ? `, starting with ${failed[0].name}` : ""}.` : "Nothing is waiting on you.";

  return { generatedAt: snap.at, author: CHIEF_OF_STAFF, answers: { health: { tone, text: healthText.replace(/\s+\./, ".") }, running, needsYou }, escalations, blocked, overdue, underused, redundant, workload, recommendations };
}
