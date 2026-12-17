import type { Raw, Reader } from "../catalog/reader";
import { AGENT_TIERS, AUTOMATION_CATEGORIES } from "../catalog/taxonomy";
import {
  AUTONOMY_LEVELS,
  CATEGORIES,
  CLASSIFICATIONS,
  CONFIDENCES,
  DELIVERABLE_FORMATS,
  DELIVERABLE_HOMES,
  EVIDENCE_STATES,
  INTELLIGENCE_LEVELS,
  KPI_KINDS,
  KPI_MEASURES,
  KPI_SOURCES,
  PLAY_KINDS,
  PLAY_TRIGGERS,
  RISK_LEVELS,
  SENSITIVITIES,
  TRIGGER_TYPES,
  type AutonomyLevel,
  type ContractKpi,
  type ContractPlay,
  type IntelligenceLevel,
  type Kpi,
  type MissionContract,
  type RegistryManifest,
} from "./types";

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;
const PORTRAIT_RE = /^agents\/[a-z0-9][a-z0-9-]*\.webp$/;
const KEY_RE = /^[a-z][a-z0-9-]{1,59}$/;
const GOAL_CODE_RE = /^[A-Z]{2,4}-[0-9]{3}$/;
const HANDOFF_RE = /^[a-z][a-z0-9-]{1,79}\/[a-z][a-z0-9-]{1,59}$/;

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

  // Skill assignments (Skills Engine): ids only. Whether a skill exists, is approved and fits the
  // agent's tool grants is checked by src/skills/registry.ts, which sees the whole skill registry.
  const sk = sub("skills");
  if (sk) {
    const p = `${path}.skills`;
    const ids = (key: string) => {
      const v = r.strings(sk, key, p);
      for (const id of v) if (!KEY_RE.test(id)) r.fail(`${p}.${key}`, `${id} is not a skill id like deep-research`);
      return v.filter((id) => KEY_RE.test(id));
    };
    out.skills = { foundational: ids("foundational"), departmental: ids("departmental"), specialized: ids("specialized") };
    warnUnknown(r, sk, p, ["foundational", "departmental", "specialized"]);
  }

  warnUnknown(r, o, path, ["title", "suggested_title", "summary", "category", "subcategory", "classification", "tier", "automation_category", "version", "mission", "responsibilities", "goals", "execution", "governance", "cost", "identity", "docs", "contract", "skills"]);
  return out;
}

/** `registry.contract`: shape only. Cross-checks against goals, automations and work kinds live in
 *  src/missions/agentContracts.ts, which can see the whole catalog. */
function parseContract(r: Reader, k: Raw, p: string): MissionContract | undefined {
  const version = k.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) r.fail(`${p}.version`, "must be a whole number from 1");
  const codes = (key: string, at: string, o: Raw) => {
    const v = r.strings(o, key, at);
    for (const c of v) if (!GOAL_CODE_RE.test(c)) r.fail(`${at}.${key}`, `${c} is not a goal code like LS-001`);
    return v.filter((c) => GOAL_CODE_RE.test(c));
  };
  const purpose = r.str(k, "purpose", p);
  const accountableTo = r.str(k, "accountable_to", p);

  const automations: Record<string, IntelligenceLevel> = {};
  const ao = k.automations === undefined || k.automations === null ? {} : r.obj(k.automations, `${p}.automations`) ?? {};
  for (const [id, lvl] of Object.entries(ao)) {
    if (typeof lvl === "string" && (INTELLIGENCE_LEVELS as readonly string[]).includes(lvl)) automations[id] = lvl as IntelligenceLevel;
    else r.fail(`${p}.automations.${id}`, `must be one of ${INTELLIGENCE_LEVELS.join(", ")}`);
  }

  const keys = new Set<string>();
  const plays = r.list(k, "plays", p).flatMap((v, i): ContractPlay[] => {
    const pp = `${p}.plays[${i}]`;
    const po = r.obj(v, pp);
    if (!po) return [];
    const key = r.str(po, "key", pp);
    const title = r.str(po, "title", pp);
    const level = r.oneOf(po, "level", pp, INTELLIGENCE_LEVELS);
    if (level === undefined && po.level === undefined) r.fail(`${pp}.level`, `is required (${INTELLIGENCE_LEVELS.join(", ")})`);
    const eo = po.evidence === undefined || po.evidence === null ? null : r.obj(po.evidence, `${pp}.evidence`);
    if (!eo) r.fail(`${pp}.evidence`, "is required");
    const state = eo ? r.oneOf(eo, "state", `${pp}.evidence`, EVIDENCE_STATES) : undefined;
    if (eo && state === undefined && eo.state === undefined) r.fail(`${pp}.evidence.state`, `is required (${EVIDENCE_STATES.join(", ")})`);
    const proof = eo ? r.str(eo, "proof", `${pp}.evidence`, false) : undefined;
    if (state && state !== "planned" && !proof) r.fail(`${pp}.evidence.proof`, `is required when the play is ${state}`);
    if (eo) warnUnknown(r, eo, `${pp}.evidence`, ["state", "proof"]);
    const kind = r.oneOf(po, "kind", pp, PLAY_KINDS);
    if (kind === undefined && po.kind === undefined) r.fail(`${pp}.kind`, `is required (${PLAY_KINDS.join(", ")})`);
    const trigger = r.oneOf(po, "trigger", pp, PLAY_TRIGGERS);
    if (trigger === undefined && po.trigger === undefined) r.fail(`${pp}.trigger`, "is required (schedule, event or on_request)");
    const doneWhen = r.str(po, "done_when", pp);
    if (key && !KEY_RE.test(key)) r.fail(`${pp}.key`, "must be lowercase words joined by hyphens");
    if (key && keys.has(key)) r.fail(`${pp}.key`, `${key} is used twice`);
    if (key) keys.add(key);
    const cadence = r.str(po, "cadence", pp, false);
    if (trigger === "schedule" && !cadence) r.fail(`${pp}.cadence`, "is required for a scheduled play");
    const inputs = r.strings(po, "inputs", pp);
    if (!inputs.length) r.fail(`${pp}.inputs`, "names at least one input");
    const d = po.deliverable === undefined || po.deliverable === null ? null : r.obj(po.deliverable, `${pp}.deliverable`);
    if (!d) r.fail(`${pp}.deliverable`, "is required");
    const dKey = d ? r.str(d, "key", `${pp}.deliverable`) : undefined;
    const format = d ? r.oneOf(d, "format", `${pp}.deliverable`, DELIVERABLE_FORMATS) : undefined;
    const home = d ? r.oneOf(d, "home", `${pp}.deliverable`, DELIVERABLE_HOMES) : undefined;
    if (d && dKey && !KEY_RE.test(dKey)) r.fail(`${pp}.deliverable.key`, "must be lowercase words joined by hyphens");
    const vo = po.verify === undefined || po.verify === null ? null : r.obj(po.verify, `${pp}.verify`);
    if (!vo) r.fail(`${pp}.verify`, "is required (who checks the deliverable and what evidence they read)");
    const by = vo ? r.str(vo, "by", `${pp}.verify`) : undefined;
    const evidence = vo ? r.strings(vo, "evidence", `${pp}.verify`) : [];
    if (vo && !evidence.length) r.fail(`${pp}.verify.evidence`, "names at least one piece of evidence");
    const measures = r.str(po, "measures", pp, false);
    if (measures && !GOAL_CODE_RE.test(measures)) r.fail(`${pp}.measures`, `${measures} is not a goal code`);
    const handsTo = r.strings(po, "hands_to", pp);
    for (const h of handsTo) if (!HANDOFF_RE.test(h)) r.fail(`${pp}.hands_to`, `${h} is not "agent/play"`);
    warnUnknown(r, po, pp, ["key", "title", "serves", "kind", "level", "evidence", "trigger", "cadence", "inputs", "runs", "work_kind", "deliverable", "done_when", "verify", "measures", "hands_to"]);
    if (!key || !KEY_RE.test(key) || !title || !kind || !level || !state || !trigger || !doneWhen || !dKey || !format || !home || !by) return [];
    return [{
      key,
      title,
      serves: codes("serves", pp, po),
      kind,
      level,
      evidence: proof ? { state, proof } : { state },
      trigger,
      cadence,
      inputs,
      runs: r.strings(po, "runs", pp),
      workKind: r.str(po, "work_kind", pp, false),
      deliverable: { key: dKey, format, home },
      doneWhen,
      verify: { by, evidence },
      measures: measures && GOAL_CODE_RE.test(measures) ? measures : undefined,
      ...(handsTo.length ? { handsTo: handsTo.filter((h) => HANDOFF_RE.test(h)) } : {}),
    }];
  });

  const kpis = r.list(k, "kpis", p).flatMap((v, i): ContractKpi[] => {
    const kp = `${p}.kpis[${i}]`;
    const ko = r.obj(v, kp);
    if (!ko) return [];
    const name = r.str(ko, "name", kp);
    const goal = r.str(ko, "goal", kp);
    if (goal && !GOAL_CODE_RE.test(goal)) r.fail(`${kp}.goal`, `${goal} is not a goal code`);
    const unit = r.str(ko, "unit", kp);
    const target = r.str(ko, "target", kp);
    const source = r.oneOf(ko, "source", kp, KPI_SOURCES);
    if (source === undefined && ko.source === undefined) r.fail(`${kp}.source`, `is required (${KPI_SOURCES.join(", ")}); run counts are not outcomes`);
    warnUnknown(r, ko, kp, ["name", "goal", "unit", "target", "source"]);
    if (!name || !goal || !GOAL_CODE_RE.test(goal) || !unit || !target || !source) return [];
    return [{ name, goal, unit, target, source }];
  });

  const au = k.authority === undefined || k.authority === null ? null : r.obj(k.authority, `${p}.authority`);
  if (!au) r.fail(`${p}.authority`, "is required");
  const autonomy = au?.autonomy;
  if (au && (typeof autonomy !== "number" || !Number.isInteger(autonomy) || autonomy < 0 || autonomy > 4)) r.fail(`${p}.authority.autonomy`, "must be a whole number from 0 to 4");
  if (au) warnUnknown(r, au, `${p}.authority`, ["autonomy", "approvals", "never"]);
  const bu = k.budget === undefined || k.budget === null ? null : r.obj(k.budget, `${p}.budget`);
  if (!bu) r.fail(`${p}.budget`, "is required");
  const cap = bu?.monthly_cap_usd;
  if (bu && (typeof cap !== "number" || cap < 0)) r.fail(`${p}.budget.monthly_cap_usd`, "must be a number from 0 (0 = no model spend)");
  const stopWhen = bu ? r.strings(bu, "stop_when", `${p}.budget`) : [];
  if (bu && !stopWhen.length) r.fail(`${p}.budget.stop_when`, "names at least one stop condition");
  if (bu) warnUnknown(r, bu, `${p}.budget`, ["monthly_cap_usd", "stop_when"]);

  warnUnknown(r, k, p, ["version", "reviewed", "purpose", "serves", "owns", "accountable_to", "automations", "plays", "kpis", "collaborates", "authority", "budget"]);
  if (!purpose || !accountableTo || typeof version !== "number" || !au || !bu || typeof cap !== "number" || typeof autonomy !== "number") return undefined;
  return {
    version,
    reviewed: r.date(k, "reviewed", p),
    purpose,
    serves: codes("serves", p, k),
    owns: codes("owns", p, k),
    accountableTo,
    automations,
    plays,
    kpis,
    collaborates: r.strings(k, "collaborates", p),
    authority: { autonomy, approvals: r.strings(au, "approvals", `${p}.authority`), never: r.strings(au, "never", `${p}.authority`) },
    budget: { monthlyCapUsd: cap, stopWhen },
  };
}

function warnUnknown(r: Reader, o: Raw, path: string, known: string[]) {
  for (const k of Object.keys(o)) if (!known.includes(k)) r.fail(`${path}.${k}`, "is not a registry field");
}
