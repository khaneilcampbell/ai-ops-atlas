// The twelve read-only tools. Each names its domain, a strict input schema and a handler over a
// ContextSnapshot. No handler can reach SQL, files, URLs or commands: they only filter data that
// was already read. Answers are sanitized, paged and capped in size in one place (`runTool`).

import { DOMAINS, type AdvisorIdentity, type DomainId, scopeOf } from "./domains";
import { DATA_NOTICE, sanitize, type Flag } from "./safety";
import { check, type Obj, type Schema } from "./schema";
import { liveGaps, workflowDiscrepancies } from "./live";
import { professionalProfile } from "../organization/brief";
import { BRAND, BRANDS, CAMPAIGNS, MARKETING_TEAM, PLATFORMS, summarize } from "../growth/marketing";
import { PROTOCOL_VERSIONS_LIST, REDACTION_POLICY_VERSION } from "./versions";
import { evidenceOf, FRESHNESS_MINUTES, freshnessOf, type Evidence, type Freshness } from "./evidence";
import type { ContextSnapshot, SourceRef } from "./types";

export const MAX_RESPONSE_BYTES = 48_000;
export const MAX_LIMIT = 50;

export type ErrorCode = "invalid_input" | "unknown_tool" | "domain_disabled" | "not_available" | "not_found" | "revoked" | "rate_limited" | "unauthorized" | "too_large";

/** Envelope version. Bump when a field changes meaning. */
export const SCHEMA_VERSION = "1.0";

/** Answer states from the brief: partial = some sources missing, stale = past a freshness limit. */
export type AnswerStatus = "ok" | "partial" | "stale" | "unavailable" | "unauthorized" | "error";

export interface ToolError {
  ok: false;
  schemaVersion: typeof SCHEMA_VERSION;
  requestId: string;
  tool: string;
  status: Exclude<AnswerStatus, "ok" | "partial" | "stale">;
  error: { code: ErrorCode; message: string; blocker?: string };
}

/** One source as the envelope reports it: what it is, when it saw and when we read, how proven. */
export interface EnvelopeSource {
  sourceId: string;
  label: string;
  sourceType: string;
  reference: string;
  observedAt: string | null;
  retrievedAt: string | null;
  freshness: Freshness;
  ageMinutes: number | null;
  freshnessLimitMinutes: number;
  evidence: Evidence[];
}

export interface ToolResult {
  ok: true;
  schemaVersion: typeof SCHEMA_VERSION;
  requestId: string;
  tool: string;
  /** When this answer was built (not when its sources were read). */
  generatedAt: string;
  status: "ok" | "partial" | "stale";
  coverage: { complete: boolean; availableSources: string[]; unavailableSources: { sourceId: string; reason: string }[] };
  evidenceSources: EnvelopeSource[];
  warnings: string[];
  limitations: string[];
  domains: DomainId[];
  notice: string;
  data: unknown;
  page: { cursor: number; nextCursor: number | null; total: number; limit: number } | null;
  freshness: { generatedAt: string; ageMinutes: number; commit: string | null; stale: boolean };
  verification: SourceRef["verification"];
  sources: SourceRef[];
  flags: Flag[];
  truncated: boolean;
}

export type ToolAnswer = ToolResult | ToolError;

interface Ctx {
  snap: ContextSnapshot;
  identity: AdvisorIdentity;
  now: Date;
}

interface Out {
  data: unknown;
  /** Sources this answer needed that did not answer, with the reason. Makes the answer "partial". */
  unavailable?: { sourceId: string; reason: string }[];
  limitations?: string[];
  page?: ToolResult["page"];
  sources: string[];
  /** Domains actually read; defaults to the tool's own. */
  domains?: DomainId[];
}

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  domain: DomainId | "multi";
  /** Live sources this tool reads (n8n, health, runs, missions, commerce, goals, memory, agent_runs, academy). Absent: none. */
  needs?: readonly string[];
  /** Other domains this tool cross-references live. Read only when the owner left them on. */
  reads?: readonly DomainId[];
  input: Obj;
  run: (args: Record<string, unknown>, ctx: Ctx) => Out | ToolError;
}

// ---- helpers ---------------------------------------------------------------------------------

const page = { cursor: { type: "integer", minimum: 0, maximum: 10_000, description: "Offset from a previous nextCursor" }, limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT, description: "Items per page (default 20)" } } as const;
const query: Schema = { type: "string", maxLength: 200, description: "Words to match" };

function paged<T>(items: T[], args: Record<string, unknown>): { items: T[]; page: NonNullable<ToolResult["page"]> } {
  const cursor = (args.cursor as number | undefined) ?? 0;
  const limit = (args.limit as number | undefined) ?? 20;
  const slice = items.slice(cursor, cursor + limit);
  return { items: slice, page: { cursor, nextCursor: cursor + limit < items.length ? cursor + limit : null, total: items.length, limit } };
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
const STOP = new Set(["the", "and", "for", "with", "that", "this", "atlas", "into", "from", "how", "what", "can", "should", "improve", "add", "make"]);

/** How many of the query's words appear in `text`. 0 = unrelated. */
export function score(text: string, q: string): number {
  const hay = text.toLowerCase();
  return [...new Set(words(q))].reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0);
}

function rank<T>(items: T[], q: string | undefined, text: (t: T) => string): T[] {
  if (!q || !words(q).length) return items;
  return items
    .map((t) => ({ t, s: score(text(t), q) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.t);
}

const STATUS_OF: Record<ErrorCode, ToolError["status"]> = {
  invalid_input: "error",
  unknown_tool: "error",
  domain_disabled: "unauthorized",
  not_available: "unavailable",
  not_found: "error",
  revoked: "unauthorized",
  rate_limited: "error",
  unauthorized: "unauthorized",
  too_large: "error",
};

/** A refusal or failure in the same envelope as an answer. */
export function failWith(requestId: string, tool: string, code: ErrorCode, message: string, blocker?: string): ToolError {
  return { ok: false, schemaVersion: SCHEMA_VERSION, requestId, tool, status: STATUS_OF[code], error: { code, message, ...(blocker ? { blocker } : {}) } };
}
/** Inside a tool handler; runTool stamps the call's request id over the placeholder. */
const fail = (tool: string, code: ErrorCode, message: string, blocker?: string): ToolError => failWith("", tool, code, message, blocker);

const reasonOf = (snap: ContextSnapshot, id: string) => snap.live.unavailable?.find((u) => u.sourceId === id)?.reason;

/** Professional AI agents: the only entries any answer counts as agents. */
const isProfessional = (a: ContextSnapshot["agents"][number]) => a.classification === "agent" || a.classification === "planned";
const WORKFORCE_NOTE = "Counted from the catalog on main. Professional agents are AI and planned agents; skills run inside an agent; automations are workflows; retired entries are history. Maturity and proof of work come from production records (get_agent_performance), never from these counts.";

const NOT_LIVE = "This answer needs a live read-only source that has not answered. Connect the Atlas endpoint (not the export) or check Settings → Context Bridge for the blocker.";

const agentRow = (a: ContextSnapshot["agents"][number]) => ({ id: a.id, name: a.name, classification: a.classification, project: a.project, status: a.status, trigger: a.trigger, lastRun: a.lastRun, ownedBy: a.ownedBy, workflows: a.workflows.length });

// ---- prompt context --------------------------------------------------------------------------

export const INTENTS = ["engineering", "agent_intelligence", "workflow_development", "architecture", "ui_ux", "cybersecurity", "business_intelligence", "strategic_planning"] as const;
type Intent = (typeof INTENTS)[number];

/** House rules a recommendation must respect, by intent. From CLAUDE.md and docs/ARCHITECTURE.md. */
const RULES: Record<"all" | Intent, string[]> = {
  all: [
    "Every merge to main ships a signed Mac update and redeploys the web page: one small draft PR per change; Khaneil merges.",
    "Extend the source of truth named in docs/ARCHITECTURE.md instead of adding a second registry, store, client or list.",
    "Any change that adds, renames or switches something updates the catalog data behind the dashboard tabs in the same PR.",
    "Only record what is on main and checked; anything unproven stays \"Not documented\". Animation is never evidence.",
    "Show mockups and wait for Khaneil's pick before building any UI or design change.",
  ],
  engineering: ["Logic is plain TypeScript outside views/; screens import logic, never the reverse; no import cycles.", "No new dependency without saying why existing code can't do it."],
  agent_intelligence: ["A new agent gets a desk inside its building and never resizes a district.", "Consequential actions (money, outside messages, deletes) need Khaneil's approval in code, not only in a prompt."],
  workflow_development: ["Published in n8n = active, draft = paused with \"draft\" in the trigger; link every n8n workflow in the catalog.", "Work sent to n8n goes through server/n8nWebhook.ts with a fixed path per caller."],
  architecture: ["Server routes are thin files in functions/api calling tested logic in server/.", "Device stores keep their localStorage keys and shapes; changes need a migration."],
  ui_ux: ["Preserve the current visual design and the Journey layout for dashboards (3 plain answers, numbered steps, details folded).", "Attach before/after screenshots at desktop and iPhone width."],
  cybersecurity: ["Signing, secrets, the updater and write actions are high risk and must say so in the PR; never change the updater public key.", "Every /api route checks Access in code; hooks check their own secret."],
  business_intelligence: ["Spend, Stripe and buyer emails go through the approval gate; estimates are never shown as billed."],
  strategic_planning: ["Goal wording is private and lives only in Postgres atlas.goals; never commit it to the public repository."],
};

const INTENT_WORDS: Record<Intent, string> = {
  engineering: "code test build ci module refactor performance",
  agent_intelligence: "agent memory registry capability routing evaluation",
  workflow_development: "n8n workflow automation run trigger schedule",
  architecture: "architecture source truth layer module server database",
  ui_ux: "view tab screen panel layout settings design",
  cybersecurity: "security access secret auth signing incident alert",
  business_intelligence: "business sales stripe finance product commerce",
  strategic_planning: "goal mission objective strategy executive plan",
};

const INTENT_DOMAINS: Record<Intent, DomainId[]> = {
  engineering: ["architecture", "development", "gaps"],
  agent_intelligence: ["agents", "workflows", "memory", "gaps"],
  workflow_development: ["workflows", "agents", "development", "gaps"],
  architecture: ["architecture", "development", "gaps"],
  ui_ux: ["ui", "architecture", "development"],
  cybersecurity: ["architecture", "agents", "gaps", "development"],
  business_intelligence: ["agents", "workflows", "strategy", "development"],
  strategic_planning: ["strategy", "agents", "gaps", "development"],
};

function promptContext(args: Record<string, unknown>, ctx: Ctx): Out {
  const intent = args.intent as Intent;
  const topic = String(args.topic);
  const n = (args.max_items as number | undefined) ?? 8;
  const q = `${topic} ${INTENT_WORDS[intent]}`;
  const on = (d: DomainId) => ctx.identity.enabledDomains.includes(d);
  const wanted = INTENT_DOMAINS[intent];
  const read = wanted.filter(on);
  const off = wanted.filter((d) => !on(d));
  const s = ctx.snap;
  const pick = <T,>(items: T[], text: (t: T) => string, narrow = topic) => {
    const strong = rank(items, narrow, text);
    return (strong.length ? strong : rank(items, q, text)).slice(0, n);
  };
  const data = {
    intent,
    topic,
    capabilities: on("architecture") || on("ui") ? pick(s.features, (f) => `${f.area} ${f.capability} ${f.logic} ${f.ui}`) : [],
    agents: on("agents") ? pick(s.agents, (a) => `${a.name} ${a.purpose} ${a.capabilities.join(" ")} ${a.project}`).map((a) => ({ ...agentRow(a), purpose: a.purpose, permissions: a.permissions })) : [],
    workflows: on("workflows") ? pick(s.workflows, (w) => `${w.label} ${w.agentId} ${w.trigger ?? ""}`) : [],
    dependencies: on("architecture") ? pick(s.sourcesOfTruth, (t) => `${t.thing} ${t.source} ${t.readThrough}`) : [],
    recentChanges: on("development") ? (rank(s.changes, topic, (c) => c.text).slice(0, n).length ? rank(s.changes, topic, (c) => c.text).slice(0, n) : s.changes.slice(0, n)) : [],
    activeObjectives: on("strategy") ? (s.live.goals ? s.live.goals.filter((g) => !/done|archived|cancel/i.test(g.status)).slice(0, n) : { status: "not_available", reason: NOT_LIVE }) : { status: "domain_disabled" },
    unresolvedGaps: on("gaps") ? pick(s.gaps, (g) => `${g.title} ${g.detail}`) : [],
    securityRestrictions: [...RULES.cybersecurity, "Atlas Context Bridge is read-only; recommendations that need writes must be implemented by Claude Code in a draft PR."],
    implementationConsiderations: [...RULES.all, ...RULES[intent]],
    domainsOff: off.map((d) => ({ domain: d, note: "Switched off by the owner; not consulted." })),
  };
  return { data, sources: ["catalog", "architecture", "features", "changelog", "audit", "sections", ...(s.live.goals ? ["goals"] : [])], domains: read };
}

// ---- registry --------------------------------------------------------------------------------

const obj = (properties: Record<string, Schema>, required: string[] = []): Obj => ({ type: "object", properties, required, additionalProperties: false });

export const TOOLS: ToolDef[] = [
  {
    name: "get_prompt_context",
    title: "Get prompt context",
    description: "Primary tool. Relevant Atlas capabilities, dependencies, recent changes, objectives, security restrictions, open gaps and house rules for one topic, with sources and freshness. Use before recommending or writing an implementation prompt.",
    domain: "multi",
    input: obj({ intent: { type: "string", enum: INTENTS }, topic: { type: "string", minLength: 3, maxLength: 200 }, max_items: { type: "integer", minimum: 1, maximum: 15 } }, ["intent", "topic"]),
    run: promptContext,
  },
  {
    name: "get_atlas_overview",
    title: "Atlas overview",
    description: "Counts of projects, professional AI agents by status, the whole workforce (agents, skills, automations, retired entries), workflows and open gaps, the latest changes and data freshness. agents.total counts professional agents only; catalogEntries is every catalog entry and is not a number of agents.",
    domain: "overview",
    input: obj({}),
    run: (_a, { snap }) => {
      const byStatus: Record<string, number> = {};
      const pro = snap.agents.filter(isProfessional);
      for (const a of pro) byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
      const gaps: Record<string, number> = {};
      for (const g of snap.gaps) gaps[g.severity] = (gaps[g.severity] ?? 0) + 1;
      return {
        data: { projects: snap.projects, agents: { total: pro.length, byStatus, catalogEntries: snap.agents.length }, workforce: { ...snap.workforce, verification: "repository", note: WORKFORCE_NOTE }, workflows: snap.workflows.length, gaps, latestChanges: snap.changes.slice(0, 5), liveSources: snap.sources.filter((x) => x.verification === "production").map((x) => x.label) },
        sources: ["catalog", "changelog", "audit"],
      };
    },
  },
  {
    name: "list_agents",
    title: "List agents",
    description: "Catalog entries with classification (agent, planned, skill, automation, retired), status, trigger, last run and owner. Filter by classification, status, project or words; classification \"professional\" lists only the professional AI agents (agent and planned).",
    domain: "agents",
    input: obj({ classification: { type: "string", enum: ["professional", "agent", "planned", "skill", "automation", "retired"] }, status: { type: "string", enum: ["active", "idle", "paused", "attention", "retired"] }, project: { type: "string", maxLength: 80 }, query, ...page }),
    run: (a, { snap }) => {
      const cls = (x: ContextSnapshot["agents"][number]) => !a.classification || (a.classification === "professional" ? isProfessional(x) : x.classification === a.classification);
      let items = snap.agents.filter((x) => cls(x) && (!a.status || x.status === a.status) && (!a.project || x.project === a.project));
      items = rank(items, a.query as string | undefined, (x) => `${x.name} ${x.purpose} ${x.capabilities.join(" ")}`);
      const p = paged(items.map(agentRow), a);
      return { data: p.items, page: p.page, sources: ["catalog"] };
    },
  },
  {
    name: "get_agent_intelligence",
    title: "Agent intelligence profile",
    description: "One agent's purpose, model, runtime, declared capabilities and access names, owner, history and n8n workflows.",
    domain: "agents",
    needs: ["runs"],
    input: obj({ agent_id: { type: "string", minLength: 1, maxLength: 80, pattern: "^[a-z0-9-]+$" } }, ["agent_id"]),
    run: (a, { snap }) => {
      const agent = snap.agents.find((x) => x.id === a.agent_id);
      if (!agent) return fail("get_agent_intelligence", "not_found", `No agent "${String(a.agent_id)}" in the catalog. Use list_agents for ids.`);
      const runs = snap.live.executions?.filter((e) => e.agentId === agent.id);
      return { data: { ...agent, liveRuns: runs ?? { status: "not_available", reason: NOT_LIVE } }, sources: ["catalog", ...(runs ? ["runs"] : [])] };
    },
  },
  {
    name: "get_architecture",
    title: "Architecture",
    description: "Layers, the single source of truth for each kind of record, and the feature inventory (UI, logic, state, records). Filter by words.",
    domain: "architecture",
    input: obj({ query, include: { type: "array", maxItems: 3, items: { type: "string", enum: ["layers", "sources_of_truth", "features"] } }, ...page }),
    run: (a, { snap }) => {
      const inc = (a.include as string[] | undefined) ?? ["layers", "sources_of_truth", "features"];
      const q = a.query as string | undefined;
      const features = paged(rank(snap.features, q, (f) => `${f.area} ${f.capability} ${f.logic} ${f.ui} ${f.records}`), a);
      return {
        data: {
          ...(inc.includes("layers") ? { layers: snap.layers } : {}),
          ...(inc.includes("sources_of_truth") ? { sourcesOfTruth: rank(snap.sourcesOfTruth, q, (t) => `${t.thing} ${t.source}`) } : {}),
          ...(inc.includes("features") ? { features: features.items } : {}),
        },
        page: inc.includes("features") ? features.page : null,
        sources: ["architecture", "features"],
      };
    },
  },
  {
    name: "list_workflows",
    title: "List n8n workflows",
    description: "n8n workflows linked in the catalog, with the owning agent, its status and trigger.",
    domain: "workflows",
    input: obj({ agent_id: { type: "string", maxLength: 80 }, status: { type: "string", enum: ["active", "idle", "paused", "attention", "retired"] }, query, ...page }),
    run: (a, { snap }) => {
      let items = snap.workflows.filter((w) => (!a.agent_id || w.agentId === a.agent_id) && (!a.status || w.agentStatus === a.status));
      items = rank(items, a.query as string | undefined, (w) => `${w.label} ${w.agentId} ${w.trigger ?? ""}`);
      const p = paged(items, a);
      return { data: p.items, page: p.page, sources: ["catalog"] };
    },
  },
  {
    name: "get_execution_summary",
    title: "Execution summary",
    description: "Run reports from the last 3 days per agent (ok, failed, last status) from Atlas's live run feed. Agents that report nothing are absent, not healthy.",
    domain: "workflows",
    needs: ["runs"],
    input: obj({ agent_id: { type: "string", maxLength: 80, pattern: "^[a-z0-9-]+$" } }),
    run: (a, { snap }) => {
      if (!snap.live.executions) return fail("get_execution_summary", "not_available", "No live run data in this context.", NOT_LIVE);
      const items = snap.live.executions.filter((e) => !a.agent_id || e.agentId === a.agent_id);
      return { data: items, sources: ["runs"] };
    },
  },
  {
    name: "search_memory",
    title: "Search agent memory",
    description: "Reviewed agent memory matching words. Off unless the owner enables the memory domain. Secrets are refused and instruction-like text is withheld.",
    domain: "memory",
    needs: ["memory"],
    input: obj({ query: { type: "string", minLength: 3, maxLength: 200 }, agent_id: { type: "string", maxLength: 80 }, limit: page.limit }, ["query"]),
    run: (a, { snap }) => {
      if (!snap.live.memory) return fail("search_memory", "not_available", "No live memory in this context.", NOT_LIVE);
      const items = rank(snap.live.memory.filter((m) => !a.agent_id || m.agentId === a.agent_id), String(a.query), (m) => m.text).slice(0, (a.limit as number | undefined) ?? 10);
      return { data: items, sources: ["memory"] };
    },
  },
  {
    name: "get_development_history",
    title: "Development history",
    description: "Changelog entries (plain-words summaries with PR numbers), newest first. Filter by date or words.",
    domain: "development",
    input: obj({ since: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, query, ...page }),
    run: (a, { snap }) => {
      const items = rank(snap.changes.filter((c) => !a.since || c.date >= String(a.since)), a.query as string | undefined, (c) => c.text);
      const p = paged(items, a);
      return { data: p.items, page: p.page, sources: ["changelog"] };
    },
  },
  {
    name: "get_strategic_goals",
    title: "Strategic goals",
    description: "Goal titles, level and status from the live goals table. Off unless the owner enables the strategy domain.",
    domain: "strategy",
    needs: ["goals"],
    input: obj({ status: { type: "string", maxLength: 30 }, level: { type: "string", maxLength: 30 } }),
    run: (a, { snap }) => {
      if (!snap.live.goals) return fail("get_strategic_goals", "not_available", "No live goals in this context.", NOT_LIVE);
      return { data: snap.live.goals.filter((g) => (!a.status || g.status === a.status) && (!a.level || g.level === a.level)), sources: ["goals"] };
    },
  },
  {
    name: "get_production_gaps",
    title: "Production gaps",
    description: "Open findings: engineering audit items, catalog problems and agents marked attention.",
    domain: "gaps",
    needs: ["n8n", "health"],
    reads: ["workflows", "health"],
    input: obj({ severity: { type: "string", enum: ["high", "medium", "low"] }, query, ...page }),
    run: (a, { snap }) => {
      const live = liveGaps(snap.live.workflowHealth, snap.live.systemHealth, snap.workflows, snap.live.unavailable ?? []);
      const all = [...live, ...snap.gaps];
      const items = rank(all.filter((g) => !a.severity || g.severity === a.severity), a.query as string | undefined, (g) => `${g.title} ${g.detail}`);
      const p = paged(items, a);
      const used = [...(snap.live.workflowHealth ? ["n8n"] : []), ...(snap.live.systemHealth ? ["health"] : [])];
      return { data: p.items, page: p.page, sources: ["audit", "catalog", ...used] };
    },
  },
  {
    name: "get_ui_context",
    title: "Interface context",
    description: "The app's sections and tabs, and the screens, logic and state behind each feature area.",
    domain: "ui",
    input: obj({ section: { type: "string", maxLength: 40 }, query }),
    run: (a, { snap }) => {
      const sections = snap.ui.filter((x) => !a.section || x.id === a.section || x.label.toLowerCase() === String(a.section).toLowerCase());
      const q = (a.query as string | undefined) ?? (a.section as string | undefined);
      const features = rank(snap.features, q, (f) => `${f.area} ${f.capability} ${f.ui}`).slice(0, 25).map((f) => ({ area: f.area, capability: f.capability, ui: f.ui, logic: f.logic, state: f.state }));
      return { data: { sections, features }, sources: ["sections", "features"] };
    },
  },
  {
    name: "get_bridge_status",
    title: "Bridge status",
    description: "This connection's own state: version, protocol versions, granted read scopes, switched-on data domains, request limits and redaction policy version. No secrets or network details.",
    domain: "overview",
    input: { type: "object", additionalProperties: false, properties: {} },
    run: (_a, { identity }) => ({
      data: {
        bridge: "Atlas Live Intelligence Bridge",
        schemaVersion: SCHEMA_VERSION,
        protocolVersions: PROTOCOL_VERSIONS_LIST,
        identity: identity.name,
        permissions: identity.permissions,
        grantedScopes: identity.enabledDomains.map(scopeOf),
        domainsOff: DOMAINS.filter((d) => !identity.enabledDomains.includes(d.id)).map((d) => d.label),
        limits: { perMinute: 30, perDay: 500, maxItemsPerPage: MAX_LIMIT, maxResponseBytes: MAX_RESPONSE_BYTES },
        redactionPolicyVersion: REDACTION_POLICY_VERSION,
        readOnly: "Every tool only reads. Nothing here can start workflows, call models, send messages, pay, trade or change records.",
      },
      sources: [],
    }),
  },
  {
    name: "get_workflow_health",
    title: "Workflow health (live n8n)",
    description: "n8n workflows as n8n reports them now: published or not, recent runs split by how they started (schedule, webhook, manual, retry), latest success and failure, failures in 24 h, and where the catalog disagrees with n8n. Counts cover n8n's latest executions, not a time window.",
    domain: "workflows",
    needs: ["n8n"],
    input: { type: "object", additionalProperties: false, properties: { workflow_id: { type: "string", pattern: "^[A-Za-z0-9]{1,40}$" }, only_failing: { type: "boolean" }, ...page } },
    run: (a, { snap }) => {
      const h = snap.live.workflowHealth;
      if (!h) return { ...fail("get_workflow_health", "not_available", "Live n8n data did not answer.", reasonOf(snap, "n8n") ?? NOT_LIVE) };
      let items = h.workflows;
      if (typeof a.workflow_id === "string") items = items.filter((w) => w.id === a.workflow_id);
      if (a.only_failing === true) items = items.filter((w) => w.failures24h > 0 || Object.values(w.runsByMode).some((c) => c.failed > 0));
      const p = paged(items, a);
      return {
        data: {
          fetchedAt: h.fetchedAt,
          executionsCovered: h.window,
          workflows: p.items,
          discrepancies: workflowDiscrepancies(h, snap.workflows),
          method: "Per workflow, the newest runs n8n keeps (up to 5) among the instance's latest executions; success, failed (error or crashed) and other counted separately for each start mode. A workflow that doesn't save successful runs shows only failures.",
        },
        page: p.page,
        sources: ["n8n", "catalog"],
      };
    },
  },
  {
    name: "get_system_health",
    title: "System health (live)",
    description: "The site's production health checks now: sign-in, database, GitHub, webhooks, n8n, the n8n step runner, production events and the run ledger, each healthy/degraded/unavailable with a plain reason, plus workflow success rate and the last agent run. A monitor that ran fine but found an outage counts as a problem.",
    domain: "health",
    needs: ["health"],
    input: { type: "object", additionalProperties: false, properties: {} },
    run: (_a, { snap }) => {
      const h = snap.live.systemHealth;
      if (!h) return { ...fail("get_system_health", "not_available", "The health report did not answer.", reasonOf(snap, "health") ?? NOT_LIVE) };
      const problems = h.checks.filter((c) => c.state !== "healthy");
      return { data: { overall: h.overall, checkedAt: h.checkedAt, problems, checks: h.checks, metrics: h.metrics }, sources: ["health"] };
    },
  },
  {
    name: "get_mission_status",
    title: "Mission status (database)",
    description: "Missions as recorded in the Atlas database: objective, state and reason, budget and spend, step counts by state, agents, blockers, deliverables (verified vs dry run), last recorded event, and approvals waiting on Khaneil. Execution evidence is labeled: verified deliverables, recorded events only, or nothing recorded.",
    domain: "missions",
    needs: ["missions"],
    input: { type: "object", additionalProperties: false, properties: { mission: { type: "string", pattern: "^[A-Za-z0-9_-]{1,60}$", description: "Mission code or id" }, state: { type: "string", pattern: "^[A-Za-z_]{1,30}$" }, ...page } },
    run: (a, { snap }) => {
      const m = snap.live.missions;
      if (!m) return { ...fail("get_mission_status", "not_available", "Mission records did not answer.", reasonOf(snap, "missions") ?? NOT_LIVE) };
      let items = m.missions;
      if (typeof a.mission === "string") items = items.filter((x) => x.code === a.mission || x.id === a.mission);
      if (typeof a.state === "string") items = items.filter((x) => x.state.toLowerCase() === String(a.state).toLowerCase());
      const p = paged(items, a);
      return { data: { missions: p.items, pendingApprovals: m.pendingApprovals }, page: p.page, sources: ["missions"] };
    },
  },
  {
    name: "get_commercial_metrics",
    title: "Business metrics (Stripe-verified)",
    description: "Totals from the Stripe-verified payment ledger: live paid orders, gross, refunds, fees and net (test-mode kept apart), sales by product, last verification time, and progress toward the first-revenue milestone. No buyer names, emails or payment references. An empty ledger is reported as unknown, never as $0.",
    domain: "commerce",
    needs: ["commerce"],
    input: { type: "object", additionalProperties: false, properties: {} },
    run: (_a, { snap }) => {
      const c = snap.live.commerce;
      if (!c) return { ...fail("get_commercial_metrics", "not_available", "The payment ledger did not answer.", reasonOf(snap, "commerce") ?? NOT_LIVE) };
      return { data: c, sources: ["commerce"], limitations: c.missingReason ? [c.missingReason] : [] };
    },
  },
  {
    name: "get_marketing_status",
    title: "Marketing campaigns (Benjaire and Aire District)",
    description: "Marketing campaigns of Benjaire and its consumer brand Aire District, from the repository: each campaign's brand, each content package's stage (Idea to Performance review), whether Khaneil approved it, its slot and call to action; budget and recorded spend; the marketing team's roles; which social platforms are connected. No performance numbers are invented: until an account is connected every metric is unavailable.",
    domain: "commerce",
    input: obj({ campaign: { type: "string", maxLength: 40 } }),
    run: (a) => {
      const list = CAMPAIGNS.filter((c) => !a.campaign || c.id === a.campaign);
      return {
        data: {
          campaigns: list.map((c) => ({ ...summarize(c), brand: c.brand, objective: c.objective, packages: c.packages.map((p) => ({ id: p.id, title: p.title, format: p.format, stage: p.stage, approved: !!p.approval, slot: p.slot, platforms: p.platforms, cta: p.cta, aiAssisted: p.aiAssisted })) })),
          team: MARKETING_TEAM.map((r) => ({ role: r.title, agent: r.agent })),
          channels: BRAND.channels,
          brands: BRANDS.map((b) => ({ name: b.name, status: "status" in b ? b.status : "active", channels: b.channels })),
          platforms: Object.entries(PLATFORMS).map(([id, r]) => ({ id, label: r.label, connected: BRAND.channels.some((c) => c.platform === id), unreviewed: r.unreviewed })),
        },
        sources: ["marketing"],
        limitations: ["Repository record: approvals and posts made since the last merge are not shown", "Views, clicks and sales are unavailable until an account is connected"],
      };
    },
  },
  {
    name: "get_agent_performance",
    title: "Agent performance (evidence)",
    description: "Per agent: catalog status (configured), professional title, function, objectives and autonomy, database runs over the last 30 days by status with cost and tokens, runs reported to the live feed, and Academy maturity. Filter by agent or department. Catalog status, animation and reports are never counted as proof of work.",
    domain: "agents",
    needs: ["runs", "agent_runs", "academy"],
    input: obj({ agent_id: { type: "string", minLength: 1, maxLength: 80, pattern: "^[a-z0-9-]+$" }, department: { type: "string", maxLength: 60, pattern: "^[A-Za-z0-9 _&-]+$" }, ...page }),
    run: (a, { snap }) => {
      let agents = snap.agents;
      if (typeof a.agent_id === "string") agents = agents.filter((x) => x.id === a.agent_id);
      const rows = agents.map((ag) => {
        const prof = professionalProfile(ag.id);
        const db = snap.live.agentRuns?.find((r) => r.agentId === ag.id) ?? null;
        const feed = snap.live.executions?.find((r) => r.agentId === ag.id) ?? null;
        const academy = snap.live.academy?.find((r) => r.agentId === ag.id) ?? null;
        const verifiedWork = (db?.byStatus.succeeded ?? 0) + (db?.byStatus.completed ?? 0) + (db?.byStatus.ok ?? 0);
        return {
          id: ag.id,
          name: ag.name,
          classification: ag.classification,
          title: prof?.title ?? null,
          department: prof?.function?.name ?? null,
          objectives: prof?.objectives.map((o) => o.id) ?? [],
          autonomy: prof?.autonomy ?? null,
          catalogStatus: { value: ag.status, evidence: "repository_configured" },
          databaseRuns30d: db ? { ...db, evidence: "production_recorded" } : snap.live.agentRuns ? { runs: 0, evidence: "production_recorded" } : { status: "not_available" },
          liveFeedRuns3d: feed ? { ok: feed.ok, failed: feed.failed, other: feed.other, lastAt: feed.lastAt, evidence: ["production_recorded", "self_reported"] } : snap.live.executions ? { ok: 0, failed: 0, other: 0 } : { status: "not_available" },
          academy: academy ? academy.competencies.map((c) => ({ competency: c.competencyId, level: c.level, label: c.label, target: c.target })) : null,
          conclusion: db && db.runs > 0 ? (verifiedWork > 0 ? "recorded successful runs in the database" : "runs recorded, none successful") : ag.status === "active" ? "configured active, no recorded runs in the window" : "no recorded runs in the window",
        };
      });
      const dept = typeof a.department === "string" ? String(a.department).toLowerCase() : null;
      const filtered = dept ? rows.filter((r) => (r.department ?? "").toLowerCase().includes(dept)) : rows;
      const p = paged(filtered, a);
      const used = ["catalog", ...(snap.live.agentRuns ? ["agent_runs"] : []), ...(snap.live.executions ? ["runs"] : []), ...(snap.live.academy ? ["academy"] : [])];
      return { data: { agents: p.items, departments: snap.live.departments ?? null }, page: p.page, sources: used, unavailable: [], limitations: ["Runs only count work that recorded itself to the database or the live feed; work done through other paths (Claude Code, the Mac app) may be missing."] };
    },
  },
  {
    name: "get_agent_competencies",
    title: "Agent competencies (Atlas Academy)",
    description: "Academy maturity per enrolled agent and competency (levels 0-4 from graded scenarios; self-grading never counts), target level, why, what's next, whether it's stale, assessment counts and last date. Academy maturity is separate from professional grade and autonomy.",
    domain: "academy",
    needs: ["academy"],
    input: obj({ agent_id: { type: "string", minLength: 1, maxLength: 80, pattern: "^[a-z0-9-]+$" } }),
    run: (a, { snap }) => {
      const ac = snap.live.academy;
      if (!ac) return { ...fail("get_agent_competencies", "not_available", "Academy records did not answer.", reasonOf(snap, "academy") ?? NOT_LIVE) };
      const items = typeof a.agent_id === "string" ? ac.filter((x) => x.agentId === a.agent_id) : ac;
      return { data: items, sources: ["academy"], limitations: ["Mission practice evidence is not read by the bridge yet, so levels that need it stop at what assessments prove."] };
    },
  },
  {
    name: "get_atlas_data_freshness",
    title: "Data freshness",
    description: "How current each Atlas source is: the repository snapshot (commit and age) and every production check (database, GitHub webhooks, n8n, production events, run ledger) with its state, last check and the freshness limit that applies. Says which sources are unavailable and why.",
    domain: "health",
    needs: ["health"],
    input: obj({}),
    run: (_a, { snap, now }) => {
      const h = snap.live.systemHealth;
      const repoAge = Math.max(0, Math.round((now.getTime() - Date.parse(snap.generatedAt)) / 60_000));
      return {
        data: {
          repository: { commit: snap.commit, generatedAt: snap.generatedAt, ageMinutes: repoAge, limitMinutes: FRESHNESS_MINUTES.repository, freshness: repoAge > FRESHNESS_MINUTES.repository ? "stale" : "current" },
          production: h ? h.checks.map((c) => ({ source: c.label, state: c.state, checkedAt: c.checkedAt, detail: c.detail })) : null,
          limits: FRESHNESS_MINUTES,
          unavailable: snap.live.unavailable ?? [],
        },
        sources: ["catalog", ...(h ? ["health"] : [])],
        unavailable: h ? [] : [{ sourceId: "health", reason: reasonOf(snap, "health") ?? "The health report did not answer." }],
      };
    },
  },
  {
    name: "get_intelligence_reports",
    title: "Intelligence reports",
    description: "Recent reports and deliverables in the Output Library (title, agent, format, approval, stored and verified) and how many work reports each agent filed. Metadata only: no report text.",
    domain: "intelligence",
    needs: ["reports"],
    input: obj({ agent_id: { type: "string", maxLength: 80, pattern: "^[a-z0-9-]+$" }, verified_only: { type: "boolean" }, ...page }),
    run: (a, { snap }) => {
      const r = snap.live.reports;
      if (!r) return fail("get_intelligence_reports", "not_available", "The report library did not answer.", NOT_LIVE);
      const outs = r.outputs.filter((o) => (!a.agent_id || o.agentId === a.agent_id) && (!a.verified_only || o.verified));
      const p = paged(outs, a);
      return {
        data: { outputs: p.items, agentReports: r.agentReports.filter((x) => !a.agent_id || x.agentId === a.agent_id), note: r.note },
        page: p.page,
        sources: ["reports"],
      };
    },
  },
  {
    name: "get_mac_snapshot",
    title: "Mac app snapshot",
    description: "What the owner's Mac app last synchronized, for the categories the owner approved (app version, Today view counts, shared Library titles), with when it was captured. Works while the Mac is offline; check capturedAt for age.",
    domain: "mac",
    needs: ["mac"],
    input: obj({}),
    run: (_a, { snap, now }) => {
      const m = snap.live.macSnapshot;
      if (!m) return fail("get_mac_snapshot", "not_available", "The Mac snapshot did not answer.", NOT_LIVE);
      const limit = FRESHNESS_MINUTES.mac_snapshot;
      return {
        data: {
          categories: m.map((c) => {
            const age = Math.max(0, Math.round((now.getTime() - Date.parse(c.capturedAt)) / 60_000));
            return { ...c, ageMinutes: age, freshness: age > limit ? "stale" : "current", evidence: "synchronized_snapshot" };
          }),
          note: m.length ? "Synchronized from the Mac; not read live." : "No approved categories have been synchronized yet.",
        },
        sources: ["mac_snapshot"],
      };
    },
  },
];

export const toolNamed = (name: string) => TOOLS.find((t) => t.name === name);

export const domainsOf = (t: ToolDef): DomainId[] => (t.domain === "multi" ? [...new Set(Object.values(INTENT_DOMAINS).flat())] : [t.domain]);

/** OAuth scopes a tool needs: its domain's read scope. get_prompt_context needs only overview. */
export const scopesOf = (t: ToolDef) => (t.domain === "multi" ? [scopeOf("overview")] : [scopeOf(t.domain)]);

export const STALE_AFTER_MINUTES = 24 * 60;

function shrink(value: unknown): boolean {
  // Halves the longest list found anywhere in `value`. Returns false when nothing is left to cut.
  let best: unknown[] | null = null;
  const walk = (v: unknown) => {
    if (Array.isArray(v)) {
      if (v.length > 1 && (!best || v.length > best.length)) best = v;
      v.forEach(walk);
    } else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(value);
  if (!best) return false;
  const arr = best as unknown[];
  arr.splice(Math.ceil(arr.length / 2));
  return true;
}

/** An opaque id for one call, also written to the audit log. */
export function newRequestId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function envelopeSource(s: SourceRef, now: Date): EnvelopeSource {
  const f = freshnessOf(s, now);
  return {
    sourceId: s.id,
    label: s.label,
    sourceType: s.sourceType ?? (s.verification === "repository" ? "repository" : "derived"),
    reference: s.ref,
    observedAt: s.observedAt ?? null,
    retrievedAt: s.readAt,
    freshness: f.freshness,
    ageMinutes: f.ageMinutes,
    freshnessLimitMinutes: f.limitMinutes,
    evidence: evidenceOf(s),
  };
}

export const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/** Validates, checks the domain, runs, sanitizes and caps one call. Never throws. */
export function runTool(name: string, args: unknown, snap: ContextSnapshot, identity: AdvisorIdentity, now = new Date(), requestId: string = newRequestId()): ToolAnswer {
  const fail = (n: string, code: ErrorCode, message: string, blocker?: string) => failWith(requestId, n, code, message, blocker);
  const tool = toolNamed(name);
  if (!tool) return fail(name, "unknown_tool", `There is no tool "${name}". Atlas Context Bridge only reads.`);
  if (identity.revoked) return fail(name, "revoked", "The Atlas Strategic Advisor connection was revoked by the owner.");
  const input = args ?? {};
  const bad = check(tool.input, input);
  if (bad) return fail(name, "invalid_input", bad);
  if (tool.domain !== "multi" && !identity.enabledDomains.includes(tool.domain)) {
    const label = DOMAINS.find((d) => d.id === tool.domain)?.label ?? tool.domain;
    return fail(name, "domain_disabled", `The owner has switched off "${label}" for this connection.`);
  }
  let out: Out | ToolError;
  try {
    out = tool.run(input as Record<string, unknown>, { snap, identity, now });
  } catch {
    return fail(name, "not_available", "Atlas could not build this answer.");
  }
  if ("ok" in out && out.ok === false) return { ...out, requestId };
  const o = out as Out;
  const flags: Flag[] = [];
  const data = sanitize(o.data, flags);
  const used = snap.sources.filter((s) => o.sources.includes(s.id));
  const ageMinutes = Math.max(0, Math.round((now.getTime() - Date.parse(snap.generatedAt)) / 60_000));
  const verification = used.some((s) => s.verification === "production") ? "production" : used.length ? "repository" : "not_verified";
  const evidenceSources = used.map((src) => envelopeSource(src, now));
  const unavailable = [...(o.unavailable ?? []), ...(snap.live.unavailable ?? []).filter((u) => o.sources.includes(u.sourceId))];
  const stale = evidenceSources.filter((e) => e.freshness === "stale");
  const warnings = stale.map((e) => `${e.label} is ${e.ageMinutes} min old (limit ${e.freshnessLimitMinutes} min).`);
  const status: ToolResult["status"] = unavailable.length ? "partial" : stale.length ? "stale" : "ok";
  const result: ToolResult = {
    ok: true,
    schemaVersion: SCHEMA_VERSION,
    requestId,
    tool: name,
    generatedAt: now.toISOString(),
    status,
    coverage: { complete: unavailable.length === 0, availableSources: used.map((u) => u.id), unavailableSources: unavailable },
    evidenceSources,
    warnings,
    limitations: o.limitations ?? [],
    domains: o.domains ?? domainsOf(tool).filter((d) => identity.enabledDomains.includes(d)),
    notice: DATA_NOTICE,
    data,
    page: o.page ?? null,
    freshness: { generatedAt: snap.generatedAt, ageMinutes, commit: snap.commit, stale: ageMinutes > STALE_AFTER_MINUTES },
    verification,
    sources: used,
    flags,
    truncated: false,
  };
  while (bytes(result) > MAX_RESPONSE_BYTES) {
    if (!shrink(result.data)) return fail(name, "too_large", "The answer is over the size limit. Narrow it with a query or a smaller limit.");
    result.truncated = true;
  }
  return result;
}
