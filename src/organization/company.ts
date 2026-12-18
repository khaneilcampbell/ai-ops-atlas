// Benjaire LLC as a company, and the strategic objectives every commercial function, mission and agent
// points at (Enterprise Intelligence Framework, Khaneil, 2026-12-16). This is the organizational
// strategy registry: one versioned list, read by the app and the server (no glob, no state).
//
// Where it sits in the hierarchy (docs/enterprise-intelligence.md):
//   Company vision (this file + the life charter's "entrepreneurship" pillar)
//   -> Strategic objective (OBJ-*, here)
//   -> Business initiative (Benjaire objectives BJR-*, src/business/objectives.ts; programs, src/strategy/programs.ts)
//   -> Mission (atlas.missions) -> task -> verified outcome -> lesson.
// The objectives are directions, not targets: a target and its measurement stay on the initiative
// (BJR-*) and on atlas.goals, where Khaneil sets them. Nothing here invents a number.
//
// Personal and career objectives (Compass LS-*, the Personal & Career team) are a separate scope:
// they are never listed here and commercial agents never receive them (see functions.ts FOUNDER_OFFICE).
//
// Changes: Khaneil edits this file through a pull request and bumps STRATEGY_VERSION. Agents may
// propose a change as a decision (decision.record); they can never write it.

export const STRATEGY_VERSION = "1.0.0";

export const COMPANY = {
  name: "Benjaire LLC",
  /** Atlas is the company's operating infrastructure, not a second company. */
  infrastructure: "Atlas",
  founder: { name: "Khaneil Campbell", role: "Founder and CEO" },
  /**
   * The mission sentence from Khaneil's directive. "proposed" until Khaneil adopts it; agents may cite
   * it as the company's proposed direction, never as a commitment to customers.
   */
  mission: {
    status: "proposed" as "proposed" | "adopted",
    text: "Develop innovative technology, digital products and intelligent commerce solutions that solve meaningful problems, create sustainable revenue and deliver real-world value.",
  },
  /** Charter pillars (catalog/organization/charter.yaml) the company serves. */
  pillars: ["entrepreneurship", "technological-innovation"],
} as const;

export interface CompanyObjective {
  /** OBJ-01..OBJ-08. Stable: missions and reports cite it. */
  id: string;
  title: string;
  /** What progress looks like, in evidence Atlas can read. Never a made-up target. */
  evidence: string;
  /** Business initiatives that carry it today (BJR-* objectives, strategic programs). Empty means a gap. */
  initiatives: string[];
}

export const COMPANY_OBJECTIVES: readonly CompanyObjective[] = [
  { id: "OBJ-01", title: "Establish sustainable commercial revenue", evidence: "Verified gross revenue in the Sales feed (Stripe), month over month", initiatives: ["BJR-001", "BJR-002", "genesis"] },
  { id: "OBJ-02", title: "Identify and validate profitable market opportunities", evidence: "Opportunities with sourced demand evidence and a go/no-go decision on record", initiatives: ["BJR-003", "BJR-004"] },
  { id: "OBJ-03", title: "Develop and launch competitive products", evidence: "Products launched after an approved decision, with verified listings and sales", initiatives: ["BJR-003", "BJR-004", "BJR-005"] },
  { id: "OBJ-04", title: "Build scalable business operations", evidence: "Orders delivered with proof, inquiries answered within target, runbooks in place", initiatives: ["BJR-007"] },
  { id: "OBJ-05", title: "Maintain secure and reliable technology infrastructure", evidence: "Production health checks, incidents closed, restore drills passed", initiatives: [] },
  { id: "OBJ-06", title: "Improve organizational intelligence continuously", evidence: "Lessons verified by Khaneil, agent assessments graded by someone other than the agent", initiatives: ["frontier"] },
  { id: "OBJ-07", title: "Optimize operating costs and resource allocation", evidence: "Model, n8n and hosting spend against the caps in src/finance/caps.ts", initiatives: ["BJR-006"] },
  { id: "OBJ-08", title: "Support the founder's approved long-term strategic objectives", evidence: "Company work linked to a Compass goal Khaneil confirmed (wording stays private)", initiatives: [] },
];

export const companyObjective = (id: string) => COMPANY_OBJECTIVES.find((o) => o.id === id);
