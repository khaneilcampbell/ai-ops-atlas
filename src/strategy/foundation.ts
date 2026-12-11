import type { Checked } from "../data/records";
import { CHARTER_PILLAR_IDS } from "./charter";

// Strategic foundation inputs (migration 0016; Khaneil 2026-12-11). Pure parsing for the owner-only
// routes in server/data/foundation.ts: the goal registry fields and the private charter wording.
// Missing registry values are reported as "needs Khaneil's input", never filled in.

export const REVIEW_CADENCES = ["weekly", "monthly", "quarterly", "annual"] as const;
export type ReviewCadence = (typeof REVIEW_CADENCES)[number];

/** Department ids are the Team view's ids (src/catalog/essentialRoles.ts ESSENTIAL_ROLES), copied here
 *  because the server can't load the catalog; foundation.test.ts keeps the two equal. */
export const DEPARTMENT_IDS: readonly string[] = ["agent-operations-lead", "career-studio-lead", "commerce-operations-manager", "benjaire-product-lab", "atlas-release-manager", "atlas-health-monitor", "trade-desk"];

export interface GoalRisk {
  risk: string;
  mitigation: string | null;
}

export interface RegistryInput {
  rationale?: string | null;
  responsibleDepartment?: string | null;
  reviewCadence?: ReviewCadence | null;
  risks?: GoalRisk[];
}

export interface CharterWordingInput {
  mission: string;
  pillarDetails: Record<string, string>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const extraKey = (b: Record<string, unknown>, allowed: readonly string[]) => Object.keys(b).find((k) => !allowed.includes(k));
const clean = (v: string) => v.replace(/\s+/g, " ").trim();

export function parseRegistry(body: unknown): Checked<RegistryInput> {
  if (!isObject(body)) return { ok: false, error: "The body must be a JSON object." };
  const extra = extraKey(body, ["rationale", "responsibleDepartment", "reviewCadence", "risks"]);
  if (extra) return { ok: false, error: `Unknown property "${extra.slice(0, 60)}".` };
  if (Object.keys(body).length === 0) return { ok: false, error: "Send at least one field to change." };
  const out: RegistryInput = {};
  if ("rationale" in body) {
    if (body.rationale !== null && typeof body.rationale !== "string") return { ok: false, error: "rationale must be text or null." };
    const r = body.rationale === null ? null : clean(body.rationale);
    if (r && r.length > 2000) return { ok: false, error: "rationale is longer than 2000 characters." };
    out.rationale = r || null;
  }
  if ("responsibleDepartment" in body) {
    const d = body.responsibleDepartment;
    if (d !== null && (typeof d !== "string" || !DEPARTMENT_IDS.includes(d))) return { ok: false, error: `responsibleDepartment must be null or one of: ${DEPARTMENT_IDS.join(", ")}.` };
    out.responsibleDepartment = d as string | null;
  }
  if ("reviewCadence" in body) {
    const c = body.reviewCadence;
    if (c !== null && !(REVIEW_CADENCES as readonly unknown[]).includes(c)) return { ok: false, error: `reviewCadence must be null or one of: ${REVIEW_CADENCES.join(", ")}.` };
    out.reviewCadence = c as ReviewCadence | null;
  }
  if ("risks" in body) {
    if (!Array.isArray(body.risks) || body.risks.length > 10) return { ok: false, error: "risks must be a list of at most 10." };
    const risks: GoalRisk[] = [];
    for (const r of body.risks) {
      if (!isObject(r) || extraKey(r, ["risk", "mitigation"]) || typeof r.risk !== "string") return { ok: false, error: "Each risk is {risk, mitigation?}." };
      const risk = clean(r.risk);
      const mitigation = typeof r.mitigation === "string" ? clean(r.mitigation) || null : null;
      if (!risk || risk.length > 200 || (mitigation?.length ?? 0) > 200) return { ok: false, error: "A risk and its mitigation are 1-200 characters each." };
      risks.push({ risk, mitigation });
    }
    out.risks = risks;
  }
  return { ok: true, value: out };
}

export function parseCharterWording(body: unknown): Checked<CharterWordingInput> {
  if (!isObject(body)) return { ok: false, error: "The body must be a JSON object." };
  const extra = extraKey(body, ["mission", "pillarDetails"]);
  if (extra) return { ok: false, error: `Unknown property "${extra.slice(0, 60)}".` };
  const mission = typeof body.mission === "string" ? clean(body.mission) : "";
  if (!mission || mission.length > 1000) return { ok: false, error: "Enter the mission (1-1000 characters)." };
  const details: Record<string, string> = {};
  if (body.pillarDetails !== undefined) {
    if (!isObject(body.pillarDetails)) return { ok: false, error: "pillarDetails must map pillar ids to text." };
    for (const [k, v] of Object.entries(body.pillarDetails)) {
      if (!(CHARTER_PILLAR_IDS as readonly string[]).includes(k)) return { ok: false, error: `Unknown pillar "${k.slice(0, 60)}".` };
      if (typeof v !== "string" || clean(v).length > 1000) return { ok: false, error: `Details for ${k} must be text up to 1000 characters.` };
      if (clean(v)) details[k] = clean(v);
    }
  }
  return { ok: true, value: { mission, pillarDetails: details } };
}

/** Registry fields a goal still needs from Khaneil (shown as "needs your input"). */
export function registryGaps(g: { metric_unit?: string | null; target_value?: string | null; target_date?: string | null; rationale?: string | null; responsible_department?: string | null; review_cadence?: string | null }): string[] {
  const out: string[] = [];
  if (!g.metric_unit) out.push("unit");
  if (g.target_value == null) out.push("target");
  if (!g.target_date) out.push("target date");
  if (!g.rationale) out.push("rationale");
  if (!g.responsible_department) out.push("responsible department");
  if (!g.review_cadence) out.push("review cadence");
  return out;
}
