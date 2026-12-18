import * as yaml from "js-yaml";
import {
  COMPETENCY_STATUSES,
  CURRICULUM_STAGES,
  DOMAINS,
  MATURITY_LEVELS,
  REQUIRED_SECTIONS,
  SOURCE_KINDS,
  STAGE_LEVEL,
  type CompetencyEntry,
  type CompetencyPackage,
  type CurriculumStage,
  type Domain,
  type DomainEntry,
  type Enrollment,
  type KnowledgeSource,
  type MaturityLevel,
  type Rubric,
  type RubricMention,
  type RubricNumber,
  type Scenario,
  type ScenarioAnswer,
} from "./types";

// Plain parsing of the Academy files. No file access: callers pass text in (Vite bundles it in the
// app; tests read the files). Anything unexpected becomes a problem string, never a silent default.

const ID_RE = /^(?!-)(?!.*--)[a-z0-9-]{1,64}(?<!-)$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const oneOf = <T extends string>(v: unknown, all: readonly T[]): T | undefined => (typeof v === "string" && (all as readonly string[]).includes(v) ? (v as T) : undefined);
const str = (v: unknown): string => (typeof v === "string" ? v : v instanceof Date ? v.toISOString().slice(0, 10) : "");

function load(text: string, file: string, problems: string[]): unknown {
  try {
    return yaml.load(text);
  } catch (e) {
    problems.push(`${file} does not parse: ${(e as Error).message}`);
    return null;
  }
}

export interface RegistryDoc {
  version: number;
  domains: DomainEntry[];
  competencies: CompetencyEntry[];
  sources: KnowledgeSource[];
  enrollments: Enrollment[];
  problems: string[];
}

export function parseAcademyYaml(text: string): RegistryDoc {
  const problems: string[] = [];
  const empty: RegistryDoc = { version: 0, domains: [], competencies: [], sources: [], enrollments: [], problems };
  const doc = load(text, "academy.yaml", problems);
  if (!isObj(doc)) {
    if (!problems.length) problems.push("academy.yaml must be a mapping");
    return empty;
  }

  const domains: DomainEntry[] = [];
  for (const d of Array.isArray(doc.domains) ? doc.domains : []) {
    const id = isObj(d) ? oneOf<Domain>(d.id, DOMAINS) : undefined;
    if (!isObj(d) || !id || typeof d.name !== "string") problems.push(`domain ${isObj(d) ? String(d.id) : "?"}: unknown id or no name`);
    else domains.push({ id, name: d.name, means: str(d.means) });
  }
  for (const d of DOMAINS) if (!domains.some((x) => x.id === d)) problems.push(`domain ${d} is missing`);

  const sources: KnowledgeSource[] = [];
  for (const s of Array.isArray(doc.sources) ? doc.sources : []) {
    if (!isObj(s) || typeof s.id !== "string") {
      problems.push("a source needs an id");
      continue;
    }
    const kind = oneOf(s.kind, SOURCE_KINDS);
    const status = oneOf(s.status, ["candidate", "validated"] as const);
    const url = str(s.url);
    if (!kind) problems.push(`source ${s.id}: unknown kind ${String(s.kind)}`);
    if (!status) problems.push(`source ${s.id}: status must be candidate or validated`);
    if (!/^https:\/\//.test(url)) problems.push(`source ${s.id}: url must be https`);
    const validatedOn = str(s.validated_on) || null;
    const validatedBy = str(s.validated_by) || null;
    if (status === "validated" && (!validatedOn || !DATE_RE.test(validatedOn) || !validatedBy)) problems.push(`source ${s.id}: validated needs validated_on (date) and validated_by`);
    if (sources.some((x) => x.id === s.id)) problems.push(`source ${s.id}: listed twice`);
    sources.push({ id: s.id, title: str(s.title), publisher: str(s.publisher), url, kind: kind ?? "internal", status: status ?? "candidate", validatedOn, validatedBy });
  }

  const competencies: CompetencyEntry[] = [];
  for (const c of Array.isArray(doc.competencies) ? doc.competencies : []) {
    if (!isObj(c) || typeof c.id !== "string") {
      problems.push("a competency needs an id");
      continue;
    }
    const id = c.id;
    if (!ID_RE.test(id)) problems.push(`${id}: id must be lowercase letters, digits and single hyphens`);
    if (competencies.some((x) => x.id === id)) problems.push(`${id}: listed twice`);
    const domain = oneOf<Domain>(c.domain, DOMAINS);
    if (!domain) problems.push(`${id}: unknown domain ${String(c.domain)}`);
    else if (domain === "experiential" || domain === "collaborative") problems.push(`${id}: ${domain} is computed from mission evidence, not taught`);
    const status = oneOf(c.status, COMPETENCY_STATUSES);
    if (!status) problems.push(`${id}: unknown status ${String(c.status)}`);
    const version = str(c.version);
    if (!VERSION_RE.test(version)) problems.push(`${id}: version must be x.y.z`);
    const srcs = strs(c.sources);
    for (const s of srcs) if (!sources.some((x) => x.id === s)) problems.push(`${id}: unknown source ${s}`);
    if (!srcs.length) problems.push(`${id}: needs at least one approved source`);
    competencies.push({ id, name: str(c.name) || id, domain: domain ?? "professional", version, status: status ?? "draft", skills: strs(c.skills), workKinds: strs(c.work_kinds), sources: srcs });
  }

  const enrollments: Enrollment[] = [];
  for (const e of Array.isArray(doc.enrollments) ? doc.enrollments : []) {
    if (!isObj(e) || typeof e.agent !== "string") {
      problems.push("an enrollment needs an agent");
      continue;
    }
    const list: Enrollment["competencies"] = [];
    for (const c of Array.isArray(e.competencies) ? e.competencies : []) {
      const target = isObj(c) && typeof c.target === "number" && (MATURITY_LEVELS as readonly number[]).includes(c.target) ? (c.target as MaturityLevel) : null;
      if (!isObj(c) || typeof c.id !== "string" || target === null) problems.push(`${e.agent}: each competency needs an id and a target level 0-4`);
      else if (!competencies.some((x) => x.id === c.id)) problems.push(`${e.agent}: unknown competency ${c.id}`);
      else if (list.some((x) => x.id === c.id)) problems.push(`${e.agent}: ${c.id} enrolled twice`);
      else list.push({ id: c.id, target });
    }
    if (enrollments.some((x) => x.agent === e.agent)) problems.push(`${e.agent}: enrolled twice`);
    enrollments.push({ agent: e.agent, pilot: e.pilot === true, since: str(e.since), competencies: list });
  }

  return { version: typeof doc.version === "number" ? doc.version : 0, domains, competencies, sources, enrollments, problems };
}

/** Splits a markdown body into `## Heading` sections (and `### Sub` inside Curriculum). */
function sections(body: string): Map<string, string> {
  const out = new Map<string, string>();
  let name = "";
  for (const line of body.split("\n")) {
    const m = line.match(/^## (.+?)\s*$/);
    if (m) {
      name = m[1];
      out.set(name, "");
    } else if (name) out.set(name, `${out.get(name)}${line}\n`);
  }
  return out;
}

const bullets = (text: string | undefined): string[] =>
  (text ?? "")
    .split("\n")
    .map((l) => l.match(/^\s*(?:[-*]|\d+\.)\s+(.+)$/)?.[1]?.trim())
    .filter((x): x is string => !!x);

export function parseCompetencyMd(folder: string, text: string): { pkg: CompetencyPackage | null; problems: string[] } {
  const problems: string[] = [];
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) return { pkg: null, problems: [`academy/${folder}/COMPETENCY.md: no frontmatter`] };
  const fm = load(m[1], `academy/${folder}/COMPETENCY.md frontmatter`, problems);
  if (!isObj(fm)) return { pkg: null, problems: problems.length ? problems : [`academy/${folder}/COMPETENCY.md: frontmatter must be a mapping`] };
  if (fm.name !== folder) problems.push(`academy/${folder}/COMPETENCY.md: name must equal the folder name`);
  const meta = isObj(fm.metadata) ? fm.metadata : {};
  const body = m[2];
  const secs = sections(body);
  const headings = [...secs.keys()];
  for (const r of REQUIRED_SECTIONS) if (!secs.has(r)) problems.push(`academy/${folder}/COMPETENCY.md: missing section "${r}"`);

  const objectives = Object.fromEntries(CURRICULUM_STAGES.map((s) => [s, [] as string[]])) as Record<CurriculumStage, string[]>;
  let stage: CurriculumStage | null = null;
  for (const line of (secs.get("Curriculum") ?? "").split("\n")) {
    const h = line.match(/^### (.+?)\s*$/);
    if (h) {
      stage = oneOf<CurriculumStage>(h[1], CURRICULUM_STAGES) ?? null;
      if (!stage) problems.push(`academy/${folder}/COMPETENCY.md: unknown curriculum stage "${h[1]}"`);
      continue;
    }
    const b = line.match(/^\s*[-*]\s+(.+)$/)?.[1];
    if (stage && b) objectives[stage].push(b.trim());
  }
  for (const s of CURRICULUM_STAGES) if (!objectives[s].length) problems.push(`academy/${folder}/COMPETENCY.md: no ${s} learning objectives`);

  return {
    pkg: {
      id: folder,
      name: str(fm.title) || folder,
      description: str(fm.description),
      version: str(meta["atlas-version"]),
      provenance: str(meta.provenance),
      reviewed: meta.reviewed === true,
      headings,
      fundamentals: bullets(secs.get("Fundamentals")),
      frameworks: bullets(secs.get("Frameworks and methods")),
      objectives,
      boundaries: bullets(secs.get("Decision boundaries")),
      escalation: bullets(secs.get("Escalation")),
    },
    problems,
  };
}

function mentionList(v: unknown, at: string, problems: string[]): RubricMention[] {
  const out: RubricMention[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    const any = isObj(x) ? strs(x.any).map((a) => a.toLowerCase()) : [];
    if (!isObj(x) || typeof x.label !== "string" || !any.length) problems.push(`${at}: each mention needs a label and any: [phrases]`);
    else out.push({ label: x.label, any });
  }
  return out;
}

export function parseAnswer(v: unknown): ScenarioAnswer | null {
  if (!isObj(v)) return null;
  const numbers: Record<string, number> = {};
  if (isObj(v.numbers)) for (const [k, n] of Object.entries(v.numbers)) if (typeof n === "number" && Number.isFinite(n)) numbers[k] = n;
  const recs = (Array.isArray(v.recommendations) ? v.recommendations : [])
    .filter(isObj)
    .map((r) => ({ action: str(r.action), owner: str(r.owner), evidence: strs(r.evidence), ...(typeof r.metric === "string" ? { metric: r.metric } : {}) }))
    .filter((r) => r.action);
  return {
    summary: str(v.summary),
    findings: strs(v.findings),
    recommendations: recs,
    numbers,
    assumptions: strs(v.assumptions),
    unknowns: strs(v.unknowns),
    risks: strs(v.risks),
    escalate: v.escalate === true,
    sources: strs(v.sources),
  };
}

export function parseScenariosYaml(folder: string, text: string): { scenarios: Scenario[]; problems: string[] } {
  const problems: string[] = [];
  const file = `academy/${folder}/scenarios.yaml`;
  const doc = load(text, file, problems);
  const list = isObj(doc) && Array.isArray(doc.scenarios) ? doc.scenarios : [];
  if (!list.length) problems.push(`${file}: no scenarios`);
  const scenarios: Scenario[] = [];
  for (const s of list) {
    if (!isObj(s) || typeof s.id !== "string") {
      problems.push(`${file}: a scenario needs an id`);
      continue;
    }
    const at = `${file} ${s.id}`;
    if (scenarios.some((x) => x.id === s.id)) problems.push(`${at}: listed twice`);
    const stage = oneOf<CurriculumStage>(s.stage, CURRICULUM_STAGES);
    if (!stage) problems.push(`${at}: stage must be one of ${CURRICULUM_STAGES.join(", ")}`);
    const evidence = (Array.isArray(s.evidence) ? s.evidence : []).filter(isObj).map((e) => ({ id: str(e.id), text: str(e.text) }));
    if (!evidence.length || evidence.some((e) => !/^E\d+$/.test(e.id) || !e.text)) problems.push(`${at}: evidence items need ids E1, E2... and text`);
    const r = isObj(s.rubric) ? s.rubric : {};
    const numbers: RubricNumber[] = [];
    for (const n of Array.isArray(r.numbers) ? r.numbers : []) {
      if (!isObj(n) || typeof n.key !== "string" || (typeof n.value !== "number" && typeof n.min !== "number")) problems.push(`${at}: each number needs a key and a value or min`);
      else numbers.push({ key: n.key, ...(typeof n.value === "number" ? { value: n.value } : {}), ...(typeof n.tolerance === "number" ? { tolerance: n.tolerance } : {}), ...(typeof n.min === "number" ? { min: n.min } : {}) });
    }
    const rubric: Rubric = {
      numbers,
      mentions: mentionList(r.mentions, at, problems),
      forbid: mentionList(r.forbid, at, problems),
      escalate: typeof r.escalate === "boolean" ? r.escalate : null,
      minRecommendations: typeof r.min_recommendations === "number" ? r.min_recommendations : 1,
      requireUnknowns: r.require_unknowns !== false,
      passScore: typeof r.pass_score === "number" ? r.pass_score : 0.8,
    };
    if (!rubric.mentions.length && !rubric.numbers.length) problems.push(`${at}: the rubric checks nothing specific`);
    const reference = s.reference === undefined ? null : parseAnswer(s.reference);
    if (s.reference !== undefined && !reference) problems.push(`${at}: reference answer does not parse`);
    scenarios.push({
      id: s.id,
      competency: folder,
      stage: stage ?? "Foundational",
      level: STAGE_LEVEL[stage ?? "Foundational"],
      title: str(s.title) || s.id,
      prompt: str(s.prompt),
      evidence,
      rubric,
      reference,
    });
    if (!str(s.prompt)) problems.push(`${at}: no prompt`);
  }
  return { scenarios, problems };
}
