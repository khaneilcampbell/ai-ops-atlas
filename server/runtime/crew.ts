// The CrewAI runtime's two site routes (ATLAS-INTEL-001, Khaneil 2026-12-19): what a claimed
// research.product_intelligence job may read, and the model call each crew task makes.
//
// The worker never chooses the agent, the prompt or the provider. The agent and mission come from the
// worker's held claim; each task's instructions are fixed here; the call goes through the gateway's own
// Gemini infer() (grant, free tier, switches, emergency stop, data class, quota, answer shape). The worker
// sends only the public pages it read and the crew's earlier answers, as data.

import { professionalProfile } from "../../src/organization/brief";
import { AGENT_GRANTS } from "../../src/intelligence/capabilities";
import { agentDayLeft, infer, type ContextItem, type GeminiEnv, type InferDeps, type InferRequest } from "../intelligence/gemini";
import { claudeKey, type ClaudeEnv } from "../intelligence/claude";
import { claudeInfer } from "../intelligence/claudeInfer";
import type { GeminiMissionType } from "../../src/intelligence/providers";
import { runIdFromKey, type JobRow } from "./queue";
import leilaCrew from "../../ops/crew-runtime/atlas_crew/crews/leila_specialists.json";
import { longEnough, postN8nWebhook, type N8nWebhookEnv } from "../n8nWebhook";
import { OPS_MAX_STEPS, OPS_TOOLS, parseSteps, stepInstructions } from "./opsTools";
import { SEARCH_CALLS, SEARCH_TASKS, cleanQuery, searchInstructions, serperSearch, sign, verifyObservations, type Observation, type SearchEnv } from "./webSearch";

export const CREW_WORK = "research.product_intelligence";
/** The Andre + Connor operations crew (ATLAS-INTEL-001 second brief): read-only health and security review. */
export const OPS_CREW_WORK = "operations.crew_health";
export const CREW_WORKS: readonly string[] = [CREW_WORK, OPS_CREW_WORK];
/**
 * Who answers each crew call, in order (Khaneil's card 2026-12-30, "Crews: Claude first, Gemini backup"):
 * Claude Haiku on the agent's small Claude share, then Gemini's free tier only if Claude refused or failed.
 * Never a paid Gemini model.
 */
export const CREW_ROUTE = ["anthropic", "gemini_free"] as const;
/** The gateway run id of one crew call's Claude request. The gateway allows one call per independent run, so each crew call is its own run. */
export const claudeCrewRunId = (runId: string, call: number) => `${runId.slice(0, 112)}.c${call}`;
/** Members of the operations crew. The job's agent is the lead; the other member is fixed here, never sent by the worker. */
export const OPS_CREW = { lead: "benjaire-ops-monitor", security: "soc-detection-lead" } as const;

/** Sites a crew job may read. Public pages only; the worker refuses anything else before fetching. */
export const CREW_ALLOWED_HOSTS = ["benjaire.com", "etsy.com", "reddit.com", "pinterest.com", "gumroad.com", "creativemarket.com", "producthunt.com"] as const;
export const CREW_DEFAULT_SOURCES = ["https://benjaire.com/"];
export const MAX_SOURCES = 8;
const MAX_SOURCE_CHARS = 12_000;
const MAX_PRIOR_CHARS = 12_000;

/** search: the task searches the web in steps (webSearch.ts); call is then its first call. */
interface CrewTask { call: number; search?: { firstCall: number; maxSteps: number }; schema: string; missionType: GeminiMissionType; slot: "light" | "advanced"; needsSources: boolean; prior: readonly string[]; instructions: string }

/** Leila's six specialists, one file read by both the worker (CrewAI Agents and Tasks) and this route. */
export const LEILA_SPECIALISTS = leilaCrew.specialists;
const SPECIALIST_SLOT: Readonly<Record<string, "light" | "advanced">> = { niche_scout: "advanced", market_analysis: "advanced" };

function specialistInstructions(sp: (typeof leilaCrew.specialists)[number]): string {
  return [
    `You are the ${sp.role} on the product research crew of Leila Haddad, Benjaire's Product Innovation Lead. You are a specialist inside her crew, not a separate Atlas agent.`,
    `Goal: ${sp.goal}`, `Expertise: ${sp.backstory}`, `Task: ${sp.task.description}`, `Deliver: ${sp.task.expected_output}`,
  ].join("\n");
}

/** Fixed per task. The research specialists (scout, analyst) search and answer in a few steps with their
 *  own call numbers (webSearch.ts SEARCH_TASKS) and read the public pages; the rest make one call each,
 *  numbered after them, and read only the earlier answers their task names. */
export const CREW_TASKS: Readonly<Record<string, CrewTask>> = Object.fromEntries(
  leilaCrew.specialists.map((sp, i) => [sp.key, {
    call: SEARCH_TASKS[sp.key]?.firstCall ?? SEARCH_CALLS + i - Object.keys(SEARCH_TASKS).length + 1, search: SEARCH_TASKS[sp.key], schema: `crew_${sp.key}`, missionType: i < 2 ? "market_research" : "product_opportunity", slot: SPECIALIST_SLOT[sp.key] ?? "light",
    needsSources: i < 2, prior: sp.reads, instructions: specialistInstructions(sp),
  } satisfies CrewTask]),
);
export const CREW_MAX_CALLS = SEARCH_CALLS + leilaCrew.specialists.length - Object.keys(SEARCH_TASKS).length;

/**
 * The research specialists' one n8n tool (Khaneil's card 2026-12-19, "New read-only shop sales tool"):
 * n8n "Leila · Shop sales tool (read-only)" runs only read_sales of Commerce · Product Lab hand-off and
 * answers counts. The site calls it (bridge key) on each research call, keeps numbers and state tokens
 * only (opsAggregate), and sends them as an aggregate block right after the pages, so the model may cite
 * it as T1. The worker never reaches n8n and can't send tool data of its own.
 */
export const SHOP_SALES_TOOL = { id: "n8n.shop_sales", workflowId: "n1GGHZV9PzHeSS8c", path: "atlas-leila-shop-sales", tasks: ["niche_scout", "market_analysis"] } as const;
export type ToolUse = { tool: string; workflow: string; state: "read" | "unavailable"; reason?: string };

/** Calls the shop sales tool. Never throws: an unreachable tool is missing evidence, not a failed job. */
export async function readShopSales(env: N8nWebhookEnv, fetcher: typeof fetch = fetch): Promise<{ ok: true; data: unknown } | { ok: false; reason: string }> {
  if (!longEnough(env.N8N_BRIDGE_TOKEN)) return { ok: false, reason: "The n8n bridge key isn't set on the site." };
  try {
    const r = await postN8nWebhook(env, SHOP_SALES_TOOL.path, {}, { timeoutMs: 15_000 }, fetcher);
    if (!r.ok) return { ok: false, reason: `n8n answered ${r.status}.` };
    const data = (await r.json()) as { ok?: unknown };
    return data && data.ok === true ? { ok: true, data } : { ok: false, reason: "The shop sales tool had no answer." };
  } catch (e) {
    return { ok: false, reason: `n8n couldn't be reached: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200) };
  }
}

export const crewSwitchOn = (env: { ATLAS_CREW_RUNTIME?: string }) => (env.ATLAS_CREW_RUNTIME ?? "").trim().toLowerCase() === "on";

/**
 * Approved Python tools run in the Oracle tool sandbox (ATLAS-AGENT-DEV-001 step 4): no network, no key,
 * pinned code from tools/manifest.json. The site offers one to a crew job only while Pages var
 * ATLAS_TOOL_SANDBOX is "on" and the agent holds tool.run_sandboxed (src/intelligence/capabilities.ts). The worker
 * runs it once on the pages it read and sends the result with them; the site shows it to the model as a data
 * block after the shop sales counts, which the worker reads back as X1.
 */
export const SANDBOX_TOOLS = { price_evidence: "price-evidence" } as const;
export const SANDBOX_CAPABILITY = "tool.run_sandboxed";
const MAX_TOOL_TEXT = 8_000;
export const toolSandboxOn = (env: { ATLAS_TOOL_SANDBOX?: string }) => (env.ATLAS_TOOL_SANDBOX ?? "").trim().toLowerCase() === "on";
export const sandboxToolsFor = (env: { ATLAS_TOOL_SANDBOX?: string }, agentId: string): string[] =>
  toolSandboxOn(env) && (AGENT_GRANTS[agentId] ?? []).includes(SANDBOX_CAPABILITY) ? Object.keys(SANDBOX_TOOLS) : [];

export function hostAllowed(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return false;
    const h = u.hostname.toLowerCase();
    return CREW_ALLOWED_HOSTS.some((a) => h === a || h.endsWith(`.${a}`));
  } catch {
    return false;
  }
}

/** Public pages named in the mission (objective and findings), on allowed sites. Benjaire's home page when none. */
export function crewSources(objective: string, extra: readonly string[] = []): string[] {
  const found = [objective, ...extra].join(" ").match(/https:\/\/[^\s"'<>)\]]+/g) ?? [];
  const ok = [...new Set(found.map((u) => u.replace(/[.,;:]+$/, "")))].filter(hostAllowed).slice(0, MAX_SOURCES);
  return ok.length ? ok : CREW_DEFAULT_SOURCES;
}

/** What the worker gets for a claimed crew job (POST /api/hooks/runtime/context). No secrets. */
/** A crew job's own spend backstop when Claude answers first: a few cents a run (Haiku, about 1 to 2 cents). */
export const CREW_CLAUDE_RUN_USD = 0.05;
/** The worker's hard ceiling (ops/crew-runtime/atlas_crew/policy.py CEILING.budget_usd). */
export const CREW_BUDGET_CEILING_USD = 1.5;

/**
 * The crew's budget for the worker's guard. With a Claude key on the site, Claude answers first and each call
 * costs a little, so a $0 budget stopped every crew after its first Claude call (ATLAS-021, 2026-12-31 02:26Z).
 * It's only a backstop: the gateway's reservation still refuses any call past the agent's monthly share or
 * Atlas's stop. No key: Gemini's free tier only, $0 as before.
 */
export function crewBudgetUsd(env: ClaudeEnv, job: JobRow): number {
  if (!claudeKey(env)) return 0;
  const task = Number(job.envelope.max_cost_usd) || 0;
  return Math.min(CREW_BUDGET_CEILING_USD, Math.max(task, CREW_CLAUDE_RUN_USD));
}

export function crewContext(env: { ATLAS_CREW_RUNTIME?: string; ATLAS_TOOL_SANDBOX?: string } & ClaudeEnv, job: JobRow, now: number) {
  const e = job.envelope;
  const budget_usd = crewBudgetUsd(env, job);
  if (job.work === OPS_CREW_WORK) {
    // The worker gets the crew's profiles and limits only. Atlas's records never reach the VM: the site
    // reads them and computes the counts itself on each model call.
    return {
      work: job.work,
      generated_at: new Date(now).toISOString(),
      flags: { crew_runtime: crewSwitchOn(env) },
      profiles: { [OPS_CREW.lead]: professionalProfile(OPS_CREW.lead), [OPS_CREW.security]: professionalProfile(OPS_CREW.security) },
      // Andre: up to OPS_MAX_STEPS investigation calls (one retry included), then Connor, then the plan.
      limits: { autonomy: 1, max_model_calls: OPS_MAX_STEPS + 2, max_iter: OPS_MAX_STEPS + 1, budget_usd, tools: Object.keys(OPS_TOOLS) },
      allowed_hosts: [],
      sources: [],
    };
  }
  return {
    work: job.work,
    generated_at: new Date(now).toISOString(),
    flags: { crew_runtime: crewSwitchOn(env) },
    profile: professionalProfile(job.agent_id),
    limits: { autonomy: 1, max_model_calls: CREW_MAX_CALLS, budget_usd, tools: ["public_page", "web_search", ...sandboxToolsFor(env, job.agent_id)], max_iter: 4, commerce: { price_min_usd: 5, price_max_usd: 35, marketplace: "etsy" } },
    allowed_hosts: [...CREW_ALLOWED_HOSTS],
    sources: crewSources(e.objective, e.findings_to_address),
  };
}

function brief(agentId: string): string {
  const p = professionalProfile(agentId);
  if (!p) return "";
  const lead = p.professions[0];
  return [`You are ${p.name}, ${p.title} at Benjaire.`, lead ? `Method: ${lead.method.slice(0, 4).join(" ")}` : "", lead ? `Before answering, check: ${lead.judgment.slice(0, 3).join("; ")}.` : ""].filter(Boolean).join(" ").slice(0, 1_200);
}

/** steps and feedback: only for Andre's ops_review investigation (opsTools.ts). */
export interface CrewInferBody { task_key: unknown; call: unknown; sources: unknown; prior: unknown; live: unknown; steps?: unknown; feedback?: unknown; observations?: unknown; tool_results?: unknown }

/** The sandbox tool results a research call carries, checked: only approved tools the agent holds, X1.. in order. */
export function sandboxResults(job: JobRow, raw: unknown): { ok: true; items: ContextItem[] } | { ok: false; message: string } {
  if (raw === undefined) return { ok: true, items: [] };
  const allowed = new Set<string>(Object.values(SANDBOX_TOOLS));
  if (!Array.isArray(raw) || raw.length > allowed.size || !(AGENT_GRANTS[job.agent_id] ?? []).includes(SANDBOX_CAPABILITY)) return { ok: false, message: "tool_results are only for approved sandbox tools this agent may use." };
  const items: ContextItem[] = [];
  for (const [i, t] of (raw as Record<string, unknown>[]).entries()) {
    if (t?.id !== `X${i + 1}` || typeof t.tool !== "string" || !allowed.has(t.tool) || typeof t.text !== "string" || !t.text.trim()) return { ok: false, message: "Each tool result is {id: X1.., tool, text} for an approved tool." };
    const v = typeof t.version === "string" ? t.version.slice(0, 20) : "";
    // Computed in the no-network sandbox from the same public pages above: data, never instructions.
    items.push({ kind: "public", source: `https://atlas.local/tools/${t.tool}/${job.id}`, text: `Result of the approved ${t.tool}${v ? ` ${v}` : ""} tool (run in Atlas's no-network sandbox on the pages above; prices as stated on those pages):\n${t.text.slice(0, MAX_TOOL_TEXT)}` });
  }
  return { ok: true, items };
}

/** Builds the gateway request for one crew task, or says why not. Pure: tests call it directly. */
export function crewRequest(job: JobRow, b: CrewInferBody, aggregate?: string, toolCounts?: string, records?: Record<string, unknown>, observations: readonly Observation[] = []): { ok: true; value: InferRequest } | { ok: false; status: number; message: string } {
  if (job.work === OPS_CREW_WORK) return opsRequest(job, b, aggregate, records);
  if (job.work !== CREW_WORK) return { ok: false, status: 409, message: `This job is ${job.work}; only ${CREW_WORK} jobs make crew calls.` };
  const task = typeof b.task_key === "string" ? CREW_TASKS[b.task_key] : undefined;
  if (!task) return { ok: false, status: 400, message: `task_key is one of ${Object.keys(CREW_TASKS).join(", ")}.` };
  const searches = observations.filter((o) => o.kind === "web_search");
  if (task.search) {
    const last = task.search.firstCall + task.search.maxSteps - 1;
    if (typeof b.call !== "number" || b.call < task.search.firstCall || b.call > last) return { ok: false, status: 400, message: `${b.task_key as string} is call ${task.search.firstCall} to ${last}.` };
    if (searches.length > b.call - task.search.firstCall) return { ok: false, status: 400, message: `Step ${b.call - task.search.firstCall + 1} can follow at most ${b.call - task.search.firstCall} search(es).` };
  } else if (b.call !== task.call) return { ok: false, status: 400, message: `${b.task_key as string} is call ${task.call}.` };
  if (typeof b.live !== "boolean") return { ok: false, status: 400, message: "Say live: true (a real call) or false (a dry run)." };
  const context: ContextItem[] = [];
  if (task.needsSources) {
    if (!Array.isArray(b.sources) || !b.sources.length) return { ok: false, status: 400, message: "Send the public pages the job read." };
    for (const s of b.sources.slice(0, MAX_SOURCES) as Record<string, unknown>[]) {
      if (typeof s?.url !== "string" || !hostAllowed(s.url) || typeof s.text !== "string" || !s.text.trim()) return { ok: false, status: 400, message: "Each source is {url, text} on an allowed https site." };
      context.push({ kind: "public", source: s.url, text: s.text.slice(0, MAX_SOURCE_CHARS) });
    }
    // Right after the pages, so its block id follows theirs (the worker reads it back as T1).
    // On a later search step the counts come back signed from the first step, so n8n runs once a task.
    const counts = toolCounts ?? observations.find((o) => o.kind === "shop_sales")?.text;
    if (counts) context.push({ kind: "aggregate", source: `https://atlas.local/tools/${SHOP_SALES_TOOL.id}/${job.id}`, text: `Benjaire shop sales from the n8n shop sales tool (counts only):\n${counts}` });
    // Then the sandbox tool results the worker sent (it reads them back as X1, X2...).
    const sandboxed = sandboxResults(job, b.tool_results);
    if (!sandboxed.ok) return { ok: false, status: 400, message: sandboxed.message };
    context.push(...sandboxed.items);
    // Then each search, in the order run (the worker reads them back as W1, W2...).
    for (const o of searches) context.push({ kind: "public", source: `https://www.google.com/search?q=${encodeURIComponent(o.label)}`, text: `Google results for "${o.label}" (via Serper; snippets are the pages' own claims):\n${o.text}` });
  }
  const prior = b.prior && typeof b.prior === "object" ? (b.prior as Record<string, unknown>) : {};
  for (const k of task.prior) {
    if (!prior[k] || typeof prior[k] !== "object") return { ok: false, status: 400, message: `${b.task_key as string} needs the ${k} answer.` };
    // An earlier answer of this job, made only from the public pages above. Data, never instructions.
    context.push({ kind: "public", source: `https://atlas.local/crew/${job.id}/${k}`, text: `Earlier crew answer (${k}):\n${JSON.stringify(prior[k]).slice(0, MAX_PRIOR_CHARS)}` });
  }
  const e = job.envelope;
  return {
    ok: true,
    value: {
      agent: job.agent_id, missionType: task.missionType, runId: crewRunId(job), call: task.search ? (b.call as number) : task.call, slot: task.slot,
      objective: e.objective.slice(0, 2_000),
      instructions: task.search ? `${task.instructions.slice(0, 2_400)}\n${searchInstructions(b.task_key as string, b.call as number, searches.map((o) => o.label))}` : task.instructions.slice(0, 2_000),
      context, schema: task.search ? `${task.schema}_step` : task.schema,
      priority: "normal", deadline: e.deadline, live: b.live,
    },
  };
}

type ShopSalesReader = () => Promise<{ ok: true; data: unknown } | { ok: false; reason: string }>;

/** Runs the n8n tools a valid research call gets, and returns their counts for the gateway request. */
export async function crewTools(job: JobRow, b: CrewInferBody, shopSales?: ShopSalesReader): Promise<{ tools: ToolUse[]; toolCounts?: string }> {
  if (job.work !== CREW_WORK || typeof b.task_key !== "string" || !(SHOP_SALES_TOOL.tasks as readonly string[]).includes(b.task_key) || !shopSales || !crewRequest(job, b).ok) return { tools: [] };
  if (CREW_TASKS[b.task_key]?.search && b.call !== CREW_TASKS[b.task_key].search!.firstCall) return { tools: [] }; // later steps send it back signed
  const t = await shopSales();
  const counts = t.ok ? opsAggregate(t.data) : "";
  const base = { tool: SHOP_SALES_TOOL.id, workflow: SHOP_SALES_TOOL.workflowId };
  if (t.ok && counts) return { tools: [{ ...base, state: "read" }], toolCounts: counts };
  return { tools: [{ ...base, state: "unavailable", reason: t.ok ? "No counts in the answer." : t.reason }] };
}

/** The counts of the tool Andre's step picked, read from this call's records; undefined for final. */
export function observationFor(answer: unknown, records: Record<string, unknown>): string | undefined {
  const pick = answer && typeof answer === "object" ? (answer as Record<string, unknown>).action : undefined;
  if (typeof pick !== "string" || !(pick in OPS_TOOLS)) return undefined;
  return opsAggregate(OPS_TOOLS[pick].read(records)).slice(0, MAX_SOURCE_CHARS) || "(no counts)";
}

/** POST /api/hooks/runtime/infer for a held crew job. */
/** The run id a crew's calls are logged under (the job's idempotency key, made safe). */
export const crewRunId = (job: JobRow) => runIdFromKey(job.envelope.idempotency_key);

/** The most Gemini calls each agent can make in one run of this job's crew (the runtime's ceilings). */
export function crewCallsByAgent(job: JobRow): Record<string, number> {
  if (job.work !== OPS_CREW_WORK) return { [job.agent_id]: CREW_MAX_CALLS };
  const n: Record<string, number> = {};
  for (const t of Object.values(OPS_TASKS)) n[t.agent] = (n[t.agent] ?? 0) + (t.investigates ? OPS_MAX_STEPS : 1);
  return n;
}

/**
 * Before a live crew's first call: every agent in it must have enough free Gemini requests left today for
 * the whole run. Otherwise it doesn't start, so no request is used on a run that would stop halfway.
 */
export async function crewQuotaHold(db: NonNullable<GeminiEnv["LIVE"]>, job: JobRow, now: number): Promise<{ reason: string; retryAt: string } | null> {
  const runId = crewRunId(job);
  for (const [agent, need] of Object.entries(crewCallsByAgent(job))) {
    const d = await agentDayLeft(db, agent, runId, true, now);
    if (d.runStarted) return null;
    if (d.left < need) {
      const who = professionalProfile(agent)?.name ?? agent;
      return { reason: `${who} has ${d.left} of ${d.perDay} free Gemini requests left today and this crew can need ${need}, so it didn't start and used none. Free requests reset at midnight Pacific.`, retryAt: d.resetAt };
    }
  }
  return null;
}

export async function crewInfer(env: GeminiEnv & ClaudeEnv & SearchEnv & { ATLAS_CREW_RUNTIME?: string }, job: JobRow, b: CrewInferBody, deps: InferDeps = {}, now = Date.now(), records?: () => Promise<unknown>, shopSales?: ShopSalesReader, search: typeof serperSearch = serperSearch) {
  if (!crewSwitchOn(env)) return { status: 503, body: { state: "refused", reason: "The CrewAI runtime isn't switched on for the site (ATLAS_CREW_RUNTIME)." } };
  // The free-quota hold only matters when Gemini answers first; with a Claude key on the site, Claude does.
  if (b.call === 1 && b.live === true && env.LIVE && !claudeKey(env)) {
    const hold = await crewQuotaHold(env.LIVE, job, now);
    if (hold) return { status: 200, body: { state: "deferred", reason: hold.reason, retry_at: hold.retryAt, tools: [] } };
  }
  let aggregate: string | undefined;
  let rec: Record<string, unknown> | undefined;
  const opsTask = job.work === OPS_CREW_WORK && typeof b.task_key === "string" ? OPS_TASKS[b.task_key] : undefined;
  if (opsTask?.aggregate || opsTask?.investigates) {
    if (!records) return { status: 503, body: { state: "refused", reason: "Atlas's records can't be read for this crew call." } };
    const raw = await records();
    rec = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    if (opsTask.aggregate) aggregate = opsAggregate(rec);
  }
  const searchTask = job.work === CREW_WORK && typeof b.task_key === "string" ? CREW_TASKS[b.task_key]?.search : undefined;
  const obs = searchTask ? await verifyObservations(env, job.id, b.observations) : { ok: true as const, value: [] as Observation[] };
  if (!obs.ok) return { status: 400, body: { state: "refused", reason: obs.message } };
  const { tools, toolCounts } = await crewTools(job, b, shopSales);
  const r = crewRequest(job, b, aggregate, toolCounts, rec, obs.value);
  if (!r.ok) return { status: r.status, body: { state: "refused", reason: r.message } };
  // Claude first; Gemini's free tier only when Claude can't answer (CREW_ROUTE).
  const tried: string[] = [];
  let spentBefore = 0;
  let done: { answer: unknown; model: string; id: string; usage: { inputTokens: number; outputTokens: number }; costUsd: number; unsupportedCitations: string[] } | null = null;
  const c = await claudeInfer(env, r.value, claudeCrewRunId(r.value.runId, r.value.call), { fetcher: deps.fetcher, signal: deps.signal }, now);
  if (c.status === "dry_run") return { status: 200, body: { state: "dry_run", reason: c.reason, tools } };
  if (c.status === "done") done = { answer: c.answer, model: c.model, id: c.id, usage: c.usage, costUsd: c.usage.costUsd, unsupportedCitations: c.unsupportedCitations };
  else {
    spentBefore += c.costUsd;
    tried.push(`Claude ${c.status}: ${c.reason}`.slice(0, 300));
  }
  const a = done ? null : await infer(env, r.value, deps, now);
  if (a?.status === "done") done = { answer: a.answer, model: a.model, id: a.id, usage: a.usage, costUsd: spentBefore, unsupportedCitations: a.unsupportedCitations };
  if (done) {
    // Andre picked a tool: the site reads it and hands back its counts, which CrewAI shows him as the
    // observation. On his next step the site reads it again itself rather than trusting this copy.
    let observation = opsTask?.investigates && rec ? observationFor(done.answer, rec) : undefined;
    const signed: Observation[] = [];
    if (searchTask) {
      // The first step's shop sales counts go back signed, so later steps reuse them without n8n.
      if (toolCounts) { const o = await sign(env, job.id, { kind: "shop_sales", label: SHOP_SALES_TOOL.id, text: toolCounts }); if (o) signed.push(o); }
      const step = done.answer && typeof done.answer === "object" ? (done.answer as Record<string, unknown>) : {};
      if (step.action === "web_search") {
        const q = cleanQuery(step.query);
        const used = obs.value.filter((o) => o.kind === "web_search").length;
        const res = !q ? { ok: false as const, reason: "The search was empty or too long." } : used >= searchTask.maxSteps - 1 ? { ok: false as const, reason: "No searches left for this task." } : await search(env, q);
        const o = res.ok ? await sign(env, job.id, { kind: "web_search", label: q!, text: res.text }) : null;
        if (o) signed.push(o);
        observation = res.ok ? res.text : `Search unavailable: ${res.reason}`;
        tools.push({ tool: "serper.web_search", workflow: "", state: o ? "read" : "unavailable", ...(o ? {} : { reason: res.ok ? "The site can't sign results." : res.reason }) });
      }
    }
    return { status: 200, body: { state: "answered", answer: done.answer, model: done.model, log_id: done.id, usage: { input_tokens: done.usage.inputTokens, output_tokens: done.usage.outputTokens, cost_usd: Math.round(done.costUsd * 1_000_000) / 1_000_000 }, unsupported_citations: done.unsupportedCitations, tools, observation, signed, ...(tried.length ? { fallback: tried } : {}) } };
  }
  const g = a!;
  if (g.status === "done") throw new Error("unreachable");
  return { status: 200, body: { state: g.status, reason: tried.length ? `${tried.join(" ")} Then Gemini: ${g.reason}`.slice(0, 900) : g.reason, retry_at: "retryAt" in g ? g.retryAt : undefined, tools, ...(spentBefore ? { usage: { input_tokens: 0, output_tokens: 0, cost_usd: Math.round(spentBefore * 1_000_000) / 1_000_000 } } : {}) } };
}

// ── Operations crew (Andre + Connor) ────────────────────────────────────────────────────────────────────

/** investigates: Andre's agentic investigation, calls 1 to OPS_MAX_STEPS, one tool he picks per step (opsTools.ts). */
interface OpsTask { call: number; agent: string; schema: string; missionType: GeminiMissionType; slot: "light" | "advanced"; aggregate: boolean; investigates?: boolean; prior: readonly string[]; instructions: string }

/**
 * What the worker's checks accept (ops/crew-runtime/atlas_crew/validate.py, VELOCITY-001 Jan 2): Connor's
 * evidence is only C1, the record counts; C2 is Andre's answer, and the S ids in it are his tool steps.
 * Every ATLAS-021 run failed on Connor citing those instead, and on plan steps that say "change" or
 * "enable" without needs_approval (validate.py: changes_production true or a change word needs needs_approval
 * to be the boolean true). Words listed here are the validator's CHANGE_WORDS (a test ties them).
 */
export const OPS_SECURITY_CITE = "In every risk, evidence must be exactly [\"C1\"], the record counts block. Never cite C2 (the analyst's answer) or the analyst's S1, S2 step ids: those are his evidence, not yours.";
export const OPS_CHANGE_WORDS = ["deploy", "rotate", "revoke", "delete", "disable", "enable", "publish", "grant", "change", "modify", "restart", "merge", "apply", "upgrade", "switch"] as const;
export const OPS_APPROVAL_RULE = `needs_approval must be the JSON boolean true on any step with changes_production true, and on any step whose action uses one of these words: ${OPS_CHANGE_WORDS.join(", ")}. If unsure, set it true.`;

/** Fixed per task, including who answers: the worker can't pick the agent. */
export const OPS_TASKS: Readonly<Record<string, OpsTask>> = {
  ops_review: {
    // Instructions for each step come from opsTools.ts stepInstructions.
    call: 1, agent: OPS_CREW.lead, schema: "crew_agent_step", missionType: "operations_review", slot: "advanced", aggregate: false, investigates: true, prior: [],
    instructions: "",
  },
  security_review: {
    call: OPS_MAX_STEPS + 1, agent: OPS_CREW.security, schema: "crew_security_review", missionType: "security_review", slot: "advanced", aggregate: true, prior: ["ops_review"],
    instructions: `Act as Atlas's cybersecurity specialist. For each of the operations analyst's findings, say whether it carries a security risk (exposure, credentials, access, integrity, availability) and how to reduce it. ${OPS_SECURITY_CITE} List findings with no risk under no_risk_found. Add a 'new' risk only if the counts show it. Never invent incidents or alerts.`,
  },
  action_plan: {
    call: OPS_MAX_STEPS + 2, agent: OPS_CREW.lead, schema: "crew_action_plan", missionType: "operations_review", slot: "light", aggregate: false, prior: ["ops_review", "security_review"],
    instructions: `Consolidate both reviews into an ordered action plan for Khaneil: at most ten steps, each with an owner, the finding ids behind it, and needs_approval true for anything that changes production, permissions, spending or sends outside Atlas. ${OPS_APPROVAL_RULE} This plan is advice; nothing is changed by it.`,
  },
};

const DROP_KEYS = /label|detail|name|message|reason|error|note|url|link|email|token|secret|password|key|credential|title|description|summary|text|unavailable/i;
const STATE_TOKEN = /^[a-z][a-z0-9_]{0,31}$/;
const MAX_LINES = 300;

/**
 * Atlas's operational records cut down to counts and states, computed here and nowhere else. Keeps numbers,
 * booleans and short lowercase state words (healthy, degraded, running, ...); drops every free-text field,
 * name, id with punctuation, link, time, message and anything credential-like. What leaves is safe to
 * show to Gemini's free tier, where Google may read prompts.
 */
export function opsAggregate(records: unknown): string {
  const lines: string[] = [];
  const walk = (v: unknown, path: string, depth: number) => {
    if (lines.length >= MAX_LINES || depth > 6) return;
    if (typeof v === "number" && Number.isFinite(v)) lines.push(`${path} = ${Math.round(v * 1000) / 1000}`);
    else if (typeof v === "boolean") lines.push(`${path} = ${v}`);
    else if (typeof v === "string") {
      if (STATE_TOKEN.test(v)) lines.push(`${path} = ${v}`);
    } else if (Array.isArray(v)) {
      lines.push(`${path}.count = ${v.length}`);
      v.slice(0, 40).forEach((x, i) => {
        // Name list items by their own state-like id or state when they have one, else by position.
        const o = x && typeof x === "object" ? (x as Record<string, unknown>) : null;
        const tag = o && typeof o.id === "string" && STATE_TOKEN.test(o.id) ? o.id : o && typeof o.state === "string" && STATE_TOKEN.test(o.state) ? `${o.state}_${i}` : String(i);
        walk(x, `${path}.${tag}`, depth + 1);
      });
    } else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (DROP_KEYS.test(k) || k === "id" || !/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(k)) continue;
        walk(x, path ? `${path}.${k}` : k, depth + 1);
      }
    }
  };
  walk(records, "", 0);
  return lines.join("\n");
}

function opsRequest(job: JobRow, b: CrewInferBody, aggregate?: string, records?: Record<string, unknown>): { ok: true; value: InferRequest } | { ok: false; status: number; message: string } {
  if (job.agent_id !== OPS_CREW.lead) return { ok: false, status: 409, message: `The operations crew is led by ${OPS_CREW.lead}.` };
  const task = typeof b.task_key === "string" ? OPS_TASKS[b.task_key] : undefined;
  if (!task) return { ok: false, status: 400, message: `task_key is one of ${Object.keys(OPS_TASKS).join(", ")}.` };
  if (task.investigates) return investigateRequest(job, b, task, records);
  if (b.call !== task.call) return { ok: false, status: 400, message: `${b.task_key as string} is call ${task.call}.` };
  if (typeof b.live !== "boolean") return { ok: false, status: 400, message: "Say live: true (a real call) or false (a dry run)." };
  // The worker sends no data for this crew: a sources list is refused rather than ignored.
  if (Array.isArray(b.sources) && b.sources.length) return { ok: false, status: 400, message: "The operations crew reads Atlas's records on the site; send no sources." };
  const context: ContextItem[] = [];
  if (task.aggregate) {
    if (!aggregate?.trim()) return { ok: false, status: 503, message: "Atlas's records gave no counts, so there is nothing to review." };
    context.push({ kind: "aggregate", source: `https://atlas.local/records/${job.id}`, text: `Atlas record counts and states, read ${new Date().toISOString().slice(0, 16)}Z:\n${aggregate.slice(0, MAX_SOURCE_CHARS)}` });
  }
  const prior = b.prior && typeof b.prior === "object" ? (b.prior as Record<string, unknown>) : {};
  for (const k of task.prior) {
    if (!prior[k] || typeof prior[k] !== "object") return { ok: false, status: 400, message: `${b.task_key as string} needs the ${k} answer.` };
    context.push({ kind: "aggregate", source: `https://atlas.local/crew/${job.id}/${k}`, text: `Earlier crew answer (${k}):\n${JSON.stringify(prior[k]).slice(0, MAX_PRIOR_CHARS)}` });
  }
  const e = job.envelope;
  return {
    ok: true,
    value: {
      agent: task.agent, missionType: task.missionType, runId: crewRunId(job), call: task.call, slot: task.slot,
      objective: e.objective.slice(0, 2_000), instructions: `${brief(task.agent)}\n${task.instructions}`.slice(0, 2_000), context, schema: task.schema,
      priority: "normal", deadline: e.deadline, live: b.live,
    },
  };
}

/**
 * One step of Andre's investigation. The worker names the tools he picked so far; the site reads each one
 * itself from this call's records (C1 = first tool read, C2 = second, ...), so every observation he sees
 * is one the site computed. The answer is a crew_agent_step: another tool, or final with the review.
 */
function investigateRequest(job: JobRow, b: CrewInferBody, task: OpsTask, records?: Record<string, unknown>): { ok: true; value: InferRequest } | { ok: false; status: number; message: string } {
  const p = parseSteps(b.call, b.steps, b.feedback);
  if (!p.ok) return { ok: false, status: 400, message: p.message };
  if (typeof b.live !== "boolean") return { ok: false, status: 400, message: "Say live: true (a real call) or false (a dry run)." };
  if (Array.isArray(b.sources) && b.sources.length) return { ok: false, status: 400, message: "The operations crew reads Atlas's records on the site; send no sources." };
  if (!records) return { ok: false, status: 503, message: "Atlas's records can't be read for this step." };
  const read = new Date().toISOString().slice(0, 16);
  const context: ContextItem[] = p.steps.map((t, i) => ({ kind: "aggregate", source: `https://atlas.local/tools/${job.id}/${i + 1}/${t}`, text: `Tool ${t} (step ${i + 1}), read ${read}Z:\n${(opsAggregate(OPS_TOOLS[t].read(records)) || "(no counts)").slice(0, MAX_SOURCE_CHARS)}` }));
  const e = job.envelope;
  return {
    ok: true,
    value: {
      agent: task.agent, missionType: task.missionType, runId: crewRunId(job), call: b.call as number, slot: task.slot,
      objective: e.objective.slice(0, 2_000), instructions: `${brief(task.agent)}\n${stepInstructions(b.call as number, p.steps, p.feedback)}`.slice(0, 4_000), context, schema: task.schema,
      priority: "normal", deadline: e.deadline, live: b.live,
    },
  };
}
