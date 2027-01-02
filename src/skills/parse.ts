import * as yaml from "js-yaml";
import { MEMORY_WRITES, REQUIRED_SECTIONS, TOOL_DATA_CLASSES, TOOL_LIMITS, SKILL_DOMAINS, SKILL_KINDS, SKILL_OBJECTIVES, SKILL_PROVIDERS, SKILL_RISKS, SKILL_STATUSES, type MemoryWrite, type SkillDepartment, type SkillDomain, type SkillEntry, type SkillKind, type SkillObjective, type SkillPackage, type SkillProvider, type SkillRisk, type SkillStatus, type ToolDataClass, type ToolSpec } from "./types";

// Plain parsing of the skill registry and SKILL.md files. No file access here: callers pass text in
// (Vite bundles it in the app; tests read the files). Anything unexpected becomes a problem string.

/** Agent Skills spec: 1-64 chars, lowercase letters, digits and single hyphens, no edge hyphen. */
export const SKILL_NAME_RE = /^(?!-)(?!.*--)[a-z0-9-]{1,64}(?<!-)$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const SHA_RE = /^[0-9a-f]{64}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** A repository-relative file path: no leading slash, no "..", no URL. */
const REPO_PATH_RE = /^(?!\/)(?!.*\.\.)(?!.*:\/\/)[A-Za-z0-9._/-]+$/;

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
    const domain = oneOf<SkillDomain>(s.domain, SKILL_DOMAINS);
    if (!domain) problems.push(`${id}: domain must be one of ${SKILL_DOMAINS.join(", ")}`);
    const kind = s.kind === undefined ? "executable" : oneOf<SkillKind>(s.kind, SKILL_KINDS);
    if (!kind) problems.push(`${id}: kind must be executable, reference or tool`);
    const providers = strs(s.providers).filter((p): p is SkillProvider => (SKILL_PROVIDERS as readonly string[]).includes(p));
    if (providers.length !== strs(s.providers).length) problems.push(`${id}: unknown provider`);
    const entry: SkillEntry = {
      id,
      name: typeof s.name === "string" ? s.name : id,
      category: typeof s.category === "string" ? s.category : "",
      domain: domain ?? "",
      kind: kind ?? "executable",
      status: status ?? "draft",
      objectives,
      tools: strs(s.tools),
      providers,
      dependsOn: strs(s.depends_on),
      approvals: strs(s.approvals),
      history: [],
    };
    if (entry.status !== "planned") {
      const rv = isObj(s.review) ? s.review : null;
      if (rv && typeof rv.last === "string" && DATE_RE.test(rv.last) && typeof rv.every_days === "number" && Number.isInteger(rv.every_days) && rv.every_days > 0 && rv.every_days <= 365)
        entry.review = { last: rv.last, everyDays: rv.every_days };
      else problems.push(`${id}: review needs last (YYYY-MM-DD) and every_days (1-365)`);
    }
    if (entry.status !== "planned" && entry.kind === "reference") {
      // Reference knowledge: read, never run. It names the file it points at and holds no tools or model.
      if (typeof s.reference === "string" && REPO_PATH_RE.test(s.reference)) entry.reference = s.reference;
      else problems.push(`${id}: a reference skill names a repository file in reference`);
      if (entry.tools.length || entry.providers.length || s.model_tier !== undefined || s.budget !== undefined) problems.push(`${id}: a reference skill has no tools, providers, model tier or budget`);
    } else if (entry.status !== "planned") {
      if (s.reference !== undefined) problems.push(`${id}: only a reference skill has a reference`);
      if (s.standard === undefined || s.standard === 1 || s.standard === 2) entry.standard = (s.standard as 1 | 2 | undefined) ?? 1;
      else problems.push(`${id}: standard must be 1 or 2`);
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
      if (entry.kind === "tool") entry.tool = parseTool(id, s, entry, problems);
      else if (s.tool !== undefined) problems.push(`${id}: only a tool skill has a tool block`);
    }
    skills.push(entry);
  }
  return { departments, skills, problems };
}

const SUPPORT_RE = /^[a-z]+\.[a-z_]+(:[a-z_]+)?$/;

/**
 * A tool skill's block. The rules keep a tool small and inert: code and schema live under tools/<id>/,
 * it needs no model and no outside package, sees only public data, and stays inside TOOL_LIMITS.
 */
function parseTool(id: string, s: Raw, entry: SkillEntry, problems: string[]): ToolSpec | undefined {
  const t = isObj(s.tool) ? s.tool : null;
  if (!t) {
    problems.push(`${id}: a tool skill needs a tool block (entry, sha256, schema, supports, dependencies, data_class, sandbox)`);
    return undefined;
  }
  const before = problems.length;
  const base = `tools/${id}/`;
  const entryPath = typeof t.entry === "string" ? t.entry : "";
  if (entryPath !== `${base}tool.py`) problems.push(`${id}: tool.entry must be ${base}tool.py`);
  const sha256 = typeof t.sha256 === "string" && /^[0-9a-f]{64}$/.test(t.sha256) ? t.sha256 : "";
  if (!sha256) problems.push(`${id}: tool.sha256 must be the sha256 of ${base}tool.py`);
  const schema = typeof t.schema === "string" ? t.schema : "";
  if (schema !== `${base}schema.json`) problems.push(`${id}: tool.schema must be ${base}schema.json`);
  const supports = strs(t.supports);
  if (!supports.length || supports.some((x) => !SUPPORT_RE.test(x))) problems.push(`${id}: tool.supports lists work kinds, e.g. research.product_intelligence:niche_scout`);
  const dependencies = strs(t.dependencies);
  if (!Array.isArray(t.dependencies) || dependencies.length) problems.push(`${id}: tool.dependencies must be [] (standard library only until a package allowlist exists)`);
  const dataClass = oneOf<ToolDataClass>(t.data_class, TOOL_DATA_CLASSES);
  if (!dataClass) problems.push(`${id}: tool.data_class must be ${TOOL_DATA_CLASSES.join(" or ")}`);
  const sb = isObj(t.sandbox) ? t.sandbox : null;
  const lim = (k: string, max: number) => (sb && typeof sb[k] === "number" && Number.isInteger(sb[k]) && (sb[k] as number) > 0 && (sb[k] as number) <= max ? (sb[k] as number) : undefined);
  const timeoutMs = lim("timeout_ms", TOOL_LIMITS.timeoutMs);
  const memoryMb = lim("memory_mb", TOOL_LIMITS.memoryMb);
  const maxOutputKb = lim("max_output_kb", TOOL_LIMITS.maxOutputKb);
  if (!timeoutMs || !memoryMb || !maxOutputKb) problems.push(`${id}: tool.sandbox needs timeout_ms (<= ${TOOL_LIMITS.timeoutMs}), memory_mb (<= ${TOOL_LIMITS.memoryMb}) and max_output_kb (<= ${TOOL_LIMITS.maxOutputKb})`);
  if (entry.modelTier !== 0 || entry.providers.length) problems.push(`${id}: a tool skill runs no model (model_tier 0, no providers)`);
  if (entry.budget && (entry.budget.perRunUsd !== 0 || entry.budget.maxRunsDay > TOOL_LIMITS.maxRunsDay)) problems.push(`${id}: a tool skill costs $0 a run and runs at most ${TOOL_LIMITS.maxRunsDay} times a day`);
  if (!entry.tools.includes("tool.run_sandboxed")) problems.push(`${id}: a tool skill lists the tool.run_sandboxed capability`);
  if (problems.length > before || !dataClass || !timeoutMs || !memoryMb || !maxOutputKb) return undefined;
  return { entry: entryPath, sha256, schema, supports, dependencies, dataClass, sandbox: { timeoutMs, memoryMb, maxOutputKb } };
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
