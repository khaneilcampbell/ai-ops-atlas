import { ATLAS_001, CLOUD_001, CLOUD_CHECK_1, CLOUD_CHECK_2, ENG_REPO_001, EXEC_ASSESS_001, OPS_001, OPS_CREW_001, PASSION_001, PRODUCT_INTEL_001, TEMPLATES, WEB_001 } from "./templates";
import type { MissionPlan } from "./types";

// Ready-made missions for the New mission form (Khaneil picked design A, 2026-12-10): gold chips beside
// the quick starters. Tapping one fills the form with the template and shows its fixed steps, including
// where the mission stops for Khaneil, before "Plan mission". Nothing here runs anything: the engine
// still plans, checks and waits for approval as for any other mission.

/** Order shown in the form: revenue first, then the other ready-made missions. Operation Cloud Independence
 *  (Khaneil, 2026-12-19) is listed so it can be started from any device, including the iPhone with the Macs off.
 *  Leila's six-specialist crew and Andre + Connor's crew follow (Khaneil, 2026-12-21: "get things running now"), then Samuel's repository health report
 *  and Yusuf's executive assessment (ATLAS-EXEC-002, 2026-12-30: it starts only from here, by hand; no schedule), then the
 *  two Oracle checks that run every agent on the cloud worker (Khaneil, 2027-01-02; by hand, no schedule). */
const SHOWN = [PASSION_001, ATLAS_001, WEB_001, OPS_001, CLOUD_001, PRODUCT_INTEL_001, OPS_CREW_001, ENG_REPO_001, EXEC_ASSESS_001, CLOUD_CHECK_1, CLOUD_CHECK_2] as const;

export interface ReadyMade {
  template: string;
  label: string;
  title: string;
  objective: string;
  budgetUsd: number;
  /** "4 departments · 9 steps · you decide once" */
  headline: string;
  /** The plan in order: work at the same depth joined, Khaneil's gates marked. */
  outline: { text: string; gate: boolean }[];
}

const COORDINATION = new Set(["mission.plan", "mission.report"]);
const TIMES = ["", "once", "twice"];

function outlineOf(plan: MissionPlan): ReadyMade["outline"] {
  const by = new Map(plan.tasks.map((t) => [t.key, t]));
  const depth = new Map<string, number>();
  const at = (k: string): number => {
    if (depth.has(k)) return depth.get(k)!;
    depth.set(k, 0);
    const d = 1 + Math.max(0, ...(by.get(k)?.dependsOn ?? []).map(at));
    depth.set(k, d);
    return d;
  };
  const levels = new Map<number, typeof plan.tasks>();
  for (const t of plan.tasks) {
    if (COORDINATION.has(t.work)) continue;
    const l = at(t.key);
    levels.set(l, [...(levels.get(l) ?? []), t]);
  }
  const out: ReadyMade["outline"] = [];
  for (const l of [...levels.keys()].sort((a, b) => a - b)) {
    const ts = levels.get(l)!;
    const gates = ts.filter((t) => t.kind === "approval_gate");
    const work = ts.filter((t) => t.kind !== "approval_gate");
    for (const g of gates) out.push({ text: `You decide: ${g.title}`, gate: true });
    if (work.length) out.push({ text: work.map((t) => t.title).join(" · "), gate: false });
  }
  out.push({ text: "Report to you. Nothing is published, bought, sent or merged by an agent.", gate: false });
  return out;
}

export function readyMade(): ReadyMade[] {
  return SHOWN.filter((id) => TEMPLATES[id]).map((id) => {
    const t = TEMPLATES[id];
    const plan = t.build();
    const gates = plan.tasks.filter((x) => x.kind === "approval_gate").length;
    return {
      template: id,
      label: t.title.replace(/\s*\(khaneilcampbell\.com\)$/, ""),
      title: t.title,
      objective: t.objective,
      budgetUsd: t.budgetUsd,
      headline: `${plan.departments.length} ${plan.departments.length === 1 ? "department" : "departments"} · ${plan.tasks.length} steps · ${gates ? `you decide ${TIMES[gates] ?? `${gates} times`}` : "no decisions after you start it"}`,
      outline: outlineOf(plan),
    };
  });
}
