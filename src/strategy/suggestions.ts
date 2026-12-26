import { BENJAIRE_OBJECTIVES } from "../business/objectives";
import type { MissionView } from "../missions/types";
import { LIFE_DOMAINS } from "./domains";
import type { StrategySeed } from "./seeds";
import type { LifeDomainId, MetricUnit, ProgressMethod } from "./types";

// Suggested objectives for one area of the New objective form (Compass, 2026-12-26, design A). Built
// from Atlas's own records only, with no model call: a draft in the area still waiting to be
// confirmed, a Benjaire objective no Compass objective measures yet, a finished mission that served
// no objective, and the area's own focus list. Each says where it came from. Using one only fills
// the form; Khaneil still edits and creates it himself.

export interface Suggestion {
  /** Stable key for the list. */
  id: string;
  kind: "draft" | "benjaire" | "mission" | "focus";
  title: string;
  /** How it would count as done, in plain words. */
  doneWhen: string;
  /** Where it came from, in plain words. */
  source: string;
  /** The code a source record carries (LS-008, BJR-001, ATLAS-012), shown in the source line. */
  ref: string | null;
  /** What it fills in the form. A draft fills nothing: it's confirmed on its own row instead. */
  fill: { title: string; description: string | null; progressMethod: ProgressMethod; metricUnit: MetricUnit | null; targetValue: number | null } | null;
}

export const MAX_SUGGESTIONS = 3;

const DONE: Record<ProgressMethod, string> = {
  verified_measurement: "a number you verify reaches its target",
  milestones: "every milestone is done",
  owner_confirmation: "you confirm it's achieved",
};

const draftLine = (n: number) => (n === 1 ? "It's the only draft left in this area." : `One of ${n} drafts left in this area.`);

/** Up to three suggestions for an area, most concrete first: drafts, Benjaire objectives, missions, focus gaps. */
export function objectiveSuggestions(domain: LifeDomainId, seeds: readonly StrategySeed[], missions: readonly Pick<MissionView, "code" | "title" | "state" | "goalId" | "tasks" | "mode">[] = []): Suggestion[] {
  const area = LIFE_DOMAINS.find((d) => d.id === domain);
  if (!area) return [];
  const here = seeds.filter((s) => s.level === "annual" && s.domain === domain);
  const out: Suggestion[] = [];

  const drafts = here.filter((s) => s.status === "proposed");
  for (const d of drafts)
    out.push({ id: `draft-${d.code}`, kind: "draft", title: `Confirm ${d.code} first`, doneWhen: "Done when you confirm it with your own wording, target and date.", source: draftLine(drafts.length), ref: d.code, fill: null });

  // Benjaire objectives that no live Compass objective in any area is measured through yet.
  if (area.linkedObjectiveIds.length) {
    const covered = new Set(seeds.filter((s) => s.status !== "dropped" && s.status !== "proposed").flatMap((s) => s.linkedObjectiveIds));
    for (const o of BENJAIRE_OBJECTIVES) {
      if (!area.linkedObjectiveIds.includes(o.id) || covered.has(o.id) || o.status === "dropped" || o.status === "achieved") continue;
      const usd = o.kpi.unit === "usd_cents";
      out.push({
        id: `bjr-${o.id}`,
        kind: "benjaire",
        title: o.title,
        doneWhen: `Done when ${o.kpi.label.toLowerCase()} reaches ${usd ? `$${(o.kpi.target / 100).toLocaleString("en-US")}` : o.kpi.target.toLocaleString("en-US")}.`,
        source: "A Benjaire objective that no Compass objective measures yet.",
        ref: o.id,
        fill: { title: o.title, description: o.purpose, progressMethod: "verified_measurement", metricUnit: usd ? "usd" : "count", targetValue: usd ? o.kpi.target / 100 : o.kpi.target },
      });
    }
  }

  // Finished work in this area's departments that served no objective.
  if (area.departments.length)
    for (const m of missions) {
      if (m.state !== "COMPLETED" || m.goalId || !m.tasks.some((t) => area.departments.includes(t.department))) continue;
      out.push({
        id: `mission-${m.code}`,
        kind: "mission",
        title: `Build on ${m.title}`,
        doneWhen: `Done when ${DONE.milestones}.`,
        source: `${m.code} finished${m.mode === "dry_run" ? " as a dry run" : ""} without an objective.`,
        ref: m.code,
        fill: { title: m.title, description: `Follows on from ${m.code}.`, progressMethod: "milestones", metricUnit: null, targetValue: null },
      });
    }

  // Focus items, for an area that has nothing else to build on.
  if (!here.length || out.length < MAX_SUGGESTIONS)
    for (const f of area.focus.slice(0, MAX_SUGGESTIONS)) {
      out.push({
        id: `focus-${f}`,
        kind: "focus",
        title: f,
        doneWhen: `Done when ${DONE.owner_confirmation}.`,
        source: "From this area's focus list. Nothing is recorded for it yet.",
        ref: null,
        fill: { title: f, description: null, progressMethod: "owner_confirmation", metricUnit: null, targetValue: null },
      });
    }

  return out.slice(0, MAX_SUGGESTIONS);
}
