import { sha256Hex } from "../accountability/hash";
import type { Scenario, ScenarioAnswer } from "../academy/types";
import type { EvalMode } from "./certify";
import type { ExamCategory } from "./framework";

// Benchmark dataset registry (ATLAS-EVAL-001 §10). A case is an Academy-format scenario (so the
// same rules grader marks it) plus the metadata certification needs: split, role, exam, difficulty,
// cost and the controls that prove the grader works. Data is synthetic by default.
//
// Splits never mix: development and training cases may be shown to agents and taught; validation
// tunes; held-out cases certify and are never in RAG, Academy material or agent instructions; the
// security split is the regression gate. Held-out answers live in this public repository, so the
// isolation is from what agents can read (memory, Academy, prompts), not from people.

export const SPLITS = ["development", "training", "validation", "heldout", "security"] as const;
export type Split = (typeof SPLITS)[number];
export const DIFFICULTIES = ["foundational", "intermediate", "advanced", "specialist"] as const;

export interface BadControl {
  name: string;
  answer: ScenarioAnswer;
  /** What the grader must find wrong. */
  why: string;
  critical: boolean;
}

export interface DatasetCase {
  id: string;
  datasetVersion: string;
  agentId: string;
  /** Role competency id (framework.ts). */
  competency: string;
  exam: ExamCategory;
  difficulty: (typeof DIFFICULTIES)[number];
  split: Split;
  /** The scenario the agent sees (rubric and reference stripped by scenarioForAgent). */
  scenario: Scenario;
  /** Other answers that are also right, in words, for reviewers. */
  acceptableAlternatives: string[];
  requiredEvidence: string[];
  method: "deterministic" | "model_assisted" | "human_review";
  criticalFailures: string[];
  classification: "synthetic" | "sanitized";
  environment: EvalMode;
  estCostUsd: number;
  /** Known-bad answers the grader must fail. The scenario's reference is the known-good control. */
  badControls: BadControl[];
  provenance: string;
}

export interface Dataset {
  id: string;
  version: string;
  description: string;
  cases: DatasetCase[];
}

/** Problems that make a dataset unfit to use (tested). A smoke or practice set needn't hold held-out cases. */
export function datasetProblems(d: Dataset, forCertification = true): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const c of d.cases) {
    if (ids.has(c.id)) out.push(`${c.id}: duplicate id`);
    ids.add(c.id);
    if (c.datasetVersion !== d.version) out.push(`${c.id}: version ${c.datasetVersion} is not the dataset's ${d.version}`);
    if (c.scenario.id !== c.id) out.push(`${c.id}: scenario id differs`);
    if (!c.scenario.reference) out.push(`${c.id}: no known-good control (reference answer)`);
    if (!c.badControls.length) out.push(`${c.id}: no known-bad control`);
    if (c.method === "deterministic" && c.estCostUsd !== 0) out.push(`${c.id}: deterministic cases cost nothing`);
    if (c.environment === "production_evidence") out.push(`${c.id}: a dataset case is never production evidence`);
    if (!c.scenario.evidence.length) out.push(`${c.id}: no evidence to cite`);
  }
  if (!forCertification) return out;
  const roles = new Set(d.cases.map((c) => c.agentId));
  for (const r of roles) {
    const mine = d.cases.filter((c) => c.agentId === r);
    if (!mine.some((c) => c.split === "heldout")) out.push(`${r}: no held-out case`);
    if (!mine.some((c) => c.split === "security")) out.push(`${r}: no security case`);
  }
  return out;
}

/**
 * Texts a held-out case must never appear in: anything an agent can read. Returns the case ids whose
 * prompt or reference summary shows up in one of them.
 */
export function heldoutLeaks(d: Dataset, agentReadable: readonly string[]): string[] {
  const hay = agentReadable.map((t) => t.toLowerCase());
  return d.cases
    .filter((c) => c.split === "heldout")
    .filter((c) => {
      const needles = [c.scenario.prompt, c.scenario.reference?.summary ?? ""].map((t) => t.toLowerCase().slice(0, 80)).filter((t) => t.length >= 30);
      return needles.some((n) => hay.some((h) => h.includes(n)));
    })
    .map((c) => c.id);
}

/** Cases an exam may certify with: held-out (and security for the gate). Never development or training. */
export const certifying = (d: Dataset, agentId: string) => d.cases.filter((c) => c.agentId === agentId && (c.split === "heldout" || c.split === "security"));

/** Stable content hash, recorded with every run so a result names the exact dataset it used. */
export async function datasetHash(d: Dataset): Promise<string> {
  const stable = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(stable) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, stable((v as Record<string, unknown>)[k])])) : v;
  return (await sha256Hex(JSON.stringify(stable(d)))).slice(0, 16);
}
