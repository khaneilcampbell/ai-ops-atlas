import type { Agent } from "../catalog/types";
import { capability } from "../intelligence/capabilities";
import { parseRegistryYaml, parseSkillMd } from "./parse";
import { STANDARD_2_SECTIONS, SKILL_TIERS, type SkillEntry, type SkillPackage, type SkillRegistry, type SkillTier } from "./types";

// The Atlas Skill Registry: catalog/skills/skills.yaml (governance) joined with skills/<id>/SKILL.md
// (portable instructions). One registry; Mission Control, the Explorer graph and dashboards read it here.

export function buildRegistry(registryYaml: string, skillMds: Readonly<Record<string, string>>): SkillRegistry {
  const { departments, skills, problems } = parseRegistryYaml(registryYaml);
  const packages = new Map<string, NonNullable<ReturnType<typeof parseSkillMd>["pkg"]>>();
  for (const [folder, text] of Object.entries(skillMds)) {
    const r = parseSkillMd(folder, text);
    problems.push(...r.problems);
    if (r.pkg) packages.set(folder, r.pkg);
  }
  const ids = new Set(skills.map((s) => s.id));
  const cats = new Set(["foundational", ...departments.map((d) => d.id)]);
  for (const s of skills) {
    if (!cats.has(s.category)) problems.push(`${s.id}: category ${s.category} is not foundational or a department`);
    for (const t of s.tools) if (!capability(t)) problems.push(`${s.id}: tool ${t} is not an Atlas capability`);
    for (const d of s.dependsOn) if (!ids.has(d)) problems.push(`${s.id}: depends on unknown skill ${d}`);
    const pkg = packages.get(s.id);
    if (s.status === "planned") {
      if (pkg) problems.push(`${s.id}: has a SKILL.md but is still planned`);
      continue;
    }
    if (s.kind === "reference") {
      if (pkg) problems.push(`${s.id}: a reference skill has no SKILL.md; it points at ${s.reference ?? "a file"}`);
      continue;
    }
    if (pkg && s.standard === 2) problems.push(...standardTwoProblems(s.id, pkg));
    if (!pkg) problems.push(`${s.id}: no skills/${s.id}/SKILL.md`);
    else if (pkg.metadata["atlas-version"] !== s.version) problems.push(`${s.id}: SKILL.md atlas-version ${pkg.metadata["atlas-version"]} != registry version ${s.version}`);
  }
  for (const folder of packages.keys()) if (!ids.has(folder)) problems.push(`skills/${folder}: not in catalog/skills/skills.yaml`);
  return { departments, skills, packages, problems };
}

/** Standard 2: each extra section is present, after "Failure handling" and before "Evaluation". */
export function standardTwoProblems(id: string, pkg: Pick<SkillPackage, "headings" | "body">): string[] {
  const out: string[] = [];
  const at = (h: string) => pkg.headings.indexOf(h);
  for (const sec of STANDARD_2_SECTIONS) {
    const i = at(sec);
    if (i < 0) out.push(`${id}: standard 2 needs a "## ${sec}" section`);
    else if (!(i > at("Failure handling") && i < at("Evaluation"))) out.push(`${id}: "## ${sec}" goes after Failure handling and before Evaluation`);
    else {
      const text = pkg.body.split(`## ${sec}`)[1]?.split(/^## /m)[0] ?? "";
      if ((text.match(/^- /gm) ?? []).length < 2) out.push(`${id}: "## ${sec}" lists at least two restrictions as bullets`);
    }
  }
  return out;
}

const registryFiles = import.meta.glob("../../catalog/skills/skills.yaml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const skillFiles = import.meta.glob("../../skills/*/SKILL.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

export const SKILL_REGISTRY: SkillRegistry = buildRegistry(
  Object.values(registryFiles)[0] ?? "",
  Object.fromEntries(Object.entries(skillFiles).map(([path, text]) => [path.split("/").slice(-2, -1)[0], text])),
);

export const skillById = (id: string, reg: SkillRegistry = SKILL_REGISTRY): SkillEntry | undefined => reg.skills.find((s) => s.id === id);

export interface AssignedSkill {
  skill: SkillEntry;
  tier: SkillTier;
}

/** An agent's assigned skills from its catalog entry (`registry.skills`), known skills only. */
export function skillsOf(agent: Pick<Agent, "registry">, reg: SkillRegistry = SKILL_REGISTRY): AssignedSkill[] {
  const a = agent.registry?.skills;
  if (!a) return [];
  return SKILL_TIERS.flatMap((tier) => a[tier].map((id) => skillById(id, reg)).filter((s): s is SkillEntry => !!s).map((skill) => ({ skill, tier })));
}

/** Catalog cross-checks: every assigned skill exists, sits in one tier, and foundational ones are foundational. */
export function assignmentProblems(agents: readonly Pick<Agent, "id" | "registry">[], reg: SkillRegistry = SKILL_REGISTRY): string[] {
  const out: string[] = [];
  for (const a of agents) {
    const s = a.registry?.skills;
    if (!s) continue;
    const all = SKILL_TIERS.flatMap((t) => s[t]);
    if (new Set(all).size !== all.length) out.push(`${a.id}: a skill is assigned more than once`);
    for (const t of SKILL_TIERS)
      for (const id of s[t]) {
        const sk = skillById(id, reg);
        if (!sk) out.push(`${a.id}: unknown skill ${id}`);
        else if (sk.status === "retired") out.push(`${a.id}: ${id} is retired`);
        else if (t === "foundational" && sk.category !== "foundational") out.push(`${a.id}: ${id} is not a foundational skill`);
        else if (t !== "foundational" && sk.category === "foundational") out.push(`${a.id}: ${id} is foundational, list it under foundational`);
      }
  }
  return out;
}
