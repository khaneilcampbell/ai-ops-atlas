import { isArchived, isInactive } from "../catalog/essentialRoles";
import { ownership } from "../catalog/ownership";
import { isAiAgent } from "../catalog/roles";
import type { Agent, Catalog } from "../catalog/types";
import { n8nWorkflowIds } from "../n8n/links";
import type { N8nSnapshot } from "../n8n/types";
import type { Severity } from "./types";
import type { OpsSnapshot } from "./canonical";
import { EXEC_STATE_LABEL } from "./verification";

// Operational integrity checks (Phase 7), run for Priya Raman's Reliability & Security team. Plain rules
// over the catalog, the n8n read and the canonical snapshot: no model calls, no writes. Each finding has
// a stable key, so the same problem seen again is the same finding (and the same incident once routed),
// never a new notification.

export const INTEGRITY_OWNER = "atlas-health-monitor";

export type IntegrityCheck =
  | "catalog-drift"
  | "not-in-catalog"
  | "orphan-automation"
  | "owner-inactive"
  | "failed-run"
  | "stale-schedule"
  | "unverified-schedule"
  | "duplicate-events"
  | "metric-consistency"
  | "source-freshness"
  | "evidence-window";

export const CHECK_LABEL: Record<IntegrityCheck, string> = {
  "catalog-drift": "Catalog and n8n disagree",
  "not-in-catalog": "Workflow running but not in Atlas",
  "orphan-automation": "Automation with no owning agent",
  "owner-inactive": "Live automation owned by an inactive agent",
  "failed-run": "Latest run failed",
  "stale-schedule": "Scheduled work overdue",
  "unverified-schedule": "Scheduled work with no run evidence",
  "duplicate-events": "Repeated run reports",
  "metric-consistency": "Counts that contradict each other",
  "source-freshness": "Data source stale or refused",
  "evidence-window": "Run history window too short",
};

export interface IntegrityFinding {
  /** Stable across rounds: check + subject. */
  key: string;
  check: IntegrityCheck;
  severity: Severity;
  title: string;
  /** Facts, each one checkable: ids, timestamps, counts. Never a raw payload. */
  evidence: string[];
  remedy: string;
  /** Who acts: the entry's owning agent, or Priya's team for platform checks. */
  owner: string;
  /** Catalog id or n8n workflow id the finding is about. */
  subject: string;
  link: string | null;
}

const DAY = 86_400_000;
const SEV: Severity[] = ["critical", "high", "medium", "low", "info"];

export interface IntegrityInput {
  catalog: Pick<Catalog, "agents">;
  n8n: N8nSnapshot | null;
  snapshot: OpsSnapshot;
  now: number;
}

export function integrityFindings({ catalog, n8n, snapshot, now }: IntegrityInput): IntegrityFinding[] {
  const out: IntegrityFinding[] = [];
  const agents = catalog.agents;
  const byId = new Map(agents.map((a) => [a.id, a]));
  const ownerOf = (a: Agent) => (isAiAgent(a) ? a.id : (a.ownedBy ?? INTEGRITY_OWNER));
  const n8nUrl = (id: string) => (n8n?.state === "ok" && /^https:\/\//.test(n8n.instance) ? `${n8n.instance}/workflow/${id}` : null);

  /** Paused on purpose with its n8n workflows left published (idle until the agent is switched on): the
   *  catalog names every live workflow as published, so the two agree. Khaneil, 2026-12-06: "yes stay on". */
  const heldOnPurpose = (a: Agent, liveIds: string[]) => a.status === "paused" && liveIds.every((id) =>
    (a.links ?? []).some((l) => l.url.includes(`/workflow/${id}`) && /\bpublished\b/i.test(l.label) && !/\b(unpublished|draft)\b/i.test(l.label)));
  // Catalog vs n8n, both ways.
  if (n8n?.state === "ok") {
    const wf = new Map(n8n.workflows.map((w) => [w.id, w]));
    const linked = new Set<string>();
    for (const a of agents) {
      const ids = n8nWorkflowIds(a);
      ids.forEach((id) => linked.add(id));
      if (isArchived(a) || !ids.length) continue;
      const live = ids.map((id) => wf.get(id)).filter((w) => !!w);
      if (!live.length) continue;
      const anyOn = live.some((w) => w!.active);
      const catalogOn = !isInactive(a);
      if (anyOn && !catalogOn && !heldOnPurpose(a, live.filter((w) => w!.active).map((w) => w!.id))) {
        out.push({ key: `catalog-drift:${a.id}`, check: "catalog-drift", severity: "medium", subject: a.id, owner: ownerOf(a), link: n8nUrl(live.find((w) => w!.active)!.id),
          title: `${a.name} is switched on in n8n but the catalog says ${a.status}${/draft/i.test(a.trigger ?? "") ? " (draft)" : ""}`,
          evidence: live.map((w) => `n8n ${w!.id} "${w!.name}" active=${w!.active}`).concat(`catalog status=${a.status}, trigger="${a.trigger ?? ""}"`),
          remedy: "Set the catalog entry to active with its real schedule, or switch the workflow off in n8n if it should not run." });
      } else if (!anyOn && catalogOn && a.status === "active") {
        out.push({ key: `catalog-drift:${a.id}`, check: "catalog-drift", severity: "medium", subject: a.id, owner: ownerOf(a), link: n8nUrl(live[0]!.id),
          title: `${a.name} is active in the catalog but switched off in n8n`,
          evidence: live.map((w) => `n8n ${w!.id} "${w!.name}" active=false`).concat("catalog status=active"),
          remedy: "Publish it in n8n (Khaneil's OK), or mark the catalog entry paused." });
      }
    }
    for (const w of n8n.workflows) {
      if (!w.active || linked.has(w.id)) continue;
      out.push({ key: `not-in-catalog:${w.id}`, check: "not-in-catalog", severity: "low", subject: w.id, owner: INTEGRITY_OWNER, link: n8nUrl(w.id),
        title: `n8n workflow "${w.name}" runs but no Atlas entry links to it`,
        evidence: [`n8n ${w.id} active=true`, `${w.runs.length} recent runs in the window Atlas reads`],
        remedy: "Add it to the owning agent's catalog entry with an n8n link, so every tab shows it." });
    }
    // How far back the n8n read reaches. Shorter than a week hides weekly runs (audit G6).
    const starts = n8n.workflows.flatMap((w) => w.runs.map((r) => Date.parse(r.startedAt ?? r.stoppedAt ?? "") || now));
    const reach = starts.length ? now - Math.min(...starts) : 0;
    if (starts.length && reach < 7 * DAY) {
      out.push({ key: "evidence-window:n8n", check: "evidence-window", severity: "info", subject: "n8n", owner: INTEGRITY_OWNER, link: null,
        title: `The n8n read reaches back only ${(reach / DAY).toFixed(1)} days`,
        evidence: [`${n8n.window} most recent executions`, `oldest run read ${new Date(now - reach).toISOString()}`],
        remedy: "Weekly runs older than this show as unverified, not failed. The run recorder (PR 627) keeps every run once it is switched on." });
    }
  }

  // Ownership.
  const { orphans } = ownership(catalog);
  for (const a of orphans) {
    if (isInactive(a)) continue;
    out.push({ key: `orphan-automation:${a.id}`, check: "orphan-automation", severity: "low", subject: a.id, owner: INTEGRITY_OWNER, link: null,
      title: `${a.name} has no owning agent`, evidence: [a.ownedBy ? `owned_by=${a.ownedBy} is not a current AI agent` : "no owned_by in the catalog"],
      remedy: "Give it an owning agent (owned_by) so its failures reach someone." });
  }
  for (const a of agents) {
    if (isAiAgent(a) || isArchived(a) || isInactive(a) || !a.ownedBy) continue;
    const owner = byId.get(a.ownedBy);
    if (owner && isInactive(owner)) {
      out.push({ key: `owner-inactive:${a.id}`, check: "owner-inactive", severity: "low", subject: a.id, owner: INTEGRITY_OWNER, link: null,
        title: `${a.name} is live but its owner ${owner.name} is inactive`, evidence: [`owned_by=${owner.id} status=${owner.status}`, `${a.id} status=${a.status}`],
        remedy: "Reactivate the owner, or move the automation to an active agent on the same team." });
    }
  }

  // Execution evidence from the canonical snapshot.
  for (const e of snapshot.entries) {
    const a = byId.get(e.id);
    if (!a || e.kind === "skill" || e.via.length) continue; // owners' rollups repeat their automations' findings
    const link = e.evidence?.url ?? null;
    if (e.state === "failed") out.push({ key: `failed-run:${e.id}`, check: "failed-run", severity: "high", subject: e.id, owner: ownerOf(a), link, title: `${e.name}: latest run failed`, evidence: [e.reason, ...(e.evidence ? [`${e.evidence.source} run ${e.evidence.executionId ?? "?"} at ${e.evidence.at}`] : [])], remedy: "Open the run, fix the cause, and run it again." });
    else if (e.state === "stale") out.push({ key: `stale-schedule:${e.id}`, check: "stale-schedule", severity: "medium", subject: e.id, owner: ownerOf(a), link, title: `${e.name} is overdue (${e.cadence.label})`, evidence: [e.reason, `cadence from ${e.cadence.basis}`], remedy: "Check its trigger in n8n or GitHub; if the schedule changed, update the catalog." });
    else if (e.state === "unknown" && e.cadence.kind === "schedule" && e.evidence?.manual !== true) out.push({ key: `unverified-schedule:${e.id}`, check: "unverified-schedule", severity: "info", subject: e.id, owner: ownerOf(a), link, title: `${e.name}: ${EXEC_STATE_LABEL.unknown.toLowerCase()}`, evidence: [e.reason], remedy: "Connect a live source or let the run recorder keep its runs." });
  }

  if (snapshot.executions.duplicatesDropped > 0) {
    out.push({ key: "duplicate-events:runs", check: "duplicate-events", severity: "info", subject: "runs", owner: INTEGRITY_OWNER, link: null,
      title: `${snapshot.executions.duplicatesDropped} run reports arrived more than once`, evidence: ["Counted once each by execution id or time and step"], remedy: "Give feed reports a delivery id (run recorder key run:<source>:<id>:<agent>)." });
  }

  // Invariants that must never break; a finding here is a bug in Atlas, not in an agent.
  const p = snapshot.population;
  const broken = [
    snapshot.verifiedAgents > p.agents && `verified agents ${snapshot.verifiedAgents} > registered ${p.agents}`,
    snapshot.verifiedAutomations > p.automations && `verified automations ${snapshot.verifiedAutomations} > registered ${p.automations}`,
    ...snapshot.teams.filter((t) => t.agents.verified > t.agents.total).map((t) => `${t.name}: verified agents ${t.agents.verified} > ${t.agents.total}`),
  ].filter((x): x is string => !!x);
  if (broken.length) out.push({ key: "metric-consistency:verified", check: "metric-consistency", severity: "critical", subject: "metrics", owner: INTEGRITY_OWNER, link: null, title: "Verified counts exceed the registered population", evidence: broken, remedy: "Bug in src/operations: fix before trusting any count." });

  for (const s of snapshot.sources) {
    if (s.status === "stale" || s.status === "unauthorized" || s.status === "unavailable") {
      out.push({ key: `source-freshness:${s.id}`, check: "source-freshness", severity: s.status === "unauthorized" ? "high" : "medium", subject: s.id, owner: INTEGRITY_OWNER, link: null, title: `${s.label}: ${s.status}`, evidence: [s.detail, s.checkedAt ? `last answered ${s.checkedAt}` : "never answered"], remedy: s.status === "unauthorized" ? "Replace the refused key (Khaneil)." : "Atlas keeps showing the last reading as stale; check the service." });
    }
  }

  const seen = new Set<string>();
  return out.filter((f) => !seen.has(f.key) && seen.add(f.key)).sort((x, y) => SEV.indexOf(x.severity) - SEV.indexOf(y.severity) || x.title.localeCompare(y.title));
}
