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
  /** The brand that speaks (brand.ts BRANDS). */
  brand: "Benjaire" | "Aire District";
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


// Aire District Operation First Content (ATLAS-COM-002 §7, revised Dec 21: 4 posts a week). Fourteen
// rendered videos, QA passed on the delivered files (project files ai-ops-atlas/com-002/videos/qa.json,
// 10 checks each). V001 and V003 are approved (thread card, 2026-12-21 05:37 UTC, bound to each file's
// sha256). V006-V017 are before/after setup clips, approved on a second card (2026-12-21 06:00 UTC, bound
// to each delivered file's sha256); V006-V008 replace V002, V004 and
// V005 (files kept in videos/retired/, no longer in the campaign). No account exists yet, so nothing
// can publish. Slots are proposals.
const AD_QA_AT = "2026-12-21T05:31:50Z";
const AD_CLIPS_QA_AT = "2026-12-21T05:55:59Z";
const AD_APPROVED_AT = "2026-12-21T05:37:52Z";
const AD_CLIPS_APPROVED_AT = "2026-12-21T06:00:34Z";
const AD_CHECKS = { vertical: true, format: true, length: true, audio: true, loudness: true, captions: true, cover: true, copy: true, ai_disclosure: true, ip_terms: true };
function adPkg(p: Omit<CampaignPackage, "stage" | "qa" | "approval">, batch: "launch" | "clips" = "launch"): CampaignPackage {
  const qa = p.sha256 ? { sha256: p.sha256, passed: true, checks: AD_CHECKS, at: batch === "launch" ? AD_QA_AT : AD_CLIPS_QA_AT } : null;
  const at = batch === "launch" ? AD_APPROVED_AT : AD_CLIPS_APPROVED_AT;
  return { stage: "scheduled", qa, approval: p.sha256 ? { sha256: p.sha256, by: "Khaneil", at } : null, ...p };
}

export const CAMPAIGNS: readonly Campaign[] = [
  {
    id: "MKT-001",
    brand: "Benjaire",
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
  {
    id: "AD-001",
    brand: "Aire District",
    name: "Operation First Content",
    objective: "Drive Etsy visits to the Launch Collection with before/after setup clips on Instagram, TikTok and YouTube Shorts, 4 posts a week, with no paid promotion.",
    start: "2026-12-24",
    end: "2027-01-22",
    budgetUsd: 0,
    spendUsd: 0,
    owner: "commerce-operations-manager",
    files: "project files ai-ops-atlas/com-002/videos/",
    packages: [
      adPkg({ id: "AD-V001", title: "Welcome to Aire District", format: "brand_story", hook: "A new district is opening.", cta: "Follow for the first drop", slot: "2026-12-24T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 17, bytes: 12_104_437, file: "AD-V001-welcome-to-aire-district/", aiAssisted: true, sha256: "1a0e434f98fbc702c7eade77f1ca9b341e0edbfa12b2cf470fa5b979e0cb5be1", sources: ["project files ai-ops-atlas/com-002/source/"] }),
      adPkg({ id: "AD-V003", title: "Enter Coastal District", format: "brand_story", hook: "Somewhere past midnight...", cta: "Coastal District · coming soon", slot: "2026-12-29T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 16, bytes: 11_863_917, file: "AD-V003-enter-coastal-district/", aiAssisted: true, sha256: "a3dae1c6aff25c28b13a03e0e8a62846ff26caee06e8e5b40f91052000e91d76", sources: ["project files ai-ops-atlas/com-002/source/"] }),
      adPkg({ id: "AD-V006", title: "Your Desk at 2 AM", format: "product_demo", hook: "Your desk at 2 AM.", cta: "Link in bio", slot: "2026-12-26T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 12, bytes: 2_700_733, file: "AD-V006-desk-at-2am/", aiAssisted: true, sha256: "f72f530357764d07cc96d65899450e00de3e75014ec325024f4aad7dd3c23f56", sources: ["project files ai-ops-atlas/com-002/source/clips.py"] }, "clips"),
      adPkg({ id: "AD-V007", title: "Lock Screen Glow-Up", format: "product_demo", hook: "Lock screen glow-up.", cta: "Link in bio", slot: "2026-12-27T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 12, bytes: 2_410_106, file: "AD-V007-lock-screen-glow-up/", aiAssisted: true, sha256: "a4b99562c35ebc60b34245154c4efa31fdfc2b2199daf9223a31ac255daf1152", sources: ["project files ai-ops-atlas/com-002/source/clips.py"] }, "clips"),
      adPkg({ id: "AD-V008", title: "Ultrawide Owners", format: "product_demo", hook: "Ultrawide owners, this one is for you.", cta: "Link in bio", slot: "2026-12-31T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 12, bytes: 2_204_636, file: "AD-V008-ultrawide-owners/", aiAssisted: true, sha256: "704d84d82ab8872574f7e27545d1a51438912de2ad4c2bab7edeae2084049270", sources: ["project files ai-ops-atlas/com-002/source/clips.py"] }, "clips"),
      adPkg({ id: "AD-V009", title: "Clean Desk, Cleaner Screen", format: "product_demo", hook: "Clean desk, cleaner screen.", cta: "Link in bio", slot: "2027-01-03T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 12, bytes: 1_975_659, file: "AD-V009-clean-desk-cleaner-screen/", aiAssisted: true, sha256: "cc805265522ed1c3baa53252191ce250c951ed3d5a5bfec589bc09bc8a2afa9c", sources: ["project files ai-ops-atlas/com-002/source/clips.py"] }, "clips"),
      adPkg({ id: "AD-V010", title: "Swipe Into a New District", format: "product_demo", hook: "Swipe into a new district.", cta: "Link in bio", slot: "2027-01-05T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 12, bytes: 2_019_561, file: "AD-V010-swipe-into-a-new-district/", aiAssisted: true, sha256: "d7fc85962fd7a46c342721d3a0ecd76665bce53dbae92285413e9577fb512d0f", sources: ["project files ai-ops-atlas/com-002/source/clips.py"] }, "clips"),
      adPkg({ id: "AD-V011", title: "Night Shift Setup", format: "product_demo", hook: "Night shift setup.", cta: "Link in bio", slot: "2027-01-07T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 12, bytes: 2_071_684, file: "AD-V011-night-shift-setup/", aiAssisted: true, sha256: "20255f20c74932309642de68a5357cd775bc53674bbb9056fcc31ac4eb82cf1f", sources: ["project files ai-ops-atlas/com-002/source/clips.py"] }, "clips"),
      adPkg({ id: "AD-V012", title: "34 Inches of Skyline", format: "product_demo", hook: "34 inches of skyline.", cta: "Link in bio", slot: "2027-01-10T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 12, bytes: 2_436_977, file: "AD-V012-skyline-ultrawide/", aiAssisted: true, sha256: "db6e269efd222ac5fba7a621c0e31331588994c0f476ea39678666d420c82caa", sources: ["project files ai-ops-atlas/com-002/source/clips.py"] }, "clips"),
      adPkg({ id: "AD-V013", title: "Phone, Sorted", format: "product_demo", hook: "Your phone, sorted.", cta: "Link in bio", slot: "2027-01-12T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 12, bytes: 2_664_496, file: "AD-V013-phone-sorted/", aiAssisted: true, sha256: "8e555d275aa238ee73d174ed4bcbe94a9d8b680805c5cc8ac878bb5c4301102d", sources: ["project files ai-ops-atlas/com-002/source/clips.py"] }, "clips"),
      adPkg({ id: "AD-V014", title: "Boot Up Somewhere New", format: "product_demo", hook: "Boot up somewhere new.", cta: "Link in bio", slot: "2027-01-14T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 12, bytes: 1_733_295, file: "AD-V014-boot-up-somewhere-new/", aiAssisted: true, sha256: "0316b18b3613f3a045992af75f0ad52fa7dc074a89de9b4680e11196aa469222", sources: ["project files ai-ops-atlas/com-002/source/clips.py"] }, "clips"),
      adPkg({ id: "AD-V015", title: "Minimal, But Glowing", format: "product_demo", hook: "Minimal, but make it glow.", cta: "Link in bio", slot: "2027-01-16T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 12, bytes: 1_818_892, file: "AD-V015-minimal-but-glowing/", aiAssisted: true, sha256: "9fc3cf03235571fde7478b33bc927a9e90fdc5d3a0004404d2724ac1c974f28e", sources: ["project files ai-ops-atlas/com-002/source/clips.py"] }, "clips"),
      adPkg({ id: "AD-V016", title: "Battlestation Glow-Up", format: "product_demo", hook: "Battlestation glow-up.", cta: "Link in bio", slot: "2027-01-17T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 12, bytes: 2_684_982, file: "AD-V016-battlestation-glow-up/", aiAssisted: true, sha256: "ff6b3a9a622d12051931e783a2ec80f0134ec8cfbf11082191438ed489bdb4eb", sources: ["project files ai-ops-atlas/com-002/source/clips.py"] }, "clips"),
      adPkg({ id: "AD-V017", title: "Coast on the Ultrawide", format: "product_demo", hook: "The coast, on an ultrawide.", cta: "Link in bio", slot: "2027-01-19T19:00-05:00", platforms: ["instagram", "tiktok", "youtube"], durationS: 12, bytes: 1_750_904, file: "AD-V017-coast-on-the-ultrawide/", aiAssisted: true, sha256: "a0520484f0dd6ff44abdb3041b65be36044e8f512b9ddb738a58b315f0463730", sources: ["project files ai-ops-atlas/com-002/source/clips.py"] }, "clips"),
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
