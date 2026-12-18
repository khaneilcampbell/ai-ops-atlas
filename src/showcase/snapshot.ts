/**
 * Atlas Showcase (Khaneil, 2026-12-18, "Operation Atlas Professional Launch", layout A "Guided tour").
 *
 * The one allow-listed, sanitized set of facts the read-only Showcase may show. Nothing here is read
 * from a device store, the server or a connector at run time, so the Showcase can never show personal,
 * financial or infrastructure data by accident. Live structure (departments, leads, live steps, limits)
 * is read from its source of truth; counts that come from production are copied here with their source
 * and the date they were checked, and say "Not documented" rather than guess.
 * `snapshot.test.ts` fails on anything that looks like a secret, an email, an account or workflow id,
 * a money amount other than a spend cap, or a personal name outside the agent personas.
 */
import { LIVE_ADAPTERS } from "../missions/adapters";
import { DEPARTMENTS } from "../missions/departments";
import { OPS_001_COMPANY } from "../missions/itOpsIncident";
import { OPS_001, TEMPLATES } from "../missions/templates";
import { MISSION_LIMITS } from "../missions/types";

export interface Metric {
  value: string;
  label: string;
  /** Where the number comes from and when it was checked. */
  source: string;
}

export interface Chapter {
  id: string;
  title: string;
  headline: string;
  lead: string;
  metrics?: Metric[];
}

/** The day the production counts below were checked. */
export const CHECKED_ON = "Dec 18, 2026";

const pct = (a: number, b: number) => `${((a / b) * 100).toFixed(1)}%`;

/** Production counts, copied from the Dec 18 launch audit (each with its source). */
export const PRODUCTION = {
  agentRuns30d: 3_684,
  agentRunsSucceeded30d: 3_446,
  workflows: 58,
  workflowsPublished: 47,
  mergedPullRequests: 536,
  testsPassing: 4_941,
} as const;

export const ARCHITECTURE: readonly { layer: string; parts: string }[] = [
  { layer: "You", parts: "Mac app (Tauri) and the same React app on the web, behind single sign-on" },
  { layer: "Atlas server", parts: "TypeScript functions on Cloudflare: mission engine, approvals, budgets, leases, retries" },
  { layer: "Records", parts: "PostgreSQL for missions, tasks, handoffs and the run ledger; D1 and R2 for live events and outputs" },
  { layer: "Workflows", parts: "n8n Cloud runs each department step and reports back with a signed envelope" },
  { layer: "Models", parts: "Claude: Sonnet for department work, Haiku for fact checks; one bounded call per step" },
  { layer: "Delivery", parts: "GitHub Actions tests every change, signs the Mac update and redeploys the web app" },
];

export const STACK: readonly string[] = [
  "TypeScript", "React", "Three.js", "Tauri (Rust)", "Cloudflare Pages and Workers", "PostgreSQL", "n8n", "Claude API", "Vitest and Playwright", "GitHub Actions",
];

export const GOVERNANCE: readonly { control: string; how: string }[] = [
  { control: "Approval gates", how: "A live mission waits for the owner's approval, bound to a hash of the exact plan. Change the plan and Atlas refuses it." },
  { control: "Budget caps", how: `Each mission has a hard budget (default $${MISSION_LIMITS.defaultBudgetUsd}, at most $${MISSION_LIMITS.maxMissionBudgetUsd}); each task at most $${MISSION_LIMITS.maxTaskCostUsd}. Over the cap, nothing is sent.` },
  { control: "Emergency stop", how: "One switch stops every dispatch; open work waits until the owner resumes it." },
  { control: "Least privilege", how: "Each agent's tools are granted in one file; an agent without a grant for a step is refused." },
  { control: "Bounded retries", how: `At most ${MISSION_LIMITS.maxAttempts} attempts per task and ${MISSION_LIMITS.maxRevisions} send-backs before a human decides.` },
  { control: "Evidence, not animation", how: "A result counts as verified only with a recorded run and a passed check. The city's movement is a visualization." },
];

/**
 * Departments shown, by id, with the name the Showcase uses. Personal & Career is left out (the owner's
 * own career work stays out of the app's public face, Khaneil 2026-11-03); its AI Engineering desk is
 * shown by its function only.
 */
const SHOWN_DEPARTMENTS: Readonly<Record<string, string | null>> = {
  agent_operations: null,
  command_center: null,
  business_operations: null,
  ai_engineering: "AI Engineering",
  product_growth: null,
  security_infrastructure: null,
  financial_intelligence: null,
};

/** The Showcase name of a department (its contract name unless renamed above). */
export const shownName = (id: string) => SHOWN_DEPARTMENTS[id] ?? DEPARTMENTS.find((d) => d.id === id)?.name ?? "Not documented";

/** Departments and their leads, read from the mission contracts (src/missions/departments.ts). */
export const departments = () =>
  DEPARTMENTS.filter((d) => d.id in SHOWN_DEPARTMENTS).map((d) => ({
    id: d.id,
    name: shownName(d.id),
    leads: d.leads.map((l) => `${l.person}, ${l.role.replace(/\s*\([^)]*\)/g, "")}`),
    duty: d.responsibilities[0] ?? "",
    live: LIVE_ADAPTERS.some((a) => d.work.includes(a.work)),
  }));

const ops = TEMPLATES[OPS_001];

/** The flagship mission, read from its template; its live run is added here once it has happened. */
export const FLAGSHIP = {
  id: OPS_001,
  title: ops.title,
  company: OPS_001_COMPANY,
  budgetUsd: ops.budgetUsd,
  steps: [
    { step: "Plan", who: "Mission coordinator", what: "Writes the plan and its dependencies" },
    { step: "Approve", who: "Owner", what: "Approves the exact plan and the spend cap" },
    { step: "Triage", who: shownName("security_infrastructure"), what: "Orders the alerts by time and impact" },
    { step: "Security check", who: shownName("security_infrastructure"), what: "Rules an attack in or out" },
    { step: "Root cause", who: shownName("ai_engineering"), what: "Names the change that broke the service and how" },
    { step: "Remediation", who: shownName("command_center"), what: "Writes the rollback and prevention plan" },
    { step: "Verify", who: "Atlas (code, no model)", what: "Checks the findings against a hidden answer key" },
    { step: "Report", who: "Mission coordinator", what: "Consolidates the final report for review" },
  ],
  /** Filled in from the mission record after the live run; until then the Showcase says so. */
  liveRun: null as null | { date: string; result: string; costUsd: string; source: string },
};

export const CHAPTERS: readonly Chapter[] = [
  {
    id: "overview",
    title: "Overview",
    headline: "An operating system for a team of AI agents, with a human in charge.",
    lead: "Atlas plans multi-department missions, sends each step to the agent that owns it, checks the evidence that comes back, and keeps every dollar and permission on record.",
    metrics: [
      { value: PRODUCTION.agentRuns30d.toLocaleString("en-US"), label: "agent and workflow runs in 30 days", source: `Run ledger · ${CHECKED_ON}` },
      { value: pct(PRODUCTION.agentRunsSucceeded30d, PRODUCTION.agentRuns30d), label: "of those runs succeeded", source: `Run ledger · ${CHECKED_ON}` },
      { value: String(PRODUCTION.workflowsPublished), label: `live workflows (of ${PRODUCTION.workflows})`, source: `n8n · ${CHECKED_ON}` },
      { value: PRODUCTION.mergedPullRequests.toLocaleString("en-US"), label: "changes shipped through review", source: `GitHub · ${CHECKED_ON}` },
    ],
  },
  { id: "city", title: "The city", headline: "Every department is a building. Every agent has a desk.", lead: "The 3D city is a map of the organization: buildings are departments, characters are agents. It is a visualization, not a record of work." },
  { id: "architecture", title: "Architecture", headline: "One mission engine, many small, bounded steps.", lead: "The server decides; workflows do one step each and report back; records keep the evidence." },
  { id: "agents", title: "Agents", headline: "Departments with named leads and written contracts.", lead: "Each department has a lead, a list of responsibilities and the kinds of work it may take. Live means a published workflow runs that work today." },
  { id: "stack", title: "Stack", headline: "Built on standard, inspectable parts.", lead: "One TypeScript codebase serves the Mac app and the web app; workflows and models sit behind the server." },
  {
    id: "governance",
    title: "Governance",
    headline: "Agents act. A human approves. Every dollar is capped.",
    lead: "Controls are enforced in the server, and the test suite proves each one refuses what it should.",
    metrics: [
      { value: `$${FLAGSHIP.budgetUsd.toFixed(2)}`, label: "hard cap on the flagship run", source: "Mission template" },
      { value: String(MISSION_LIMITS.maxAttempts), label: "attempts per task, at most", source: "Mission limits" },
      { value: "1 switch", label: "emergency stop halts dispatch", source: "Operations controls" },
      { value: PRODUCTION.testsPassing.toLocaleString("en-US"), label: "automated tests passing", source: `Vitest · ${CHECKED_ON}` },
    ],
  },
  { id: "flagship", title: "Flagship mission", headline: "Autonomous IT Operations Intelligence.", lead: `A synthetic outage at ${OPS_001_COMPANY}, worked end to end by four agents in three departments. Real execution, synthetic data, checked against a hidden answer key.` },
];
