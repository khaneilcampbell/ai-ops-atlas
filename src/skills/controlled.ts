import * as yaml from "js-yaml";
import type { Agent } from "../catalog/types";
import { WORK_KINDS } from "../missions/departments";
import { assignedIds, authorizeSkill } from "./authorize";
import { proficiency, type Proficiency, type SkillRunEvidence } from "./proficiency";
import { checkOutput } from "./quality";
import { SKILL_REGISTRY, skillById, skillsOf } from "./registry";
import { incidentInvestigation, infrastructureAnalysis, modelSelection, objectivePrioritization, parseFindingInput, parseModelSelectionInput, remediationPlanning } from "./runners/executive";
import { synthesize, type MemoryInput } from "./runners/knowledgeSynthesis";
import { outcomeEvaluation, parseOutcomeInput, parseProfitabilityInput, profitabilityModel } from "./runners/profitabilityModel";
import type { SkillRegistry } from "./types";

// Controlled evaluation (proficiency Level 2): an agent's executor for a skill runs on the fixed
// inputs in skills/<id>/evals/runs.yaml, and each deliverable must pass the skill's quality checks
// and match the expected shape. Only skills with an executor Atlas can run are evaluated here; the
// rest wait for the Skill Runner. Nothing here calls a model or writes anything.

type Executor = (input: unknown) => unknown;

/** Executors Atlas can run itself, with no model. */
export const EXECUTORS: Readonly<Record<string, Executor>> = {
  "knowledge-synthesis": (input) => synthesize(input as MemoryInput[]),
  "profitability-modeling": (input) => profitabilityModel(parseProfitabilityInput(input)),
  "outcome-evaluation": (input) => outcomeEvaluation(parseOutcomeInput(input)),
  "incident-investigation": (input) => incidentInvestigation(parseFindingInput(input)),
  "remediation-planning": (input) => remediationPlanning(parseFindingInput(input)),
  "objective-prioritization": (input) => objectivePrioritization(parseFindingInput(input)),
  "infrastructure-analysis": (input) => infrastructureAnalysis(parseFindingInput(input)),
  "model-selection": (input) => modelSelection(parseModelSelectionInput(input)),
};

interface ControlledRun {
  id: string;
  input: unknown;
  expect: Record<string, number | string>;
}

const runFiles = import.meta.glob("../../skills/*/evals/runs.yaml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const RUNS: Readonly<Record<string, ControlledRun[]>> = Object.fromEntries(
  Object.entries(runFiles).map(([path, text]) => [path.split("/").slice(-3, -2)[0], ((yaml.load(text) as { runs?: ControlledRun[] })?.runs ?? []) as ControlledRun[]]),
);

const ctx = { workKinds: new Set(WORK_KINDS.map((w) => w.id)), mayRun: () => false };

export interface ControlledResult {
  skillId: string;
  version: string;
  passed: number;
  total: number;
  failures: string[];
}

/** Runs a skill's controlled set through its executor. Null when Atlas has no executor or no runs. */
export function runControlled(skillId: string, reg: SkillRegistry = SKILL_REGISTRY): ControlledResult | null {
  const exec = EXECUTORS[skillId];
  const runs = RUNS[skillId];
  const s = skillById(skillId, reg);
  if (!exec || !runs?.length || !s?.version) return null;
  const failures: string[] = [];
  let passed = 0;
  for (const r of runs) {
    const out = exec(r.input) as Record<string, unknown>;
    const q = checkOutput(skillId, out, ctx);
    const wrong = Object.entries(r.expect).filter(([k, v]) => {
      if (k === "kept") return !(out.items as { provenance: { memory_id: string } }[]).some((i) => i.provenance.memory_id === v);
      const got = out[k];
      return (Array.isArray(got) ? got.length : got) !== v;
    });
    if (q.pass && !wrong.length) passed++;
    else failures.push(`${r.id}: ${[...q.failures, ...wrong.map(([k, v]) => `${k} should be ${v}`)].join("; ")}`);
  }
  return { skillId, version: s.version, passed, total: runs.length, failures };
}

export interface AgentSkillProficiency {
  skillId: string;
  name: string;
  tier: string;
  runnable: boolean;
  proficiency: Proficiency;
}

/**
 * Proficiency for each skill an agent is assigned. `runs` is the production evidence (agent_runs tagged
 * skill:<id>@<version> with Khaneil's run_feedback); empty until the Skill Runner records runs.
 */
export function agentProficiency(agent: Pick<Agent, "id" | "registry">, runs: readonly (SkillRunEvidence & { skillId: string })[], nowMs: number, reg: SkillRegistry = SKILL_REGISTRY): AgentSkillProficiency[] {
  const assigned = assignedIds(agent.registry?.skills);
  return skillsOf(agent, reg).map(({ skill, tier }) => {
    const runnable = authorizeSkill({ agentId: agent.id, skillId: skill.id, assigned, registry: reg }).ok;
    const c = runnable ? runControlled(skill.id, reg) : null;
    return {
      skillId: skill.id,
      name: skill.name,
      tier,
      runnable,
      proficiency: proficiency(
        { assigned: true, version: skill.version ?? "0.0.0", controlled: c && { version: c.version, passed: c.passed, total: c.total }, runs: runs.filter((r) => r.skillId === skill.id), perRunBudgetUsd: skill.budget?.perRunUsd },
        nowMs,
      ),
    };
  });
}
