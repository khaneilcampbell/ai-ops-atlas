import { allowedTools } from "../missions/governance";
import { DEPARTMENTS, workKind } from "../missions/departments";
import { planMission, validateMissionRequest } from "../missions/planner";
import { LIVE_WORK } from "../missions/client";
import { executionProviderOf } from "../missions/adapters";
import { MISSION_LIMITS, TERMINAL_MISSION_STATES, type MissionMode, type MissionPlan, type MissionView } from "../missions/types";
import { SENSITIVE_ACTIONS } from "../missions/governance";
import { AUTONOMY, checkSend, type AutonomySettings, type SendCheck } from "./autonomy";
import { buildExecutivePlan, type Finding } from "./executive";
import { budgetOf, deadlineOf, interpretMessage, MODE_LABEL, type Domain, type ExtractedIntent, type Mode, type Reference, type ReferenceIndex } from "./intent";
import type { OperationalState } from "./types";
import { focusFor, labelOf, understand, WORK_PHRASE } from "../missions/understand";

// Natural language Mission Control, the conversation. Each message from Khaneil goes through the
// intent engine, then one deterministic step decides the reply: an answer from Atlas data, at most
// two clarifying questions, a mission plan with its agents, gaps and send check, or the state of a
// running mission. Follow-ups ("make it cheaper", "status", "cancel it") act on the conversation's
// own draft or mission. Nothing here sends, approves or starts anything: those are buttons Khaneil
// presses, and the missions engine re-checks every one of them.

export interface ClarifyingQuestion {
  id: string;
  slot: "objective" | "budget" | "deadline" | "reference" | "department";
  text: string;
  /** Tap-to-answer choices. */
  options: string[];
}

export interface AgentPick {
  taskKey: string;
  title: string;
  agentId: string;
  person: string;
  department: string;
  work: string;
  /** Runs in Atlas, live in n8n, live on the Oracle Cloud worker, or has no live step yet. */
  runs: "atlas" | "n8n" | "oracle" | "not-live";
  tools: string[];
  maxCostUsd: number;
  dependsOn: string[];
}

export interface Gap {
  what: string;
  /** A proposed integration or workflow. A proposal only: nothing is built or switched on. */
  proposal: string;
}

export interface MissionDraft {
  objective: string;
  title: string;
  domain: Domain | null;
  mode: MissionMode;
  budgetUsd: number;
  deadline: string | null;
  constraints: string[];
  deliverables: string[];
  desiredOutcome: string | null;
  plan: MissionPlan;
  held: string[];
  agents: AgentPick[];
  gaps: Gap[];
  complexity: "simple" | "moderate" | "complex";
  risk: "low" | "medium" | "high";
  related: { id: string; code: string; title: string; state: string }[];
  check: SendCheck;
  /** What Atlas read an everyday request as, when the planner's own words didn't match ([] otherwise). */
  understoodAs?: string[];
}

export type Reply =
  | { kind: "answer"; text: string; findings: Finding[] }
  | { kind: "clarify"; text: string; questions: ClarifyingQuestion[] }
  | { kind: "plan"; text: string; draft: MissionDraft }
  | { kind: "gap"; text: string; gaps: Gap[] }
  | { kind: "monitor"; text: string; missionIds: string[]; action: { kind: "cancel" | "pause" | "resume"; missionId: string } | null }
  | { kind: "note"; text: string };

export interface Turn {
  at: string;
  from: "Khaneil" | "Atlas";
  mode: Mode;
  text: string;
  intent?: ExtractedIntent;
  reply?: Reply;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  mode: Mode;
  turns: Turn[];
  /** What Khaneil has said so far about the outcome; follow-ups and answers refine it. */
  slots: Slots;
  pending: ClarifyingQuestion[];
  draft: MissionDraft | null;
  /** The mission sent from this conversation, once sent. */
  missionId: string | null;
}

export interface Slots {
  objective: string;
  domain: Domain | null;
  budgetUsd: number | null;
  deadline: string | null;
  deliverables: string[];
  constraints: string[];
  mode: MissionMode | null;
  /** Department words added by an answer to "which part should agents work on". */
  focus: string | null;
  /** Set while planning from Atlas's own reading of the request, so it is read only once. */
  understood?: boolean;
}

export interface Context {
  state: OperationalState | null;
  missions: MissionView[];
  site: { reachable: boolean; live: boolean; orchestrator: boolean; emergencyStop: string | null };
  index: ReferenceIndex;
  settings: AutonomySettings;
  now: number;
}

export const MAX_TURNS = 40;
const EMPTY_SLOTS: Slots = { objective: "", domain: null, budgetUsd: null, deadline: null, deliverables: [], constraints: [], mode: null, focus: null };

export function newConversation(mode: Mode, now: number): Conversation {
  const at = new Date(now).toISOString();
  return { id: `conv-${now.toString(36)}`, title: "New conversation", createdAt: at, updatedAt: at, mode, turns: [], slots: EMPTY_SLOTS, pending: [], draft: null, missionId: null };
}

// ---- Capability gaps ----------------------------------------------------------------------------

const PERSONAL_GAPS: { re: RegExp; gap: Gap }[] = [
  {
    re: /\b(financ\w*|money|budget|spending|savings|portfolio|invest\w*|bank|cash ?flow|taxes?)\b/i,
    gap: {
      what: "No authorized read-only source of your personal financial data is connected to missions, so Atlas can't analyse it.",
      proposal: "Add a read-only finance step: an n8n workflow that reads an export you choose (or a read-only connector), never moves money, and hands Atlas the figures with their source.",
    },
  },
  {
    re: /\b(jobs?|roles?|career|resume|cv|interview|hiring|openings?)\b/i,
    gap: {
      what: "Job search isn't a mission department yet. The Career Execution Agent n8n workflow exists, but missions can't call it.",
      proposal: "Add a Career department adapter to the orchestrator that calls the existing career-job start (3 a day cap) and reports ranked jobs with their source links.",
    },
  },
];

function gapsFor(domain: Domain | null, text: string, agents: AgentPick[], mode: MissionMode): Gap[] {
  const out: Gap[] = [];
  if (domain === "personal") for (const g of PERSONAL_GAPS) if (g.re.test(text)) out.push(g.gap);
  if (mode === "live")
    for (const a of agents.filter((x) => x.runs === "not-live"))
      out.push({ what: `${a.department} has no published n8n step for "${a.title}", so a live run reports "not run" for it.`, proposal: `Publish ${a.department}'s step in the mission orchestrator (Khaneil publishes), or send this mission as a dry run.` });
  return out;
}

// ---- Drafting -----------------------------------------------------------------------------------

const leadPerson = (agentId: string, index: ReferenceIndex) => {
  for (const d of DEPARTMENTS) for (const l of d.leads) if (l.agentId === agentId) return l.person;
  return index.agents.find((a) => a.id === agentId)?.name ?? agentId;
};

function picks(plan: MissionPlan, index: ReferenceIndex): AgentPick[] {
  return plan.tasks.map((t) => {
    const w = workKind(t.work);
    const runs: AgentPick["runs"] = t.kind === "approval_gate" || w?.local ? "atlas" : LIVE_WORK.has(t.work) ? (executionProviderOf(t.work) === "oracle" ? "oracle" : "n8n") : "not-live";
    return {
      taskKey: t.key,
      title: t.title,
      agentId: t.agentId,
      person: leadPerson(t.agentId, index),
      department: DEPARTMENTS.find((d) => d.id === t.department)?.name ?? t.department,
      work: t.work,
      runs,
      tools: allowedTools(t.work, t.agentId),
      maxCostUsd: t.maxCostUsd,
      dependsOn: t.dependsOn,
    };
  });
}

const STOP = new Set(["the", "a", "an", "and", "or", "for", "to", "of", "in", "on", "with", "my", "our", "me", "atlas", "please", "research", "find", "make"]);
const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)));

function related(objective: string, missions: MissionView[]) {
  const mine = words(objective);
  return missions
    .map((m) => ({ m, n: [...words(`${m.title} ${m.objective}`)].filter((w) => mine.has(w)).length }))
    .filter((x) => x.n >= 2)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3)
    .map(({ m }) => ({ id: m.id, code: m.code, title: m.title, state: m.state }));
}

/** Answers to "which part should agents work on", in words the planner's department rules match. */
export const FOCUS: Record<string, string> = {
  // Every reachable work kind by its own name, so a guess offered as a choice can be tapped.
  ...Object.fromEntries(Object.entries(WORK_PHRASE).map(([w, phrase]) => [labelOf(w), phrase])),
  "Market research": "market research",
  "Competitor research": "competitor analysis",
  "Customer requirements": "customer requirements",
  "Technical feasibility": "technical feasibility review",
  "Workflow health check": "workflow health monitoring",
  Pricing: "pricing",
};

/** The choices offered when Atlas can't tell what work a request needs. */
const DEFAULT_CHOICES = ["Market research", "Competitor research", "Customer requirements", "Technical feasibility", "Workflow health check", "Pricing"];

/** The words the planner sees: the objective plus any department focus Khaneil picked. */
const plannerText = (s: Slots) => (s.focus ? `${s.objective} (${s.focus})` : s.objective);

export type DraftResult = { ok: true; draft: MissionDraft } | { ok: false; questions: ClarifyingQuestion[]; text: string } | { ok: false; gaps: Gap[]; text: string };

export function draftMission(slots: Slots, ctx: Context): DraftResult {
  const objective = plannerText(slots);
  const qs: ClarifyingQuestion[] = [];
  if (slots.budgetUsd !== null && slots.budgetUsd > MISSION_LIMITS.maxMissionBudgetUsd)
    qs.push({ id: "budget", slot: "budget", text: `One mission can spend at most $${MISSION_LIMITS.maxMissionBudgetUsd}. What budget should it have?`, options: ["$1", "$3", `$${MISSION_LIMITS.maxMissionBudgetUsd}`] });
  if (slots.deadline && Date.parse(slots.deadline) <= ctx.now) qs.push({ id: "deadline", slot: "deadline", text: "That deadline has passed. When do you need it?", options: ["Tomorrow", "In 3 days", "End of week"] });
  if (words(slots.objective).size < 2) qs.push({ id: "objective", slot: "objective", text: "What outcome do you want, in a sentence? For example: research competitors for a reporting tool for small agencies.", options: [] });
  if (qs.length) return { ok: false, questions: qs.slice(0, 2), text: "Before I plan this, one thing:" };

  // Personal outcomes have no department yet: say so honestly instead of planning business work.
  if (slots.domain === "personal") {
    const gaps = gapsFor("personal", objective, [], "dry_run");
    if (gaps.length) return { ok: false, gaps, text: "Atlas can't do this yet with what it's authorized to use. Here's what's missing and what would close the gap:" };
  }

  const req = validateMissionRequest(
    {
      objective,
      mode: "dry_run",
      ...(slots.budgetUsd ? { budgetUsd: slots.budgetUsd } : {}),
      ...(slots.deadline ? { deadline: slots.deadline } : {}),
      constraints: slots.constraints,
      deliverables: slots.deliverables,
    },
    ctx.now,
  );
  if (!req.ok) return { ok: false, questions: [{ id: "objective", slot: "objective", text: req.problems[0], options: [] }], text: "Before I plan this, one thing:" };
  const planned = planMission(req.value);
  if (!planned.ok) {
    // The planner's words didn't match: read what the request means in everyday words.
    if (!slots.understood) {
      const u = understand(objective);
      if (u.confident && u.work.length) {
        const r = draftMission({ ...slots, focus: [slots.focus, focusFor(u.work)].filter(Boolean).join(", "), understood: true }, ctx);
        return r.ok ? { ok: true, draft: { ...r.draft, understoodAs: u.reads } } : r;
      }
      if (u.work.length)
        return {
          ok: false,
          questions: [{ id: "department", slot: "department", text: `Did you mean ${u.reads.join(" or ")}? Tap one, or say it another way.`, options: [...u.work.map(labelOf), ...DEFAULT_CHOICES.filter((c) => !u.work.some((w) => FOCUS[c] === WORK_PHRASE[w]))].slice(0, 6) }],
          text: "I'm not sure what work that needs yet.",
        };
    }
    return {
      ok: false,
      questions: [{ id: "department", slot: "department", text: "Which part should agents work on? Tap one, or say what you want in other words.", options: DEFAULT_CHOICES }],
      text: "I'm not sure what work that needs yet.",
    };
  }
  const { plan, heldForOwner } = planned.value;
  const agents = picks(plan, ctx.index);
  const a = AUTONOMY[ctx.settings.level];
  const allLive = agents.every((x) => x.runs !== "not-live");
  const mode: MissionMode = slots.mode ?? (a.canLive && ctx.site.live && allLive ? "live" : "dry_run");
  const budgetUsd = slots.budgetUsd ?? Math.min(req.value.budgetUsd, Math.max(ctx.settings.budgetCeilingUsd, Math.ceil(plan.estimatedCostUsd * 2) / 2));
  const check = checkSend({
    settings: ctx.settings,
    mode,
    budgetUsd,
    estimatedCostUsd: plan.estimatedCostUsd,
    tasks: plan.tasks.length,
    deadline: req.value.deadline,
    now: ctx.now,
    site: ctx.site,
    notLive: agents.filter((x) => x.runs === "not-live").map((x) => x.title),
  });
  const n = plan.tasks.length;
  const risk = heldForOwner.length ? "high" : plan.risk.level;
  return {
    ok: true,
    draft: {
      objective,
      title: req.value.title,
      domain: slots.domain,
      mode,
      budgetUsd,
      deadline: req.value.deadline,
      constraints: req.value.constraints,
      deliverables: req.value.deliverables,
      desiredOutcome: req.value.desiredOutcome,
      plan,
      held: heldForOwner.map((h) => SENSITIVE_ACTIONS[h].label),
      agents,
      gaps: gapsFor(slots.domain, objective, agents, mode),
      complexity: n <= 4 ? "simple" : n <= 8 ? "moderate" : "complex",
      risk,
      related: related(objective, ctx.missions),
      check,
    },
  };
}

// ---- Monitor ------------------------------------------------------------------------------------

function missionLine(m: MissionView): string {
  const p = m.progress;
  return `${m.code} ${m.title}: ${m.state.toLowerCase().replace(/_/g, " ")}, ${p.done}/${p.total} steps${p.blocked ? `, ${p.blocked} blocked` : ""}${p.awaitingApproval ? `, ${p.awaitingApproval} waiting for you` : ""}${m.mode === "dry_run" ? " (dry run)" : ` ($${m.spentUsd.toFixed(2)} of $${m.budgetUsd.toFixed(2)})`}.`;
}

function monitor(conv: Conversation, ctx: Context, focus: Reference[]): Reply {
  if (!ctx.site.reachable) return { kind: "note", text: "Missions are followed from the hosted Atlas web page; I can't read them from here." };
  const named = focus.filter((r) => r.kind === "mission").map((r) => r.id);
  const ids = named.length ? named : conv.missionId ? [conv.missionId] : ctx.missions.filter((m) => !TERMINAL_MISSION_STATES.has(m.state)).map((m) => m.id);
  const list = ids.map((id) => ctx.missions.find((m) => m.id === id)).filter((m): m is MissionView => !!m);
  if (!list.length) return { kind: "monitor", text: "No open missions right now.", missionIds: [], action: null };
  const stop = ctx.site.emergencyStop ? ` Emergency stop is on: ${ctx.site.emergencyStop}.` : "";
  return { kind: "monitor", text: list.map(missionLine).join(" ") + stop, missionIds: list.map((m) => m.id), action: null };
}

// ---- One turn -----------------------------------------------------------------------------------

function answerPending(slots: Slots, q: ClarifyingQuestion, text: string, intent: ExtractedIntent, ctx: Context): Slots {
  switch (q.slot) {
    case "budget":
      return { ...slots, budgetUsd: budgetOf(text.startsWith("$") ? text : `$${text.replace(/[^0-9.]/g, "")}`)?.usd ?? slots.budgetUsd };
    case "deadline":
      return { ...slots, deadline: deadlineOf(`by ${text}`, ctx.now)?.at ?? deadlineOf(text, ctx.now)?.at ?? slots.deadline };
    case "department":
      return { ...slots, focus: FOCUS[text.trim()] ?? text };
    case "objective":
      return { ...slots, objective: slots.objective && words(slots.objective).size >= 2 ? `${slots.objective} ${intent.objective}` : intent.objective, domain: slots.domain ?? intent.domain };
    default:
      return slots;
  }
}

function mergeSlots(slots: Slots, i: ExtractedIntent, fresh: boolean): Slots {
  const base = fresh ? EMPTY_SLOTS : slots;
  return {
    ...base,
    objective: i.objective || base.objective,
    domain: i.domain ?? base.domain,
    budgetUsd: i.budgetUsd ?? base.budgetUsd,
    deadline: i.deadline ?? base.deadline,
    deliverables: [...new Set([...base.deliverables, ...i.deliverables])],
    constraints: [...new Set([...base.constraints, ...i.constraints])],
  };
}

const titleOf = (text: string) => (text.length > 60 ? `${text.slice(0, 57)}…` : text);

/** Khaneil's message in, the conversation with Atlas's reply out. Pure: same input, same output. */
export function respond(conv: Conversation, text: string, picked: Mode, ctx: Context): Conversation {
  const at = new Date(ctx.now).toISOString();
  const { intent } = interpretMessage(text, picked, ctx.now, ctx.index);
  const you: Turn = { at, from: "Khaneil", mode: picked, text: intent.text, intent };
  let slots = conv.slots;
  let pending: ClarifyingQuestion[] = [];
  let draft = conv.draft;
  let reply: Reply;
  const f = intent.followUp;

  const replan = (s: Slots): Reply => {
    const r = draftMission(s, ctx);
    if (r.ok) {
      draft = r.draft;
      const d = r.draft;
      return { kind: "plan", text: planText(d, d.understoodAs?.length ? `I read that as ${d.understoodAs.join(" and ")}. ` : ""), draft: d };
    }
    if ("questions" in r) {
      pending = r.questions;
      return { kind: "clarify", text: r.text, questions: r.questions };
    }
    draft = null;
    return { kind: "gap", text: r.text, gaps: r.gaps };
  };

  if (conv.pending.length && !f) {
    // An answer to the question Atlas asked: fill that slot and try again.
    slots = answerPending(slots, conv.pending[0], intent.text, intent, ctx);
    const rest = conv.pending.slice(1);
    if (rest.length) {
      pending = rest;
      reply = { kind: "clarify", text: "Thanks. And:", questions: rest };
    } else reply = replan(slots);
  } else if (f && (f.kind === "status" || ((f.kind === "cancel" || f.kind === "pause" || f.kind === "resume") && conv.missionId))) {
    reply = f.kind === "status" ? monitor(conv, ctx, intent.references) : { kind: "monitor", text: `Press ${f.kind[0].toUpperCase()}${f.kind.slice(1)} to ${f.kind} the mission. The engine checks it first.`, missionIds: [conv.missionId!], action: { kind: f.kind, missionId: conv.missionId! } };
  } else if (f && f.kind === "cancel" && !conv.missionId) {
    draft = null;
    reply = { kind: "note", text: "Dropped the draft. Nothing was sent." };
  } else if (f && conv.draft && !conv.missionId && (f.kind === "budget" || f.kind === "cheaper" || f.kind === "live" || f.kind === "dry_run")) {
    if (f.kind === "budget") slots = { ...slots, budgetUsd: f.usd };
    if (f.kind === "cheaper") slots = { ...slots, budgetUsd: Math.max(0.5, Math.round(conv.draft.plan.estimatedCostUsd * 100) / 100) };
    if (f.kind === "live") slots = { ...slots, mode: "live" };
    if (f.kind === "dry_run") slots = { ...slots, mode: "dry_run" };
    reply = replan(slots);
  } else if (f && conv.missionId) {
    reply = { kind: "note", text: "That mission is already sent; its plan and budget are fixed by your approval. Start a new conversation to change them." };
  } else if (intent.ambiguous.length) {
    const a = intent.ambiguous[0];
    slots = mergeSlots(slots, intent, !conv.draft);
    pending = [{ id: "reference", slot: "reference", text: `Which one do you mean by "${a.matched}"?`, options: a.options.map((o) => o.label) }];
    reply = { kind: "clarify", text: "Quick check:", questions: pending };
  } else {
    const mode = intent.mode;
    if (mode === "monitor") reply = monitor(conv, ctx, intent.references);
    else if (mode === "ask") {
      if (!ctx.state) reply = { kind: "note", text: "Atlas is still reading its sources. Ask again in a moment." };
      else {
        const p = buildExecutivePlan(intent.text, ctx.state, ctx.now);
        reply =
          p.kind === "answer"
            ? { kind: "answer", text: `${p.intentLabel}, from ${p.context.length} Atlas sources. No model was used.`, findings: p.findings }
            : { kind: "note", text: `That needs agents to do work. Switch to ${MODE_LABEL.research} or ${MODE_LABEL.execute} and I'll draft a mission plan.` };
      }
    } else if (!AUTONOMY[ctx.settings.level].canPlan) {
      reply = { kind: "note", text: `Autonomy is ${AUTONOMY[ctx.settings.level].label}, so I only advise. Raise it to Planning to draft missions.` };
    } else {
      // A new objective starts fresh slots; a refinement of an unsent draft adds to them.
      const fresh = !conv.draft || !!conv.missionId || intent.objective.length > 40;
      slots = mergeSlots(slots, intent, fresh);
      if (mode === "strategize" && !slots.mode) slots = { ...slots, mode: "dry_run" };
      reply = replan(slots);
    }
  }

  const atlas: Turn = { at, from: "Atlas", mode: picked, text: reply.text, reply };
  const turns = [...conv.turns, you, atlas].slice(-MAX_TURNS);
  return {
    ...conv,
    title: conv.turns.length ? conv.title : titleOf(intent.text),
    updatedAt: at,
    mode: picked,
    turns,
    slots,
    pending,
    draft,
  };
}

const planText = (d: MissionDraft, lead: string) =>
  `${lead}Here's the plan: ${d.agents.length} steps across ${new Set(d.agents.map((x) => x.department)).size} departments, estimated $${d.plan.estimatedCostUsd.toFixed(2)}, ${d.mode === "live" ? "live" : "dry run"}.`;

/** Asking for Atlas's AI reading: the last reply asked which department because the words matched nothing. */
export const needsReading = (c: Conversation): boolean => !c.missionId && c.pending[0]?.slot === "department" && !c.slots.focus;

/**
 * Claude's reading of the request (server/missions/understandModel.ts, Khaneil's Dec 22 pick): the work it
 * named becomes the planner's own words on the objective, and Atlas answers with the plan in a new turn.
 * Unknown work, a changed conversation or a plan the rules refuse leave the question standing.
 */
export function applyReading(conv: Conversation, work: readonly string[], ctx: Context): Conversation {
  const focus = focusFor(work);
  if (!needsReading(conv) || !focus) return conv;
  const r = draftMission({ ...conv.slots, focus, understood: true }, ctx);
  if (!r.ok) return conv;
  const reads = work.filter((w) => WORK_PHRASE[w]).map((w) => labelOf(w).toLowerCase());
  const draft: MissionDraft = { ...r.draft, understoodAs: reads };
  const at = new Date(ctx.now).toISOString();
  const reply: Reply = { kind: "plan", text: planText(draft, `Claude read that as ${reads.join(" and ")}. `), draft };
  return { ...conv, updatedAt: at, slots: { ...conv.slots, focus }, pending: [], draft, turns: [...conv.turns, { at, from: "Atlas" as const, mode: conv.mode, text: reply.text, reply }].slice(-MAX_TURNS) };
}

/** The exact body Mission Control posts to /api/missions/missions. The engine re-validates and re-plans it. */
/** The engine request for a draft. `link` is the goal Khaneil picked, or his reason for none (UX-003). */
export function missionBody(d: MissionDraft, engineAutonomy: number, link: { goalCode: string } | { noGoalReason: string }) {
  return {
    objective: d.objective,
    title: d.title,
    mode: d.mode,
    budgetUsd: d.budgetUsd,
    autonomy: engineAutonomy,
    ...(d.deadline ? { deadline: d.deadline } : {}),
    ...(d.desiredOutcome ? { desiredOutcome: d.desiredOutcome } : {}),
    constraints: d.constraints,
    deliverables: d.deliverables,
    ...link,
  };
}

/** Recorded after the engine accepted the mission. */
export const markSent = (c: Conversation, missionId: string, at: string): Conversation => ({
  ...c,
  missionId,
  updatedAt: at,
  turns: [...c.turns, { at, from: "Atlas" as const, mode: c.mode, text: "Sent. The mission now waits for your approval.", reply: { kind: "monitor" as const, text: "Sent. The mission now waits for your approval.", missionIds: [missionId], action: null } }].slice(-MAX_TURNS),
});

/** Previous things Khaneil typed, newest first, for the up-arrow and the history list. */
export function commandHistory(convs: readonly Conversation[], cap = 30): string[] {
  const out: string[] = [];
  for (const c of [...convs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))
    for (const t of [...c.turns].reverse()) if (t.from === "Khaneil" && !out.includes(t.text)) out.push(t.text);
  return out.slice(0, cap);
}

// ---- Suggested missions -------------------------------------------------------------------------

export const SUGGESTIONS: Record<Mode, string[]> = {
  ask: ["Brief me on Atlas today.", "What's waiting for my approval?", "Investigate failed workflows."],
  research: ["Research the market and competitors for a reporting tool for small agencies, under $1.50.", "Analyse competitors and alternatives to a reporting tool for small agencies.", "Find and rank ten relevant AI engineering job opportunities."],
  strategize: ["Should Benjaire launch a reporting tool for small agencies? Compare options and pricing.", "Prepare a strategy meeting on Benjaire's product priorities."],
  execute: ["Research the market and draft customer requirements for a reporting tool for small agencies by Friday.", "Audit Atlas workflows and propose reliability improvements.", "Coordinate a feasibility review and pricing for a reporting tool for small agencies."],
  monitor: ["Status", "Any blocked missions?"],
};
