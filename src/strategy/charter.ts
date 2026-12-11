import * as yaml from "js-yaml";
import { PROGRAMS, type StrategicProgram } from "./programs";
import { LIFE_DOMAIN_IDS, type LifeDomainId } from "./types";

// The Atlas Organizational Charter (catalog/organization/charter.yaml): mission, five strategic
// pillars and nine operating principles. One canonical, version-controlled source that every agent
// reads; Khaneil alone changes it. The repository is public, so the mission sentence and pillar details
// live in the Atlas database; this file carries the public structure and refuses any wording that
// would leak them (no `description`/`summary` keys, `mission` must be the `private` marker).

export const CHARTER_AGENT_RIGHTS = ["propose"] as const;
export const CHARTER_NEVER = ["redefine_mission", "change_pillars", "change_principles"] as const;

export interface CharterPillar {
  id: string;
  name: string;
  domains: LifeDomainId[];
  programs: StrategicProgram["id"][];
}

export interface CharterPrinciple {
  id: string;
  text: string;
}

export interface Charter {
  version: string;
  owner: "khaneil";
  /** Always "private": the wording lives in the database, never in source. */
  mission: "private";
  pillars: CharterPillar[];
  principles: CharterPrinciple[];
  authority: { edit: "owner_only"; agents: (typeof CHARTER_AGENT_RIGHTS)[number]; never: string[] };
}

const VERSION_RE = /^\d+\.\d+\.\d+$/;
const ID_RE = /^[a-z][a-z0-9-]{1,40}$/;
const PILLAR_KEYS = new Set(["id", "name", "domains", "programs"]);
const PRINCIPLE_KEYS = new Set(["id", "text"]);

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const strs = (v: unknown): string[] | undefined => (Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : undefined);

export function parseCharter(text: string): { charter: Charter | null; problems: string[] } {
  const problems: string[] = [];
  let doc: unknown;
  try {
    doc = yaml.load(text);
  } catch (e) {
    return { charter: null, problems: [`charter.yaml does not parse: ${(e as Error).message}`] };
  }
  if (!isObj(doc)) return { charter: null, problems: ["charter.yaml must be a mapping"] };

  const version = typeof doc.version === "string" && VERSION_RE.test(doc.version) ? doc.version : "";
  if (!version) problems.push("version must be MAJOR.MINOR.PATCH");
  if (doc.owner !== "khaneil") problems.push("owner must be khaneil");
  if (doc.mission !== "private") problems.push("mission must be the `private` marker: its wording lives only in the Atlas database");

  const programIds = new Set(PROGRAMS.map((p) => p.id));
  const pillars: CharterPillar[] = [];
  const seenDomain = new Map<string, string>();
  for (const [i, p] of (Array.isArray(doc.pillars) ? doc.pillars : []).entries()) {
    if (!isObj(p)) {
      problems.push(`pillars[${i}] must be a mapping`);
      continue;
    }
    for (const k of Object.keys(p)) if (!PILLAR_KEYS.has(k)) problems.push(`pillar ${String(p.id ?? i)}: unknown key ${k} (pillar details stay in the database)`);
    const id = typeof p.id === "string" && ID_RE.test(p.id) ? p.id : "";
    const name = typeof p.name === "string" ? p.name.trim() : "";
    const domains = strs(p.domains);
    const programs = strs(p.programs);
    if (!id) problems.push(`pillars[${i}]: id must be lowercase-kebab`);
    if (!name || name.length > 60) problems.push(`pillar ${id || i}: name must be 1-60 characters`);
    if (!domains) problems.push(`pillar ${id || i}: domains must be a list`);
    if (!programs) problems.push(`pillar ${id || i}: programs must be a list`);
    for (const d of domains ?? []) {
      if (!(LIFE_DOMAIN_IDS as readonly string[]).includes(d)) problems.push(`pillar ${id}: unknown domain ${d}`);
      else if (seenDomain.has(d)) problems.push(`domain ${d} is in pillars ${seenDomain.get(d)} and ${id}`);
      else seenDomain.set(d, id);
    }
    for (const g of programs ?? []) if (!programIds.has(g as StrategicProgram["id"])) problems.push(`pillar ${id}: unknown program ${g}`);
    if (id && pillars.some((x) => x.id === id)) problems.push(`pillar ${id} appears twice`);
    pillars.push({ id, name, domains: (domains ?? []) as LifeDomainId[], programs: (programs ?? []) as StrategicProgram["id"][] });
  }
  if (pillars.length !== 5) problems.push(`expected 5 pillars, found ${pillars.length}`);
  for (const d of LIFE_DOMAIN_IDS) if (!seenDomain.has(d)) problems.push(`domain ${d} belongs to no pillar`);
  for (const g of programIds) if (!pillars.some((p) => p.programs.includes(g))) problems.push(`program ${g} serves no pillar`);

  const principles: CharterPrinciple[] = [];
  for (const [i, p] of (Array.isArray(doc.principles) ? doc.principles : []).entries()) {
    if (!isObj(p)) {
      problems.push(`principles[${i}] must be a mapping`);
      continue;
    }
    for (const k of Object.keys(p)) if (!PRINCIPLE_KEYS.has(k)) problems.push(`principle ${String(p.id ?? i)}: unknown key ${k}`);
    const id = typeof p.id === "string" && ID_RE.test(p.id) ? p.id : "";
    const txt = typeof p.text === "string" ? p.text.trim() : "";
    if (!id) problems.push(`principles[${i}]: id must be lowercase-kebab`);
    if (!txt || txt.length > 120) problems.push(`principle ${id || i}: text must be 1-120 characters`);
    if (id && principles.some((x) => x.id === id)) problems.push(`principle ${id} appears twice`);
    principles.push({ id, text: txt });
  }
  if (principles.length === 0) problems.push("at least one principle is required");

  const a = isObj(doc.authority) ? doc.authority : {};
  if (a.edit !== "owner_only") problems.push("authority.edit must be owner_only: only Khaneil changes the charter");
  if (!(CHARTER_AGENT_RIGHTS as readonly string[]).includes(String(a.agents))) problems.push("authority.agents must be propose: agents never write the charter");
  const never = strs(a.never) ?? [];
  for (const n of CHARTER_NEVER) if (!never.includes(n)) problems.push(`authority.never must list ${n}`);

  if (problems.length) return { charter: null, problems };
  return {
    charter: { version, owner: "khaneil", mission: "private", pillars, principles, authority: { edit: "owner_only", agents: "propose", never } },
    problems,
  };
}

const charterFiles = import.meta.glob("../../catalog/organization/charter.yaml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const parsed = parseCharter(Object.values(charterFiles)[0] ?? "");

/** The charter as shipped, or null when the file is invalid (the test keeps that from reaching main). */
export const CHARTER: Charter | null = parsed.charter;
export const CHARTER_PROBLEMS: readonly string[] = parsed.problems;

/** The pillar a life domain belongs to. */
export const pillarForDomain = (domain: string, charter: Charter | null = CHARTER): CharterPillar | undefined =>
  charter?.pillars.find((p) => (p.domains as string[]).includes(domain));

/** The pillars a strategic program serves. */
export const pillarsForProgram = (program: string, charter: Charter | null = CHARTER): CharterPillar[] =>
  charter?.pillars.filter((p) => (p.programs as string[]).includes(program)) ?? [];

export const principle = (id: string, charter: Charter | null = CHARTER) => charter?.principles.find((p) => p.id === id);
