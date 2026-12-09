// Organizational mission routes. Dry runs, and live missions once Khaneil switches them on.
//
//   /api/missions/*           Khaneil, through Cloudflare Access (checked by the middleware)
//     GET  overview           the latest missions with their tasks and progress
//     GET  <id>               one mission, its events and its department handoffs
//     POST missions           {objective, template?, title?, priority?, budgetUsd?, deadline?, autonomy?, constraints?, deliverables?}
//     POST <id>/start | pause | resume | cancel | accept | close-partial | advance
//     POST <id>/tasks/<taskId>/retry   {reassignTo?, note?}
//     POST tick               reconcile open missions (approvals, time limits, emergency stop)
//
// Approvals are decided where every Atlas approval is: the Task Center (/api/data/approvals/<id>/decision).
//   /api/hooks/mission-message   n8n, with ATLAS_MISSION_CALLBACK_TOKEN (forHook below)
//   /api/hooks/mission-tick      a schedule's reconciliation pass, same key (forHook "tick")

import { isUuid } from "../../src/data/records";
import { MISSION_CHANGES, noteChange } from "../changes";
import {
  connectionStringOf,
  DbUnavailable,
  withDb,
  type Db,
  type DbEnv,
} from "../data/db";
import { reply } from "../http";
import { bearerOk, type D1 } from "../live";
import { stopRefusal } from "../opsControl";
import { loadRoster, type RosterEnv } from "../executive/roster";
import {
  acceptMission,
  advance,
  cancelMission,
  closePartial,
  createMission,
  missionEvents,
  missionDeliverables,
  missionHandoffs,
  MissionRefusal,
  missionView,
  overview,
  pauseMission,
  resumeMission,
  retryTask,
  startMission,
  tickAll,
  receiveMessage,
  recordMissionEvent,
  type Deps,
  type MissionAdapter,
} from "./engine";
import { missionAdapter, missionsLive, type MissionN8nEnv } from "./n8nAdapter";
import { suggestPlan, suggestionEvent, type DirectorPlanEnv, type SuggestionResult } from "./directorPlanner";
import { withSuggestion } from "../../src/missions/modelPlan";
import type { MissionRequest } from "../../src/missions/types";

export interface MissionEnv extends DbEnv, RosterEnv, MissionN8nEnv, DirectorPlanEnv {
  LIVE?: D1;
}

export interface Seams {
  db?: Db;
  roster?: Deps["roster"];
  stop?: Deps["stop"];
  now?: () => number;
  adapter?: MissionAdapter;
  live?: boolean;
  /** The live feed change notices go to (server/changes.ts); tests pass a fake, the site uses env.LIVE. */
  changes?: D1;
  /** The Director's planning call (directorPlanner.ts); tests replace it. */
  suggest?: (objective: string) => Promise<SuggestionResult>;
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

async function withDeps<T>(
  env: MissionEnv,
  seams: Seams,
  fn: (d: Deps, names: Map<string, string>) => Promise<T>,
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
  const build = (db: Db): Deps => ({
    db,
    roster,
    stop,
    adapter: seams.adapter ?? missionAdapter(env),
    live: seams.live ?? missionsLive(env),
    ...(seams.now ? { now: seams.now } : {}),
  });
  if (seams.db) return fn(build(seams.db), names);
  if (!connectionStringOf(env))
    throw new DbUnavailable(
      "The Atlas database isn't set up on the site (ATLAS_DB).",
    );
  return withDb(env, (db) => fn(build(db), names));
}

function failure(e: unknown): Response {
  if (e instanceof MissionRefusal)
    return reply(e.status, { message: e.message });
  if (e instanceof DbUnavailable) return reply(503, { message: e.message });
  const msg = e instanceof Error ? e.message : String(e);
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

const str = (v: unknown, max: number) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;

/** Khaneil's mission routes. A write that succeeds adds a change notice to the live feed (AGDC-001). */
export async function forOwner(req: Request, env: MissionEnv, path: string, seams: Seams = {}): Promise<Response> {
  const res = await ownerRoute(req, env, path, seams);
  if (req.method === "POST" && res.status < 400) await noteChange(seams.changes ?? env.LIVE, MISSION_CHANGES, "missions.owner");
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
      return reply(200, await withDeps(env, seams, (d) => tickAll(d, owner)));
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
      const actions: Record<string, (d: Deps) => Promise<void>> = {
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
      return reply(200, { ok: true });
    }
    return reply(404, { message: "No such mission route." });
  } catch (e) {
    return failure(e);
  }
}

const MAX_MESSAGE = 64_000;

/**
 * /api/hooks/mission-message: the n8n orchestrator and department adapters report here with
 * ATLAS_MISSION_CALLBACK_TOKEN. No Access session: the key gets a message in the door, then the
 * engine checks it is for a task Atlas sent, from its assigned agent, with that attempt's keys and
 * one-time nonce. A repeated message is a no-op.
 */
export async function forHook(req: Request, env: MissionEnv, seams: Seams = {}, which: "message" | "tick" = "message"): Promise<Response> {
  const res = await hookRoute(req, env, seams, which);
  if (res.status < 400) {
    // A tick that found no open mission changed nothing, so it adds nothing to the feed.
    const changed = which === "message" || (((await res.clone().json().catch(() => null)) as { checked?: number } | null)?.checked ?? 0) > 0;
    if (changed) await noteChange(seams.changes ?? env.LIVE, MISSION_CHANGES, `missions.${which}`);
  }
  return res;
}

async function hookRoute(req: Request, env: MissionEnv, seams: Seams, which: "message" | "tick"): Promise<Response> {
  if (req.method !== "POST") return reply(405, { message: "Use POST." });
  if ((env.ATLAS_MISSION_CALLBACK_TOKEN ?? "").trim().length < 32) return reply(503, { message: "The mission orchestrator's keys aren't set on the site (ATLAS_MISSION_CALLBACK_TOKEN)." });
  if (!bearerOk(req, env.ATLAS_MISSION_CALLBACK_TOKEN)) return reply(401, { message: "The key doesn't match the site's ATLAS_MISSION_CALLBACK_TOKEN." });
  if (which === "tick") {
    // /api/hooks/mission-tick: a schedule's reconciliation pass (expired leases become Retry or
    // Failed, decided approvals are picked up, the emergency stop is applied). It never creates
    // work and takes no body; the same key as the orchestrator's reports.
    try {
      return reply(200, await withDeps(env, seams, (d) => tickAll(d, "n8n schedule")));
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
  try {
    const out = await withDeps(env, seams, (d) => receiveMessage(d, raw, { role: "agent" }));
    return reply(out.status, out.body);
  } catch (e) {
    return failure(e);
  }
}
