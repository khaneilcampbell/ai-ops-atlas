import type { Actor } from "../../tasks/types";

// Content lifecycle (ATLAS-MKT-001 §7): Idea → Research → Production → Quality review → Founder
// approval → Scheduled → Published → Performance review. The rules are code, not prompts:
// - only a person (Khaneil) approves, and the approval is tied to the exact file (sha256), so a
//   re-render after approval needs a new approval;
// - nothing reaches founder approval without a passed quality review of that same file;
// - publishing goes through publish.ts `canPublish`, which also checks the pause and duplicates.

export const STAGES = ["idea", "research", "production", "quality_review", "founder_approval", "scheduled", "published", "performance_review"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  idea: "Idea",
  research: "Research",
  production: "Production",
  quality_review: "Quality review",
  founder_approval: "Your approval",
  scheduled: "Scheduled",
  published: "Published",
  performance_review: "Performance review",
};

/** Allowed moves. Backwards moves send work back for changes; "published" can't be undone here. */
const NEXT: Record<Stage, readonly Stage[]> = {
  idea: ["research"],
  research: ["production", "idea"],
  production: ["quality_review"],
  quality_review: ["founder_approval", "production"],
  founder_approval: ["scheduled", "production"],
  scheduled: ["published", "founder_approval"],
  published: ["performance_review"],
  performance_review: [],
};

export interface QaResult {
  /** sha256 of the file the checks ran on. */
  sha256: string;
  passed: boolean;
  checks: Record<string, boolean>;
  at: string;
}

export interface Approval {
  sha256: string;
  by: string;
  at: string;
}

export interface ContentPackage {
  id: string;
  stage: Stage;
  /** sha256 of the current rendered file, when one exists. */
  sha256: string | null;
  qa: QaResult | null;
  approval: Approval | null;
}

export type Move = { ok: true; pkg: ContentPackage } | { ok: false; reason: string };

export const isApproved = (p: Pick<ContentPackage, "sha256" | "approval">): boolean => !!p.sha256 && p.approval?.sha256 === p.sha256;

/** Move a package to the next stage, or say why not. Pure: callers store the result. */
export function advance(pkg: ContentPackage, to: Stage, actor: Actor, at: string): Move {
  if (!NEXT[pkg.stage].includes(to)) return { ok: false, reason: `${STAGE_LABEL[pkg.stage]} can't move to ${STAGE_LABEL[to]}.` };
  if (to === "founder_approval" && pkg.stage === "quality_review") {
    if (!pkg.sha256 || !pkg.qa?.passed || pkg.qa.sha256 !== pkg.sha256) return { ok: false, reason: "The quality review of this exact file has not passed." };
  }
  if (to === "scheduled") {
    if (actor.kind !== "person") return { ok: false, reason: `${actor.name} can't approve content: only Khaneil can.` };
    if (!pkg.sha256 || !pkg.qa?.passed || pkg.qa.sha256 !== pkg.sha256) return { ok: false, reason: "Approve only a file whose quality review passed." };
    return { ok: true, pkg: { ...pkg, stage: to, approval: { sha256: pkg.sha256, by: actor.name, at } } };
  }
  if (to === "published" && !isApproved(pkg)) return { ok: false, reason: "This file has no approval from Khaneil." };
  if (to === "production") return { ok: true, pkg: { ...pkg, stage: to, qa: null, approval: null } };
  return { ok: true, pkg: { ...pkg, stage: to } };
}
