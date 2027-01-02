import { HOLDS_SLOT_SQL } from "../../src/missions/setAside";
import type { Db } from "../data/db";
import { MISSION_LIMITS, type MissionMode, type MissionState } from "../../src/missions/types";
import {
  nextProposal,
  planPrograms,
  programOf,
  PROGRAM_PREFIX,
  type ProgramCapability,
  type ProgramDecision,
  type ProgramMission,
} from "../../src/missions/programs";
import { createMission, MissionRefusal, recordMissionEvent, type Deps } from "./engine";
import { WORKER_OFFLINE_MS } from "../runtime/queue";

// ATLAS-CONT-001: the server half of continuous programs (src/missions/programs.ts decides). Runs on the
// mission heartbeat after tickAll, only while ATLAS_PROGRAMS=on. It files at most one mission per beat
// through createMission, so the mission is planned, checked and waits for Khaneil's approval like any
// other. It never approves, starts, spends or grants anything.

export interface ProgramsEnv {
  /** Khaneil's switch for program proposals. Off unless exactly "on". */
  ATLAS_PROGRAMS?: string;
  ATLAS_CREW_RUNTIME?: string;
}

export const programsOn = (env: ProgramsEnv) => (env.ATLAS_PROGRAMS ?? "").trim().toLowerCase() === "on";

/** Who files program missions, as mission events and created_by show it. */
export const PROGRAM_ACTOR = "atlas-programs";

interface MissionRowLite {
  code: string;
  template: string | null;
  state: MissionState;
  mode: MissionMode;
  budget_usd: string | number;
  created_at: string | Date;
  correlation_id: string;
}

/** What the planner needs, read from live records. A read that fails leaves the capability out. */
export async function plannerInput(d: Deps, env: ProgramsEnv, now: number) {
  const db = d.db;
  const rows = await db.query<MissionRowLite>(
    `SELECT code, template, state, mode, budget_usd, created_at, correlation_id FROM atlas.missions
      WHERE created_at > $1 OR correlation_id LIKE $2 || '%' ORDER BY created_at DESC LIMIT 200`,
    [new Date(now - 30 * 86_400_000).toISOString(), PROGRAM_PREFIX],
  );
  const missions: ProgramMission[] = rows.map((r) => ({
    code: r.code,
    template: r.template,
    state: r.state,
    mode: r.mode,
    budgetUsd: Number(r.budget_usd) || 0,
    createdAt: new Date(r.created_at).getTime(),
    correlationId: r.correlation_id,
  }));
  const [{ n }] = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM atlas.missions WHERE ${HOLDS_SLOT_SQL}`,
  );
  const capabilities = new Set<ProgramCapability>();
  const workers = await db
    .query<{ last_heartbeat_at: string | Date; metrics: Record<string, unknown> | null; state: string }>(
      "SELECT last_heartbeat_at, metrics, state FROM atlas.runtime_workers ORDER BY last_heartbeat_at DESC LIMIT 5",
    )
    .catch(() => []);
  const fresh = workers.filter((w) => w.state === "running" && now - new Date(w.last_heartbeat_at).getTime() < WORKER_OFFLINE_MS);
  if (fresh.length) capabilities.add("cloud_worker");
  if (fresh.some((w) => Number(w.metrics?.crew_runtime) === 1) && (env.ATLAS_CREW_RUNTIME ?? "").trim().toLowerCase() === "on")
    capabilities.add("crew_runtime");
  const goals = new Map<string, { status: string }>();
  for (const g of await db.query<{ code: string; status: string }>("SELECT code, status FROM atlas.goals WHERE code IS NOT NULL").catch(() => []))
    goals.set(g.code, { status: g.status });
  return {
    now,
    stop: await d.stop(),
    live: !!d.live,
    capabilities,
    openMissions: n,
    maxOpenMissions: MISSION_LIMITS.maxActiveMissions,
    missions,
    goals,
  };
}

export async function programDecisions(d: Deps, env: ProgramsEnv, now: number): Promise<ProgramDecision[]> {
  return planPrograms(await plannerInput(d, env, now));
}

export type ProposalOutcome =
  | { filed: false; reason: string }
  | { filed: true; program: string; code: string; state: string; template: string; reason: string };

/** One heartbeat's program step. Files at most one mission; a duplicate or a refusal files nothing. */
export async function proposeProgramMission(d: Deps, env: ProgramsEnv, now: number): Promise<ProposalOutcome> {
  if (!programsOn(env)) return { filed: false, reason: "Programs are off (ATLAS_PROGRAMS)." };
  const decisions = await programDecisions(d, env, now);
  const p = nextProposal(decisions);
  if (!p) return { filed: false, reason: "No program is due." };
  const program = programOf(p.program)!;
  const input: Record<string, unknown> = {
    template: p.template,
    mode: p.mode,
    priority: "medium",
    constraints: [`Filed by the ${program.name} program: ${p.reason}`.slice(0, 300)],
  };
  if (p.goalCode) input.goalCode = p.goalCode;
  else input.noGoalReason = `it is a standing ${program.name} program mission (ATLAS-CONT-001).`;
  try {
    const m = await createMission(d, input, PROGRAM_ACTOR, { correlationId: p.correlationId });
    await recordMissionEvent(d.db, m.id, "program.proposed", PROGRAM_ACTOR, `${program.name}: ${p.reason}`.slice(0, 500));
    return { filed: true, program: p.program, code: m.code, state: m.state, template: p.template, reason: p.reason };
  } catch (e) {
    // Another beat filed the same slot first: the unique correlation id refused this one.
    if (/correlation_id|duplicate key|unique/i.test(String((e as Error)?.message))) return { filed: false, reason: "Already filed by another beat." };
    if (e instanceof MissionRefusal) return { filed: false, reason: e.message };
    throw e;
  }
}

/** Owner view: every program, its decision now, and its recent missions. Read-only. */
export async function programsStatus(d: Deps, env: ProgramsEnv, now: number) {
  const input = await plannerInput(d, env, now);
  const decisions = planPrograms(input);
  return {
    on: programsOn(env),
    capabilities: [...input.capabilities],
    programs: decisions.map((x) => {
      const p = programOf(x.program)!;
      return {
        id: p.id,
        name: p.name,
        purpose: p.purpose,
        lead: p.lead,
        agents: p.agents,
        serves: p.serves,
        deliverables: p.deliverables,
        evidence: p.evidence,
        weeklyBudgetUsd: p.weeklyBudgetUsd,
        decision: x,
        missions: input.missions
          .filter((m) => m.correlationId.startsWith(`${PROGRAM_PREFIX}${p.id}-`))
          .slice(0, 10)
          .map((m) => ({ code: m.code, template: m.template, state: m.state, mode: m.mode, createdAt: new Date(m.createdAt).toISOString() })),
      };
    }),
  };
}

export type { Db };
