// Generated from the catalog mission contracts by src/missions/playIndex.ts handoffIndexOf. Don't edit by hand:
// playIndex.test.ts fails when this drifts; UPDATE_PLAY_INDEX=1 npx vitest run src/missions/playIndex.test.ts rewrites it.

export interface HandoffTarget {
  /** The agent whose play picks up the work. */
  agentId: string;
  /** Its play key. */
  play: string;
  /** The play's title, used as the queued task's title. */
  title: string;
  /** The single goal code a strategic play serves; null for routine plays or when it serves several. */
  goal: string | null;
}

/** The plays each play hands its deliverable to, keyed "agent/play". */
export const HANDOFF_INDEX: Readonly<Record<string, readonly HandoffTarget[]>> = {
  "atlas-engineer/main-repair": [
    { agentId: "atlas-qa", play: "repair-qa", title: "Verify an automated repair", goal: null },
  ],
  "benjaire-inquiry-manager/inquiry-intake": [
    { agentId: "benjaire-inquiry-manager", play: "conversion-log", title: "Track inquiry to paying client", goal: null },
  ],
  "benjaire-product-lab/problem-validation": [
    { agentId: "commerce-operations-manager", play: "listing-draft", title: "Draft a listing and design", goal: "LS-003" },
  ],
  "career-studio-lead/application-prep": [
    { agentId: "career-studio-lead", play: "application-outcomes", title: "Track application outcomes", goal: null },
  ],
  "career-studio-lead/case-study-pick": [
    { agentId: "site-builder", play: "publish-evidence", title: "Publish a verified case study", goal: null },
  ],
  "career-studio-lead/role-qualification": [
    { agentId: "career-studio-lead", play: "application-prep", title: "Prepare an application pack", goal: "LS-001" },
    { agentId: "development-hub-lead", play: "learning-plan", title: "Monthly skill plan from target-role gaps", goal: "LS-001" },
  ],
  "development-hub-lead/prototype": [
    { agentId: "career-studio-lead", play: "case-study-pick", title: "Choose verified work for a case study", goal: "LS-008" },
  ],
  "market-research/opportunity-scout": [
    { agentId: "benjaire-product-lab", play: "problem-validation", title: "Validate a customer problem", goal: null },
  ],
  "market-research/price-facts": [
    { agentId: "benjaire-product-lab", play: "competitor-research", title: "Competitor research for a mission", goal: "LS-003" },
  ],
  "site-builder/publish-evidence": [
    { agentId: "github-profile-manager", play: "profile-refresh", title: "Refresh the profile README", goal: null },
  ],
};
