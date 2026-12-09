import { isAiAgent } from "../catalog/roles";
import type { Agent, Catalog } from "../catalog/types";
import { affectedViews, IMPACT, VIEWS, type ViewId } from "../entities/impact";
import { checkEntities, type Discrepancy } from "../entities/check";
import type { LastChange } from "../entities/changes";
import type { Entity, EntityKind, EntityRef } from "../entities/types";
import { AGENT_GRANTS, MEMORY_GRANTS } from "../intelligence/capabilities";
import type { SourceStatus } from "../intelGraph/types";
import { n8nWorkflowId, n8nWorkflowIds } from "../n8n/links";
import type { N8nSnapshot } from "../n8n/types";

// AGDC-001 consistency monitor (docs/data-consistency.md §5 step 5): rules that compare the sources
// Atlas already reads and say where two of them disagree. Read-only. Each finding says what fixes
// it, and none of them fixes itself:
// - "read-again": a view is older than the latest change notice; re-reading the source is enough.
// - "fix-with-claude": a record is wrong (catalog status, links); a Fix with Claude issue leads to a
//   draft pull request, and nothing changes until Khaneil merges it.
// - "describe": security-sensitive (grants); described only, never offered as a one-click fix.
// A rule that needs a source this window didn't read reports nothing rather than guessing.

export type FindingAction = "read-again" | "fix-with-claude" | "describe";

export interface Finding {
  /** Stable across checks, so a list keeps its order and keys. */
  id: string;
  rule: "catalog-vs-n8n" | "missing-in-n8n" | "listed-twice" | "not-in-catalog" | "stale-source" | "contract" | "grants";
  title: string;
  /** Which record, or which reads, disagree. */
  detail: string;
  /** Where the record lives, when a record is wrong. */
  record: string | null;
  views: ViewId[];
  action: FindingAction;
  /** What the fix changes, in plain words, for the folded "Fixes that change a record" list. */
  fix: string | null;
}

export interface MonitorInputs {
  catalog: Catalog;
  /** The shared n8n read; null or not-configured when this window has none. */
  n8n: N8nSnapshot | null;
  /** The Explorer's source list (what answered and when). */
  sources: readonly SourceStatus[];
  /** Entities from the shipped sources (staticEntities). */
  entities: readonly Entity[];
  lastChange: LastChange | null;
  now: number;
}

/** A source older than a change notice for its kinds by more than this is out of step. */
export const STALE_GRACE_MS = 30_000;

/** The kinds of record each timed source carries; a notice for one of them makes it stale. */
export const SOURCE_KINDS: Partial<Record<SourceStatus["id"], readonly EntityKind[]>> = {
  n8n: ["n8n-workflow", "automation", "run"],
  "data-health": ["run", "memory"],
};

const recordOf = (a: Agent) => `catalog/${a.projectId}.yaml · ${a.id}`;
const viewsOf = (...kinds: EntityKind[]) => affectedViews(kinds.map((kind): EntityRef => ({ kind, id: "" })));
const kindOf = (a: Agent): EntityKind => (isAiAgent(a) ? "agent" : "automation");

function catalogVsN8n(catalog: Catalog, n8n: N8nSnapshot | null): Finding[] {
  if (n8n?.state !== "ok") return [];
  const out: Finding[] = [];
  const byId = new Map(n8n.workflows.map((w) => [w.id, w]));
  const linked = new Set<string>();
  for (const a of catalog.agents) {
    if (a.status === "retired") continue;
    const ids = n8nWorkflowIds(a);
    ids.forEach((id) => linked.add(id));
    const views = viewsOf(kindOf(a), "n8n-workflow");
    for (const id of ids)
      if (!byId.has(id))
        out.push({ id: `missing-in-n8n:${a.id}:${id}`, rule: "missing-in-n8n", title: "Catalog links a workflow n8n doesn't have", detail: `${a.name} links n8n workflow ${id}, which isn't in n8n's list (archived or deleted).`, record: recordOf(a), views, action: "fix-with-claude", fix: `Remove or replace the n8n link ${id} on ${a.name}.` });
    // Active needs at least one published workflow of its own or of an automation it owns, or an
    // owned automation that runs elsewhere: an agent may keep a by-hand helper in draft.
    // Paused is checked against the main workflow, the one that sets the agent's state.
    const main = n8nWorkflowId(a);
    const w = main ? byId.get(main) : undefined;
    if (!w) continue;
    const ownedEntries = catalog.agents.filter((b) => b.ownedBy === a.id && b.status !== "retired");
    const owned = ownedEntries.flatMap((b) => n8nWorkflowIds(b));
    // An owned automation that is active and runs outside n8n (a GitHub Action, the site) keeps it active too.
    const runsElsewhere = ownedEntries.some((b) => b.status === "active" && !n8nWorkflowIds(b).length);
    if (a.status === "active" && !runsElsewhere && ![...ids, ...owned].some((id) => byId.get(id)?.active))
      out.push({ id: `catalog-vs-n8n:${a.id}`, rule: "catalog-vs-n8n", title: "Catalog says active, n8n says off", detail: `${a.name} is active in the catalog; none of its n8n workflows is published (main: "${w.name}").`, record: recordOf(a), views, action: "fix-with-claude", fix: `Set ${a.name} to paused with "draft" in its trigger, or publish "${w.name}" in n8n.` });
    else if (a.status === "paused" && w.active)
      out.push({ id: `catalog-vs-n8n:${a.id}`, rule: "catalog-vs-n8n", title: "Catalog says paused, n8n says on", detail: `${a.name} is paused in the catalog; its n8n workflow "${w.name}" is published.`, record: recordOf(a), views, action: "fix-with-claude", fix: `Set ${a.name} to active with its real trigger, or unpublish "${w.name}" in n8n.` });
  }
  // Two n8n automations (entries that ARE an n8n workflow, not AI agents or site checks that use one
  // on purpose) whose main workflow is the same one: the tabs count one workflow twice.
  const byMain = new Map<string, Agent[]>();
  for (const a of catalog.agents) {
    const main = n8nWorkflowId(a);
    if (a.status === "retired" || isAiAgent(a) || !main || !/n8n/i.test(`${a.framework} ${a.runtime ?? ""}`)) continue;
    byMain.set(main, [...(byMain.get(main) ?? []), a]);
  }
  for (const [id, entries] of byMain)
    if (entries.length > 1)
      out.push({ id: `listed-twice:${id}`, rule: "listed-twice", title: "One workflow listed twice", detail: `${entries.map((e) => e.name).join(" and ")} both describe n8n workflow "${byId.get(id)?.name ?? id}".`, record: entries.map(recordOf).join(" · "), views: viewsOf("automation", "n8n-workflow"), action: "fix-with-claude", fix: `Keep one entry for "${byId.get(id)?.name ?? id}" and retire the other.` });
  for (const w of n8n.workflows)
    if (w.active && !linked.has(w.id))
      out.push({ id: `not-in-catalog:${w.id}`, rule: "not-in-catalog", title: "Switched on in n8n, not in Atlas", detail: `"${w.name}" (${w.id}) runs in n8n; no catalog entry links it.`, record: null, views: viewsOf("n8n-workflow"), action: "fix-with-claude", fix: `Add a catalog entry for "${w.name}" with its owner and an n8n link.` });
  return out;
}

function staleSources(sources: readonly SourceStatus[], last: LastChange | null): Finding[] {
  if (!last) return [];
  const out: Finding[] = [];
  for (const s of sources) {
    const kinds = SOURCE_KINDS[s.id];
    if (!kinds || s.state !== "connected" || !s.observedAt) continue;
    const hit = kinds.filter((k) => last.kinds.includes(k));
    if (!hit.length || last.at - Date.parse(s.observedAt) <= STALE_GRACE_MS) continue;
    out.push({ id: `stale-source:${s.id}`, rule: "stale-source", title: `${s.label} older than the latest change`, detail: `Last read before a ${hit.join(", ")} change was announced. Reading it again catches up.`, record: null, views: viewsOf(...hit), action: "read-again", fix: null });
  }
  return out;
}

const CONTRACT_TITLE: Record<Discrepancy["kind"], string> = {
  duplicate: "Defined twice",
  "orphan-relation": "Points at something no source has",
  "retired-relation": "Live record leans on a retired one",
};

function contracts(entities: readonly Entity[]): Finding[] {
  const bySource = new Map(entities.map((e) => [`${e.ref.kind}:${e.ref.id}`, e]));
  return checkEntities(entities).map((d, i) => {
    const e = bySource.get(d.entity);
    const kind = d.entity.split(":")[0] as EntityKind;
    return { id: `contract:${d.kind}:${d.entity}:${i}`, rule: "contract", title: CONTRACT_TITLE[d.kind], detail: `${e?.name ?? d.entity}: ${d.detail}.`, record: e?.source ?? null, views: [...(IMPACT[kind] ?? [])], action: "fix-with-claude", fix: `Correct ${d.entity} in ${e?.source ?? "its source"} so the link resolves.` };
  });
}

function grants(catalog: Catalog): Finding[] {
  return catalog.agents
    .filter((a) => a.status !== "retired" && isAiAgent(a) && !AGENT_GRANTS[a.id] && !MEMORY_GRANTS[a.id])
    .map((a) => ({ id: `grants:${a.id}`, rule: "grants" as const, title: "AI agent with no permissions on record", detail: `${a.name} has no entry in AGENT_GRANTS or MEMORY_GRANTS. Grants change only on purpose, in src/intelligence/capabilities.ts.`, record: "src/intelligence/capabilities.ts", views: viewsOf("agent", "capability"), action: "describe" as const, fix: null }));
}

const ORDER: Record<FindingAction, number> = { "fix-with-claude": 0, describe: 1, "read-again": 2 };

/** Every place two sources disagree right now, records to fix first. */
export function checkConsistency(i: MonitorInputs): Finding[] {
  return [...catalogVsN8n(i.catalog, i.n8n), ...contracts(i.entities), ...grants(i.catalog), ...staleSources(i.sources, i.lastChange)].sort((a, b) => ORDER[a.action] - ORDER[b.action]);
}

export interface ConsistencySummary {
  outOfStep: number;
  /** Findings that need Khaneil: a record to fix, or a permission to look at. */
  needsYou: number;
  readAgain: number;
  /** Timed sources that didn't answer, so their rules didn't run. */
  unchecked: string[];
}

export function consistencySummary(findings: readonly Finding[], sources: readonly SourceStatus[]): ConsistencySummary {
  return {
    outOfStep: findings.length,
    needsYou: findings.filter((f) => f.action !== "read-again").length,
    readAgain: findings.filter((f) => f.action === "read-again").length,
    unchecked: sources.filter((s) => s.state !== "connected").map((s) => s.label),
  };
}

export const viewLabel = (v: ViewId) => VIEWS[v];
