import type { Raw, Reader } from "../catalog/reader";
import { AGENT_TIERS, AUTOMATION_CATEGORIES } from "../catalog/taxonomy";
import {
  AUTONOMY_LEVELS,
  CATEGORIES,
  CLASSIFICATIONS,
  CONFIDENCES,
  CONTRACT_MODES,
  DELIVERABLE_FORMATS,
  DELIVERABLE_HOMES,
  KPI_KINDS,
  KPI_MEASURES,
  PLAY_STATES,
  PLAY_TRIGGERS,
  RISK_LEVELS,
  SENSITIVITIES,
  TRIGGER_TYPES,
  type AutonomyLevel,
  type ContractPlay,
  type Kpi,
  type MissionContract,
  type RegistryManifest,
} from "./types";

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;
const PORTRAIT_RE = /^agents\/[a-z0-9][a-z0-9-]*\.webp$/;
const KEY_RE = /^[a-z][a-z0-9-]{1,59}$/;
const GOAL_CODE_RE = /^[A-Z]{2,4}-[0-9]{3}$/;

/** Parses an agent's `registry` block (atlas/v2). Unknown values are reported, never guessed. */
export function parseRegistry(r: Reader, value: unknown, path: string): RegistryManifest | undefined {
  const o = r.obj(value, path);
  if (!o) return undefined;
  const sub = (key: string) => (o[key] === undefined || o[key] === null ? null : r.obj(o[key], `${path}.${key}`));
  const out: RegistryManifest = {
    title: r.str(o, "title", path, false),
    suggestedTitle: r.str(o, "suggested_title", path, false),
    summary: r.str(o, "summary", path, false),
    category: r.oneOf(o, "category", path, CATEGORIES),
    subcategory: r.str(o, "subcategory", path, false),
    version: r.str(o, "version", path, false),
    tier: r.oneOf(o, "tier", path, AGENT_TIERS),
    automationCategory: r.oneOf(o, "automation_category", path, AUTOMATION_CATEGORIES),
  };

  const c = sub("classification");
  if (c) {
    const type = r.oneOf(c, "type", `${path}.classification`, CLASSIFICATIONS);
    if (type) {
      out.classification = {
        type,
        confidence: r.oneOf(c, "confidence", `${path}.classification`, CONFIDENCES) ?? "unverified",
        evidence: r.str(c, "evidence", `${path}.classification`, false),
      };
    } else if (c.type === undefined) r.fail(`${path}.classification.type`, "is required");
  }

  const m = sub("mission");
  if (m) {
    const p = `${path}.mission`;
    out.mission = { purpose: r.str(m, "purpose", p, false), problem: r.str(m, "problem", p, false), outcomes: r.strings(m, "outcomes", p), beneficiaries: r.strings(m, "beneficiaries", p) };
  }

  const resp = sub("responsibilities");
  if (resp) {
    const p = `${path}.responsibilities`;
    out.responsibilities = {
      tasks: r.strings(resp, "tasks", p),
      tools: r.strings(resp, "tools", p),
      inputs: r.strings(resp, "inputs", p),
      outputs: r.strings(resp, "outputs", p),
      dependencies: r.strings(resp, "dependencies", p),
      limitations: r.strings(resp, "limitations", p),
    };
  }

  const g = sub("goals");
  if (g) {
    const p = `${path}.goals`;
    out.goals = {
      objective: r.str(g, "objective", p, false),
      reviewFrequency: r.str(g, "review_frequency", p, false),
      kpis: r.list(g, "kpis", p).flatMap((k, i) => {
        const kp = `${p}.kpis[${i}]`;
        const ko = r.obj(k, kp);
        if (!ko) return [];
        const name = r.str(ko, "name", kp);
        if (!name) return [];
        const tv = ko.target_value;
        if (tv !== undefined && tv !== null && typeof tv !== "number") r.fail(`${kp}.target_value`, "must be a number");
        const kpi: Kpi = {
          name,
          kind: r.oneOf(ko, "kind", kp, KPI_KINDS) ?? "other",
          target: r.str(ko, "target", kp, false) ?? null,
          targetValue: typeof tv === "number" ? tv : null,
          direction: r.oneOf(ko, "direction", kp, ["min", "max"] as const) ?? null,
          basis: r.str(ko, "basis", kp, false) ?? null,
          measure: r.oneOf(ko, "measure", kp, KPI_MEASURES) ?? null,
        };
        if (kpi.targetValue !== null && !kpi.direction) r.fail(`${kp}.direction`, "is required with target_value (min or max)");
        return [kpi];
      }),
    };
  }

  const e = sub("execution");
  if (e) {
    const p = `${path}.execution`;
    out.execution = {
      triggerType: r.oneOf(e, "trigger_type", p, TRIGGER_TYPES),
      schedule: r.str(e, "schedule", p, false),
      environment: r.str(e, "environment", p, false),
      stages: r.strings(e, "stages", p),
    };
  }

  const gov = sub("governance");
  if (gov) {
    const p = `${path}.governance`;
    const a = gov.autonomy;
    let autonomy: AutonomyLevel | undefined;
    if (a !== undefined && a !== null) {
      if ((AUTONOMY_LEVELS as readonly unknown[]).includes(a)) autonomy = a as AutonomyLevel;
      else r.fail(`${p}.autonomy`, "must be a level from 0 to 4");
    }
    out.governance = {
      autonomy,
      autonomyNote: r.str(gov, "autonomy_note", p, false),
      dataSensitivity: r.oneOf(gov, "data_sensitivity", p, SENSITIVITIES),
      approval: r.str(gov, "approval", p, false),
      credentialOwner: r.str(gov, "credential_owner", p, false),
      risk: r.oneOf(gov, "risk", p, RISK_LEVELS),
      auditLog: r.str(gov, "audit_log", p, false),
      killSwitch: r.str(gov, "kill_switch", p, false),
      caps: r.str(gov, "caps", p, false),
    };
  }

  const cost = sub("cost");
  if (cost) out.cost = { budget: r.str(cost, "budget", `${path}.cost`, false), notes: r.str(cost, "notes", `${path}.cost`, false) };

  const idn = sub("identity");
  if (idn) {
    const p = `${path}.identity`;
    const displayName = r.str(idn, "display_name", p);
    if (displayName) {
      const accent = r.str(idn, "accent", p, false);
      if (accent && !HEX_RE.test(accent)) r.fail(`${p}.accent`, "must be a #RRGGBB color");
      out.identity = {
        displayName,
        accent: accent && HEX_RE.test(accent) ? accent.toUpperCase() : undefined,
        intro: r.str(idn, "intro", p, false),
        voice: r.str(idn, "voice", p, false),
        appearance: r.str(idn, "appearance", p, false),
      };
      const po = idn.portrait === undefined || idn.portrait === null ? null : r.obj(idn.portrait, `${p}.portrait`);
      if (po) {
        const pp = `${p}.portrait`;
        const file = r.str(po, "path", pp);
        if (file && !PORTRAIT_RE.test(file)) r.fail(`${pp}.path`, "must be agents/<agent-id>.webp under public/");
        const version = po.prompt_version;
        if (version !== undefined && version !== null && (typeof version !== "number" || !Number.isInteger(version) || version < 1)) r.fail(`${pp}.prompt_version`, "must be a whole number from 1");
        if (file && PORTRAIT_RE.test(file)) {
          out.identity.portrait = {
            path: file,
            model: r.str(po, "model", pp, false),
            jobId: r.str(po, "job_id", pp, false),
            promptVersion: typeof version === "number" && Number.isInteger(version) && version >= 1 ? version : undefined,
            generatedAt: r.date(po, "generated_at", pp),
          };
        }
      }
    }
  }

  const d = sub("docs");
  if (d) {
    const p = `${path}.docs`;
    out.docs = {
      technical: r.str(d, "technical", p, false),
      runbook: r.str(d, "runbook", p, false),
      knownIssues: r.strings(d, "known_issues", p),
      improvements: r.strings(d, "improvements", p),
      lastReview: r.date(d, "last_review", p),
    };
  }

  const k = sub("contract");
  if (k) out.contract = parseContract(r, k, `${path}.contract`);

  warnUnknown(r, o, path, ["title", "suggested_title", "summary", "category", "subcategory", "classification", "tier", "automation_category", "version", "mission", "responsibilities", "goals", "execution", "governance", "cost", "identity", "docs", "contract"]);
  return out;
}

/** `registry.contract`: shape only. Cross-checks against goals, automations and work kinds live in
 *  src/missions/agentContracts.ts, which can see the whole catalog. */
function parseContract(r: Reader, k: Raw, p: string): MissionContract | undefined {
  const version = k.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) r.fail(`${p}.version`, "must be a whole number from 1");
  const cap = k.monthly_cap_usd;
  if (typeof cap !== "number" || cap < 0) r.fail(`${p}.monthly_cap_usd`, "must be a number from 0 (0 = no model spend)");
  const codes = (key: string, at: string, o: Raw) => {
    const v = r.strings(o, key, at);
    for (const c of v) if (!GOAL_CODE_RE.test(c)) r.fail(`${at}.${key}`, `${c} is not a goal code like LS-001`);
    return v.filter((c) => GOAL_CODE_RE.test(c));
  };
  const modes = r.strings(k, "modes", p);
  for (const m of modes) if (!(CONTRACT_MODES as readonly string[]).includes(m)) r.fail(`${p}.modes`, `${m} is not one of ${CONTRACT_MODES.join(", ")}`);
  const mission = r.str(k, "mission", p);
  const keys = new Set<string>();
  const plays = r.list(k, "plays", p).flatMap((v, i): ContractPlay[] => {
    const pp = `${p}.plays[${i}]`;
    const po = r.obj(v, pp);
    if (!po) return [];
    const key = r.str(po, "key", pp);
    const title = r.str(po, "title", pp);
    const state = r.oneOf(po, "state", pp, PLAY_STATES);
    const trigger = r.oneOf(po, "trigger", pp, PLAY_TRIGGERS);
    const doneWhen = r.str(po, "done_when", pp);
    if (key && !KEY_RE.test(key)) r.fail(`${pp}.key`, "must be lowercase words joined by hyphens");
    if (key && keys.has(key)) r.fail(`${pp}.key`, `${key} is used twice`);
    if (key) keys.add(key);
    if (state === undefined && po.state === undefined) r.fail(`${pp}.state`, "is required (live or planned)");
    if (trigger === undefined && po.trigger === undefined) r.fail(`${pp}.trigger`, "is required (schedule, event or on_request)");
    const cadence = r.str(po, "cadence", pp, false);
    if (trigger === "schedule" && !cadence) r.fail(`${pp}.cadence`, "is required for a scheduled play");
    const d = po.deliverable === undefined || po.deliverable === null ? null : r.obj(po.deliverable, `${pp}.deliverable`);
    if (!d) r.fail(`${pp}.deliverable`, "is required");
    const dKey = d ? r.str(d, "key", `${pp}.deliverable`) : undefined;
    const format = d ? r.oneOf(d, "format", `${pp}.deliverable`, DELIVERABLE_FORMATS) : undefined;
    const home = d ? r.oneOf(d, "home", `${pp}.deliverable`, DELIVERABLE_HOMES) : undefined;
    if (d && dKey && !KEY_RE.test(dKey)) r.fail(`${pp}.deliverable.key`, "must be lowercase words joined by hyphens");
    const measures = r.str(po, "measures", pp, false);
    if (measures && !GOAL_CODE_RE.test(measures)) r.fail(`${pp}.measures`, `${measures} is not a goal code`);
    if (!key || !KEY_RE.test(key) || !title || !state || !trigger || !doneWhen || !dKey || !format || !home) return [];
    return [{
      key,
      title,
      serves: codes("serves", pp, po),
      state,
      trigger,
      cadence,
      runs: r.strings(po, "runs", pp),
      workKind: r.str(po, "work_kind", pp, false),
      deliverable: { key: dKey, format, home },
      doneWhen,
      measures: measures && GOAL_CODE_RE.test(measures) ? measures : undefined,
    }];
  });
  warnUnknown(r, k, p, ["version", "reviewed", "mission", "modes", "serves", "plays", "approvals", "never", "collaborates", "monthly_cap_usd"]);
  if (!mission || typeof version !== "number" || typeof cap !== "number") return undefined;
  return {
    version,
    reviewed: r.date(k, "reviewed", p),
    mission,
    modes: modes.filter((m): m is MissionContract["modes"][number] => (CONTRACT_MODES as readonly string[]).includes(m)),
    serves: codes("serves", p, k),
    plays,
    approvals: r.strings(k, "approvals", p),
    never: r.strings(k, "never", p),
    collaborates: r.strings(k, "collaborates", p),
    monthlyCapUsd: cap,
  };
}

function warnUnknown(r: Reader, o: Raw, path: string, known: string[]) {
  for (const k of Object.keys(o)) if (!known.includes(k)) r.fail(`${path}.${k}`, "is not a registry field");
}
