// Knowledge domains, scopes and the one integration identity. The owner switches domains on and
// off; a tool whose domain is off answers "domain_disabled" before it reads anything. The code
// ceiling below can only be lowered by the owner's settings, never raised.

export const DOMAINS = [
  { id: "overview", label: "Atlas overview", description: "Projects, counts and freshness", defaultOn: true },
  { id: "agents", label: "Agents", description: "Agent profiles, owners, declared capabilities", defaultOn: true },
  { id: "architecture", label: "Architecture", description: "Layers, sources of truth, features", defaultOn: true },
  { id: "workflows", label: "Workflows", description: "n8n workflows and run summaries", defaultOn: true },
  { id: "development", label: "Development history", description: "Changelog entries and pull requests", defaultOn: true },
  { id: "gaps", label: "Production gaps", description: "Open findings and blockers", defaultOn: true },
  // Live Intelligence Bridge domains (docs/context-bridge/live-bridge-phase1.md). Read-only; their
  // tools answer "not_available" until the read-only sources behind them are set up.
  { id: "missions", label: "Missions", description: "Mission status, steps, approvals and evidence", defaultOn: true },
  { id: "engineering", label: "Engineering", description: "CI, security scans and deployments", defaultOn: true },
  { id: "commerce", label: "Business metrics", description: "Stripe-verified totals only, no buyer details", defaultOn: true },
  { id: "academy", label: "Academy", description: "Agent competencies and graded assessments", defaultOn: true },
  { id: "intelligence", label: "Intelligence reports", description: "Approved report summaries", defaultOn: true },
  { id: "health", label: "System health", description: "Connections, heartbeats and data freshness", defaultOn: true },
  { id: "ui", label: "Interface", description: "Sections, tabs and screens", defaultOn: true },
  // Private by default: goal wording lives only in the database and memory can hold personal notes.
  { id: "strategy", label: "Strategic goals", description: "Goal titles and status (no private notes)", defaultOn: false },
  { id: "memory", label: "Agent memory", description: "Reviewed agent memory, secrets refused", defaultOn: false },
  // The Mac app's synchronized snapshot: off until Khaneil switches it on, then only approved categories.
  { id: "mac", label: "Mac app snapshot", description: "Categories you approved on the Mac, with their sync time", defaultOn: false },
] as const;

export type DomainId = (typeof DOMAINS)[number]["id"];
export const DOMAIN_IDS = DOMAINS.map((d) => d.id) as DomainId[];

export const isDomain = (v: unknown): v is DomainId => typeof v === "string" && (DOMAIN_IDS as string[]).includes(v);

/** Scope names as an OAuth server would list them (atlas.<domain>.read). Read is the only verb that exists. */
export const scopeOf = (d: DomainId) => `atlas.${d}.read`;

export interface AdvisorIdentity {
  id: "atlas-strategic-advisor";
  name: "Atlas Strategic Advisor";
  /** Read only. There is no write, run, deploy or secret permission to grant. */
  permissions: readonly ["read"];
  enabledDomains: DomainId[];
  /** Revoked identities answer every call with "revoked". */
  revoked: boolean;
}

export const DEFAULT_DOMAINS: DomainId[] = DOMAINS.filter((d) => d.defaultOn).map((d) => d.id);

export function advisorIdentity(enabled: readonly unknown[] = DEFAULT_DOMAINS, revoked = false): AdvisorIdentity {
  const enabledDomains = [...new Set(enabled.filter(isDomain))];
  return { id: "atlas-strategic-advisor", name: "Atlas Strategic Advisor", permissions: ["read"], enabledDomains, revoked };
}
