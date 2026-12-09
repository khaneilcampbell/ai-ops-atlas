import * as yaml from "js-yaml";
import { MEMORY_WRITES, REQUIRED_SECTIONS, SKILL_OBJECTIVES, SKILL_PROVIDERS, SKILL_RISKS, SKILL_STATUSES, type MemoryWrite, type SkillDepartment, type SkillEntry, type SkillObjective, type SkillPackage, type SkillProvider, type SkillRisk, type SkillStatus } from "./types";

// Plain parsing of the skill registry and SKILL.md files. No file access here: callers pass text in
// (Vite bundles it in the app; tests read the files). Anything unexpected becomes a problem string.

/** Agent Skills spec: 1-64 chars, lowercase letters, digits and single hyphens, no edge hyphen. */
export const SKILL_NAME_RE = /^(?!-)(?!.*--)[a-z0-9-]{1,64}(?<!-)$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const SHA_RE = /^[0-9a-f]{64}$/;

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const oneOf = <T extends string>(v: unknown, all: readonly T[]): T | undefined => (typeof v === "string" && (all as readonly string[]).includes(v) ? (v as T) : undefined);

export function parseRegistryYaml(text: string): { departments: SkillDepartment[]; skills: SkillEntry[]; problems: string[] } {
  const problems: string[] = [];
  let doc: unknown;
  try {
    doc = yaml.load(text);
  } catch (e) {
    return { departments: [], skills: [], problems: [`skills.yaml does not parse: ${(e as Error).message}`] };
  }
  if (!isObj(doc)) return { departments: [], skills: [], problems: ["skills.yaml must be a mapping"] };

  const departments: SkillDepartment[] = [];
  if (isObj(doc.departments))
    for (const [id, d] of Object.entries(doc.departments)) {
      const objective = isObj(d) ? oneOf(d.objective, SKILL_OBJECTIVES) : undefined;
      if (!isObj(d) || typeof d.name !== "string" || !objective) problems.push(`department ${id}: needs a name and an objective`);
      else departments.push({ id, name: d.name, objective });
    }

  const skills: SkillEntry[] = [];
  const seen = new Set<string>();
  for (const [i, s] of (Array.isArray(doc.skills) ? doc.skills : []).entries()) {
    const at = `skills[${i}]`;
    if (!isObj(s) || typeof s.id !== "string") {
      problems.push(`${at}: needs an id`);
      continue;
    }
    const id = s.id;
    if (!SKILL_NAME_RE.test(id)) problems.push(`${id}: id must be lowercase letters, digits and single hyphens`);
    if (seen.has(id)) problems.push(`${id}: listed twice`);
    seen.add(id);
    const status = oneOf<SkillStatus>(s.status, SKILL_STATUSES);
    if (!status) problems.push(`${id}: unknown status ${String(s.status)}`);
    const objectives = strs(s.objectives).filter((o): o is SkillObjective => (SKILL_OBJECTIVES as readonly string[]).includes(o));
    if (!objectives.length || objectives.length !== strs(s.objectives).length) problems.push(`${id}: objectives must be ascend, genesis or frontier`);
    const providers = strs(s.providers).filter((p): p is SkillProvider => (SKILL_PROVIDERS as readonly string[]).includes(p));
    if (providers.length !== strs(s.providers).length) problems.push(`${id}: unknown provider`);
    const entry: SkillEntry = {
      id,
      name: typeof s.name === "string" ? s.name : id,
      category: typeof s.category === "string" ? s.category : "",
      status: status ?? "draft",
      objectives,
      tools: strs(s.tools),
      providers,
      dependsOn: strs(s.depends_on),
      approvals: strs(s.approvals),
      history: [],
    };
    if (entry.status !== "planned") {
      if (typeof s.version !== "string" || !VERSION_RE.test(s.version)) problems.push(`${id}: version must look like 1.0.0`);
      else entry.version = s.version;
      entry.risk = oneOf<SkillRisk>(s.risk, SKILL_RISKS);
      if (!entry.risk) problems.push(`${id}: risk must be low, medium or high`);
      const tier = s.model_tier;
      if (tier === 0 || tier === 1 || tier === 2) entry.modelTier = tier;
      else problems.push(`${id}: model_tier must be 0, 1 or 2`);
      if (entry.modelTier && !providers.length) problems.push(`${id}: a skill that needs a model lists its providers`);
      const b = isObj(s.budget) ? s.budget : null;
      if (b && typeof b.per_run_usd === "number" && b.per_run_usd >= 0 && typeof b.max_runs_day === "number" && Number.isInteger(b.max_runs_day) && b.max_runs_day > 0)
        entry.budget = { perRunUsd: b.per_run_usd, maxRunsDay: b.max_runs_day };
      else problems.push(`${id}: budget needs per_run_usd (>= 0) and max_runs_day (whole number > 0)`);
      if (entry.modelTier === 0 && entry.budget && entry.budget.perRunUsd > 0) problems.push(`${id}: a rules-only skill has no model budget`);
      const m = isObj(s.memory) ? s.memory : null;
      const writes = m ? oneOf<MemoryWrite>(m.writes, MEMORY_WRITES) : undefined;
      if (m && m.reads === "approved" && writes && typeof m.retain_days === "number") entry.memory = { reads: "approved", writes, retainDays: m.retain_days };
      else problems.push(`${id}: memory needs reads: approved, a known writes value and retain_days`);
      if (s.rollback === "previous_version") entry.rollback = "previous_version";
      else problems.push(`${id}: rollback must be previous_version`);
      const pv = isObj(s.provenance) ? s.provenance : null;
      if (pv && typeof pv.source === "string" && typeof pv.author === "string")
        entry.provenance = { source: pv.source, author: pv.author, reviewedBy: typeof pv.reviewed_by === "string" ? pv.reviewed_by : null, reviewedOn: typeof pv.reviewed_on === "string" ? pv.reviewed_on : null };
      else problems.push(`${id}: provenance needs source and author`);
      for (const h of Array.isArray(s.history) ? s.history : []) {
        if (isObj(h) && typeof h.version === "string" && VERSION_RE.test(h.version) && typeof h.sha256 === "string" && SHA_RE.test(h.sha256))
          entry.history.push({ version: h.version, sha256: h.sha256, date: String(h.date ?? "") });
        else problems.push(`${id}: every history entry needs version and a sha256`);
      }
      if (!entry.history.length) problems.push(`${id}: history needs at least one version`);
      else if (entry.history[entry.history.length - 1].version !== entry.version) problems.push(`${id}: version ${entry.version} is not the last history entry`);
    }
    skills.push(entry);
  }
  return { departments, skills, problems };
}

/** Reads a SKILL.md: YAML frontmatter between --- lines, then the Markdown body. */
export function parseSkillMd(folder: string, text: string): { pkg?: SkillPackage; problems: string[] } {
  const problems: string[] = [];
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replace(/\r\n/g, "\n"));
  if (!m) return { problems: [`${folder}: SKILL.md needs YAML frontmatter between --- lines`] };
  let fm: unknown;
  try {
    fm = yaml.load(m[1]);
  } catch (e) {
    return { problems: [`${folder}: frontmatter does not parse: ${(e as Error).message}`] };
  }
  if (!isObj(fm)) return { problems: [`${folder}: frontmatter must be a mapping`] };
  const allowed = ["name", "description", "license", "compatibility", "metadata", "allowed-tools"];
  for (const k of Object.keys(fm)) if (!allowed.includes(k)) problems.push(`${folder}: frontmatter field ${k} is not in the Agent Skills format`);
  const name = typeof fm.name === "string" ? fm.name : "";
  if (!SKILL_NAME_RE.test(name)) problems.push(`${folder}: name must be 1-64 lowercase letters, digits and single hyphens`);
  if (name !== folder) problems.push(`${folder}: name ${name} must match its folder`);
  const description = typeof fm.description === "string" ? fm.description.trim() : "";
  if (!description || description.length > 1024) problems.push(`${folder}: description must be 1-1024 characters`);
  if (fm["allowed-tools"] !== undefined) problems.push(`${folder}: allowed-tools is not used; tools come from catalog/skills/skills.yaml`);
  const metadata: Record<string, string> = {};
  if (fm.metadata !== undefined) {
    if (!isObj(fm.metadata)) problems.push(`${folder}: metadata must map strings to strings`);
    else
      for (const [k, v] of Object.entries(fm.metadata)) {
        if (typeof v === "string") metadata[k] = v;
        else problems.push(`${folder}: metadata.${k} must be a string`);
      }
  }
  const body = m[2];
  const headings = [...body.matchAll(/^## (.+)$/gm)].map((h) => h[1].trim());
  let last = -1;
  for (const sec of REQUIRED_SECTIONS) {
    const at = headings.indexOf(sec);
    if (at < 0) problems.push(`${folder}: missing section "## ${sec}"`);
    else if (at < last) problems.push(`${folder}: section "## ${sec}" is out of order`);
    else last = at;
  }
  if (body.split("\n").length > 500) problems.push(`${folder}: SKILL.md body is over 500 lines; move detail to references/`);
  return { pkg: { id: folder, name, description, metadata, body, headings }, problems };
}
