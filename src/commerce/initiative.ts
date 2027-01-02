// Commercial initiatives: one record per product push (Khaneil, 2026-12-09, "Commercial Initiative 001:
// Passion Product"). An initiative holds the policies every commerce step reads, the agents who own each
// commercial role, and its startup budget. It is reusable: a later product line is another entry here,
// not new code. Nothing in this file is a result; actual sales, revenue and customers come only from
// verified transaction data, and start at zero.

export const COMMERCE_ROLES = [
  "commercial_director",
  "market_intelligence",
  "product_strategy",
  "creative_development",
  "commerce_operations",
  "financial_intelligence",
  "governance_qa",
] as const;
export type CommerceRole = (typeof COMMERCE_ROLES)[number];

export const COMMERCE_ROLE_LABEL: Record<CommerceRole, string> = {
  commercial_director: "Commercial Director",
  market_intelligence: "Market Intelligence",
  product_strategy: "Product Strategy",
  creative_development: "Creative Development",
  commerce_operations: "Commerce Operations",
  financial_intelligence: "Financial Intelligence",
  governance_qa: "Governance and QA",
};

/** Who fills a role: an existing catalog agent, or an automation an agent owns when no agent is warranted. */
export interface RoleAssignment {
  role: CommerceRole;
  /** Catalog id of the agent (or automation) that does the work. */
  agentId: string;
  kind: "agent" | "automation";
  /** The agent accountable for an automation's work. Same as agentId for an agent. */
  accountableId: string;
  responsibilities: readonly string[];
}

/** Things a person must approve. Agents can prepare them, never do them. */
export const FOUNDER_APPROVALS = ["financial_commitment", "product_selection", "marketplace_publication", "external_communication"] as const;
export type FounderApproval = (typeof FOUNDER_APPROVALS)[number];

export interface InitiativePolicies {
  parentCompany: string;
  marketplace: string;
  businessModel: "digital_first" | "physical" | "mixed";
  /** Total startup ceiling in USD across the initiative's life before the founder raises it. Not monthly. */
  capitalLimitUsd: number;
  inventoryAllowed: boolean;
  paidAdvertising: boolean;
  newSubscriptionsNeedApproval: true;
  /**
   * The first-revenue milestone (Khaneil, Commercial Integration Hub brief, 2026-12-11: $100 revenue from
   * 5 paying customers within 30 days of launch; a report alone is not success). `revenueUsd` and
   * `withinDays` count from the day Khaneil approves the launch, and only verified paid orders count.
   */
  milestone:
    | { kind: "paying_customers"; target: number; revenueUsd: number; withinDays: number }
    | { kind: "gross_revenue"; target: null; revenueUsd: number; withinDays: number };
  productSelection: "evidence_driven";
  approvalsRequired: readonly FounderApproval[];
  ip: "original_or_licensed_only";
  /** Names and marks no product, title, tag or image may use. Matched case-insensitively as words. */
  blockedTerms: readonly string[];
}

export interface CommerceInitiative {
  id: string;
  name: string;
  /** What the initiative explores. A research lens, never a brand to sell. */
  interest: string;
  startedOn: string;
  /** Brand and category stay open until validation picks a product. */
  brand: string | null;
  category: string | null;
  policies: InitiativePolicies;
  roles: readonly RoleAssignment[];
}

// Rockstar Games and Take-Two marks and the names around GTA VI. Kept as a list so the governance check
// reads one place. "fivem" is Rockstar's (Cfx.re) and "leonida" is GTA VI's setting.
export const ROCKSTAR_TERMS = [
  "gta",
  "gta6",
  "gtavi",
  "gta 6",
  "gta vi",
  "grand theft auto",
  "rockstar",
  "take-two",
  "take two interactive",
  "vice city",
  "leonida",
  "los santos",
  "fivem",
  "jason and lucia",
  "jason & lucia",
] as const;

export const PASSION_PRODUCT_001: CommerceInitiative = {
  id: "passion-product-001",
  name: "Passion Product 001",
  interest: "GTA VI and the wider gaming lifestyle audience",
  startedOn: "2026-12-09",
  brand: null,
  category: null,
  policies: {
    parentCompany: "Benjaire LLC",
    marketplace: "Etsy",
    businessModel: "digital_first",
    capitalLimitUsd: 50,
    inventoryAllowed: false,
    paidAdvertising: false,
    newSubscriptionsNeedApproval: true,
    milestone: { kind: "paying_customers", target: 5, revenueUsd: 100, withinDays: 30 },
    productSelection: "evidence_driven",
    approvalsRequired: FOUNDER_APPROVALS,
    ip: "original_or_licensed_only",
    blockedTerms: ROCKSTAR_TERMS,
  },
  roles: [
    {
      role: "commercial_director",
      agentId: "commerce-operations-manager",
      kind: "agent",
      accountableId: "commerce-operations-manager",
      responsibilities: ["Own the initiative and its milestone", "Prioritize opportunities", "Track progress to 5 paying customers and $100 within 30 days of launch", "Bring decisions to Khaneil"],
    },
    {
      role: "market_intelligence",
      agentId: "market-research",
      kind: "agent",
      accountableId: "market-research",
      responsibilities: ["Collect dated, linked demand evidence", "Competitor prices, reviews and saturation", "Keep observed facts apart from assumptions"],
    },
    {
      role: "product_strategy",
      agentId: "benjaire-product-lab",
      kind: "agent",
      accountableId: "benjaire-product-lab",
      responsibilities: ["Turn evidence into product concepts and specs", "Score opportunities", "Recommend from evidence"],
    },
    {
      role: "creative_development",
      agentId: "commerce-loop",
      kind: "automation",
      accountableId: "commerce-operations-manager",
      responsibilities: ["Original assets only after a product is approved", "Record provenance and licence for every asset", "Quality standard per product"],
    },
    {
      role: "commerce_operations",
      agentId: "benjaire-shop-manager",
      kind: "agent",
      accountableId: "benjaire-shop-manager",
      responsibilities: ["Etsy listing drafts", "Pricing and fulfilment plan", "Orders and reviews once the shop is open"],
    },
    {
      role: "financial_intelligence",
      agentId: "benjaire-ops-monitor",
      kind: "agent",
      accountableId: "benjaire-ops-monitor",
      responsibilities: ["Fees, margins and break-even", "Proposed, committed and actual spend kept apart", "Enforce the $50 ceiling and flag risk", "Money assumptions independently reviewed read-only by Marcus Reid (trade-desk)"],
    },
    {
      role: "governance_qa",
      agentId: "atlas-health-monitor",
      kind: "agent",
      accountableId: "atlas-health-monitor",
      responsibilities: ["IP and marketplace policy review", "Validate evidence and agent outputs", "Block unapproved publishing, buying and spending"],
    },
  ],
};

// Game, console and platform marks Aire District content and listings never use (ATLAS-COM-002 §4: no
// protected game assets, characters, trademarks or recognizable locations). Themes stay broad.
export const GAME_IP_TERMS = [
  ...ROCKSTAR_TERMS,
  "fortnite",
  "call of duty",
  "minecraft",
  "valorant",
  "league of legends",
  "cyberpunk 2077",
  "night city",
  "playstation",
  "xbox",
  "nintendo",
  "steam deck",
] as const;

/**
 * Aire District launch (ATLAS-COM-002, Khaneil 2026-12-21): Benjaire LLC's first consumer brand. Reuses
 * the PASSION-001 roles and rules; its own budget ($150 of the $150-$300 range until Khaneil raises it;
 * PASSION-001 keeps its $50) and a $1,000 gross revenue target within 90 days of an approved launch.
 */
export const AIRE_DISTRICT_LAUNCH: CommerceInitiative = {
  id: "atlas-com-002",
  name: "Aire District brand launch",
  interest: "Gaming, technology and digital lifestyle: original wallpapers first, accessories later",
  startedOn: "2026-12-21",
  brand: "Aire District",
  category: "Digital wallpapers and setup assets",
  policies: {
    ...PASSION_PRODUCT_001.policies,
    marketplace: "Etsy first, then an Aire District store, then TikTok Shop where eligible",
    capitalLimitUsd: 150,
    // Khaneil, 2026-12-27 (ATLAS-BIZ-001-P01, D5): same first milestone as PASSION-001, $100 from 5 paying
    // customers within 30 days of the first listing. The $1,000 goal is BJR-001 for 2027.
    blockedTerms: GAME_IP_TERMS,
  },
  roles: PASSION_PRODUCT_001.roles.map((r) =>
    r.role === "commerce_operations" ? { ...r, responsibilities: ["Etsy listing drafts for the Launch Collection", "SKU and file checks", "Orders, reviews and support once a listing is live"] } : r,
  ),
};

export const COMMERCE_INITIATIVES: readonly CommerceInitiative[] = [PASSION_PRODUCT_001, AIRE_DISTRICT_LAUNCH];

export const roleOf = (i: CommerceInitiative, role: CommerceRole): RoleAssignment | undefined => i.roles.find((r) => r.role === role);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Blocked marks found in a piece of text (title, tags, description, file name). Empty means none. */
export function blockedTermsIn(text: string, terms: readonly string[]): string[] {
  const found: string[] = [];
  for (const t of terms) {
    const re = new RegExp(`(^|[^a-z0-9])${escape(t.toLowerCase())}($|[^a-z0-9])`, "i");
    if (re.test(text.toLowerCase())) found.push(t);
  }
  return found;
}
