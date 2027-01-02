/**
 * Why a mission step failed, in plain words, and what to do next (thread 61, 2027-01-02).
 *
 * A failed step's error is a chain of refusals written by the crew, the gateway and the providers
 * (for example "Claude refused: … already ran 25 times today (limit 24). Then Gemini: … UNAVAILABLE").
 * Khaneil was pressing Retry without knowing whether a retry could work, and every retry of a crew
 * step spends several model calls. This reads the chain and says, for the first cause:
 *  - whether Retry can help now, only later, or not until something changes;
 *  - the Fix with Claude request for the failures that a code or setting change fixes.
 *
 * Pure: no network and no storage. The error text is untrusted; it only goes into a FixRequest,
 * which the handoff redacts and fences off as data.
 */
import { AGENT_INTELLIGENCE } from "../intelligence/providers";
import { FIX_QUEUE_REPO, type FixRequest } from "../lib/fixWithClaude";
import { formatTime } from "../lib/timezone";
import type { MissionTaskView, MissionView } from "./types";

export type FailureCause =
  | "daily_limit"
  | "free_quota"
  | "provider_busy"
  | "output_cut"
  | "checks_failed"
  | "budget"
  | "not_claimed"
  | "autonomy"
  | "code_error"
  | "unknown";

/** now: retrying is likely to work; later: not before a reset or an outage passes; change: not until a setting or the code changes. */
export type RetryOutlook = "now" | "later" | "change";

export interface StepDiagnosis {
  cause: FailureCause;
  /** Every cause found in the chain, first one first (the backup provider usually fails second). */
  causes: FailureCause[];
  /** One plain sentence: what went wrong. */
  why: string;
  /** One plain sentence: what to do next. */
  next: string;
  retry: RetryOutlook;
  /** Fix with Claude is offered when a code or setting change is the fix (or the cause is unclear). */
  fixable: boolean;
}

interface Rule {
  cause: FailureCause;
  test: RegExp;
}

/** Order matters only for ties at the same position in the text: the earliest match in the chain wins. */
const RULES: Rule[] = [
  { cause: "daily_limit", test: /already ran \d+ times today \(limit \d+\)/i },
  { cause: "free_quota", test: /used \d+ of \d+ free requests|free (tier|requests?) (is )?(used up|spent)|RESOURCE_EXHAUSTED/i },
  { cause: "output_cut", test: /cut off at the output limit|max_tokens/i },
  { cause: "budget", test: /passed the \$[\d.]+ budget|over_budget|monthly (stop|budget) (reached|spent)/i },
  { cause: "checks_failed", test: /\d+ check\(s\) failed|checks? failed|verification_failed/i },
  { cause: "not_claimed", test: /not claimed before the task deadline/i },
  { cause: "autonomy", test: /autonomy ceiling/i },
  { cause: "provider_busy", test: /UNAVAILABLE|high demand|overloaded|\b(429|503|529)\b|timed? ?out|timeout|didn't answer/i },
  { cause: "code_error", test: /Traceback|TypeError|ReferenceError|ModuleNotFoundError|No module named|SyntaxError|undefined is not|cannot read propert/i },
];

/** Every cause in the error chain, in the order the chain mentions them. */
export function failureCauses(text: string | null | undefined): FailureCause[] {
  if (!text) return [];
  const hits = RULES.map((r) => ({ cause: r.cause, at: text.search(r.test) })).filter((h) => h.at >= 0);
  return hits.sort((a, b) => a.at - b.at).map((h) => h.cause);
}

const LIMIT = /already ran (\d+) times today \(limit (\d+)\)/i;

/** UTC midnight after `now`: the gateway counts an agent's runs from UTC midnight (server/intelligence/gateway.ts dayStart). */
export const nextUtcMidnight = (now: Date) => new Date(Math.floor(now.getTime() / 86_400_000 + 1) * 86_400_000);

function describe(cause: FailureCause, text: string, agentId: string, now: Date): Omit<StepDiagnosis, "cause" | "causes"> {
  switch (cause) {
    case "daily_limit": {
      const m = LIMIT.exec(text);
      const was = m ? Number(m[2]) : null;
      const limit = AGENT_INTELLIGENCE[agentId]?.runsPerDay ?? null;
      if (was !== null && limit !== null && limit > was)
        return {
          why: `The agent hit its daily limit of ${was} model calls. The limit is now ${limit} a day, so this has been fixed since.`,
          next: "Retry now.",
          retry: "now",
          fixable: false,
        };
      return {
        why: `The agent used all ${was ?? "its"} model calls for today, so Claude refused the step.`,
        next: `Retry after the count resets at ${formatTime(nextUtcMidnight(now), { hour: "numeric", minute: "2-digit" })} (midnight UTC), or use Fix with Claude to look at raising the limit (that change needs your OK).`,
        retry: "later",
        fixable: true,
      };
    }
    case "free_quota":
      return {
        why: "Gemini's free requests for today are used up.",
        next: "Retry after it resets at midnight Pacific; nothing paid is spent meanwhile.",
        retry: "later",
        fixable: false,
      };
    case "provider_busy":
      return {
        why: "The AI provider was busy or too slow to answer. That is on their side, not in Atlas.",
        next: "Retry in a few minutes.",
        retry: "now",
        fixable: false,
      };
    case "output_cut":
      return {
        why: "The model's answer was cut off at its length limit, so the crew could not read it.",
        next: "Retrying gives the same result. Use Fix with Claude to make the answer shorter or the limit larger.",
        retry: "change",
        fixable: true,
      };
    case "checks_failed":
      return {
        why: "The crew finished, but its answer failed Atlas's quality checks, so nothing was kept.",
        next: "Retrying usually fails the same way. Use Fix with Claude to find which checks failed and fix the crew.",
        retry: "change",
        fixable: true,
      };
    case "budget":
      return {
        why: "The step would spend more than this mission's budget allows.",
        next: "Raise the mission budget in Mission Control, or switch on Free AI only, then retry.",
        retry: "change",
        fixable: false,
      };
    case "not_claimed":
      return {
        why: "The cloud worker did not pick the step up in time.",
        next: "Check the worker is running (Intel, Runtime), then retry. Fix with Claude can look into it.",
        retry: "later",
        fixable: true,
      };
    case "autonomy":
      return {
        why: "Your autonomy ceiling is lower than this mission needs, so Atlas paused it.",
        next: "Raise the ceiling in Mission Control, then resume.",
        retry: "change",
        fixable: false,
      };
    case "code_error":
      return {
        why: "The step hit an error in Atlas's own code.",
        next: "Retrying gives the same error. Use Fix with Claude.",
        retry: "change",
        fixable: true,
      };
    default:
      return {
        why: "Atlas couldn't tell why this step failed.",
        next: "Use Fix with Claude to look into it before retrying.",
        retry: "change",
        fixable: true,
      };
  }
}

/** The diagnosis for one failed or blocked step, or null when the step has nothing to diagnose. */
export function diagnoseStep(t: Pick<MissionTaskView, "state" | "error" | "blockedReason" | "agentId">, now = new Date()): StepDiagnosis | null {
  if (t.state !== "failed" && t.state !== "blocked") return null;
  const text = t.error ?? t.blockedReason ?? "";
  // A step blocked only because an earlier step failed has nothing of its own to fix.
  if (t.state === "blocked" && /can't start: .* failed/i.test(text) && !t.error) return null;
  const causes = failureCauses(text);
  const cause = causes[0] ?? "unknown";
  return { cause, causes: causes.length ? causes : ["unknown"], ...describe(cause, text, t.agentId, now) };
}

/** The Fix with Claude request for a failed step: the mission, the step, the agent and the full error. */
export function stepFixRequest(m: Pick<MissionView, "code" | "title">, t: Pick<MissionTaskView, "id" | "title" | "agentId" | "agentName" | "work" | "attempts" | "error" | "blockedReason">, d: StepDiagnosis): FixRequest {
  return {
    kind: "Mission step failed",
    title: `${m.code}: ${t.title}`,
    detail: [
      `Mission ${m.code} "${m.title}". Step "${t.title}" (${t.work}) by ${t.agentName || t.agentId} (${t.agentId}) failed after ${t.attempts} attempt${t.attempts === 1 ? "" : "s"}.`,
      `Atlas's reading: ${d.why}`,
      `Error: ${t.error ?? t.blockedReason ?? "none recorded"}`,
      "Raising a limit, budget or permission needs Khaneil's OK in the pull request.",
    ].join(" "),
    repo: FIX_QUEUE_REPO,
  };
}
