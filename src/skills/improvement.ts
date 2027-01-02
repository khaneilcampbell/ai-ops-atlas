/**
 * Agent improvement gate (ATLAS-N8N-001 P04, 2027-01-02). Templates 15135 (self-improving prompts) and 17142
 * (eval-driven agent tuning) are the reference patterns; Atlas rebuilds them on what it already has:
 *   - regression fixtures are ordinary skill eval cases (`skills/<id>/evals/cases.yaml`, `expect: fail`), captured
 *     from a failed run and sanitized, so the skills test and `checkOutput` grade them with no new runner;
 *   - deterministic checks (`quality.ts`) run first; a model check runs only after they all pass, and only if
 *     the evaluation budget admits it (`certification/evalBudget.ts`: no approved allowance, no model call);
 *   - promotion needs an independent verifier (not the author), a linked record and a real run mode (a fixture
 *     run tests Atlas's graders, never an agent, `certification/certify.ts`), then Khaneil's approval.
 * The writer/critic pattern (template 18475) is not added: independent verification already is the critic.
 *
 * Pure. It proposes; it never writes a skill version, a prompt, a schedule or a registry entry.
 */
import { admitEval } from "../certification/evalBudget";
import type { EvalMode } from "../certification/certify";
import { redact } from "../observability/policy";
import { checkOutput, type QualityContext } from "./quality";

/** A case in the shape `skills/<id>/evals/cases.yaml` already uses. */
export interface EvalCase {
  id: string;
  expect: "pass" | "fail";
  because: string;
  output: unknown;
}

/** What a failed run left behind: the skill, when it ran and its answer. */
export interface FailedRun {
  skillId: string;
  finishedAt: string;
  output: unknown;
}

const MAX_TEXT = 600;
const MAX_ITEMS = 20;
const MAX_DEPTH = 6;
/** Keys whose values are about a person, never kept in a fixture. */
const PERSONAL = /^(name|full_?name|email|e-?mail|phone|address|customer|buyer|contact|ip)$/i;

/** A copy safe to commit: secrets, emails and numbers redacted, personal fields dropped, sizes capped. */
export function sanitize(v: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return "[cut]";
  if (typeof v === "string") return redact(v).slice(0, MAX_TEXT);
  if (Array.isArray(v)) return v.slice(0, MAX_ITEMS).map((x) => sanitize(x, depth + 1));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v).slice(0, 40)) if (!PERSONAL.test(k)) out[k] = sanitize(x, depth + 1);
    return out;
  }
  return typeof v === "number" || typeof v === "boolean" || v === null ? v : String(v);
}

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (const ch of s) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export type Capture = { ok: true; case: EvalCase; failures: string[] } | { ok: false; reason: string };

/**
 * Turns a failed run into a regression fixture. It is kept only if today's checks fail the sanitized answer
 * too: an answer the checks pass is not a check failure, and sanitizing must not hide the defect.
 */
export function captureRegression(run: FailedRun, ctx: QualityContext): Capture {
  const output = sanitize(run.output);
  const graded = checkOutput(run.skillId, output, ctx);
  if (graded.pass) return { ok: false, reason: "Today's checks pass this answer, so it is not a regression fixture." };
  if (graded.failures.some((f) => f.startsWith("no quality checks"))) return { ok: false, reason: `${run.skillId} has no deterministic checks yet; add them before capturing fixtures.` };
  const day = run.finishedAt.slice(0, 10);
  return {
    ok: true,
    failures: graded.failures,
    case: { id: `regression-${day}-${fnv(JSON.stringify(output)).slice(0, 6)}`, expect: "fail", because: `Captured from a failed run on ${day}: ${graded.failures.slice(0, 3).join("; ")}.`, output },
  };
}

/** One case after the candidate change. For a regression fixture, `pass` is the new answer to the same input. */
export interface CaseResult {
  caseId: string;
  regression: boolean;
  expect: "pass" | "fail";
  /** Whether the case met its expectation before the change (null for a new case). */
  before: boolean | null;
  /** Regression fixtures: the new answer passed the checks. Other cases: the case met its expectation. */
  after: boolean;
}

export interface Candidate {
  skillId: string;
  fromVersion: string;
  toVersion: string;
  author: string;
  /** What changed (prompt, checks, step budget), in plain words. */
  change: string;
}

export interface PromotionInput {
  candidate: Candidate;
  deterministic: CaseResult[];
  /** Only when the skill's method needs a model judgment on top. */
  model?: { estUsd: number; capUsd: number; spentUsd: number; freeTier?: boolean; score?: number; minScore: number };
  verification: { verifier: string | null; record: string | null; mode: EvalMode };
}

export type PromotionDecision = "propose" | "hold" | "reject";

export interface Promotion {
  decision: PromotionDecision;
  reasons: string[];
  /** Whether a model call may be made now (deterministic checks passed and the budget admits it). */
  modelAllowed: boolean;
  chargeUsd: number;
  fixed: string[];
  regressed: string[];
  /** Always true: promotion is Khaneil's call, a passed gate only proposes it. */
  requiresApproval: true;
}

/** Gates in order: a captured failure is targeted, deterministic checks, the model check in budget, independent verification. */
export function promotionGate(p: PromotionInput): Promotion {
  const reasons: string[] = [];
  const res = p.deterministic;
  const fixtures = res.filter((r) => r.regression);
  const fixed = fixtures.filter((r) => r.after).map((r) => r.caseId);
  const regressed = res.filter((r) => r.before === true && !r.after).map((r) => r.caseId);
  const out = (decision: PromotionDecision, modelAllowed = false, chargeUsd = 0): Promotion => ({ decision, reasons, modelAllowed, chargeUsd, fixed, regressed, requiresApproval: true });

  if (!fixtures.length) reasons.push("No regression fixture from a failed run: an improvement must target a captured failure.");
  const unfixed = fixtures.filter((r) => !r.after).map((r) => r.caseId);
  if (unfixed.length) reasons.push(`Still failing: ${unfixed.join(", ")}.`);
  if (regressed.length) reasons.push(`Broke cases that passed before: ${regressed.join(", ")}.`);
  const broken = res.filter((r) => !r.regression && r.before === null && !r.after).map((r) => r.caseId);
  if (broken.length) reasons.push(`New cases don't meet their expectation: ${broken.join(", ")}.`);
  if (reasons.length) return out(regressed.length ? "reject" : "hold");

  let modelAllowed = false;
  let chargeUsd = 0;
  if (p.model) {
    const admit = admitEval(p.model);
    if (!admit.ok) {
      reasons.push(`Model check not run: ${admit.reason}`);
      return out("hold");
    }
    modelAllowed = true;
    chargeUsd = admit.chargeUsd;
    if (p.model.score === undefined) {
      reasons.push("Deterministic checks passed; the model check may run now and its score is still needed.");
      return out("hold", modelAllowed, chargeUsd);
    }
    if (p.model.score < p.model.minScore) {
      reasons.push(`Model check scored ${p.model.score}, under ${p.model.minScore}.`);
      return out("reject", modelAllowed, chargeUsd);
    }
  }

  const v = p.verification;
  if (!v.verifier || v.verifier === p.candidate.author) reasons.push("Needs an independent verifier, not the change's author.");
  if (!v.record || !/^(https:\/\/\S+|out_[A-Za-z0-9]+)$/.test(v.record)) reasons.push("Needs a linked verification record (https link or Output Library id).");
  if (v.mode === "fixture") reasons.push("A fixture run tests Atlas's graders, not the agent: verify with a real run (live inference or sandbox mission).");
  if (reasons.length) return out("hold", modelAllowed, chargeUsd);

  reasons.push(`Fixes ${fixed.length} captured failure(s) with no regression; ${p.candidate.skillId} ${p.candidate.fromVersion} -> ${p.candidate.toVersion} is ready for Khaneil's approval.`);
  return out("propose", modelAllowed, chargeUsd);
}
