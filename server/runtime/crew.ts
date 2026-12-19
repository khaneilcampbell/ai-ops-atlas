// The CrewAI runtime's two site routes (ATLAS-INTEL-001, Khaneil 2026-12-19): what a claimed
// research.product_intelligence job may read, and the model call each crew task makes.
//
// The worker never chooses the agent, the prompt or the provider. The agent and mission come from the
// worker's held claim; each task's instructions are fixed here; the call goes through the gateway's own
// Gemini infer() (grant, free tier, switches, emergency stop, data class, quota, answer shape). The worker
// sends only the public pages it read and the crew's earlier answers, as data.

import { professionalProfile } from "../../src/organization/brief";
import { infer, type ContextItem, type GeminiEnv, type InferDeps, type InferRequest } from "../intelligence/gemini";
import type { GeminiMissionType } from "../../src/intelligence/providers";
import type { JobRow } from "./queue";

export const CREW_WORK = "research.product_intelligence";
/** The Andre + Connor operations crew (ATLAS-INTEL-001 second brief): read-only health and security review. */
export const OPS_CREW_WORK = "operations.crew_health";
export const CREW_WORKS: readonly string[] = [CREW_WORK, OPS_CREW_WORK];
/** Members of the operations crew. The job's agent is the lead; the other member is fixed here, never sent by the worker. */
export const OPS_CREW = { lead: "benjaire-ops-monitor", security: "soc-detection-lead" } as const;

/** Sites a crew job may read. Public pages only; the worker refuses anything else before fetching. */
export const CREW_ALLOWED_HOSTS = ["benjaire.com", "etsy.com", "reddit.com", "pinterest.com", "gumroad.com", "creativemarket.com", "producthunt.com"] as const;
export const CREW_DEFAULT_SOURCES = ["https://benjaire.com/"];
export const MAX_SOURCES = 8;
const MAX_SOURCE_CHARS = 12_000;
const MAX_PRIOR_CHARS = 12_000;

interface CrewTask { call: number; schema: string; missionType: GeminiMissionType; slot: "light" | "advanced"; needsSources: boolean; prior: readonly string[]; instructions: string }

/** Fixed per task. The call number is the task's place, so a job makes at most one call per task. */
export const CREW_TASKS: Readonly<Record<string, CrewTask>> = {
  market_research: {
    call: 1, schema: "crew_market_research", missionType: "market_research", slot: "advanced", needsSources: true, prior: [],
    instructions: "Act as a niche scout and market research analyst. From the data blocks only, give at most three digital product opportunities in the price band, judging demand signals, competition gaps, digital suitability, willingness to pay and durability, each with block ids. Search volumes, trademarks, domains and revenue were not checked: never state them as facts.",
  },
  product_brief: {
    call: 2, schema: "crew_product_brief", missionType: "product_opportunity", slot: "advanced", needsSources: true, prior: ["market_research"],
    instructions: "Write the product brief from the research answer and the data blocks. Recommend exactly one research candidate and decide go, no_go or needs_evidence. Say whether the customer problem is validated, partial or unvalidated, and what evidence is missing. Cite the blocks of the public pages (not the research answer) for every claim. Advice for Khaneil, not a decision.",
  },
  launch_kit: {
    call: 3, schema: "crew_launch_kit", missionType: "product_opportunity", slot: "light", needsSources: false, prior: ["market_research", "product_brief"],
    instructions: "In one pass, act as brand strategist, visual identity director, copywriter and launch planner for the recommended product: persona, three store name options, positioning, tone, #RRGGBB palette, typography, logo direction, mockup style, title formula and one example title (140 characters at most), at most 13 tags of 20 characters at most, description template, review request message, and a 30-day checklist. Any step that publishes, charges, pays or sends needs approval. List everything not checked under unverified.",
  },
};

export const crewSwitchOn = (env: { ATLAS_CREW_RUNTIME?: string }) => (env.ATLAS_CREW_RUNTIME ?? "").trim().toLowerCase() === "on";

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
export function crewContext(env: { ATLAS_CREW_RUNTIME?: string }, job: JobRow, now: number) {
  const e = job.envelope;
  if (job.work === OPS_CREW_WORK) {
    // The worker gets the crew's profiles and limits only. Atlas's records never reach the VM: the site
    // reads them and computes the counts itself on each model call.
    return {
      work: job.work,
      generated_at: new Date(now).toISOString(),
      flags: { crew_runtime: crewSwitchOn(env) },
      profiles: { [OPS_CREW.lead]: professionalProfile(OPS_CREW.lead), [OPS_CREW.security]: professionalProfile(OPS_CREW.security) },
      limits: { autonomy: 1, max_model_calls: 3, budget_usd: 0, tools: [] },
      allowed_hosts: [],
      sources: [],
    };
  }
  return {
    work: job.work,
    generated_at: new Date(now).toISOString(),
    flags: { crew_runtime: crewSwitchOn(env) },
    profile: professionalProfile(job.agent_id),
    limits: { autonomy: 1, max_model_calls: 3, budget_usd: 0, tools: ["public_page"], commerce: { price_min_usd: 5, price_max_usd: 35, marketplace: "etsy" } },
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

export interface CrewInferBody { task_key: unknown; call: unknown; sources: unknown; prior: unknown; live: unknown }

/** Builds the gateway request for one crew task, or says why not. Pure: tests call it directly. */
export function crewRequest(job: JobRow, b: CrewInferBody, aggregate?: string): { ok: true; value: InferRequest } | { ok: false; status: number; message: string } {
  if (job.work === OPS_CREW_WORK) return opsRequest(job, b, aggregate);
  if (job.work !== CREW_WORK) return { ok: false, status: 409, message: `This job is ${job.work}; only ${CREW_WORK} jobs make crew calls.` };
  const task = typeof b.task_key === "string" ? CREW_TASKS[b.task_key] : undefined;
  if (!task) return { ok: false, status: 400, message: `task_key is one of ${Object.keys(CREW_TASKS).join(", ")}.` };
  if (b.call !== task.call) return { ok: false, status: 400, message: `${b.task_key as string} is call ${task.call}.` };
  if (typeof b.live !== "boolean") return { ok: false, status: 400, message: "Say live: true (a real call) or false (a dry run)." };
  const context: ContextItem[] = [];
  if (task.needsSources) {
    if (!Array.isArray(b.sources) || !b.sources.length) return { ok: false, status: 400, message: "Send the public pages the job read." };
    for (const s of b.sources.slice(0, MAX_SOURCES) as Record<string, unknown>[]) {
      if (typeof s?.url !== "string" || !hostAllowed(s.url) || typeof s.text !== "string" || !s.text.trim()) return { ok: false, status: 400, message: "Each source is {url, text} on an allowed https site." };
      context.push({ kind: "public", source: s.url, text: s.text.slice(0, MAX_SOURCE_CHARS) });
    }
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
      agent: job.agent_id, missionType: task.missionType, runId: e.idempotency_key.replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 120), call: task.call, slot: task.slot,
      objective: e.objective.slice(0, 2_000), instructions: `${brief(job.agent_id)}\n${task.instructions}`.slice(0, 2_000), context, schema: task.schema,
      priority: "normal", deadline: e.deadline, live: b.live,
    },
  };
}

/** POST /api/hooks/runtime/infer for a held crew job. */
export async function crewInfer(env: GeminiEnv & { ATLAS_CREW_RUNTIME?: string }, job: JobRow, b: CrewInferBody, deps: InferDeps = {}, now = Date.now(), records?: () => Promise<unknown>) {
  if (!crewSwitchOn(env)) return { status: 503, body: { state: "refused", reason: "The CrewAI runtime isn't switched on for the site (ATLAS_CREW_RUNTIME)." } };
  let aggregate: string | undefined;
  if (job.work === OPS_CREW_WORK && typeof b.task_key === "string" && OPS_TASKS[b.task_key]?.aggregate) {
    if (!records) return { status: 503, body: { state: "refused", reason: "Atlas's records can't be read for this crew call." } };
    aggregate = opsAggregate(await records());
  }
  const r = crewRequest(job, b, aggregate);
  if (!r.ok) return { status: r.status, body: { state: "refused", reason: r.message } };
  const a = await infer(env, r.value, deps, now);
  if (a.status === "done") {
    return { status: 200, body: { state: "answered", answer: a.answer, model: a.model, log_id: a.id, usage: { input_tokens: a.usage.inputTokens, output_tokens: a.usage.outputTokens, cost_usd: 0 }, unsupported_citations: a.unsupportedCitations } };
  }
  return { status: 200, body: { state: a.status, reason: a.reason, retry_at: "retryAt" in a ? a.retryAt : undefined } };
}

// ── Operations crew (Andre + Connor) ────────────────────────────────────────────────────────────────────

interface OpsTask { call: number; agent: string; schema: string; missionType: GeminiMissionType; slot: "light" | "advanced"; aggregate: boolean; prior: readonly string[]; instructions: string }

/** Fixed per task, including who answers: the worker can't pick the agent. */
export const OPS_TASKS: Readonly<Record<string, OpsTask>> = {
  ops_review: {
    call: 1, agent: OPS_CREW.lead, schema: "crew_ops_review", missionType: "operations_review", slot: "advanced", aggregate: true, prior: [],
    instructions: "Act as Atlas's operations analyst. From the record counts only, judge Atlas's operational health and give at most eight findings, each with a severity, what the counts show, a concrete improvement and the block ids. Say what the counts can't show under unknowns. Never guess numbers that aren't in the blocks.",
  },
  security_review: {
    call: 2, agent: OPS_CREW.security, schema: "crew_security_review", missionType: "security_review", slot: "advanced", aggregate: true, prior: ["ops_review"],
    instructions: "Act as Atlas's cybersecurity specialist. For each of the operations analyst's findings, say whether it carries a security risk (exposure, credentials, access, integrity, availability) and how to reduce it, with block ids. List findings with no risk under no_risk_found. Add a 'new' risk only if the counts show it. Never invent incidents or alerts.",
  },
  action_plan: {
    call: 3, agent: OPS_CREW.lead, schema: "crew_action_plan", missionType: "operations_review", slot: "light", aggregate: false, prior: ["ops_review", "security_review"],
    instructions: "Consolidate both reviews into an ordered action plan for Khaneil: at most ten steps, each with an owner, the finding ids behind it, and needs_approval true for anything that changes production, permissions, spending or sends outside Atlas. This plan is advice; nothing is changed by it.",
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

function opsRequest(job: JobRow, b: CrewInferBody, aggregate?: string): { ok: true; value: InferRequest } | { ok: false; status: number; message: string } {
  if (job.agent_id !== OPS_CREW.lead) return { ok: false, status: 409, message: `The operations crew is led by ${OPS_CREW.lead}.` };
  const task = typeof b.task_key === "string" ? OPS_TASKS[b.task_key] : undefined;
  if (!task) return { ok: false, status: 400, message: `task_key is one of ${Object.keys(OPS_TASKS).join(", ")}.` };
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
      agent: task.agent, missionType: task.missionType, runId: e.idempotency_key.replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 120), call: task.call, slot: task.slot,
      objective: e.objective.slice(0, 2_000), instructions: `${brief(task.agent)}\n${task.instructions}`.slice(0, 2_000), context, schema: task.schema,
      priority: "normal", deadline: e.deadline, live: b.live,
    },
  };
}
