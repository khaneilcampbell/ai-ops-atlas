import type { MissionReceipt, ReceiptAction, ReceiptOutcome } from "./receipt";

// What the Mission Receipt card shows (Khaneil picked design A, 2026-12-22): three plain answers on top
// (outcome, proof, cost), numbered "why" lines, details folded underneath. Pure: it only rewords the receipt
// the server derived (receipt.ts); it never decides an outcome itself.

export type ReceiptTone = "good" | "warn" | "bad" | "neutral";

export interface ReceiptAnswer {
  label: string;
  value: string;
  sub: string;
  tone: ReceiptTone;
}

export interface ReceiptFold {
  label: string;
  summary: string;
  lines: string[];
}

export interface ReceiptCardView {
  subtitle: string;
  answers: [ReceiptAnswer, ReceiptAnswer, ReceiptAnswer];
  whyTitle: string;
  why: string[];
  folds: ReceiptFold[];
}

const TONE: Record<ReceiptOutcome, ReceiptTone> = {
  successful: "good",
  partial: "warn",
  unverified: "warn",
  blocked: "warn",
  failed: "bad",
  in_progress: "neutral",
  cancelled: "neutral",
};

const OUTCOME_SUB: Record<ReceiptOutcome, string> = {
  successful: "proven",
  partial: "proven, not all done",
  unverified: "not proven",
  blocked: "waiting",
  failed: "did not work",
  in_progress: "still running",
  cancelled: "not counted",
};

const WHY_TITLE: Record<ReceiptOutcome, string> = {
  successful: "Why it counts as proven",
  partial: "Why it is only partly done",
  unverified: "Why it isn't proven",
  blocked: "Why it is waiting",
  failed: "Why it failed",
  in_progress: "Where it stands",
  cancelled: "Why it doesn't count",
};

const TOOL_NAME: Record<ReceiptAction["tool"], string> = {
  n8n: "n8n",
  oracle: "the cloud worker",
  atlas: "Atlas",
  owner: "you",
  unavailable: "no live path",
};

const usd = (n: number) => `$${n.toFixed(2)}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function listOf(words: string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

export function receiptCard(r: MissionReceipt, when: (iso: string) => string): ReceiptCardView {
  const checked = r.evidence.filter((e) => e.verified).length;
  const total = r.evidence.length;
  const steps = r.actions.filter((a) => a.tool !== "owner");
  const tools = r.tools.filter((t) => t !== "owner");
  const done = r.timeline.completedAt;
  const subtitle =
    r.verification.acceptedByOwner && done
      ? `Accepted by Khaneil · ${when(done)}`
      : r.mode === "dry_run"
        ? "Dry run · nothing ran for real"
        : `Started ${when(r.timeline.createdAt)}`;

  const linkCount = r.evidence.reduce((n, e) => n + e.refs.length, 0);
  const retries = r.recoveries.length;
  const tokens =
    r.resources.inputTokens != null || r.resources.outputTokens != null ? (r.resources.inputTokens ?? 0) + (r.resources.outputTokens ?? 0) : null;

  return {
    subtitle,
    answers: [
      { label: "Outcome", value: r.outcomeLabel, sub: OUTCOME_SUB[r.outcome], tone: TONE[r.outcome] },
      {
        label: "Proof",
        value: total ? `${checked} of ${total}` : "None yet",
        sub: total ? "reports checked" : "no reports filed",
        tone: total && checked === total ? "good" : total ? "warn" : "neutral",
      },
      {
        label: "Cost",
        value: usd(r.resources.spentUsd),
        sub: `of ${usd(r.resources.budgetUsd)}`,
        tone: r.resources.spentUsd > r.resources.budgetUsd ? "bad" : "neutral",
      },
    ],
    whyTitle: WHY_TITLE[r.outcome],
    why: r.reasons,
    folds: [
      {
        label: "Who did what",
        summary: steps.length
          ? `${plural(r.agents.length, "agent")}, ${plural(steps.length, "step")}, ${tools.length === 1 ? `all on ${TOOL_NAME[tools[0]!]}` : `on ${listOf(tools.map((t) => TOOL_NAME[t]))}`}`
          : "No steps yet",
        lines: r.actions.map((a) => {
          const run = a.executionId ? ` · run ${a.executionId}` : "";
          const tries = a.attempts > 1 ? ` · ${a.attempts} tries` : "";
          const who = a.tool === "owner" ? "you" : a.tool === "unavailable" ? `${a.agentName}, no live path yet` : `${a.agentName} on ${TOOL_NAME[a.tool]}`;
          return `${a.title} · ${who}${run}${tries}`;
        }),
      },
      {
        label: "Problems and retries",
        summary:
          retries || r.problems.length
            ? [r.problems.length ? plural(r.problems.length, "problem") : "", retries ? plural(retries, "retry", "retries") : ""].filter(Boolean).join(" · ")
            : "None",
        lines: [...r.problems.map((p) => `${p.title}: ${p.blockedReason ?? p.error ?? p.state}`), ...r.recoveries.map((x) => `${when(x.at)} · ${x.detail}`)],
      },
      {
        label: "Evidence",
        summary: plural(linkCount, "link"),
        lines: r.evidence.map(
          (e) => `${e.title}${e.version > 1 ? ` (version ${e.version})` : ""} · ${e.dryRun ? "dry run" : e.verified ? "checked" : "not checked"} · ${plural(e.refs.length, "link")}`,
        ),
      },
      {
        label: "Cost and use",
        summary: `${usd(r.resources.spentUsd)} of ${usd(r.resources.budgetUsd)}`,
        lines: [
          plural(r.resources.attempts, "attempt"),
          r.resources.modelCalls == null ? "Model calls: not reported" : `Model calls: ${r.resources.modelCalls}`,
          tokens == null ? "Tokens: not reported" : `Tokens: ${tokens.toLocaleString("en-US")}`,
        ],
      },
      { label: "Impact", summary: r.impact.summary, lines: [] },
    ],
  };
}
