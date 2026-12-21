import type { ContentPackage, Stage } from "./lifecycle";
import type { Platform } from "./publish";

// Campaign records (ATLAS-MKT-001 §9). Static data in this file until campaigns move to the Atlas
// database; the Marketing tab, the Context Bridge and the Library all read this one list. Files live
// in project files under ai-ops-atlas/mkt-001/; sha256 values are of those delivered files (the
// project-files store adds a provenance box, so they differ from the raw render output).

export type ContentFormat = "brand_story" | "promo" | "product_demo" | "explainer" | "offer";

export interface CampaignPackage extends ContentPackage {
  title: string;
  format: ContentFormat;
  hook: string;
  cta: string;
  /** When it goes out, with the New York offset. */
  slot: string;
  platforms: Platform[];
  durationS: number;
  bytes: number;
  file: string;
  aiAssisted: boolean;
  /** Where each claim in it was verified. */
  sources: string[];
}

export interface Campaign {
  id: string;
  name: string;
  objective: string;
  start: string;
  end: string;
  budgetUsd: number;
  /** Spend recorded against the campaign (production, tools, promotion). */
  spendUsd: number;
  owner: string;
  packages: CampaignPackage[];
  files: string;
}

const QA_AT = "2026-12-20T18:05:00Z";
const ALL_PASSED = (sha256: string) => ({ sha256, passed: true, checks: { media: true, captions: true, claims: true, audio: true }, at: QA_AT });
const DIR = "project files ai-ops-atlas/mkt-001/campaign/";
const FLOW = "benjaire.com/digital/flow";

// Khaneil approved all five delivered files on the thread's approval card (2026-12-20 20:32 UTC).
// The approval names each file's sha256, so a re-render would need a new one.
const APPROVED_AT = "2026-12-20T20:32:43Z";

function pkg(p: Omit<CampaignPackage, "stage" | "qa" | "approval"> & { stage?: Stage }): CampaignPackage {
  return {
    stage: "scheduled",
    qa: p.sha256 ? ALL_PASSED(p.sha256) : null,
    approval: p.sha256 ? { sha256: p.sha256, by: "Khaneil", at: APPROVED_AT } : null,
    ...p,
  };
}

export const CAMPAIGNS: readonly Campaign[] = [
  {
    id: "MKT-001",
    name: "Operation First Campaign",
    objective: "Introduce Benjaire on Instagram and TikTok and send visitors to benjaire.com/digital/flow, with no paid promotion.",
    start: "2026-12-21",
    end: "2026-12-27",
    budgetUsd: 0,
    spendUsd: 0,
    owner: "commerce-operations-manager",
    files: DIR,
    packages: [
      pkg({ id: "MKT-001-V5", title: "Who is Benjaire", format: "brand_story", hook: "Benjaire. A New York company.", cta: "Visit benjaire.com", slot: "2026-12-21T12:00-05:00", platforms: ["instagram", "tiktok"], durationS: 20, bytes: 5_796_509, file: "1 2026-12-21 MKT-001-V5 who-is-benjaire/", aiAssisted: true, sha256: "82302009986ffc7914b9cbd40d97dc3392d6ca5055dae9d98992bfe8bdb96d9a", sources: ["benjaire.com site.ts", "design-system.md"] }),
      pkg({ id: "MKT-001-V1", title: "Leads go cold", format: "promo", hook: "Your next client emailed you yesterday. Did anyone reply?", cta: FLOW, slot: "2026-12-22T12:00-05:00", platforms: ["instagram", "tiktok"], durationS: 18, bytes: 2_211_084, file: "2 2026-12-22 MKT-001-V1 leads-go-cold/", aiAssisted: false, sha256: "380580223d80cc953fb57e99c1a6460e77dcde080bb3a4d7e2f967330d01ac84", sources: [FLOW] }),
      pkg({ id: "MKT-001-V4", title: "Night Drive: NS-001", format: "product_demo", hook: "Rain. Neon. Open road.", cta: "Follow Benjaire for the collection", slot: "2026-12-23T19:00-05:00", platforms: ["instagram", "tiktok"], durationS: 20, bytes: 21_887_188, file: "3 2026-12-23 MKT-001-V4 night-drive-ns001/", aiAssisted: true, sha256: "660cec79983a79e6758aee898c9c33aa6ab9fcea94e3233c7eba60c7f930cd00", sources: ["NS-001 launch kit"] }),
      pkg({ id: "MKT-001-V2", title: "What Flow actually does", format: "explainer", hook: "Five things your inbox can stop doing by hand.", cta: FLOW, slot: "2026-12-26T12:00-05:00", platforms: ["instagram", "tiktok"], durationS: 24, bytes: 1_807_833, file: "4 2026-12-26 MKT-001-V2 what-flow-does/", aiAssisted: false, sha256: "8c4fec0a108e07d15a4b2297ae6f2f7391467882509457bbaa74d90136e87226", sources: [FLOW] }),
      pkg({ id: "MKT-001-V3", title: "Pay once. Keep it.", format: "offer", hook: "Pay once. Keep it.", cta: "See pricing", slot: "2026-12-27T12:00-05:00", platforms: ["instagram", "tiktok"], durationS: 20, bytes: 1_437_521, file: "5 2026-12-27 MKT-001-V3 pay-once/", aiAssisted: false, sha256: "2a46d4d6b1ed16f0a4e84eabdc1948cfc44477156ddcfda0f22be04f87b2db39", sources: [FLOW, "benjaire.com/refunds"] }),
    ],
  },
];

export const campaign = (id: string) => CAMPAIGNS.find((c) => c.id === id);

export interface CampaignSummary {
  id: string;
  name: string;
  window: string;
  packages: number;
  byStage: Partial<Record<Stage, number>>;
  waitingOnFounder: number;
  published: number;
  budgetUsd: number;
  spendUsd: number;
}

export function summarize(c: Campaign): CampaignSummary {
  const byStage: Partial<Record<Stage, number>> = {};
  for (const p of c.packages) byStage[p.stage] = (byStage[p.stage] ?? 0) + 1;
  return {
    id: c.id, name: c.name, window: `${c.start} to ${c.end}`, packages: c.packages.length, byStage,
    waitingOnFounder: byStage.founder_approval ?? 0, published: (byStage.published ?? 0) + (byStage.performance_review ?? 0),
    budgetUsd: c.budgetUsd, spendUsd: c.spendUsd,
  };
}
