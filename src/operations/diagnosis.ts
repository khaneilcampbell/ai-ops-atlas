import { redact } from "../observability/policy";
import type { NewTask } from "../tasks/store";
import { classifyFailure, retryEligible, type FailureClass } from "./recovery";

// Failure diagnosis (ATLAS-N8N-001 P02 self-healing, 2027-01-02). Pattern from the n8n template "AI-powered
// workflow error analysis and fix suggestions" (n8n.io/workflows/9375), rebuilt without a model: every
// failure from n8n executions, Oracle runtime jobs or GitHub runs is redacted, fingerprinted and grouped, so
// 48 failed jobs read as the 3 causes they are. Each cause gets a fixed-rule class (recovery.ts), a bounded
// retry plan, one remediation recommendation and a verification rule: a cause counts as fixed only when
// enough later runs of the same work succeeded after the fix, never because someone said so.
//
// It reads records the caller already has and changes nothing. Its only output is a task-desk draft per
// cause (deduplicated by intakeKey, always needing Khaneil's approval). No agent edits a live workflow here.

export type FailureSource = "n8n" | "runtime" | "github";

export interface FailureRecord {
  source: FailureSource;
  /** What failed: an n8n workflow id, a runtime work kind, a GitHub workflow. */
  subject: string;
  /** The n8n node or step, when the source says. */
  step?: string | null;
  at: string;
  error: string;
  executionId: string;
  /** https link to the run, no query string. */
  url?: string | null;
}

/** A run of the same subject that succeeded, used only to verify a fix. */
export interface SuccessRecord {
  source: FailureSource;
  subject: string;
  at: string;
}

export type Owner = "khaneil" | "engineering" | "wait";

interface KnownCause {
  id: string;
  label: string;
  test: RegExp;
  cls: FailureClass;
  owner: Owner;
  remediation: string;
  /** Automatic retries allowed for this cause (0 = none), and whether to wait for a reset first. */
  retries: number;
  waitFor?: string;
}

// Causes seen in Atlas's own records (atlas.runtime_jobs Dec 26 to Jan 2, RUNTIME-001, VELOCITY-001). Order
// matters: the first match wins. Anything else falls through to classifyFailure and is never auto-retried
// unless that says transient.
export const KNOWN_CAUSES: readonly KnownCause[] = [
  { id: "privacy-guard", label: "Privacy guard held the input back", test: /looks like it holds|so it isn't sent/i, cls: "permanent", owner: "engineering", remediation: "The step's input looks like it carries personal or payment data, so the guard refused to send it. Fix what the step puts in its prompt; never loosen the guard.", retries: 0 },
  { id: "quality-checks", label: "Answer failed its quality checks", test: /without an answer that passed its checks|check\(s\) failed/i, cls: "permanent", owner: "engineering", remediation: "Retries don't recover this (VELOCITY-001). Save the failing answer as a regression fixture (P04), then fix the prompt, the checks or the step budget in a reviewed PR.", retries: 0 },
  { id: "run-limit", label: "Agent's daily run limit reached", test: /already ran \d+ times today|\(limit \d+\)/i, cls: "budget", owner: "wait", remediation: "The agent hit its daily run cap. Wait for tomorrow, or Khaneil raises the cap; look for a loop that starts the same work too often.", retries: 0, waitFor: "the next day" },
  { id: "budget-stop", label: "Stopped at its spending budget", test: /passed the \$[\d.]+ budget|budget (is )?used|cap reached/i, cls: "budget", owner: "khaneil", remediation: "The work's budget was smaller than its cost. Khaneil decides whether to give it a budget; a $0 budget means free models only.", retries: 0 },
  { id: "route-policy", label: "No model allowed on the agent's route", test: /uses paid providers, not the free tier|no model on .{0,40}route/i, cls: "config", owner: "khaneil", remediation: "The agent's model route and its allowed providers disagree. Khaneil picks the route (Control plane) or grants a provider; Atlas never grants one itself.", retries: 0 },
  { id: "free-model-quota", label: "Free model allowance used up", test: /resource[_ ]exhausted|quota|free tier|free requests|requests per day|of \d+ free/i, cls: "budget", owner: "wait", remediation: "Wait for the daily reset (midnight Pacific, 3 AM ET, for Gemini) or move the step to the Claude backup. Don't retry before the reset: it fails again.", retries: 0, waitFor: "the provider's daily reset" },
  { id: "output-cut-off", label: "Model answer cut off", test: /max_tokens|ran out of room|cut off at the output limit/i, cls: "permanent", owner: "engineering", remediation: "The step's output limit is too small for its schema. Shrink the form or raise max_tokens in a reviewed PR.", retries: 0 },
  { id: "bad-output", label: "Answer didn't match its schema", test: /not json|didn't match|unexpected [a-z_]+|invalid output|failed validation/i, cls: "permanent", owner: "engineering", remediation: "The prompt or schema needs a fix; add the failing answer as a regression fixture (P04) before changing it.", retries: 0 },
  { id: "model-busy", label: "Model overloaded or slow", test: /high demand|still busy|overloaded/i, cls: "transient", owner: "wait", remediation: "The provider was busy. One later retry is fine; if it keeps happening, move the step off the free model.", retries: 1 },
  { id: "no-evidence", label: "No source could be read", test: /no source could be read/i, cls: "config", owner: "engineering", remediation: "The research step couldn't reach any source, so nothing was sent to a model. Check the source list and the fetch tool's reach from the worker.", retries: 0 },
  { id: "module-missing", label: "Code or module missing on the worker", test: /modulenotfounderror|no module named|cannot find module|module not found/i, cls: "config", owner: "engineering", remediation: "The worker runs an older build. Check the worker's build commit against main, then rebuild the VM (Khaneil's Oracle step). Retrying changes nothing.", retries: 0 },
  { id: "credential", label: "Key or permission refused", test: /\b(401|403)\b|unauthori[sz]ed|forbidden|invalid (api )?key|credential/i, cls: "auth", owner: "khaneil", remediation: "A key is wrong, expired or missing a permission. Khaneil checks the named credential; Atlas never changes credentials.", retries: 0 },
  { id: "lease-expired", label: "Worker took the job and never reported", test: /no report before the claim ran out/i, cls: "uncertain", owner: "engineering", remediation: "The outcome is unknown. Reconcile the job (did it write anything?) before any retry, then check the worker's heartbeat and logs.", retries: 0 },
  { id: "worker-offline", label: "No worker picked the job up", test: /not claimed before the task deadline|worker is offline/i, cls: "config", owner: "khaneil", remediation: "The cloud worker is down or not polling. Check its heartbeat; restarting it is Khaneil's step.", retries: 0 },
  { id: "database-unavailable", label: "Database briefly unavailable", test: /\b503\b|service unavailable|hyperdrive|connection (reset|refused|terminated)/i, cls: "transient", owner: "wait", remediation: "Usually passes on its own. Retry with backoff up to the cap; if it keeps failing, check the database status page.", retries: 2 },
  { id: "rate-limited", label: "Rate limited", test: /\b429\b|rate limit|too many requests/i, cls: "transient", owner: "wait", remediation: "Retry after the provider's wait time, at most the cap. If it repeats daily, lower the schedule.", retries: 2 },
  { id: "timeout", label: "Took too long", test: /timed? ?out|timeout|deadline exceeded/i, cls: "transient", owner: "engineering", remediation: "Retry once. If it times out again, raise the step's limit or split the work in a reviewed PR.", retries: 1 },
];

/** Most automatic retries any cause gets, whatever the table says. */
export const RETRY_CAP = 2;
/** Successful runs after the fix needed before a cause counts as fixed. */
export const VERIFY_SUCCESSES = 3;
const EXCERPT = 240;

/** The error with secrets, emails and long numbers masked, and ids, times and counts flattened, so the same failure always fingerprints the same. */
export function normalizeError(text: string): string {
  const flat = text.replace(/\b\d{4}-\d{2}-\d{2}[tT ][\d:.]+[zZ]?/g, "<time>");
  return redact(flat)
    .toLowerCase()
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/g, "<id>")
    .replace(/\b[0-9a-f]{12,}\b/g, "<id>")
    .replace(/\d+/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

/** FNV-1a, so the fingerprint is stable across runs and machines without crypto. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function causeOf(error: string): { id: string; label: string; cls: FailureClass; owner: Owner; remediation: string; retries: number; waitFor?: string } {
  const k = KNOWN_CAUSES.find((c) => c.test.test(error));
  if (k) return { id: k.id, label: k.label, cls: k.cls, owner: k.owner, remediation: k.remediation, retries: Math.min(k.retries, RETRY_CAP), ...(k.waitFor ? { waitFor: k.waitFor } : {}) };
  const cls = classifyFailure(error);
  const retries = cls === "transient" ? 1 : 0;
  return { id: `unknown-${cls}`, label: "Not a known cause", cls, owner: "engineering", remediation: "No rule matches this error. An engineer reads one redacted sample and adds a rule here, so the next one is known. Atlas won't guess a fix.", retries };
}

/** Same subject, same step, same cause and same normalized error = one fingerprint. */
export function fingerprint(f: Pick<FailureRecord, "source" | "subject" | "step" | "error">): string {
  const c = causeOf(f.error);
  // Known causes group by cause alone, so one quota cause covers every message wording; unknown ones keep their text.
  const key = [f.source, f.subject, f.step ?? "", c.id, c.id.startsWith("unknown-") ? normalizeError(f.error) : ""].join("|");
  return `fp-${hash(key)}`;
}

export type VerifyState = "unverified" | "verifying" | "fixed" | "recurring";

export interface Diagnosis {
  fingerprint: string;
  source: FailureSource;
  subject: string;
  step: string | null;
  cause: { id: string; label: string };
  failureClass: FailureClass;
  count: number;
  firstAt: string;
  lastAt: string;
  /** Newest first, at most 5. */
  executions: { id: string; at: string; url: string | null }[];
  /** One redacted, shortened sample of the error. */
  excerpt: string;
  retry: { eligible: boolean; maxAttempts: number; reason: string; waitFor: string | null };
  owner: Owner;
  remediation: string;
  verification: { state: VerifyState; successesSinceFix: number; needed: number; rule: string };
  task: NewTask;
}

const https = (u?: string | null) => (u && /^https:\/\/[^\s?#]+$/.test(u) && u.length <= 300 ? u : null);

/**
 * Groups failures into diagnoses, newest first. `fixedAt` maps a fingerprint to when its fix went live
 * (a merge or rebuild time a person recorded); without one the cause stays unverified.
 */
export function diagnose(failures: readonly FailureRecord[], successes: readonly SuccessRecord[], fixedAt: Readonly<Record<string, string>> = {}): Diagnosis[] {
  const groups = new Map<string, FailureRecord[]>();
  for (const f of failures) {
    if (!f.subject || !f.executionId || Number.isNaN(Date.parse(f.at))) continue;
    const fp = fingerprint(f);
    const g = groups.get(fp);
    if (g) {
      if (!g.some((x) => x.executionId === f.executionId)) g.push(f);
    } else groups.set(fp, [f]);
  }
  const out: Diagnosis[] = [];
  for (const [fp, list] of groups) {
    const sorted = [...list].sort((a, b) => b.at.localeCompare(a.at));
    const last = sorted[0];
    const c = causeOf(last.error);
    const elig = retryEligible(c.cls);
    const maxAttempts = elig.ok ? c.retries : 0;
    const fix = fixedAt[fp];
    let state: VerifyState = "unverified";
    let successesSinceFix = 0;
    if (fix) {
      const fixMs = Date.parse(fix);
      const failedAfter = sorted.some((f) => Date.parse(f.at) > fixMs);
      successesSinceFix = successes.filter((s) => s.source === last.source && s.subject === last.subject && Date.parse(s.at) > fixMs).length;
      state = failedAfter ? "recurring" : successesSinceFix >= VERIFY_SUCCESSES ? "fixed" : "verifying";
    }
    const subjectLabel = `${last.source === "runtime" ? "cloud job" : last.source === "n8n" ? "n8n workflow" : "GitHub workflow"} ${last.subject}${last.step ? ` (${last.step})` : ""}`;
    const excerpt = redact(last.error).replace(/\s+/g, " ").trim().slice(0, EXCERPT);
    const retryReason = !elig.ok ? elig.reason : maxAttempts === 0 ? "This cause doesn't clear by retrying." : `Up to ${maxAttempts} automatic ${maxAttempts === 1 ? "retry" : "retries"} with backoff (the existing execution policy), then stop.`;
    out.push({
      fingerprint: fp,
      source: last.source,
      subject: last.subject,
      step: last.step ?? null,
      cause: { id: c.id, label: c.label },
      failureClass: c.cls,
      count: sorted.length,
      firstAt: sorted[sorted.length - 1].at,
      lastAt: last.at,
      executions: sorted.slice(0, 5).map((f) => ({ id: f.executionId, at: f.at, url: https(f.url) })),
      excerpt,
      retry: { eligible: maxAttempts > 0, maxAttempts, reason: retryReason, waitFor: c.waitFor ?? null },
      owner: c.owner,
      remediation: c.remediation,
      verification: { state, successesSinceFix, needed: VERIFY_SUCCESSES, rule: `Fixed only after ${VERIFY_SUCCESSES} successful runs of ${last.subject} after the fix went live and no new failure with this fingerprint.` },
      task: {
        title: `Fix: ${c.label}, ${subjectLabel}`.slice(0, 160),
        description: [`${sorted.length} failure(s) from ${sorted[sorted.length - 1].at} to ${last.at}.`, `Cause: ${c.label} (${c.cls}).`, `Recommendation: ${c.remediation}`, `Retry: ${retryReason}`, `Sample (redacted): ${excerpt}`, `Verify: fixed only after ${VERIFY_SUCCESSES} later successful runs.`, "No agent changes a live workflow, credential or the worker from this task."].join("\n"),
        priority: sorted.length >= 5 || c.cls === "auth" ? "high" : "medium",
        source: "system",
        requiresApproval: true,
        intakeKey: `self-heal:${fp}`,
        maxAttempts: 1,
      },
    });
  }
  return out.sort((a, b) => b.lastAt.localeCompare(a.lastAt) || b.count - a.count);
}

/** A runtime_jobs row as `recentJobs` style queries return it, plus its id. */
export interface RuntimeJobRow {
  id: string;
  work: string;
  state: string;
  finished_at: string | null;
  error: string | null;
}

/** Splits runtime job rows into failures and successes. Cancelled jobs and queue deadlines (never claimed) are neither. */
export function fromRuntimeJobs(rows: readonly RuntimeJobRow[]): { failures: FailureRecord[]; successes: SuccessRecord[] } {
  const failures: FailureRecord[] = [];
  const successes: SuccessRecord[] = [];
  for (const r of rows) {
    if (!r.finished_at) continue;
    if (r.state === "reported") successes.push({ source: "runtime", subject: r.work, at: r.finished_at });
    else if (r.state === "failed" || (r.state === "expired" && !/not claimed before the task deadline/i.test(r.error ?? "")))
      failures.push({ source: "runtime", subject: r.work, at: r.finished_at, error: r.error ?? "No error recorded", executionId: r.id, url: null });
  }
  return { failures, successes };
}

/** An n8n execution summary (public API / MCP search shape) with the error text the caller read for it. */
export interface N8nExecutionRow {
  id: string;
  workflowId: string;
  status: string;
  stoppedAt: string | null;
  lastNodeExecuted?: string | null;
  error?: string | null;
}

export function fromN8nExecutions(rows: readonly N8nExecutionRow[], baseUrl = "https://khancam15.app.n8n.cloud"): { failures: FailureRecord[]; successes: SuccessRecord[] } {
  const failures: FailureRecord[] = [];
  const successes: SuccessRecord[] = [];
  for (const r of rows) {
    if (!r.stoppedAt) continue;
    if (r.status === "success") successes.push({ source: "n8n", subject: r.workflowId, at: r.stoppedAt });
    else if (r.status === "error" || r.status === "crashed")
      failures.push({ source: "n8n", subject: r.workflowId, step: r.lastNodeExecuted ?? null, at: r.stoppedAt, error: r.error ?? `Execution ${r.status}`, executionId: r.id, url: `${baseUrl}/workflow/${encodeURIComponent(r.workflowId)}/executions/${encodeURIComponent(r.id)}` });
  }
  return { failures, successes };
}
