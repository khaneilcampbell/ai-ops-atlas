import { emptyLedger, finish, forDay, providerResult, RETRY_DELAYS_MS, start, admit, type BudgetLedger } from "./budget";
import { levelCeiling, modelFor, type IntelligencePolicy } from "./policy";
import { buildRequest, parseSessionOutput, type Reasoner } from "./protocol";
import { proposeTask } from "./proposals";
import { assess, type Assessment } from "./relevance";
import { findOpportunities } from "./serendipity";
import {
  EMPTY_OUTCOME,
  NO_COST,
  type EncounterEvent,
  type GoalRef,
  type IntelligenceLevel,
  type IntelligenceParticipant,
  type IntelligenceSession,
  type KnowledgeItem,
  type MemoryUpdate,
  type Opportunity,
  type SessionCost,
  type SessionOutcome,
  type TaskProposal,
} from "./types";

/**
 * The Social Intelligence Engine: takes one encounter event at a time and decides, records and (when worth it) runs an
 * intelligence session. It owns no timers and no map: whoever delivers events (the app from the Living City timetable
 * today, a server route on a schedule in Phase 3) calls `processEvent`, and the state it returns is plain data that
 * can be saved anywhere.
 *
 * Guarantees, each with a test (engine.test.ts, acceptance.test.ts):
 *   - idempotent: an event id seen before does nothing;
 *   - no recursion: an event a session raised never starts a session;
 *   - real work first: an agent called to work is left out, and a session it is in yields at the next checkpoint,
 *     committing nothing;
 *   - bounded: concurrency, per-agent, cooldown and money limits from the budget gate; model levels only under the
 *     policy ceiling (off until the budget is raised); a failing provider opens the circuit and sessions fall back to
 *     level 1;
 *   - no duplicates: knowledge an agent already holds is not "new", an opportunity is never proposed twice, and a
 *     proposal has one open copy per opportunity (its dedupe key).
 */

export interface EngineState {
  version: 1;
  /** Event ids already processed, newest last (bounded). */
  seen: string[];
  ledger: BudgetLedger;
  sessions: IntelligenceSession[];
  opportunities: Opportunity[];
  proposals: TaskProposal[];
  memory: MemoryUpdate[];
  /** Knowledge fingerprints each agent holds, so relayed copies never count as new. */
  known: Record<string, string[]>;
}

export const SEEN_MAX = 1000;
export const SESSIONS_MAX = 300;
export const MEMORY_MAX = 1000;

export function emptyState(day: string): EngineState {
  return { version: 1, seen: [], ledger: emptyLedger(day), sessions: [], opportunities: [], proposals: [], memory: [], known: {} };
}

export type Stage = "retrieve" | "reason" | "synthesize" | "commit";

export interface EngineContext {
  participants: ReadonlyMap<string, IntelligenceParticipant>;
  knowledge: readonly KnowledgeItem[];
  goals: readonly GoalRef[];
  policy: IntelligencePolicy;
  now: number;
  /** yyyy-mm-dd in Atlas's time zone, for the daily budget. */
  day: string;
  /** Local hour 0-23, for quiet hours. */
  localHour: number;
  /** The model provider. Leave out while levels 2 and 3 are off. */
  reasoner?: Reasoner;
  /** Checked at each stage: the id of a participant who now has real work assigned, or null. */
  interrupted?: (stage: Stage, participants: readonly string[]) => string | null;
  sleep?: (ms: number) => Promise<void>;
}

export interface ProcessResult {
  state: EngineState;
  session: IntelligenceSession | null;
  duplicate: boolean;
}

const first = (ctx: EngineContext, id: string) => (ctx.participants.get(id)?.name ?? id).split(" ")[0];
const cap = <T,>(list: T[], max: number) => (list.length > max ? list.slice(list.length - max) : list);

function baseSession(event: EncounterEvent, a: Assessment, ctx: EngineContext, level: IntelligenceLevel): IntelligenceSession {
  const maxTurns = level >= 2 ? ctx.policy.maxTurns : 1;
  return {
    id: `si-${event.id}`,
    eventId: event.id,
    fingerprint: a.fingerprint,
    level,
    type: a.type,
    objective: a.objective,
    participants: a.present.length ? a.present : event.participants,
    location: event.location,
    title: event.title,
    status: "planned",
    reasons: [...a.reasons],
    goals: a.goals,
    context: a.pool.flatMap((i) => i.sources),
    maxTurns,
    turns: 0,
    tokenBudget: level >= 2 ? ctx.policy.sessionTokens : 0,
    usdBudget: level >= 2 ? ctx.policy.sessionUsd : 0,
    outcome: { ...EMPTY_OUTCOME },
    cost: { ...NO_COST },
    startedAt: ctx.now,
    endedAt: null,
    ...(event.fixture ? { fixture: true } : {}),
  };
}

function record(state: EngineState, session: IntelligenceSession, seen: string[]): EngineState {
  return { ...state, seen, sessions: cap([...state.sessions, session], SESSIONS_MAX) };
}

export async function processEvent(prev: EngineState, event: EncounterEvent, ctx: EngineContext): Promise<ProcessResult> {
  if (prev.seen.includes(event.id)) return { state: prev, session: null, duplicate: true };
  const seen = cap([...prev.seen, event.id], SEEN_MAX);
  let ledger = forDay(prev.ledger, ctx.day);
  const state = { ...prev, ledger };

  const ceiling = levelCeiling(ctx.policy, ctx.localHour);
  const a = assess({ event, participants: ctx.participants, knowledge: ctx.knowledge, goals: ctx.goals, known: prev.known, crossDepartment: ctx.policy.crossDepartment, opportunityDiscovery: ctx.policy.opportunityDiscovery, ceiling });
  if (!ctx.policy.enabled || ctx.policy.paused) a.reasons.push(ctx.policy.paused ? "Social intelligence is paused" : "Social intelligence is off");
  if (a.level === 0) {
    const s = { ...baseSession(event, a, ctx, 0), status: "skipped" as const, endedAt: ctx.now };
    return { state: record(state, s, seen), session: s, duplicate: false };
  }

  const maxUsd = a.level >= 2 ? ctx.policy.sessionUsd : 0;
  const gate = admit(ledger, ctx.policy, { level: a.level, participants: a.present, fingerprint: a.fingerprint, maxUsd, now: ctx.now });
  if (!gate.ok) {
    const s = { ...baseSession(event, a, ctx, 0), status: "skipped" as const, endedAt: ctx.now, reasons: [...a.reasons, gate.reason] };
    return { state: record(state, s, seen), session: s, duplicate: false };
  }
  const level = gate.level;
  const session = baseSession(event, a, ctx, level);
  session.reasons.push(...gate.notes);
  session.status = "running";
  ledger = start(ledger, session.id, a.present, a.fingerprint, ctx.now, level);

  const yieldNow = (stage: Stage): string | null => ctx.interrupted?.(stage, a.present) ?? null;
  const stop = (who: string, cost: SessionCost = NO_COST): ProcessResult => {
    const lastRun = { ...ledger.lastRun };
    // A yielded session never ran to the end, so its cooldown is lifted: the agents can pick it up next time.
    delete lastRun[a.fingerprint];
    const l = finish({ ...ledger, lastRun }, session.id, cost.usd);
    const s: IntelligenceSession = { ...session, status: "yielded", endedAt: ctx.now, cost, stopReason: `${first(ctx, who)} was called to real work, so the session stopped and saved nothing` };
    return { state: record({ ...state, ledger: l }, s, seen), session: s, duplicate: false };
  };

  // 1. Retrieve: the relevance gate already retrieved only authorized knowledge. Check for real work first.
  let who = yieldNow("retrieve");
  if (who) return stop(who);

  // 2. Level 1: deterministic exchange of verified references.
  const outcome: SessionOutcome = { ...EMPTY_OUTCOME, transfers: a.transfers, goals: a.goals };
  const learned = new Map<string, string[]>();
  for (const t of a.transfers) learned.set(t.to, [...(learned.get(t.to) ?? []), t.title]);
  outcome.insights = [...learned].map(([to, titles]) => `${first(ctx, to)} learned ${titles.length === 1 ? `"${titles[0]}"` : `${titles.length} verified findings`}`);
  const leadTitles = a.leads.map((id) => ctx.knowledge.find((k) => k.id === id)?.title ?? id);
  outcome.followUps = leadTitles.map((t) => `Verify before sharing: "${t}"`);
  const withheld = new Set(a.blocked.map((b) => b.itemId)).size;
  if (withheld) session.reasons.push(`${withheld} item${withheld === 1 ? "" : "s"} withheld (not authorized, quarantined or revoked)`);
  session.turns = 1;

  // 3. Levels 2 and 3: one bounded, validated model call. Off until the budget is raised.
  let cost: SessionCost = { ...NO_COST };
  const modelOpps: Opportunity[] = [];
  if (level >= 2) {
    if (!ctx.reasoner) {
      session.reasons.push("No model provider connected: knowledge exchange only");
    } else {
      const allowed = new Set(a.pool.map((i) => i.id));
      const req = buildRequest({
        sessionId: session.id,
        level: level as 2 | 3,
        type: a.type,
        objective: a.objective,
        maxTurns: session.maxTurns,
        tokenBudget: session.tokenBudget,
        participants: a.present.map((id) => ({ id, name: ctx.participants.get(id)?.name ?? id, role: ctx.participants.get(id)?.expertise[0] ?? "", items: a.pool.filter((i) => i.originAgent === id).map((i) => i.id) })),
        items: a.pool,
        goals: ctx.goals.filter((g) => a.goals.includes(g.id)).map((g) => ({ id: g.id, title: g.title })),
      });
      let answer: Awaited<ReturnType<Reasoner["reason"]>> | null = null;
      for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length && !answer; attempt++) {
        if (attempt > 0) await (ctx.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(RETRY_DELAYS_MS[attempt - 1]);
        try {
          answer = await ctx.reasoner.reason(req);
          ledger = providerResult(ledger, true, ctx.now);
        } catch {
          ledger = providerResult(ledger, false, ctx.now);
          if (ledger.breaker.openUntil !== null && ctx.now < ledger.breaker.openUntil) break;
        }
      }
      if (!answer) {
        session.reasons.push("Model provider unavailable: fell back to knowledge exchange");
      } else {
        cost = { inputTokens: answer.inputTokens, outputTokens: answer.outputTokens, usd: answer.usd, basis: answer.measured ? "measured" : "estimated", model: answer.model || modelFor(level, ctx.policy.modelPolicy) };
        session.turns = Math.min(session.maxTurns, session.turns + 1);
        if (answer.inputTokens + answer.outputTokens > session.tokenBudget) session.reasons.push("Model answer went over the session's token budget");
        const parsed = parseSessionOutput(answer.raw, allowed, level);
        if (!parsed.ok) {
          session.reasons.push(`Model answer refused (${parsed.errors[0]}): kept the knowledge exchange only`);
        } else {
          const o = parsed.output;
          outcome.insights.push(...o.insights.map((i) => `Hypothesis: ${i.text}`));
          outcome.problems.push(...o.problems);
          outcome.recommendations.push(...o.recommendations);
          outcome.disagreements.push(...o.disagreements);
          outcome.followUps.push(...o.followUps);
          for (const m of o.opportunities) {
            const ev = a.pool.filter((i) => m.evidence.includes(i.id));
            modelOpps.push({
              id: `opp-m-${session.id}-${modelOpps.length}`,
              fingerprint: `m${session.fingerprint}-${modelOpps.length}`,
              kind: m.kind,
              title: m.title,
              summary: m.summary,
              evidence: ev.map((i) => i.id),
              contributors: [...new Set(ev.map((i) => i.originAgent))],
              departments: [...new Set(ev.map((i) => i.department).filter((d): d is NonNullable<typeof d> => !!d))],
              goals: a.goals,
              // Model text is a hypothesis however good its evidence; Khaneil decides.
              status: "hypothesis",
              score: { alignment: 0.5, evidence: ev.length ? ev.reduce((s, i) => s + i.confidence, 0) / ev.length : 0, impact: 0.5, feasibility: 0.5, cost: 0.4, risk: 0.4, novelty: 1, humanInvolvement: 0.5, total: 0.5 },
              nextActions: ["Check the cited findings", "Accept or dismiss"],
              sessionId: session.id,
              origin: "model",
              createdAt: ctx.now,
            });
          }
        }
      }
    }
  }
  who = yieldNow("synthesize");
  if (who) return stop(who, cost);

  // 4. Serendipity over the session's pooled, authorized knowledge: at most one opportunity, never a repeat.
  const names = new Map([...ctx.participants].map(([id, p]) => [id, p.name]));
  const existing = new Set(state.opportunities.map((o) => o.fingerprint));
  const found = ctx.policy.opportunityDiscovery ? findOpportunities({ items: a.pool, goals: ctx.goals, existing, names, sessionId: session.id, now: ctx.now }) : [];
  const opportunities = [...found, ...modelOpps].map((o) => (event.fixture ? { ...o, fixture: true } : o));
  const people = a.present.map((id) => ctx.participants.get(id)!).filter(Boolean);
  const openKeys = new Set(state.proposals.map((p) => p.dedupeKey));
  const proposals: TaskProposal[] = [];
  for (const o of opportunities) {
    const p = proposeTask(o, people, ctx.now);
    if (p && !openKeys.has(p.dedupeKey)) {
      proposals.push(event.fixture ? { ...p, fixture: true } : p);
      openKeys.add(p.dedupeKey);
    }
  }
  outcome.opportunities = opportunities.map((o) => o.id);
  outcome.proposals = proposals.map((p) => p.id);
  if (opportunities.length) outcome.goals = [...new Set([...outcome.goals, ...opportunities.flatMap((o) => o.goals)])];

  who = yieldNow("commit");
  if (who) return stop(who, cost);

  // 5. Commit: what each agent now holds, memory pointers (by reference, never the transcript), metrics.
  const known = { ...state.known };
  for (const t of a.transfers) {
    known[t.to] = [...new Set([...(known[t.to] ?? []), t.fingerprint])];
    known[t.from] = [...new Set([...(known[t.from] ?? []), t.fingerprint])];
  }
  const memory: MemoryUpdate[] = ctx.policy.autoConsolidate
    ? [
        ...a.transfers.map((t): MemoryUpdate => ({ agentId: t.to, kind: "learned", itemId: t.itemId, sessionId: session.id, note: `Learned "${t.title}" from ${first(ctx, t.from)}` })),
        ...[...new Map(a.transfers.map((t) => [`${t.from}:${t.itemId}`, t])).values()].map((t): MemoryUpdate => ({ agentId: t.from, kind: "contributed", itemId: t.itemId, sessionId: session.id, note: `Shared "${t.title}"` })),
      ]
    : [];
  ledger = finish(ledger, session.id, cost.usd);
  const done: IntelligenceSession = { ...session, status: "completed", outcome, cost, endedAt: ctx.now };
  return {
    state: {
      ...state,
      seen,
      ledger,
      known,
      sessions: cap([...state.sessions, done], SESSIONS_MAX),
      opportunities: [...state.opportunities, ...opportunities],
      proposals: [...state.proposals, ...proposals],
      memory: cap([...state.memory, ...memory], MEMORY_MAX),
    },
    session: done,
    duplicate: false,
  };
}

/** Emergency pause: every running session is cancelled and its slot freed. */
export function cancelRunning(state: EngineState, now: number, reason: string): EngineState {
  let ledger = state.ledger;
  const sessions = state.sessions.map((s) => {
    if (s.status !== "running" && s.status !== "planned") return s;
    ledger = finish(ledger, s.id, s.cost.usd);
    return { ...s, status: "cancelled" as const, endedAt: now, stopReason: reason };
  });
  return { ...state, sessions, ledger };
}

/** Khaneil's decision on an opportunity. Dismissed and archived ones keep their fingerprint so they never come back. */
export function decideOpportunity(state: EngineState, id: string, decision: "accepted" | "dismissed" | "archived"): EngineState {
  return { ...state, opportunities: state.opportunities.map((o) => (o.id === id ? { ...o, status: decision } : o)) };
}
