import { AGENT_GRANTS, MEMORY_GRANTS } from "../../intelligence/capabilities";

// The marketing team (ATLAS-MKT-001 §3): seven responsibilities held by agents Atlas already has.
// No new agent and no new permission: each role works through the grants the agent already holds in
// src/intelligence/capabilities.ts, and anything public goes through Khaneil's approval (lifecycle.ts).
// A responsibility no agent fits yet says so (`agent: null`) instead of inventing one.

export const MARKETING_ROLES = [
  "strategist",
  "social_intelligence",
  "creative_director",
  "content_production",
  "brand_qa",
  "social_operations",
  "performance",
] as const;
export type MarketingRole = (typeof MARKETING_ROLES)[number];

export interface RoleAssignment {
  role: MarketingRole;
  title: string;
  /** Catalog agent id, or null when the work is a pipeline with no agent of its own. */
  agent: string | null;
  why: string;
  responsibilities: string[];
  tools: string[];
  competencies: string[];
  outcomes: string[];
  /** What it may never do in this role. */
  limits: string[];
}

export const MARKETING_TEAM: readonly RoleAssignment[] = [
  {
    role: "strategist", title: "Marketing Strategist", agent: "commerce-operations-manager",
    why: "Sofia already owns Benjaire's commerce pipeline and the Creative Development role for the first product.",
    responsibilities: ["Set each campaign's objective, audience and calendar", "Pick which product each week pushes", "Hold the $0 paid-promotion line unless Khaneil sets a budget"],
    tools: ["Brand profile", "Campaign records", "Stripe-verified revenue (read)"],
    competencies: ["Campaign planning", "Offer and pricing literacy"],
    outcomes: ["A calendar approved before the week starts", "Every post tied to one product and one call to action"],
    limits: ["No spending", "No publishing"],
  },
  {
    role: "social_intelligence", title: "Social Media Intelligence Analyst", agent: "market-research",
    why: "Nadia runs Atlas's market research with sourced claims.",
    responsibilities: ["Read public trends and competitor content for each audience", "Report what formats and hooks work, with links"],
    tools: ["Web research (existing grant)"],
    competencies: ["Sourced research", "Audience analysis"],
    outcomes: ["One sourced brief per campaign"],
    limits: ["Public sources only", "No account logins or scraping behind a login"],
  },
  {
    role: "creative_director", title: "Creative Director", agent: "benjaire-product-lab",
    why: "Leila already produces Benjaire's brand, visual and copy launch kits and holds design.render.",
    responsibilities: ["Write the creative brief, hook, script and storyboard", "Keep every package on brand"],
    tools: ["Brand profile", "design.render (existing grant)"],
    competencies: ["Brand storytelling", "Short-form scripting"],
    outcomes: ["A brief, hook, script and storyboard per package"],
    limits: ["Only claims from the brand profile's list"],
  },
  {
    role: "content_production", title: "Content Production Specialist", agent: null,
    why: "Rendering is a scripted FFmpeg pipeline (project files mkt-001/source/render.py), not an agent; it runs under the Creative Director's brief.",
    responsibilities: ["Render 9:16 MP4s, captions files, covers and grid crops", "Make original audio; never use samples"],
    tools: ["FFmpeg", "Python"],
    competencies: ["Video encoding to platform specs"],
    outcomes: ["Files that pass every quality check first time"],
    limits: ["No paid generation tools without Khaneil's approval"],
  },
  {
    role: "brand_qa", title: "Brand and Quality Assurance Specialist", agent: "documentation-lead",
    why: "Eleanor checks written work against sources; the media checks themselves are automated (qa.py).",
    responsibilities: ["Check every claim against its source", "Check disclosures (AI-assisted) and restrictions", "Run the automated media checks"],
    tools: ["Brand profile claims list", "qa.py media checks"],
    competencies: ["Fact checking", "Policy review"],
    outcomes: ["No package reaches Khaneil with a failed check"],
    limits: ["Can return work for changes; can't approve it"],
  },
  {
    role: "social_operations", title: "Social Media Operations Specialist", agent: "benjaire-inquiry-manager",
    why: "Claire already handles Benjaire's outside messages with Khaneil approving every reply.",
    responsibilities: ["Prepare uploads and manual posting packages", "Record every post and error in the publishing history", "Route comments and DMs that ask to buy to Khaneil"],
    tools: ["Official Instagram and TikTok APIs once connected", "Manual publishing guide"],
    competencies: ["Platform rules", "Inquiry handling"],
    outcomes: ["Every approved post sent once, on time, with its confirmation recorded"],
    limits: ["Publishes only approved files", "Never replies publicly without Khaneil"],
  },
  {
    role: "performance", title: "Marketing Performance Analyst", agent: "benjaire-ops-monitor",
    why: "Andre passed the EVAL-002 unit-economics mission and already reviews Benjaire's numbers.",
    responsibilities: ["Collect platform metrics and website clicks", "Tie verified Stripe sales to campaign links", "Write the weekly campaign review and lessons"],
    tools: ["Platform insights (read) once connected", "Stripe-verified revenue (read)"],
    competencies: ["Unit economics", "Measurement honesty"],
    outcomes: ["A weekly review that marks each number verified, estimated or unavailable"],
    limits: ["Never reports an estimate as a measurement"],
  },
];

export const roleOf = (role: MarketingRole) => MARKETING_TEAM.find((r) => r.role === role)!;

/** The memory an agent may use in its role: exactly the grants it already has (none added here). */
export const memoryAccess = (agent: string | null): string[] =>
  agent ? [...new Set([...(AGENT_GRANTS[agent] ?? []), ...(MEMORY_GRANTS[agent] ?? [])].filter((g) => g.startsWith("memory.")))] : [];
