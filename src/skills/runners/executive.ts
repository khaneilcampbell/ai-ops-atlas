import { parseExecFinding, type ExecFinding } from "../../executive/yusufProfile";

// Rules-only executors for Yusuf's five priority skills (YUSUF-002B, Khaneil 2026-12-30). Each reads
// the finding lines his executive assessment saves (`G-x · severity · needs Khaneil|no approval:
// problem (owner id)`) and returns the skill's deliverable. No model, no tool call, no write: they
// order, group and plan from what the assessment already proved, and say "unverified" for the rest.

export interface FindingInput {
  /** The record the lines came from, e.g. a mission code. Every evidence ref points back to it. */
  source: string;
  findings: string[];
}

const SEV = { high: 3, medium: 2, low: 1 } as const;
const YUSUF = "agent-operations-lead";

export function parseFindingInput(input: unknown): FindingInput {
  const o = (input ?? {}) as Record<string, unknown>;
  const source = typeof o.source === "string" ? o.source.trim() : "";
  const findings = Array.isArray(o.findings) ? o.findings.filter((x): x is string => typeof x === "string") : [];
  return { source, findings };
}

/** Readable findings only; a line that doesn't parse is reported, never guessed at. */
function readable(input: FindingInput): { found: (ExecFinding & { ref: string })[]; unreadable: string[] } {
  const found: (ExecFinding & { ref: string })[] = [];
  const unreadable: string[] = [];
  for (const line of input.findings) {
    const f = parseExecFinding(line);
    if (!f.id || !f.severity || f.needsKhaneil === null || !f.owner) unreadable.push(line.trim());
    else found.push({ ...f, ref: `${input.source}:${f.id}` });
  }
  return { found, unreadable };
}

// ---- incident-investigation -------------------------------------------------------------------

export function incidentInvestigation(input: FindingInput) {
  const { found, unreadable } = readable(input);
  const incidents = found
    .filter((f) => f.severity !== "low")
    .map((f) => ({
      gap: f.id,
      severity: f.severity,
      owner: f.owner,
      symptom: f.problem,
      evidence: [f.ref],
      // One record shows the symptom; a cause needs its own evidence, which this method has not read.
      cause: { text: "Not documented", status: "unverified" },
      escalate: f.severity === "high" || f.needsKhaneil ? "khaneil" : "owner",
      next_check: `The owner (${f.owner}) reads the records behind ${f.id} and names the cause with two pieces of evidence.`,
    }));
  return { incidents, escalated: incidents.filter((i) => i.escalate === "khaneil").length, unreadable };
}

// ---- remediation-planning ---------------------------------------------------------------------

type StepKind = "read" | "draft_pr" | "write" | "decision";
interface Step {
  action: string;
  actor: string;
  kind: StepKind;
}

/** Plan shape per gap kind, from the assessment's own fixed gap ids. Unknown gaps get the default. */
const PLAYBOOK: Record<string, (owner: string) => { steps: Step[]; acceptance: string; rollback: string }> = {
  "G-incidents": (o) => ({
    steps: [
      { action: "Group the open incidents by failing check and name each cause", actor: o, kind: "read" },
      { action: "Open one draft pull request per cause", actor: o, kind: "draft_pr" },
      { action: "Review and merge each pull request", actor: "khaneil", kind: "decision" },
    ],
    acceptance: "No engineering incident older than 7 days stays open.",
    rollback: "Revert the pull request.",
  }),
  "G-orphan-steps": (o) => ({
    steps: [
      { action: "List the open steps on closed missions and why each stayed open", actor: o, kind: "read" },
      { action: "Draft the engine fix so a rejected mission closes its steps", actor: "development-hub-lead", kind: "draft_pr" },
      { action: "Close the existing open steps on closed missions", actor: "khaneil", kind: "write" },
    ],
    acceptance: "Every closed mission has no open step.",
    rollback: "Reopen the listed steps from the saved list; revert the pull request.",
  }),
  "G-jobs-failing": (o) => ({
    steps: [
      { action: "Group failed cloud jobs by error and count each", actor: o, kind: "read" },
      { action: "Open one draft pull request per repeated error", actor: "development-hub-lead", kind: "draft_pr" },
    ],
    acceptance: "Cloud job failures in 7 days fall below 3.",
    rollback: "Revert the pull request.",
  }),
  "G-eng-remediation-off": () => ({
    steps: [{ action: "Decide whether to switch engineering auto-repair on", actor: "khaneil", kind: "decision" }],
    acceptance: "Khaneil's decision is recorded.",
    rollback: "Switch it off again.",
  }),
  "G-n8n-silent": (o) => ({
    steps: [{ action: "Read each silent workflow's schedule and last executions", actor: o, kind: "read" }],
    acceptance: "Each silent workflow is explained or has a fix proposed.",
    rollback: "Nothing to roll back: read only.",
  }),
  "G-goals-unowned": (o) => ({
    steps: [
      { action: "Propose an owning agent for each goal", actor: o, kind: "read" },
      { action: "Confirm the owners in Compass", actor: "khaneil", kind: "decision" },
    ],
    acceptance: "Every active Compass goal has an owning agent.",
    rollback: "Clear the owner in Compass.",
  }),
  "G-reservations": (o) => ({
    steps: [
      { action: "List the model calls stuck as reserved", actor: o, kind: "read" },
      { action: "Close the stuck reservations as failed", actor: "khaneil", kind: "write" },
    ],
    acceptance: "No model call stays reserved for more than 30 minutes.",
    rollback: "Nothing to restore: closed reservations held no money.",
  }),
};

const DEFAULT_PLAY = (o: string) => ({
  steps: [
    { action: "Read the records behind the finding", actor: o, kind: "read" as StepKind },
    { action: "Propose a fix", actor: o, kind: "read" as StepKind },
  ],
  acceptance: "The owner proposes a fix with evidence.",
  rollback: "Nothing to roll back: read only.",
});

export function remediationPlanning(input: FindingInput) {
  const { found, unreadable } = readable(input);
  const plans = found.map((f) => {
    const p = (PLAYBOOK[f.id] ?? DEFAULT_PLAY)(f.owner!);
    const needsOwner = f.needsKhaneil || p.steps.some((s) => s.kind !== "read");
    return { gap: f.id, severity: f.severity, steps: p.steps, approval: needsOwner ? "khaneil" : "none", acceptance: p.acceptance, rollback: p.rollback, evidence: [f.ref] };
  });
  return { plans, needs_khaneil: plans.filter((p) => p.approval === "khaneil").length, unreadable };
}

// ---- objective-prioritization -----------------------------------------------------------------

export function objectivePrioritization(input: FindingInput) {
  const { found, unreadable } = readable(input);
  const scored = found.map((f) => {
    const reasons = [`${f.severity} severity`];
    // Within one severity: what Yusuf can move himself comes before what waits on someone else.
    let score = SEV[f.severity!] * 10;
    if (f.owner === YUSUF) {
      score += 2;
      reasons.push("Yusuf owns it");
    }
    if (!f.needsKhaneil) {
      score += 1;
      reasons.push("no approval needed to start");
    }
    return { gap: f.id, severity: f.severity, score, reasons, evidence: [f.ref] };
  });
  scored.sort((a, b) => b.score - a.score || a.gap.localeCompare(b.gap));
  const ranked = scored.map((s, i) => ({ rank: i + 1, ...s }));
  return { ranked, first: ranked[0]?.gap ?? null, unreadable };
}

// ---- infrastructure-analysis (production diagnostics) -----------------------------------------

/** Which production component each assessment gap is a symptom of. Goals and records are not infrastructure. */
const COMPONENT: Record<string, string> = {
  "G-jobs-failing": "Cloud worker (Oracle)",
  "G-reservations": "Model gateway",
  "G-n8n-silent": "n8n schedules",
  "G-incidents": "CI and engineering",
  "G-eng-remediation-off": "CI and engineering",
};
const COMPONENTS = ["Cloud worker (Oracle)", "Model gateway", "n8n schedules", "CI and engineering"];

export function infrastructureAnalysis(input: FindingInput) {
  const { found, unreadable } = readable(input);
  const components = COMPONENTS.map((name) => {
    const hits = found.filter((f) => COMPONENT[f.id] === name);
    const worst = Math.max(0, ...hits.map((f) => SEV[f.severity!]));
    // No finding is not proof of health: the assessment reports gaps only, so silence stays unknown.
    const state = !hits.length ? "unknown" : worst >= 2 ? "failing" : "degraded";
    return { name, state, evidence: hits.map((f) => f.ref), gaps: hits.map((f) => f.id) };
  });
  const not_infrastructure = found.filter((f) => !COMPONENT[f.id]).map((f) => f.id);
  return { components, failing: components.filter((c) => c.state === "failing").length, not_infrastructure, unreadable };
}

// ---- model-selection --------------------------------------------------------------------------

export const DATA_CLASSES = ["public", "aggregate", "private"] as const;
type DataClass = (typeof DATA_CLASSES)[number];

export interface ModelOption {
  provider: string;
  model: string;
  /** 1 light, 2 advanced. */
  tier: 1 | 2;
  /** Has at least one successful live call on record. */
  verified: boolean;
  /** Highest data class this model may see for this agent. */
  maxClass: DataClass;
  estCostUsd: number;
  remainingUsd: number;
}

export interface ModelSelectionInput {
  task: { gap: string; dataClass: DataClass; tier: 1 | 2 };
  skill: { id: string; status: string };
  options: ModelOption[];
}

export function parseModelSelectionInput(input: unknown): ModelSelectionInput {
  const o = (input ?? {}) as Partial<Record<keyof ModelSelectionInput, unknown>>;
  return {
    task: (o.task ?? {}) as ModelSelectionInput["task"],
    skill: (o.skill ?? {}) as ModelSelectionInput["skill"],
    options: (Array.isArray(o.options) ? o.options : []) as ModelOption[],
  };
}

const rank = (c: DataClass) => DATA_CLASSES.indexOf(c);

export function modelSelection(input: ModelSelectionInput) {
  const refused: { model: string; reason: string }[] = [];
  const reasons: string[] = [];
  if (input.skill.status !== "approved") {
    return { skill: null, model: null, fallback: null, reasons: [`${input.skill.id} is ${input.skill.status}, not approved`], refused, cost_usd: 0 };
  }
  const fits = input.options.filter((m) => {
    const name = `${m.provider}/${m.model}`;
    if (!m.verified) refused.push({ model: name, reason: "no successful live call on record" });
    else if (rank(m.maxClass) < rank(input.task.dataClass)) refused.push({ model: name, reason: `may see ${m.maxClass} data, the task holds ${input.task.dataClass}` });
    else if (m.tier < input.task.tier) refused.push({ model: name, reason: "below the tier the task needs" });
    else if (m.estCostUsd > m.remainingUsd) refused.push({ model: name, reason: "not enough budget left" });
    else return true;
    return false;
  });
  // Cheapest model that fits first; the next one is the fallback.
  fits.sort((a, b) => a.estCostUsd - b.estCostUsd || a.tier - b.tier);
  const pick = (m?: ModelOption) => (m ? { provider: m.provider, model: m.model } : null);
  if (fits[0]) reasons.push(`cheapest authorized, verified model allowed to see ${input.task.dataClass} data`);
  else reasons.push("no authorized model fits; nothing runs");
  return { skill: input.skill.id, model: pick(fits[0]), fallback: pick(fits[1]), reasons, refused, cost_usd: fits[0]?.estCostUsd ?? 0 };
}
