// Khaneil's accountability routes, under /api/missions/accountability (Cloudflare Access, owner only):
//   GET  accountability                         the action queues (awaiting review, sent back, missions
//                                               without a goal, completed work without a verified outcome,
//                                               decisions awaiting approval, goal links to decide, dead letters)
//   GET  accountability/workforce               the ATLAS-AUTO-002 workforce mission scorecard (read only)
//   POST accountability/review        {deliverableId}                      run the gate, assign reviewers
//   POST accountability/verdict       {deliverableId, lens, verdict, findings, evidence, idempotencyKey}
//                                                                          Khaneil's own verdict (method owner)
//   POST accountability/goal-links    {missionId, goalId, rationale, evidence}   propose a goal link
//   POST accountability/goal-links/<id>/decide {accept, reason}            Khaneil links (or not)
// Agent reviewers' verdicts arrive through n8n with the mission callback key (not built: needs the
// orchestrator change Khaneil approves). Nothing here can grant, spend, publish or change a plan.

import { isUuid } from "../../src/data/records";
import type { Db } from "../data/db";
import { reply } from "../http";
import { LENSES, type Lens } from "../../src/accountability/routing";
import { workforceReport } from "./workforce";
import type { RosterAgent } from "../../src/executive/control/select";
import { AccountabilityError, OWNER, accountabilityQueues, decideGoalLink, proposeGoalLink, recordVerdict, requestReview } from "./engine";

const VERDICTS = ["passed", "changes_required", "rejected", "verification_failed", "escalated"] as const;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const s = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : "");

export async function accountabilityRoute(db: Db, method: string, parts: string[], body: Record<string, unknown>, roster?: () => Promise<RosterAgent[]>): Promise<Response> {
  try {
    if (method === "GET" && parts.length === 1) return reply(200, await accountabilityQueues(db));
    if (method === "GET" && parts.length === 2 && parts[1] === "workforce") return reply(200, await workforceReport(db, roster));
    if (method !== "POST") return reply(405, { message: "Use GET or POST." });
    if (parts[1] === "review" && parts.length === 2) {
      const id = s(body.deliverableId, 40);
      if (!isUuid(id)) return reply(422, { message: "deliverableId must be a deliverable id." });
      return reply(200, await requestReview(db, id.toLowerCase()));
    }
    if (parts[1] === "verdict" && parts.length === 2) {
      const id = s(body.deliverableId, 40);
      const lens = s(body.lens, 20) as Lens;
      const verdict = s(body.verdict, 30) as (typeof VERDICTS)[number];
      if (!isUuid(id) || !(lens in LENSES) || !VERDICTS.includes(verdict)) return reply(422, { message: "deliverableId, lens and verdict are required." });
      const findings = arr(body.findings).slice(0, 20).map((f) => {
        const o = (f && typeof f === "object" ? f : {}) as Record<string, unknown>;
        const sev = s(o.severity, 10);
        return { finding: s(o.finding, 600), severity: (["low", "medium", "high"].includes(sev) ? sev : "medium") as "low" | "medium" | "high", remediation: s(o.remediation, 600) || undefined };
      }).filter((f) => f.finding);
      const evidence = arr(body.evidence).slice(0, 20).map((e) => {
        const o = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
        return { kind: s(o.kind, 40), ref: s(o.ref, 300) };
      }).filter((e) => e.kind && e.ref);
      return reply(200, await recordVerdict(db, { deliverableId: id.toLowerCase(), lens, reviewer: OWNER, verdict, findings, evidence, method: "owner", idempotencyKey: s(body.idempotencyKey, 200) || `owner:${id}:${lens}:${verdict}` }));
    }
    if (parts[1] === "goal-links" && parts.length === 2) {
      const missionId = s(body.missionId, 40);
      const goalId = s(body.goalId, 40);
      if (!isUuid(missionId) || !isUuid(goalId)) return reply(422, { message: "missionId and goalId are required." });
      const evidence = arr(body.evidence).slice(0, 10).map((e) => ({ kind: s((e as Record<string, unknown>)?.kind, 40), ref: s((e as Record<string, unknown>)?.ref, 300) })).filter((e) => e.kind && e.ref);
      return reply(201, await proposeGoalLink(db, missionId.toLowerCase(), goalId.toLowerCase(), OWNER, s(body.rationale, 1000), evidence));
    }
    if (parts[1] === "goal-links" && parts.length === 4 && isUuid(parts[2]) && parts[3] === "decide") {
      if (typeof body.accept !== "boolean") return reply(422, { message: "accept must be true or false." });
      return reply(200, await decideGoalLink(db, parts[2].toLowerCase(), OWNER, body.accept, s(body.reason, 500) || (body.accept ? "Accepted" : "Rejected")));
    }
    return reply(404, { message: "No such accountability route." });
  } catch (e) {
    if (e instanceof AccountabilityError) return reply(e.status, { message: e.message });
    const msg = e instanceof Error ? e.message : String(e);
    if (/deliverable_reviews|goal_alignment_proposals|outcome_measurements|accountability_events|column "(work_class|kind|content_sha256)"/i.test(msg))
      return reply(503, { message: "The accountability tables aren't in the database yet (apply db/migrations/0022_accountability.sql)." });
    if (/own deliverable|not assigned|rules gate/i.test(msg)) return reply(403, { message: msg.replace(/^.*?ERROR:\s*/, "") });
    throw e;
  }
}
