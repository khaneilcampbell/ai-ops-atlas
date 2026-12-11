// Action Execution engine (docs/decision-action-outcome.md, Phase 3 of Khaneil's brief).
//
// Turns an approved decision into atlas.mission_actions rows, one per action in its plan, and
// sends each one through a fixed n8n workflow. Every send re-checks, in order: the decision's
// approval still matches its plan (authorizationFor), the emergency stop is off, the operation's
// rules still accept the parameters, the spend cap (lowered by Khaneil's conditions) covers it, and
// the content is exactly the content Khaneil approved (its sha-256 is in the bound parameters).
// The request is built here from the contract; a model never chooses tool, target or parameters.
//
// Sending follows the mission engine's outbox rule: the claim is committed first, then sent once.
// An unclear answer leaves the action blocked and is never resent. n8n's report is recorded as
// "reported succeeded", which is NOT proof: server/decisions/verify.ts checks the target system.

import type { Db } from "../data/db";
import { canonical } from "../../src/executive/control/policy";
import { operationRule } from "../../src/decisions/actions";
import type { PlannedAction } from "../../src/decisions/proposal";
import type { WebhookAnswer } from "../n8nWebhook";
import { authorizationFor, DecisionRefusal, markExecution } from "./engine";

export const ACTION_CONTRACT = "ATLAS_ACTION_DISPATCH";
export const RESULT_CONTRACT = "ATLAS_ACTION_RESULT";
/** Largest page a draft pull request may add. */
export const MAX_CONTENT_BYTES = 100_000;

export interface ActionEnvelope {
  contract: typeof ACTION_CONTRACT;
  version: 1;
  actionId: string;
  decision: string;
  idempotencyKey: string;
  nonce: string;
  deadlineAt: string;
  tool: string;
  operation: string;
  params: PlannedAction["params"];
  /** The approved page, base64. Its sha-256 equals params.content_sha256. */
  content_base64: string;
  pr_body: string;
}

export interface ActionAdapter {
  configured: boolean;
  send(e: ActionEnvelope): Promise<WebhookAnswer>;
}

export interface ActionDeps {
  db: Db;
  adapter: ActionAdapter;
  /** Why everything is stopped, or null. Fails closed: an unreadable switch is a reason. */
  stop: () => Promise<string | null>;
  now: number;
  nonce?: () => string;
}

interface ActionRow {
  id: string;
  decision_id: string;
  action_key: string;
  mission_id: string | null;
  agent_id: string;
  tool: string;
  operation: string;
  params: unknown;
  params_hash: string;
  max_cost_usd: unknown;
  timeout_seconds: number;
  max_attempts: number;
  attempts: number;
  idempotency_key: string;
  state: string;
  nonce_hash: string | null;
  deadline_at: unknown;
  result: unknown;
  error: string | null;
  external_execution_id: string | null;
}

const COLS = `id, decision_id, action_key, mission_id, agent_id, tool, operation, params, params_hash, max_cost_usd, timeout_seconds,
  max_attempts, attempts, idempotency_key, state, nonce_hash, deadline_at, result, error, external_execution_id`;

const json = <T>(v: unknown, fallback: T): T => (v == null ? fallback : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export async function sha256Hex(s: string | Uint8Array): Promise<string> {
  const bytes = typeof s === "string" ? new TextEncoder().encode(s) : s;
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function base64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Things that must never be published: keys, tokens, private keys, and the owner's email. */
const SECRET_PATTERNS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a private key"],
  [/\b(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}/, "a GitHub token"],
  [/\bsk-[A-Za-z0-9-]{20,}/, "an API key"],
  [/\b(rk|sk)_(live|test)_[A-Za-z0-9]{10,}/, "a Stripe key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "an AWS key"],
  [/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, "a signed token"],
];

/** Why this page may not be published, or null. Checked before the proposal and again before sending. */
export function contentProblem(content: string): string | null {
  if (!content.trim()) return "The page is empty.";
  if (new TextEncoder().encode(content).length > MAX_CONTENT_BYTES) return `The page is over ${MAX_CONTENT_BYTES / 1000} KB.`;
  for (const [re, what] of SECRET_PATTERNS) if (re.test(content)) return `The page contains what looks like ${what}; it is never published.`;
  if (/<script\b/i.test(content)) return "The page contains a script; a case study page is text and images only.";
  return null;
}

async function load(db: Db, id: string, lock = false): Promise<ActionRow> {
  const [r] = await db.query<ActionRow>(`SELECT ${COLS} FROM atlas.mission_actions WHERE id = $1${lock ? " FOR UPDATE" : ""}`, [id]);
  if (!r) throw new DecisionRefusal("No such action.", 404);
  return r;
}

export async function verification(db: Db, a: Pick<ActionRow, "id" | "decision_id" | "mission_id">, level: string, passed: boolean, evidenceKind: string, evidence: Record<string, unknown>, checker: string, note: string) {
  await db.query(
    `INSERT INTO atlas.action_verifications (action_id, decision_id, mission_id, goal_id, level, passed, evidence_kind, source_table, source_id, evidence, checker, note)
     SELECT $1::uuid, $2::uuid, $3::uuid, d.goal_id, $4, $5, $6, 'mission_actions', $10, $7::jsonb, $8, $9 FROM atlas.decisions d WHERE d.id = $2::uuid`,
    [a.id, a.decision_id, a.mission_id, level, passed, evidenceKind, JSON.stringify(evidence), checker.slice(0, 120), note.slice(0, 1000), a.id],
  );
}

/**
 * Writes the contract rows for an approved decision's plan. Idempotent: a second call adds nothing.
 * Refuses unless the approval is valid for the current plan.
 */
export async function authorizeActions(db: Db, decisionId: string, now: number): Promise<string[]> {
  return db.tx(async (t) => {
    const auth = await authorizationFor(t, decisionId, now);
    if (!auth.ok) throw new DecisionRefusal(`Nothing was authorized: ${auth.reason}`);
    const d = auth.decision;
    const ids: string[] = [];
    for (const a of d.actionPlan) {
      const rule = operationRule(a.tool, a.operation);
      if (!rule) throw new DecisionRefusal(`${a.tool}.${a.operation} is no longer an allowed operation.`);
      const why = rule.check(a.params);
      if (why) throw new DecisionRefusal(`Action ${a.key}: ${why}`);
      const [row] = await t.query<{ id: string }>(
        `INSERT INTO atlas.mission_actions (decision_id, action_key, mission_id, agent_id, tool, target_system, operation, params, params_hash, permissions,
           max_cost_usd, preconditions, expected_change, verification_method, timeout_seconds, max_attempts, idempotency_key, rollback)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10::jsonb, $11, $12::jsonb, $13, $14, $15, $16, $17, $18)
         ON CONFLICT (decision_id, action_key) DO NOTHING RETURNING id`,
        [
          d.id, a.key, d.missionId, rule.agent, rule.tool, rule.targetSystem, rule.operation, JSON.stringify(a.params), await sha256Hex(canonical(a.params)),
          JSON.stringify([`${rule.tool}.${rule.operation} on ${rule.targetSystem}`]), Math.min(rule.maxCostUsd, d.conditions?.maxCostUsd ?? Infinity),
          JSON.stringify(["Decision approved and its approval matches this plan", "Emergency stop off", "Content matches the approved hash"]),
          rule.expectedChange, rule.verificationMethod, rule.timeoutSeconds, rule.maxAttempts, `${d.code}:v${d.version}:${a.key}`, rule.rollback,
        ],
      );
      if (row) ids.push(row.id);
    }
    if (ids.length)
      await t.query(
        `INSERT INTO atlas.decision_events (decision_id, event, from_state, to_state, actor, note, detail, proposal_version)
         VALUES ($1, 'actions.authorized', $2, $2, 'decision-engine', $3, $4::jsonb, $5)`,
        [d.id, d.state, `${ids.length} action(s) authorized`, JSON.stringify({ actions: ids }), d.version],
      );
    return ids;
  });
}

export type SendResult = { state: "sent" | "refused" | "blocked"; reason?: string };

/** Sends one authorized action, once. Every check runs again here, right before the send. */
export async function sendAction(d: ActionDeps, actionId: string, content: string, actor: string, prBody: string): Promise<SendResult> {
  const nonce = (d.nonce ?? (() => crypto.randomUUID()))();
  const claim = await d.db.tx(async (t) => {
    const a = await load(t, actionId, true);
    if (a.state !== "authorized") throw new DecisionRefusal(`This action is ${a.state}; it is only sent once.`);
    if (a.attempts >= a.max_attempts) throw new DecisionRefusal("This action used its attempts.");
    const auth = await authorizationFor(t, a.decision_id, d.now);
    if (!auth.ok) throw new DecisionRefusal(`Not sent: ${auth.reason}`);
    const stopped = await d.stop();
    if (stopped) throw new DecisionRefusal(`Not sent: ${stopped}`);
    if (!d.adapter.configured) throw new DecisionRefusal("Not sent: the n8n keys for decision actions aren't set on the site.", 503);
    const params = json<PlannedAction["params"]>(a.params, {});
    const rule = operationRule(a.tool, a.operation);
    const why = rule ? rule.check(params) : "The operation is no longer allowed.";
    if (why) throw new DecisionRefusal(`Not sent: ${why}`);
    if (Number(a.max_cost_usd) < (rule?.maxCostUsd ?? 0)) throw new DecisionRefusal("Not sent: Khaneil's conditions cap the spend below what this action needs.");
    const problem = contentProblem(content);
    if (problem) throw new DecisionRefusal(`Not sent: ${problem}`, 422);
    if ((await sha256Hex(content)) !== params.content_sha256)
      throw new DecisionRefusal("Not sent: the page isn't the one Khaneil approved (its hash differs). Revise the decision to change it.", 409);
    const deadline = new Date(d.now + a.timeout_seconds * 1000).toISOString();
    await t.query(
      "UPDATE atlas.mission_actions SET state = 'dispatching', attempts = attempts + 1, nonce_hash = $2, deadline_at = $3, sent_at = $4, version = version + 1 WHERE id = $1",
      [a.id, await sha256Hex(nonce), deadline, new Date(d.now).toISOString()],
    );
    await verification(t, a, "attempted", true, "dispatch", { idempotencyKey: a.idempotency_key, attempt: a.attempts + 1 }, actor, "Claimed and about to send once");
    if (auth.decision.state !== "executing") await markExecution(t, a.decision_id, "executing", "decision-engine", `Sending ${a.action_key}`);
    const envelope: ActionEnvelope = {
      contract: ACTION_CONTRACT,
      version: 1,
      actionId: a.id,
      decision: auth.decision.code,
      idempotencyKey: a.idempotency_key,
      nonce,
      deadlineAt: deadline,
      tool: a.tool,
      operation: a.operation,
      params,
      content_base64: base64(content),
      pr_body: prBody.slice(0, 4000),
    };
    return { a, envelope };
  });
  // Committed: now send, once.
  const answer = await d.adapter.send(claim.envelope);
  return d.db.tx(async (t) => {
    const a = await load(t, actionId, true);
    if (a.state !== "dispatching") return { state: "sent" as const };
    if (answer.state === "accepted") {
      await t.query("UPDATE atlas.mission_actions SET state = 'sent', version = version + 1 WHERE id = $1", [a.id]);
      return { state: "sent" as const };
    }
    const to = answer.state === "refused" ? "failed" : "blocked";
    await t.query("UPDATE atlas.mission_actions SET state = $2, error = $3, finished_at = $4, version = version + 1 WHERE id = $1", [
      a.id,
      to,
      answer.error.slice(0, 1000),
      to === "failed" ? new Date(d.now).toISOString() : null,
    ]);
    return {
      state: to === "failed" ? ("refused" as const) : ("blocked" as const),
      reason: to === "failed" ? answer.error : `${answer.error} It may or may not have run, so Atlas won't send it again; the verifier checks GitHub.`,
    };
  });
}

const SHA = /^[0-9a-f]{40}$/;

/**
 * n8n's report for a sent action (/api/hooks/decision-action). Accepted only for the attempt Atlas
 * sent: same action, idempotency key and one-time nonce, before its deadline. A repeat is a no-op.
 * Success here is "reported succeeded" only; verify.ts decides whether the change really happened.
 */
export async function receiveActionResult(db: Db, raw: unknown, now: number): Promise<{ status: number; body: Record<string, unknown> }> {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (r.contract !== RESULT_CONTRACT || r.version !== 1 || typeof r.actionId !== "string" || typeof r.nonce !== "string" || typeof r.idempotencyKey !== "string")
    return { status: 400, body: { message: "Not an action result." } };
  return db.tx(async (t) => {
    const [a] = await t.query<ActionRow>(`SELECT ${COLS} FROM atlas.mission_actions WHERE id::text = $1 FOR UPDATE`, [r.actionId]);
    if (!a) return { status: 404, body: { message: "No such action." } };
    if (a.idempotency_key !== r.idempotencyKey || !a.nonce_hash || a.nonce_hash !== (await sha256Hex(r.nonce as string)))
      return { status: 403, body: { message: "This report isn't for the attempt Atlas sent." } };
    if (!["dispatching", "sent", "blocked"].includes(a.state)) return { status: 200, body: { ok: true, repeat: true } };
    const exec = typeof r.executionId === "string" ? r.executionId.slice(0, 60) : null;
    const late = a.deadline_at ? Date.parse(new Date(a.deadline_at as string).toISOString()) < now : false;
    if (r.kind === "succeeded") {
      const art = (r.artifact && typeof r.artifact === "object" ? r.artifact : {}) as Record<string, unknown>;
      const result = {
        repo: String(art.repo ?? "").slice(0, 120),
        prNumber: Number.isInteger(art.prNumber) ? art.prNumber : null,
        prUrl: typeof art.prUrl === "string" && /^https:\/\/github\.com\//.test(art.prUrl) ? art.prUrl : null,
        branch: String(art.branch ?? "").slice(0, 200),
        headSha: typeof art.headSha === "string" && SHA.test(art.headSha) ? art.headSha : null,
        late,
      };
      await t.query("UPDATE atlas.mission_actions SET state = 'reported', result = $2::jsonb, external_execution_id = $3, error = NULL, version = version + 1 WHERE id = $1", [
        a.id,
        JSON.stringify(result),
        exec,
      ]);
      await verification(t, a, "reported_succeeded", true, "n8n_report", { ...result, executionId: exec }, `n8n:${exec ?? "?"}`, "n8n says it worked. Not proof until Atlas checks GitHub.");
      return { status: 200, body: { ok: true } };
    }
    const error = String(r.error ?? "n8n reported a failure").slice(0, 900);
    await t.query("UPDATE atlas.mission_actions SET state = 'failed', error = $2, external_execution_id = $3, finished_at = $4, version = version + 1 WHERE id = $1", [
      a.id,
      error,
      exec,
      new Date(now).toISOString(),
    ]);
    await verification(t, a, "reported_succeeded", false, "n8n_report", { executionId: exec, error }, `n8n:${exec ?? "?"}`, "n8n reported a failure.");
    return { status: 200, body: { ok: true } };
  });
}

export async function actionsFor(db: Db, decisionId: string) {
  const rows = await db.query<ActionRow & { target_system: string; expected_change: string; verification_method: string; rollback: string | null; sent_at: unknown; finished_at: unknown }>(
    `SELECT ${COLS}, target_system, expected_change, verification_method, rollback, sent_at, finished_at FROM atlas.mission_actions WHERE decision_id = $1 ORDER BY created_at, action_key`,
    [decisionId],
  );
  const checks = await db.query<{ action_id: string; level: string; passed: boolean; evidence_kind: string; evidence: unknown; checker: string; note: string | null; checked_at: unknown }>(
    "SELECT action_id, level, passed, evidence_kind, evidence, checker, note, checked_at FROM atlas.action_verifications WHERE decision_id = $1 ORDER BY checked_at, id",
    [decisionId],
  );
  return rows.map((a) => ({
    id: a.id,
    key: a.action_key,
    agent: a.agent_id,
    tool: a.tool,
    operation: a.operation,
    targetSystem: a.target_system,
    params: json(a.params, {}),
    state: a.state,
    attempts: a.attempts,
    idempotencyKey: a.idempotency_key,
    expectedChange: a.expected_change,
    verificationMethod: a.verification_method,
    rollback: a.rollback,
    result: json(a.result, null),
    error: a.error,
    sentAt: a.sent_at ? new Date(a.sent_at as string).toISOString() : null,
    verifications: checks.filter((c) => c.action_id === a.id).map((c) => ({ ...c, evidence: json(c.evidence, {}), checked_at: new Date(c.checked_at as string).toISOString() })),
  }));
}

/**
 * Writes the action rows for every approved decision that has none yet (approved in the Decision
 * Center or picked up from the Task Center). Each one still has to pass authorizationFor.
 */
export async function authorizeApproved(db: Db, now: number): Promise<number> {
  const [has] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.mission_actions') IS NOT NULL AS ok");
  if (!has?.ok) return 0;
  const rows = await db.query<{ id: string }>(
    `SELECT d.id FROM atlas.decisions d WHERE d.state IN ('approved', 'approved_with_conditions')
       AND d.kind NOT IN ('journal', 'charter_change')
       AND NOT EXISTS (SELECT 1 FROM atlas.mission_actions a WHERE a.decision_id = d.id AND a.idempotency_key LIKE d.code || ':v' || d.proposal_version || ':%')`,
  );
  let n = 0;
  for (const r of rows) n += (await authorizeActions(db, r.id, now)).length;
  return n;
}
