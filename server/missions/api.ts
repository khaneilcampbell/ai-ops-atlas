// Organizational mission routes. Dry runs, and live missions once Khaneil switches them on.
//
//   /api/missions/*           Khaneil, through Cloudflare Access (checked by the middleware)
//     GET  overview           the latest missions with their tasks and progress
//     GET  <id>               one mission, its events and its department handoffs
//     GET  <id>/receipt       its Mission Receipt: outcome, actions, evidence, problems, cost, impact (read-only)
//     POST missions           {objective, template?, title?, priority?, budgetUsd?, deadline?, autonomy?, constraints?, deliverables?}
//     POST <id>/start | pause | resume | cancel | accept | close-partial | advance
//     POST <id>/tasks/<taskId>/retry   {reassignTo?, note?}
//     POST tick               reconcile open missions (approvals, time limits, emergency stop)
//     GET  decisions          decision proposals, waiting ones first (server/decisions/engine.ts)
//     GET  decisions/<id>     one proposal with its full history
//     POST decisions          {proposal}: draft a proposal (normally the proposing agent's engine does)
//     POST decisions/<id>/submit | revise {proposal} | decide {verdict, note?, conditions?, deferDays?}
//     POST decisions/<id>/actions/<key>/send  {content, prBody?}: send one approved action, once
//     POST decisions/verify: check reported actions on GitHub now (the tick also does this)
//     GET|POST accountability/...  reviews, goal links and queues (server/accountability/routes.ts)
//     GET  evolve/baseline     the ATLAS-EVOLVE-001 improvement baseline (server/evolve/baseline.ts, read only)
//   /api/hooks/decision-action  n8n's report for a sent action, same key as mission-message
//
// Approvals are decided where every Atlas approval is: the Task Center (/api/data/approvals/<id>/decision).
//   /api/hooks/mission-message   n8n, with ATLAS_MISSION_CALLBACK_TOKEN (forHook below)
//   /api/hooks/mission-tick      a schedule's reconciliation pass, same key or the tick-only
//                                ATLAS_MISSION_TICK_TOKEN the GitHub timer holds (forHook "tick")

import { isUuid } from "../../src/data/records";
import { accountabilityRoute } from "../accountability/routes";
import { evolveBaselineReport } from "../evolve/baseline";
import { MISSION_CHANGES, noteChange } from "../changes";
import {
  connectionStringOf,
  DbUnavailable,
  TICK_TIMEOUT_MS,
  withDb,
  type Db,
  type DbEnv,
} from "../data/db";
import { reply } from "../http";
import { bearerOk, type D1 } from "../live";
import { ceilingOrRefusal, stopRefusal } from "../opsControl";
import { loadRoster, type RosterEnv } from "../executive/roster";
import type { OutputsEnv } from "../outputs";
import { fileMissionReport } from "./libraryFiling";
import {
  acceptMission,
  advance,
  cancelMission,
  closePartial,
  createMission,
  missionEvents,
  missionDeliverables,
  missionReceiptOf,
  missionHandoffs,
  missionLearning,
  MissionRefusal,
  missionView,
  overview,
  pauseMission,
  scheduleMission,
  unscheduleMission,
  resumeMission,
  retryTask,
  startMission,
  tickAll,
  receiveMessage,
  recordMissionEvent,
  setFreeAiOnly,
  type Deps,
  type MissionAdapter,
} from "./engine";
import { missionAdapter, missionsLive, type MissionN8nEnv } from "./n8nAdapter";
import { routedAdapter, runtimeConfigured, workerOnline, type RuntimeEnv } from "../runtime/queue";
import { suggestPlan, suggestionEvent, type DirectorPlanEnv, type SuggestionResult } from "./directorPlanner";
import { withSuggestion } from "../../src/missions/modelPlan";
import { parseUnderstandBody, readRequest, type ModelReading } from "./understandModel";
import type { ClaudeEnv } from "../intelligence/claude";
import { isOwnerVerdict } from "../../src/decisions/lifecycle";
import {
  createProposal,
  decide,
  DecisionRefusal,
  getDecision,
  listDecisions,
  OWNER,
  reconcile,
  reviseProposal,
  submitProposal,
} from "../decisions/engine";
import { actionsFor, authorizeApproved, receiveActionResult, sendAction, type ActionAdapter } from "../decisions/actions";
import { verifyPending } from "../decisions/verify";
import type { GithubReadEnv } from "../engineering/github";
import { decisionActionAdapter, type DecisionN8nEnv } from "../decisions/n8nAdapter";
import type { MissionRequest } from "../../src/missions/types";
import { parseMessage } from "../../src/missions/protocol";
import { proposeProgramMission, programsStatus, type ProgramsEnv } from "./programs";
import { dailyBrief } from "./brief";
import { runDailyAssessment, type DailyEnv } from "../executive/dailyAssessment";
import { fromMissionMessage } from "../../src/observability/sources";
import { linkFrom } from "../../src/observability/traceContext";
import { observe, type LangfuseEnv } from "../observability/langfuse";

export interface MissionEnv extends DbEnv, RosterEnv, MissionN8nEnv, DirectorPlanEnv, DecisionN8nEnv, GithubReadEnv, RuntimeEnv, LangfuseEnv, ProgramsEnv, DailyEnv, ClaudeEnv, OutputsEnv {
  LIVE?: D1;
  /** The Mac app's website sync key (server/live.ts); it may read the missions overview, nothing else. */
  USAGE_SYNC_TOKEN?: string;
}

export interface Seams {
  db?: Db;
  roster?: Deps["roster"];
  stop?: Deps["stop"];
  ceiling?: Deps["ceiling"];
  now?: () => number;
  adapter?: MissionAdapter;
  live?: boolean;
  /** Where approved decision actions are sent (server/decisions/n8nAdapter.ts); tests replace it. */
  actionAdapter?: ActionAdapter;
  /** GitHub reads for verifying decision actions (server/decisions/verify.ts); tests replace it. */
  githubFetch?: typeof fetch;
  /** The live feed change notices go to (server/changes.ts); tests pass a fake, the site uses env.LIVE. */
  changes?: D1;
  /** Ask Atlas's AI fallback (understandModel.ts); tests replace it. */
  understand?: (text: string) => Promise<ModelReading>;
  /** The Director's planning call (directorPlanner.ts); tests replace it. */
  suggest?: (objective: string) => Promise<SuggestionResult>;
  /** Pages' waitUntil: the redacted telemetry copy (server/observability/langfuse.ts) is sent after the reply. */
  waitUntil?: (p: Promise<unknown>) => void;
  /** Where the telemetry copy is sent; tests replace it. */
  telemetryFetch?: typeof fetch;
  /** Files an accepted live mission's report in the Intelligence Library (libraryFiling.ts); tests replace it. */
  fileReport?: typeof fileMissionReport;
}

const MAX_BODY = 8_000;

async function readJson(
  req: Request,
): Promise<
  { ok: true; value: Record<string, unknown> } | { ok: false; res: Response }
> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY)
    return { ok: false, res: reply(413, { message: "Payload too large." }) };
  const text = await req.text();
  if (text.length > MAX_BODY)
    return { ok: false, res: reply(413, { message: "Payload too large." }) };
  if (!text.trim()) return { ok: true, value: {} };
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v)
      ? { ok: true, value: v }
      : {
          ok: false,
          res: reply(400, { message: "Body must be a JSON object." }),
        };
  } catch {
    return { ok: false, res: reply(400, { message: "Body isn't JSON." }) };
  }
}

/** Engine dependencies for one request (also used by the cloud runtime routes, server/runtime/api.ts). */
export async function withDeps<T>(
  env: MissionEnv,
  seams: Seams,
  fn: (d: Deps, names: Map<string, string>) => Promise<T>,
  timeoutMs?: number,
): Promise<T> {
  let names = new Map<string, string>();
  const roster: Deps["roster"] =
    seams.roster ??
    (async () => {
      const r = await loadRoster(env);
      names = r.names;
      return r.roster;
    });
  // Fails closed: without the stop switch's database, nothing runs.
  const stop: Deps["stop"] =
    seams.stop ??
    (async () =>
      env.LIVE
        ? stopRefusal(env.LIVE)
        : "The emergency stop state can't be read (LIVE isn't bound), so nothing runs.");
  // Work for the cloud runtime (Oracle worker) is routed to its queue only while a worker is online.
  const adapterFor = async (db: Db): Promise<MissionAdapter> => {
    if (seams.adapter) return seams.adapter;
    const configured = runtimeConfigured(env);
    const online = configured ? await workerOnline(db, seams.now ? seams.now() : Date.now()).catch(() => false) : false;
    return routedAdapter(missionAdapter(env), { configured, online, db, ...(seams.now ? { now: seams.now } : {}) });
  };
  const build = async (db: Db): Promise<Deps> => ({
    db,
    roster,
    stop,
    adapter: await adapterFor(db),
    live: seams.live ?? missionsLive(env),
    // Khaneil's autonomy ceiling on the site. Fails closed for live work when LIVE can't be read.
    ceiling: seams.ceiling ?? (() => ceilingOrRefusal(env.LIVE)),
    ...(seams.now ? { now: seams.now } : {}),
  });
  if (seams.db) return fn(await build(seams.db), names);
  if (!connectionStringOf(env))
    throw new DbUnavailable(
      "The Atlas database isn't set up on the site (ATLAS_DB).",
    );
  return withDb(env, async (db) => fn(await build(db), names), timeoutMs);
}

export function failure(e: unknown): Response {
  if (e instanceof DecisionRefusal)
    return reply(e.status, { message: e.message, ...(e.problems.length ? { problems: e.problems } : {}) });
  if (e instanceof MissionRefusal)
    return reply(e.status, { message: e.message });
  if (e instanceof DbUnavailable) return reply(503, { message: e.message });
  const msg = e instanceof Error ? e.message : String(e);
  if (/permission denied for (table|sequence) (decision_events|mission_actions|action_verifications|decision_code_seq)/i.test(msg))
    return reply(503, {
      message:
        "The site's database login can't use the decision tables yet (grant atlas_app access, as the end of db/migrations/0017_decisions_actions.sql does).",
    });
  if (
    /decision_events|mission_actions|decision_code_seq|column "(kind|state|plan_hash)" .*decisions/i.test(msg)
  )
    return reply(503, {
      message:
        "The decision tables aren't in the database yet (apply db/migrations/0017_decisions_actions.sql).",
    });
  if (
    /missions|mission_tasks|relation .* does not exist|column .* does not exist/i.test(
      msg,
    )
  )
    return reply(503, {
      message:
        "The mission tables aren't in the database yet (apply db/migrations/0005_missions.sql).",
    });
  throw e;
}

const nowMs = (d: Deps) => (d.now ? d.now() : Date.now());

const str = (v: unknown, max: number) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;

/** Khaneil's mission routes. A write that succeeds adds a change notice to the live feed (AGDC-001). */
export async function forOwner(req: Request, env: MissionEnv, path: string, seams: Seams = {}): Promise<Response> {
  const res = await ownerRoute(req, env, path, seams);
  // Reading a request changes nothing, so it tells no other view to refresh.
  if (req.method === "POST" && path !== "understand" && res.status < 400) await noteChange(seams.changes ?? env.LIVE, MISSION_CHANGES, "missions.owner");
  return res;
}

async function ownerRoute(
  req: Request,
  env: MissionEnv,
  path: string,
  seams: Seams = {},
): Promise<Response> {
  const owner = (
    req.headers.get("cf-access-authenticated-user-email") ?? "Khaneil"
  ).slice(0, 120);
  const parts = path.split("/").filter(Boolean);
  try {
    if (req.method === "GET") {
      if (path === "overview")
        return reply(
          200,
          await withDeps(
            env,
            seams,
            async (d, names) => (
              await d.roster().catch(() => []),
              overview(d, names)
            ),
          ),
        );
      if (path === "learning") return reply(200, await withDeps(env, seams, (d) => missionLearning(d.db)));
      // ATLAS-CONT-001: continuous programs and the daily executive brief (owner, read-only).
      if (path === "programs") return reply(200, await withDeps(env, seams, (d) => programsStatus(d, env, nowMs(d))));
      if (path === "brief") return reply(200, await withDeps(env, seams, (d) => dailyBrief(d.db, nowMs(d))));
      if (parts[0] === "accountability") return await withDeps(env, seams, (d) => accountabilityRoute(d.db, "GET", parts, {}, d.roster));
      // ATLAS-EVOLVE-001: the continuous improvement baseline, derived on read (read only, 8 queries).
      if (path === "evolve/baseline") return reply(200, await withDeps(env, seams, (d) => evolveBaselineReport(d.db)));
      if (path === "decisions")
        return reply(200, {
          decisions: await withDeps(env, seams, async (d) => {
            await reconcile(d.db, nowMs(d));
            await authorizeApproved(d.db, nowMs(d));
            return listDecisions(d.db);
          }),
        });
      if (parts.length === 2 && parts[0] === "decisions" && isUuid(parts[1]))
        return reply(
          200,
          await withDeps(env, seams, async (d) => ({ ...(await getDecision(d.db, parts[1].toLowerCase())), actions: await actionsFor(d.db, parts[1].toLowerCase()) })),
        );
      // ATLAS-PRODUCT-001: the Mission Receipt, derived on read from the mission's own records (read-only).
      if (parts.length === 2 && isUuid(parts[0]) && parts[1] === "receipt") {
        const id = parts[0].toLowerCase();
        return reply(
          200,
          await withDeps(env, seams, async (d, names) => {
            await d.roster().catch(() => []);
            return missionReceiptOf(d.db, id, names);
          }),
        );
      }
      if (parts.length === 1 && isUuid(parts[0])) {
        const id = parts[0].toLowerCase();
        return reply(
          200,
          await withDeps(env, seams, async (d, names) => {
            await d.roster().catch(() => []);
            return {
              mission: await missionView(d.db, id, names),
              events: await missionEvents(d.db, id),
              handoffs: await missionHandoffs(d.db, id),
              deliverables: await missionDeliverables(d.db, id),
            };
          }),
        );
      }
      return reply(404, { message: "No such mission route." });
    }
    if (req.method !== "POST")
      return reply(405, { message: "Use GET or POST." });
    const body = await readJson(req);
    if (!body.ok) return body.res;
    if (path === "understand") {
      // Ask Atlas's AI fallback: names department work for a request the word rules can't read. Spends
      // through the gateway (Yusuf's share); plans and sends nothing.
      const t = parseUnderstandBody(body.value);
      if (!t.ok) return reply(400, { message: t.error });
      return reply(200, await (seams.understand ?? ((x: string) => readRequest(env, x, `ask-${crypto.randomUUID()}`)))(t.text));
    }
    if (path === "missions") {
      // Only the server's own planning call may add suggested work; a client-sent list is dropped.
      const { suggestedWork: _ignored, ...input } = body.value as MissionRequest & Record<string, unknown>;
      void _ignored;
      let suggestion: SuggestionResult = { state: "off" };
      if (!input.template && typeof input.objective === "string" && input.objective.trim())
        suggestion = await (seams.suggest ?? ((o: string) => suggestPlan(env, o, `plan-${crypto.randomUUID()}`)))(input.objective);
      const request = suggestion.state === "used" ? withSuggestion(input, suggestion.suggestion) : input;
      return reply(201, {
        mission: await withDeps(env, seams, async (d) => {
          const m = await createMission(d, request, owner);
          if (suggestion.state !== "off")
            await recordMissionEvent(d.db, m.id, suggestion.state === "used" ? "plan.suggested" : "plan.suggestion_skipped", "atlas-executive", suggestionEvent(suggestion));
          return m;
        }),
      });
    }
    if (path === "tick")
      return reply(
        200,
        await withDeps(env, seams, async (d) => {
          const out = await tickAll(d, owner);
          await reconcile(d.db, nowMs(d));
          await authorizeApproved(d.db, nowMs(d));
          await verifyPending({ db: d.db, env, fetcher: seams.githubFetch, now: nowMs(d) });
          return out;
        }, TICK_TIMEOUT_MS),
      );
    if (parts[0] === "accountability") return await withDeps(env, seams, (d) => accountabilityRoute(d.db, "POST", parts, body.value));
    if (parts[0] === "decisions") {
      const proposal = body.value.proposal;
      if (parts.length === 1)
        return reply(201, { decision: await withDeps(env, seams, (d) => createProposal(d.db, proposal, OWNER, nowMs(d))) });
      if (parts.length === 5 && isUuid(parts[1]) && parts[2] === "actions" && /^[a-z][a-z0-9-]{1,39}$/.test(parts[3]) && parts[4] === "send") {
        const content = typeof body.value.content === "string" ? body.value.content : "";
        const prBody = str(body.value.prBody, 4000) ?? "";
        return reply(
          200,
          await withDeps(env, seams, async (d) => {
            const [a] = await d.db.query<{ id: string }>(
              "SELECT a.id FROM atlas.mission_actions a JOIN atlas.decisions x ON x.id = a.decision_id WHERE a.decision_id = $1 AND a.action_key = $2 AND a.idempotency_key LIKE x.code || ':v' || x.proposal_version || ':%'",
              [parts[1].toLowerCase(), parts[3]],
            );
            if (!a) throw new DecisionRefusal("No authorized action with that key for this decision.", 404);
            return sendAction({ db: d.db, adapter: seams.actionAdapter ?? decisionActionAdapter(env), stop: d.stop, now: nowMs(d) }, a.id, content, owner, prBody);
          }),
        );
      }
      if (parts.length === 2 && parts[1] === "verify")
        return reply(200, { checked: await withDeps(env, seams, (d) => verifyPending({ db: d.db, env, fetcher: seams.githubFetch, now: nowMs(d) })) });
      if (parts.length !== 3 || !isUuid(parts[1])) return reply(404, { message: "Unknown decision action." });
      const id = parts[1].toLowerCase();
      if (parts[2] === "submit") return reply(200, { decision: await withDeps(env, seams, (d) => submitProposal(d.db, id, OWNER, nowMs(d))) });
      if (parts[2] === "revise") return reply(200, { decision: await withDeps(env, seams, (d) => reviseProposal(d.db, id, proposal, OWNER, nowMs(d))) });
      if (parts[2] === "decide") {
        const v = body.value;
        if (!isOwnerVerdict(v.verdict)) return reply(422, { message: "verdict must be approve, approve_with_conditions, request_revision, reject, defer or cancel." });
        const c = v.conditions && typeof v.conditions === "object" ? (v.conditions as Record<string, unknown>) : undefined;
        return reply(200, {
          decision: await withDeps(env, seams, async (d) => {
            const out = await decide(
              d.db,
              id,
              {
                verdict: v.verdict as Parameters<typeof decide>[2]["verdict"],
                note: str(v.note, 1000),
                conditions: c ? { note: String(c.note ?? ""), ...(typeof c.maxCostUsd === "number" ? { maxCostUsd: c.maxCostUsd } : {}) } : undefined,
                deferDays: typeof v.deferDays === "number" ? v.deferDays : undefined,
              },
              owner,
              nowMs(d),
            );
            await authorizeApproved(d.db, nowMs(d));
            return out;
          }),
        });
      }
      return reply(404, { message: "Unknown decision action." });
    }
    if (parts.length >= 2 && isUuid(parts[0])) {
      const id = parts[0].toLowerCase();
      if (
        parts.length === 4 &&
        parts[1] === "tasks" &&
        isUuid(parts[2]) &&
        parts[3] === "retry"
      ) {
        await withDeps(env, seams, (d) =>
          retryTask(d, id, parts[2].toLowerCase(), owner, {
            reassignTo: str(body.value.reassignTo, 80),
            note: str(body.value.note, 200),
          }),
        );
        return reply(200, { ok: true });
      }
      if (parts.length !== 2)
        return reply(404, { message: "Unknown mission action." });
      if (parts[1] === "free-ai-only") {
        if (typeof body.value.on !== "boolean") return reply(400, { message: "Say on: true or false." });
        const on = body.value.on;
        await withDeps(env, seams, (d) => setFreeAiOnly(d, id, owner, on));
        return reply(200, { ok: true, freeAiOnly: on });
      }
      if (parts[1] === "schedule") {
        const schedule = await withDeps(env, seams, (d) =>
          scheduleMission(d, id, owner, { startAt: body.value.startAt, startBy: body.value.startBy }),
        );
        return reply(200, { ok: true, schedule });
      }
      const actions: Record<string, (d: Deps) => Promise<void>> = {
        unschedule: (d) => unscheduleMission(d, id, owner),
        start: (d) => startMission(d, id, owner),
        pause: (d) => pauseMission(d, id, owner),
        resume: (d) => resumeMission(d, id, owner),
        cancel: (d) => cancelMission(d, id, owner),
        accept: (d) => acceptMission(d, id, owner),
        "close-partial": (d) => closePartial(d, id, owner),
        advance: (d) => advance(d, id),
      };
      const act = actions[parts[1]];
      if (!act) return reply(404, { message: "Unknown mission action." });
      await withDeps(env, seams, act);
      // Accepting a live mission also files its report in the Intelligence Library (libraryFiling.ts), on its
      // own connection so a slow Library never undoes or delays the acceptance itself.
      if (parts[1] === "accept")
        await withDeps(env, seams, (d, names) => (seams.fileReport ?? fileMissionReport)(env, d.db, id, names)).catch(() => undefined);
      return reply(200, { ok: true });
    }
    return reply(404, { message: "No such mission route." });
  } catch (e) {
    return failure(e);
  }
}

const MAX_MESSAGE = 64_000;

const APP_MISSION_ACTIONS = new Set(["start", "pause", "resume", "cancel", "accept", "close-partial", "advance", "free-ai-only"]);

/**
 * The owner mission route the Mac app may reach at /api/hooks/app/missions/<sub>, or null. A fixed
 * list mirrored by src-tauri live.rs app_read_path and app_action_path: read the overview, one mission, its receipt,
 * the workforce scorecard, the improvement baseline, the daily brief,
 * mission learning, or decisions and one decision's history; create one,
 * run the reconciliation pass, start, pause, resume, cancel, accept, close or advance one, or retry
 * one task; decide a proposal, send its approved action once, or check sent actions on GitHub.
 */
export function appMissionRoute(method: string, sub: string): string | null {
  const parts = sub.split("/");
  const m = method.toUpperCase();
  if (m === "GET") {
    if (sub === "") return "overview";
    // What live missions taught Atlas, and decision proposals with their history (read only: deciding stays on the web page).
    if (sub === "learning" || sub === "decisions") return sub;
    // The workforce scorecard (ATLAS-AUTO-002), read only: the same derived record the web page reads.
    if (sub === "accountability/workforce") return sub;
    // The ATLAS-EVOLVE-001 improvement baseline, read only: the same derived record the web page reads.
    if (sub === "evolve/baseline") return sub;
    // The daily executive brief (ATLAS-CONT-001), read only: Today's briefing on the Mac (ATLAS-UX-005A).
    if (sub === "brief") return sub;
    if (parts.length === 2 && parts[0] === "decisions" && isUuid(parts[1])) return `decisions/${parts[1].toLowerCase()}`;
    // One mission's receipt (read only), the same record the web page reads.
    if (parts.length === 2 && isUuid(parts[0]) && parts[1] === "receipt") return `${parts[0].toLowerCase()}/receipt`;
    return parts.length === 1 && isUuid(parts[0]) ? parts[0].toLowerCase() : null;
  }
  if (m !== "POST") return null;
  if (sub === "") return "missions";
  if (sub === "tick") return "tick";
  // Ask Atlas's AI reading of a request the word rules can't match (Mac app is the main app, Khaneil Dec 22).
  if (sub === "understand") return "understand";
  if (parts.length === 2 && isUuid(parts[0]) && APP_MISSION_ACTIONS.has(parts[1])) return `${parts[0].toLowerCase()}/${parts[1]}`;
  if (parts.length === 4 && isUuid(parts[0]) && parts[1] === "tasks" && isUuid(parts[2]) && parts[3] === "retry") return sub.toLowerCase();
  // Decisions: decide one, send one approved action once, or check sent actions on GitHub. Drafting,
  // submitting and revising proposals stay with the agents' engine and the web page.
  if (sub === "decisions/verify") return sub;
  if (parts.length === 3 && parts[0] === "decisions" && isUuid(parts[1]) && parts[2] === "decide") return `decisions/${parts[1].toLowerCase()}/decide`;
  if (parts.length === 5 && parts[0] === "decisions" && isUuid(parts[1]) && parts[2] === "actions" && /^[a-z][a-z0-9-]{1,39}$/.test(parts[3]) && parts[4] === "send")
    return `decisions/${parts[1].toLowerCase()}/actions/${parts[3]}/send`;
  return null;
}

/**
 * /api/hooks/app/missions[/<sub>]: Khaneil's missions from the Mac app, which has no Access session.
 * It sends the website sync key it keeps in the Keychain, after Touch ID on the Mac for anything that
 * changes a mission. Only appMissionRoute's list runs, through the same owner routes as the web page,
 * so the engine's checks, caps, emergency stop and change notices all apply.
 */
export async function forApp(req: Request, env: MissionEnv, seams: Seams = {}, sub = ""): Promise<Response> {
  const method = req.method.toUpperCase();
  if (method !== "GET" && method !== "POST") return reply(405, { message: "Use GET or POST." });
  if (!env.USAGE_SYNC_TOKEN) return reply(503, { message: "Website sync isn't set up on the site yet (USAGE_SYNC_TOKEN missing)." });
  if (!bearerOk(req, env.USAGE_SYNC_TOKEN)) return reply(401, { message: "The sync key doesn't match the site's USAGE_SYNC_TOKEN." });
  const route = appMissionRoute(method, sub);
  if (!route) return reply(404, { message: "The Mac app can't do that mission action." });
  const headers = { "content-type": "application/json", "cf-access-authenticated-user-email": "Khaneil (Mac app)" };
  const forward = method === "GET" ? new Request(req.url, { method, headers }) : new Request(req.url, { method, headers, body: await req.text() });
  return forOwner(forward, env, route, seams);
}

/**
 * /api/hooks/mission-message: the n8n orchestrator and department adapters report here with
 * ATLAS_MISSION_CALLBACK_TOKEN. No Access session: the key gets a message in the door, then the
 * engine checks it is for a task Atlas sent, from its assigned agent, with that attempt's keys and
 * one-time nonce. A repeated message is a no-op.
 */
export async function forHook(req: Request, env: MissionEnv, seams: Seams = {}, which: "message" | "tick" | "action" = "message"): Promise<Response> {
  const res = await hookRoute(req, env, seams, which);
  if (res.status < 400) {
    // A tick that found no open mission changed nothing, so it adds nothing to the feed.
    const changed = which !== "tick" || (((await res.clone().json().catch(() => null)) as { checked?: number } | null)?.checked ?? 0) > 0;
    if (changed) await noteChange(seams.changes ?? env.LIVE, MISSION_CHANGES, `missions.${which}`);
  }
  return res;
}

async function hookRoute(req: Request, env: MissionEnv, seams: Seams, which: "message" | "tick" | "action"): Promise<Response> {
  if (req.method !== "POST") return reply(405, { message: "Use POST." });
  // The heartbeat's own key opens the tick and nothing else: a timer outside n8n never holds the
  // key that can post a mission message.
  const heartbeat = which === "tick" && bearerOk(req, env.ATLAS_MISSION_TICK_TOKEN);
  if (!heartbeat) {
    if ((env.ATLAS_MISSION_CALLBACK_TOKEN ?? "").trim().length < 32) return reply(503, { message: "The mission orchestrator's keys aren't set on the site (ATLAS_MISSION_CALLBACK_TOKEN)." });
    if (!bearerOk(req, env.ATLAS_MISSION_CALLBACK_TOKEN)) return reply(401, { message: "The key doesn't match the site's ATLAS_MISSION_CALLBACK_TOKEN." });
  }
  if (which === "tick") {
    // /api/hooks/mission-tick: a schedule's reconciliation pass (expired leases become Retry or
    // Failed, decided approvals are picked up, the emergency stop is applied). It never creates
    // work and takes no body; the orchestrator's key or the tick-only heartbeat key.
    try {
      return reply(
        200,
        await withDeps(env, seams, async (d) => {
          const out = await tickAll(d, heartbeat ? "mission heartbeat" : "n8n schedule");
          await reconcile(d.db, nowMs(d));
          await authorizeApproved(d.db, nowMs(d));
          await verifyPending({ db: d.db, env, fetcher: seams.githubFetch, now: nowMs(d) });
          // ATLAS-CONT-001: at most one program mission filed per beat, waiting for Khaneil's approval.
          // A failure here is reported, never allowed to break the reconciliation pass above.
          const programs = await proposeProgramMission(d, env, nowMs(d)).catch((e: unknown) => ({ filed: false as const, reason: `Program step failed: ${String((e as Error)?.message ?? e).slice(0, 200)}` }));
          // Self-repair step 4: Yusuf's daily 8 AM assessment, under Khaneil's standing approval (2026-12-31).
          const daily = await runDailyAssessment(d, env, nowMs(d)).catch((e: unknown) => ({ filed: false as const, reason: `Daily assessment step failed: ${String((e as Error)?.message ?? e).slice(0, 200)}` }));
          return { ...out, checked: out.checked + (programs.filed ? 1 : 0) + (daily.filed ? 1 : 0), programs, daily };
        }, TICK_TIMEOUT_MS),
      );
    } catch (e) {
      return failure(e);
    }
  }
  if (Number(req.headers.get("content-length") ?? 0) > MAX_MESSAGE) return reply(413, { message: "Payload too large." });
  const text = await req.text();
  if (text.length > MAX_MESSAGE) return reply(413, { message: "Payload too large." });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return reply(400, { message: "Body isn't JSON." });
  }
  if (which === "action") {
    // /api/hooks/decision-action: n8n's report for an action a decision authorized.
    try {
      const out = await withDeps(env, seams, (d) => receiveActionResult(d.db, raw, nowMs(d)));
      return reply(out.status, out.body);
    } catch (e) {
      return failure(e);
    }
  }
  try {
    const out = await withDeps(env, seams, (d) => receiveMessage(d, raw, { role: "agent" }));
    // A copy of the accepted step for observability, after the reply and never in its way. Only an
    // applied report is copied, so a refused or repeated one leaves no span.
    if (out.status === 200 && out.body.applied) {
      const parsed = parseMessage(raw);
      const event = parsed.ok ? fromMissionMessage(parsed.value, new Date(seams.now?.() ?? Date.now()).toISOString()) : null;
      if (event) observe(env, [{ ...event, links: linkFrom(req) }], seams.waitUntil, seams.telemetryFetch);
    }
    return reply(out.status, out.body);
  } catch (e) {
    return failure(e);
  }
}
