// Who may do what with the Atlas records. Khaneil, signed in through Cloudflare Access, may read
// and write everything. Each agent key may only touch the areas and tables listed for it here, so
// no agent sees every kind of data. The list lives in code so a change to it is reviewed in a pull
// request; the keys themselves are only in the site's secrets (ATLAS_DATA_KEYS).

import type { AccessCategory, Area, FactTable } from "../../src/data/records";
import { cleanKey } from "../live";
import { sameSecret } from "../usage";

export interface AgentPolicy {
  name: string;
  /** Areas whose records this agent may read or write. "finance" and "life" are left out unless needed. */
  areas: readonly Area[];
  /** Fact tables it may read for context. */
  read: readonly FactTable[];
  /** Fact tables it may create rows in, and update rows it created. Never rows Khaneil owns. */
  write: readonly FactTable[];
  /** Document categories it may see. "restricted" is never served to an agent, even if listed. */
  documents: readonly AccessCategory[];
  /**
   * Agent memory (server/memory/). "read": search memory and run the pre-run check. "write": also
   * record working and operational memory, run feedback and lessons, always unverified. Leave it out
   * for no memory access. Only Khaneil verifies, revises or retires memory.
   */
  memory?: "read" | "write";
  /** The catalog agent (catalog/*.yaml id) this key runs for, so its agent page shows the key's runs and memory. */
  catalogId?: string;
  /**
   * Atlas Academy (docs/academy/README.md): may read its own assessment scenarios and report its answers
   * for grading. Nothing else: no tables, memory or documents come with it, and it can never set a verdict.
   */
  academy?: boolean;
  /**
   * May read GET reports/agents: per-agent counts only (runs, failures, tokens, cost, memory items,
   * feedback), never a record's content. For the Data Intelligence Center's agent self-reports.
   */
  agentReports?: boolean;
  /**
   * May POST runs/mirror: record the n8n executions and GitHub runs it read for every catalog agent
   * (status, times, workflow id; server/data/runRecorder.ts). Nothing else: no reads of records,
   * memory or other runs. Khaneil, 2026-12-04: every agent's runs in the database without a key per agent.
   */
  mirrorRuns?: boolean;
  /**
   * Outcome checks (server/data/outcomes.ts). "read": GET outcomes. "evaluate": also POST
   * outcomes/evaluate, which only ever adds its own check rows. Counts and goal figures only.
   */
  outcomes?: "read" | "evaluate";
  /**
   * Output Library reuse (server/libraryReuse.ts, GET library?agent=): catalog agents whose latest
   * text files this key may read back. Never confidential, restricted, archived or binary files.
   */
  library?: readonly string[];
  /**
   * Business data counts (server/data/businessCounts.ts, migration 0013). "read": GET business-counts.
   * "write": also POST business-counts, which only adds count rows (no names, emails or messages).
   */
  businessCounts?: "read" | "write";
  /**
   * Commerce payment ledger (server/data/commercePayments.ts, migration 0018). "read": GET
   * commerce-payments. "reconcile": also POST commerce-payments/reconcile, which copies Stripe payments
   * from the restricted sales feed (the server reads the feed; a caller never supplies payment rows).
   */
  commercePayments?: "read" | "reconcile";
}

/**
 * The agent keys Atlas accepts, by key id. A key in ATLAS_DATA_KEYS whose id isn't listed here
 * is ignored. Every agent may also record its own runs, add AI notes on records it can read, and
 * file approval requests in its areas.
 */
/** The Compass career chain: Grace (and her studio), Elijah, Nina, Jordan, and Priya who checks them. */
export const COMPASS_AGENTS = ["career-studio-lead", "career-opportunity-studio", "development-hub-lead", "site-builder", "github-profile-manager", "atlas-health-monitor"] as const;
/** Nina reads back Grace's qualified opportunity (the target role's requirements) and the Compass
 * chain's project and GitHub plans, to check the site shows evidence for them. */
export const NINA_READS = ["career-studio-lead", "career-opportunity-studio", "development-hub-lead", "github-profile-manager"] as const;
/** Sofia reads back Andre's monthly memo, Leila's product briefs and the price watch before she designs a listing. */
export const SOFIA_READS = ["benjaire-ops-monitor", "benjaire-product-lab", "market-research"] as const;
/** Leila reads back her own latest product brief and Nadia's price facts to design one cheap validation test. */
export const LEILA_READS = ["benjaire-product-lab", "market-research"] as const;

export const AGENT_POLICIES: Readonly<Record<string, AgentPolicy>> = {
  // The example n8n flow in docs/data-foundation.md: reads project context, files tasks, logs runs.
  "task-writer": { name: "Task writer (n8n)", areas: ["business", "projects", "career"], read: ["goals", "projects", "tasks", "decisions", "documents"], write: ["tasks"], documents: ["shared", "internal"], memory: "write", catalogId: "atlas-task-writer" },
  // Nina Petrova (site-builder), website engineer: reads project and career context and her own memory, records
  // unverified operational memory and her runs. Files nothing; Khaneil approves anything she proposes.
  nina: { name: "Nina Petrova, website engineer (n8n)", areas: ["projects", "career"], read: ["goals", "projects", "tasks", "decisions", "documents"], write: [], documents: ["shared", "internal"], memory: "write", catalogId: "site-builder", library: NINA_READS },
  // n8n "Data Intelligence · Agent Self-Reports": counts about each agent for its daily self-report.
  // No areas, tables, documents or memory content: only GET reports/agents, and POST runs/mirror to
  // record the runs it read for every agent.
  // Intelligence gateway pilot (2026-12-08): one key per agent, each id equal to its catalog id so the pre-run
  // check and memory stay that agent's own. Memory only: no record tables (goal wording never reaches a
  // model), and findings are always filed unverified for Khaneil to review.
  "atlas-executive": { name: "Atlas Executive, gateway (n8n)", areas: ["business", "projects", "career"], read: [], write: [], documents: ["shared", "internal"], memory: "write", catalogId: "atlas-executive" },
  "market-research": { name: "Nadia Ferreira, gateway (n8n)", areas: ["business"], read: [], write: [], documents: ["shared", "internal"], memory: "write", catalogId: "market-research" },
  "career-studio-lead": { name: "Grace Mwangi, gateway (n8n)", areas: ["career"], read: [], write: [], documents: ["shared"], memory: "write", catalogId: "career-studio-lead" },
  "development-hub-lead": { name: "Elijah Brooks, gateway (n8n)", areas: ["career", "projects"], read: [], write: [], documents: ["shared", "internal"], memory: "write", catalogId: "development-hub-lead" },
  "atlas-release-manager": { name: "Daniel Okafor, gateway (n8n)", areas: ["projects"], read: [], write: [], documents: ["shared", "internal"], memory: "write", catalogId: "atlas-release-manager" },
  "documentation-lead": { name: "Eleanor Park, gateway (n8n)", areas: ["projects"], read: [], write: [], documents: ["shared", "internal"], memory: "write", catalogId: "documentation-lead" },
  // Priya Raman (atlas-health-monitor), outcome verifier: runs the weekly outcome check (n8n) and reads
  // it back. No areas, tables, documents or memory: the check reads its own counts on the server.
  "outcome-evaluator": { name: "Priya Raman, outcome checks (n8n)", areas: [], read: [], write: [], documents: [], outcomes: "evaluate", catalogId: "atlas-health-monitor", library: COMPASS_AGENTS },
  // The Compass career mission (n8n "Compass · AI Solutions Engineering mission", run by hand): Grace,
  // Elijah, Nina and Jordan read back each other's earlier Library files to build on them. Reads only;
  // its files go to the Library through the add-only outputs hook, and Khaneil approves anything sent out.
  "compass-mission": { name: "Compass career mission (n8n)", areas: [], read: [], write: [], documents: [], catalogId: "career-studio-lead", library: COMPASS_AGENTS },
  leila: { name: "Leila Haddad, Benjaire product lab (n8n)", areas: [], read: [], write: [], documents: [], catalogId: "benjaire-product-lab", library: LEILA_READS },
  // The daily n8n count of applications, products, orders and inquiries (Khaneil, 2026-12-07). Counts only.
  "business-counts": { name: "Business data counts (n8n)", areas: [], read: [], write: [], documents: [], businessCounts: "write", catalogId: "business-counts" },
  sofia: { name: "Sofia Mendes, commerce operations (n8n)", areas: [], read: [], write: [], documents: [], catalogId: "commerce-operations-manager", library: SOFIA_READS },
  // Andre Thompson's Atlas Academy assessments (Khaneil, 2026-12-15): reads his scenarios, reports answers.
  andre: { name: "Andre Thompson, Academy assessments (n8n)", areas: [], read: [], write: [], documents: [], academy: true, catalogId: "benjaire-ops-monitor" },
  "self-reports": { name: "Agent self-reports (n8n)", areas: [], read: [], write: [], documents: [], agentReports: true, mirrorRuns: true, catalogId: "agent-self-reports" },
};

export type Actor = { kind: "owner"; id: string; name: string } | { kind: "agent"; id: string; name: string; policy: AgentPolicy };

export const OWNER_ID = "owner";

export function ownerActor(email: string | null): Actor {
  return { kind: "owner", id: OWNER_ID, name: email?.slice(0, 120) || "Khaneil" };
}

/** ATLAS_DATA_KEYS: comma-separated "key-id:key" pairs. Keys shorter than 32 characters are ignored. */
export function parseKeys(raw: string | undefined): { id: string; key: string }[] {
  const out: { id: string; key: string }[] = [];
  for (const part of (raw ?? "").split(",")) {
    const i = part.indexOf(":");
    if (i <= 0) continue;
    const id = part.slice(0, i).trim();
    const key = cleanKey(part.slice(i + 1));
    if (AGENT_POLICIES[id] && key.length >= 32) out.push({ id, key });
  }
  return out;
}

/** The agent a request's bearer key belongs to, or null. Every key is compared, in constant time. */
export function agentFor(req: Request, raw: string | undefined): Actor | null {
  const auth = (req.headers.get("authorization") ?? "").trim();
  if (!/^bearer\s/i.test(auth)) return null;
  const token = cleanKey(auth);
  let found: string | null = null;
  for (const k of parseKeys(raw)) if (sameSecret(token, k.key) && !found) found = k.id;
  if (!found) return null;
  const policy = AGENT_POLICIES[found];
  return { kind: "agent", id: found, name: policy.name, policy };
}

export const canRead = (a: Actor, table: FactTable) => a.kind === "owner" || a.policy.read.includes(table) || a.policy.write.includes(table);
export const canWrite = (a: Actor, table: FactTable) => a.kind === "owner" || a.policy.write.includes(table);
export const inArea = (a: Actor, area: string) => a.kind === "owner" || (a.policy.areas as readonly string[]).includes(area);
export const areasOf = (a: Actor): readonly string[] | null => (a.kind === "owner" ? null : a.policy.areas);
export const canReadMemory = (a: Actor) => a.kind === "owner" || a.policy.memory === "read" || a.policy.memory === "write";
export const canReadAgentReports = (a: Actor) => a.kind === "owner" || a.policy.agentReports === true;
export const canMirrorRuns = (a: Actor) => a.kind === "owner" || a.policy.mirrorRuns === true;
export const canWriteMemory = (a: Actor) => a.kind === "owner" || a.policy.memory === "write";
export const documentCategoriesOf = (a: Actor): readonly string[] | null => (a.kind === "owner" ? null : a.policy.documents.filter((c) => c !== "restricted"));
