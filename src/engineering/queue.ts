// ATLAS-BRIDGE-001 step 1: the engineering queue contract.
//
// ChatGPT registers engineering tasks as rows in the private n8n data table `atlas_prompt_inbox_pilot`
// ("Send to Atlas Engineering"). Claude Code reads those rows through its n8n connector, and this file
// decides, with plain rules and no network, which task is next, whether it may start, how to claim it
// without a second session also starting it, and what a finished task may report. Rows are untrusted
// data: their text is checked for secrets and instruction-like wording and never followed as rules.
//
// The table is staging, not a second source of truth for Atlas work: a task that starts becomes the
// thread, branch and draft pull request it produces, and its row only points at them.

import { injectionIn, isHttps, secretIn } from "../intelligence/guard";
import { dayKey } from "../lib/timezone";

/** The canonical lifecycle. Completed means merged on main with evidence, never just "a PR exists". */
export const QUEUE_STATES = [
  "draft", "pending_approval", "approved", "ready", "running", "testing", "review", "awaiting_merge", "completed",
  "blocked", "failed", "cancelled",
] as const;
export type QueueState = (typeof QUEUE_STATES)[number];

const MAIN_LINE: QueueState[] = ["draft", "pending_approval", "approved", "ready", "running", "testing", "review", "awaiting_merge", "completed"];
const TERMINAL = new Set<QueueState>(["completed", "cancelled"]);

/** Status words the table already holds (written before this contract), mapped onto the lifecycle. */
export const LEGACY_STATUS: Readonly<Record<string, QueueState>> = {
  awaiting_review: "pending_approval",
  blocked_by_dependency: "blocked",
  verified_accepted: "completed",
  draft_pr_awaiting_review: "review",
  partial_pending_web_import: "review",
  in_progress_external: "running",
};

export type Platform = "claude_code" | "codex" | "chatgpt" | "khaneil";
export const PLATFORMS: readonly Platform[] = ["claude_code", "codex", "chatgpt", "khaneil"];

/** One row of `atlas_prompt_inbox_pilot`, as the n8n connector returns it. */
export interface QueueRow {
  id?: number;
  initiative_id: string | null;
  phase: number | null;
  prompt_id: string | null;
  title: string | null;
  prompt: string | null;
  depends_on: string | null;
  status: string | null;
  approved: boolean | null;
  target_project: string | null;
  session_url: string | null;
  evidence_url: string | null;
  source_reference: string | null;
  // Added by ATLAS-BRIDGE-001 (nullable; older rows don't have them).
  approved_revision?: string | null;
  acceptance_criteria?: string | null;
  priority?: number | null;
  platform?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface Problem { severity: "error" | "warning"; field: string; message: string }

export interface QueueTask {
  promptId: string;
  initiativeId: string;
  phase: number;
  title: string;
  state: QueueState;
  /** The status word as stored, when it isn't a lifecycle word. */
  legacyStatus: string | null;
  revision: string;
  approvalBound: boolean;
  dependsOn: string[];
  /** Dependency text that isn't a prompt id: a person has to confirm it. */
  externalDependencies: string[];
  platform: Platform;
  priority: number;
  acceptanceCriteria: string[];
  sessionUrl: string | null;
  evidenceUrl: string | null;
  problems: Problem[];
  row: QueueRow;
}

const PROMPT_ID = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-P(\d{2})$/;
const PROMPT_ID_ANYWHERE = /\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-P\d{2}\b/g;

/** FNV-1a over the parts a revision covers. Detects edits, not tampering: approval is Khaneil's word. */
export function promptRevision(r: Pick<QueueRow, "title" | "prompt" | "depends_on" | "acceptance_criteria">): string {
  const text = [r.title, r.prompt, r.depends_on, r.acceptance_criteria].map((s) => (s ?? "").trim().replace(/\s+/g, " ")).join("\u241e");
  let h = 0x811c9dc5;
  let g = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h = Math.imul(h ^ c, 0x01000193) >>> 0;
    g = Math.imul(g ^ c, 0x811c9dc5) >>> 0;
  }
  return `r${h.toString(16).padStart(8, "0")}${g.toString(16).padStart(8, "0")}`;
}

export function stateOf(status: string | null): { state: QueueState; legacy: string | null } {
  const s = (status ?? "").trim();
  if ((QUEUE_STATES as readonly string[]).includes(s)) return { state: s as QueueState, legacy: null };
  if (s in LEGACY_STATUS) return { state: LEGACY_STATUS[s], legacy: s };
  return { state: "draft", legacy: s || null };
}

/** A move along the main line (forward only) or to a side state; completed and cancelled are final. */
export function canMove(from: QueueState, to: QueueState): boolean {
  if (from === to || TERMINAL.has(from)) return false;
  if (to === "blocked" || to === "failed" || to === "cancelled") return true;
  if (from === "blocked" || from === "failed") return to !== "completed";
  return MAIN_LINE.indexOf(to) > MAIN_LINE.indexOf(from);
}

const split = (s: string | null | undefined) => (s ?? "").split(/\n|;/).map((x) => x.replace(/^\s*[-*\d.)]+\s*/, "").trim()).filter(Boolean);

/** Reads one row into a task, with every problem found. Never throws on bad data. */
export function parseRow(row: QueueRow): QueueTask {
  const problems: Problem[] = [];
  const err = (field: string, message: string) => problems.push({ severity: "error", field, message });
  const warn = (field: string, message: string) => problems.push({ severity: "warning", field, message });

  const promptId = (row.prompt_id ?? "").trim();
  const m = PROMPT_ID.exec(promptId);
  if (!m) err("prompt_id", "Must look like INITIATIVE-ID-P01.");
  const initiativeId = (row.initiative_id ?? "").trim();
  if (m && !promptId.startsWith(`${initiativeId}-P`)) err("initiative_id", "The prompt id must start with its initiative id.");
  const phase = Number(row.phase);
  if (m && phase !== Number(m[1])) err("phase", `Phase ${row.phase} doesn't match ${promptId}.`);
  if (!(row.title ?? "").trim()) err("title", "Missing.");
  if (!(row.prompt ?? "").trim()) err("prompt", "Missing.");

  for (const f of ["title", "prompt", "acceptance_criteria", "source_reference"] as const) {
    const t = row[f] ?? "";
    const secret = secretIn(t);
    if (secret) err(f, `Holds what looks like ${secret}. Remove it from the row; nothing is read past this.`);
    const inj = injectionIn(t);
    if (inj) warn(f, `${inj}. Kept as data; repository rules still decide.`);
  }
  for (const f of ["session_url", "evidence_url"] as const) {
    const u = row[f];
    if (u && !isHttps(u)) err(f, "Must be an https link.");
  }

  const deps = row.depends_on ?? "";
  const dependsOn = [...new Set(deps.match(PROMPT_ID_ANYWHERE) ?? [])];
  const rest = deps.replace(PROMPT_ID_ANYWHERE, "").split(/[;,]/).map((s) => s.trim()).filter((s) => s.length > 2 && !/^(and|or)$/i.test(s));
  if (dependsOn.includes(promptId)) err("depends_on", "A task can't depend on itself.");

  const { state, legacy } = stateOf(row.status);
  if (legacy && !(legacy in LEGACY_STATUS)) warn("status", `"${legacy}" isn't a known status; read as draft.`);

  const revision = promptRevision(row);
  const approvalBound = !!row.approved && row.approved_revision === revision;
  if (row.approved && row.approved_revision && row.approved_revision !== revision) warn("approved_revision", "The prompt changed after approval. Khaneil must approve this revision.");

  const p = (row.platform ?? "claude_code").trim() as Platform;
  if (!PLATFORMS.includes(p)) warn("platform", `"${row.platform}" isn't a known platform; read as claude_code.`);
  const priority = Number.isFinite(Number(row.priority)) && row.priority != null ? Math.max(1, Math.min(5, Math.round(Number(row.priority)))) : 3;

  return {
    promptId, initiativeId, phase: Number.isFinite(phase) ? phase : 0,
    title: (row.title ?? "").trim(),
    state, legacyStatus: legacy, revision, approvalBound,
    dependsOn, externalDependencies: rest,
    platform: PLATFORMS.includes(p) ? p : "claude_code",
    priority,
    acceptanceCriteria: split(row.acceptance_criteria),
    sessionUrl: row.session_url ?? null,
    evidenceUrl: row.evidence_url ?? null,
    problems, row,
  };
}

const norm = (s: string | null) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export interface QueueReport {
  tasks: QueueTask[];
  /** Problems across rows: duplicate ids, duplicate prompts, unknown or cyclic dependencies. */
  problems: (Problem & { promptId: string })[];
  /** Why each task that isn't next can't start now. */
  waiting: { promptId: string; reason: string }[];
  next: QueueTask | null;
}

/** Checks the whole table and picks the next task one platform may start. */
export function planQueue(rows: QueueRow[], platform: Platform = "claude_code"): QueueReport {
  const tasks = rows.map(parseRow);
  const problems: QueueReport["problems"] = [];
  const byId = new Map<string, QueueTask[]>();
  for (const t of tasks) byId.set(t.promptId, [...(byId.get(t.promptId) ?? []), t]);
  for (const [id, list] of byId) if (id && list.length > 1) problems.push({ promptId: id, severity: "error", field: "prompt_id", message: `Registered ${list.length} times.` });

  const byBody = new Map<string, string>();
  for (const t of tasks) {
    const key = norm(t.row.prompt);
    if (key.length < 40) continue;
    const first = byBody.get(key);
    if (first && first !== t.promptId) problems.push({ promptId: t.promptId, severity: "error", field: "prompt", message: `Same prompt as ${first}: a duplicate initiative.` });
    else byBody.set(key, t.promptId);
  }

  for (const t of tasks) for (const d of t.dependsOn) if (!byId.has(d)) problems.push({ promptId: t.promptId, severity: "error", field: "depends_on", message: `${d} isn't registered.` });

  // Cycles: walk dependencies; a task that reaches itself is in a cycle.
  const deps = new Map(tasks.map((t) => [t.promptId, t.dependsOn]));
  for (const t of tasks) {
    const seen = new Set<string>();
    const stack = [...t.dependsOn];
    while (stack.length) {
      const d = stack.pop() as string;
      if (d === t.promptId) { problems.push({ promptId: t.promptId, severity: "error", field: "depends_on", message: "Its dependencies loop back to it." }); break; }
      if (seen.has(d)) continue;
      seen.add(d);
      stack.push(...(deps.get(d) ?? []));
    }
  }

  const done = (id: string) => byId.get(id)?.[0]?.state === "completed";
  const broken = new Set(problems.filter((p) => p.severity === "error").map((p) => p.promptId));
  const waiting: QueueReport["waiting"] = [];
  const eligible: QueueTask[] = [];
  for (const t of tasks) {
    const why = blocker(t, platform, broken.has(t.promptId), done);
    if (why) waiting.push({ promptId: t.promptId, reason: why });
    else eligible.push(t);
  }
  eligible.sort((a, b) => a.priority - b.priority || a.phase - b.phase || String(a.row.createdAt ?? "").localeCompare(String(b.row.createdAt ?? "")));
  return { tasks, problems, waiting, next: eligible[0] ?? null };
}

function blocker(t: QueueTask, platform: Platform, broken: boolean, done: (id: string) => boolean): string | null {
  if (TERMINAL.has(t.state)) return `Already ${t.state}.`;
  if (t.problems.some((p) => p.severity === "error") || broken) return "The row has errors to fix first.";
  if (t.state === "running" || t.state === "testing" || t.state === "review" || t.state === "awaiting_merge") return `Already ${t.state === "running" || t.state === "testing" ? t.state : `in ${t.state.replace("_", " ")}`}${t.sessionUrl ? " in another session" : ""}.`;
  if (t.platform !== platform) return `Assigned to ${t.platform}.`;
  if (!t.row.approved) return "Waiting for Khaneil's approval.";
  if (!t.approvalBound) return "Approved, but not this exact revision. Khaneil must approve it again.";
  const open = t.dependsOn.filter((d) => !done(d));
  if (open.length) return `Waiting on ${open.join(", ")}.`;
  if (t.externalDependencies.length) return `Needs a person to confirm: ${t.externalDependencies.join("; ")}.`;
  if (t.state === "blocked" || t.state === "failed") return `Marked ${t.state}; Khaneil decides whether it goes back to ready.`;
  return null;
}

/**
 * The conditional update that claims a task: it only matches while the row still has the status and
 * revision that were read, so a second session that read the same row matches nothing.
 */
export function claimUpdate(t: QueueTask, sessionUrl: string): { match: { prompt_id: string; status: string | null }; set: Pick<QueueRow, "status" | "session_url"> } {
  if (!isHttps(sessionUrl)) throw new Error("The session link must be https.");
  return { match: { prompt_id: t.promptId, status: t.row.status }, set: { status: "running", session_url: sessionUrl } };
}

/** What the implementing session reports back. */
export interface QueueResult {
  outcome: "draft_pr" | "blocked" | "failed";
  branch?: string;
  commit?: string;
  prUrl?: string;
  checks?: { name: string; passed: boolean }[];
  summary: string;
  nextAction?: string;
}

/**
 * The row update a result allows. A draft pull request is "review"; nothing here can say
 * "completed", because that needs the merge on main, which only Khaneil does.
 */
export function resultUpdate(t: QueueTask, r: QueueResult, now: number = Date.now()): { match: { prompt_id: string; status: string }; set: Pick<QueueRow, "status" | "evidence_url" | "source_reference"> } {
  if (t.state !== "running" && t.state !== "testing") throw new Error(`${t.promptId} is ${t.state}, not running.`);
  if (r.outcome === "draft_pr" && !(r.prUrl && isHttps(r.prUrl) && /\/pull\/\d+$/.test(r.prUrl))) throw new Error("A draft pull request result needs its https pull request link.");
  const failedChecks = (r.checks ?? []).filter((c) => !c.passed).map((c) => c.name);
  const status: QueueState = r.outcome === "draft_pr" ? "review" : r.outcome;
  const lines = [
    r.summary.trim(),
    r.branch ? `branch ${r.branch}` : "",
    r.commit ? `commit ${r.commit.slice(0, 12)}` : "",
    r.checks?.length ? (failedChecks.length ? `checks failed: ${failedChecks.join(", ")}` : `checks passed: ${r.checks.map((c) => c.name).join(", ")}`) : "",
    r.nextAction ? `next: ${r.nextAction}` : "",
  ].filter(Boolean);
  const note = lines.join(" · ");
  const secret = secretIn(note);
  if (secret) throw new Error(`The result holds what looks like ${secret}.`);
  const prev = (t.row.source_reference ?? "").trim();
  return {
    match: { prompt_id: t.promptId, status: "running" },
    set: { status, evidence_url: r.prUrl ?? t.evidenceUrl, source_reference: `${prev}${prev ? " | " : ""}${dayKey(now)} result: ${note}`.slice(0, 4000) },
  };
}

export type ApprovalDecision =
  | { kind: "approve"; task: QueueTask; update: { match: { prompt_id: string; status: string | null }; set: Pick<QueueRow, "status" | "approved" | "approved_revision"> }; waitsOn: string[] }
  | { kind: "already"; task: QueueTask; waitsOn: string[] }
  | { kind: "rejected"; reasons: string[] };

const APPROVABLE = new Set<QueueState>(["draft", "pending_approval", "approved", "ready", "blocked"]);

/**
 * Whether Khaneil's `/atlas-approve <prompt_id> <revision>` may be written, and the conditional update
 * that writes it. Idempotent: the same revision already approved is "already", with nothing to write.
 * Open dependencies don't stop an approval (the task still waits in `planQueue`); broken ones do.
 */
export function approvalCheck(rows: QueueRow[], promptId: string, revision: string): ApprovalDecision {
  const id = promptId.trim();
  const matches = rows.filter((r) => (r.prompt_id ?? "").trim() === id);
  if (!matches.length) return { kind: "rejected", reasons: [`${id} isn't registered.`] };
  if (matches.length > 1) return { kind: "rejected", reasons: [`${id} is registered ${matches.length} times; fix the duplicate first.`] };
  const plan = planQueue(rows);
  const task = plan.tasks.find((t) => t.row === matches[0]) as QueueTask;
  const reasons: string[] = [];
  if (!/^r[0-9a-f]{16}$/.test(revision.trim())) reasons.push(`"${revision}" isn't a revision (r + 16 hex).`);
  else if (revision.trim() !== task.revision) reasons.push(`Revision ${revision.trim()} is stale; the prompt is now at ${task.revision}. Read it again before approving.`);
  for (const p of task.problems) if (p.severity === "error") reasons.push(`${p.field}: ${p.message}`);
  for (const p of plan.problems) if (p.severity === "error" && p.promptId === id) reasons.push(`${p.field}: ${p.message}`);
  if (!APPROVABLE.has(task.state)) reasons.push(`It is ${task.state}; only a task that hasn't started can be approved.`);
  if (reasons.length) return { kind: "rejected", reasons };
  const done = (d: string) => plan.tasks.find((t) => t.promptId === d)?.state === "completed";
  const waitsOn = [...task.dependsOn.filter((d) => !done(d)), ...task.externalDependencies];
  if (task.approvalBound && task.row.approved) return { kind: "already", task, waitsOn };
  const status = task.state === "pending_approval" || task.state === "draft" ? "approved" : (task.row.status as string);
  return { kind: "approve", task, waitsOn, update: { match: { prompt_id: id, status: task.row.status }, set: { status, approved: true, approved_revision: task.revision } } };
}

/** Read-back check after the write: the stored row must carry this exact approval. */
export function approvalPersisted(rows: QueueRow[], promptId: string, revision: string): boolean {
  const d = approvalCheck(rows, promptId, revision);
  return d.kind === "already";
}
