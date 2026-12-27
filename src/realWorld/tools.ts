import { capability, type Capability } from "../intelligence/capabilities";
import type { SensitiveCategory } from "../tasks/types";

// Real-World Execution Engine (ATLAS-EXEC-001, Khaneil 2026-12-18): the execution contract of every tool
// that reaches outside Atlas. It EXTENDS the tool registry in src/intelligence/capabilities.ts (one entry
// per capability id; who may use it stays in AGENT_GRANTS there) with what a real run needs: risk class,
// permitted domains, data limits, timeouts, concurrency, cost, evidence and the emergency switch.
//
// Agents pick from these tools; they never send commands, scripts, SQL or free-form HTTP. Every field is
// checked again on the server before anything runs (server/realWorld/*, server/runtime/api.ts).

/**
 * Risk classes (the brief's 0-4), mapped onto Atlas's existing approval categories:
 *   0 public observation        runs when the agent holds the grant
 *   1 internal preparation      runs inside Atlas only
 *   2 bounded external change   needs a scoped approval bound to the exact action
 *   3 sensitive external change needs Khaneil's approval bound to the exact action
 *   4 financial or destructive  needs Khaneil's approval AND a second, separate confirmation
 */
export type RiskClass = 0 | 1 | 2 | 3 | 4;

export const RISK_LABEL: Record<RiskClass, string> = {
  0: "Public observation",
  1: "Internal preparation",
  2: "Bounded external change",
  3: "Sensitive external change",
  4: "Financial or destructive",
};

/** Approval categories each risk class needs at least (Task Center's SENSITIVE_CATEGORIES). */
export const RISK_APPROVAL: Record<RiskClass, SensitiveCategory[]> = {
  0: [],
  1: [],
  2: ["infrastructure"],
  3: ["customer_message", "production_deploy"],
  4: ["financial", "destructive"],
};

export type DataClass = "public" | "internal" | "restricted";

export interface ExecutionTool {
  /** Same id as the capability in src/intelligence/capabilities.ts. */
  id: string;
  version: string;
  provider: "firecrawl" | "playwright";
  /** Where it runs: the site (holds the provider key) or the Oracle cloud worker. Never a personal computer. */
  runsOn: "site" | "oracle-worker";
  actions: string[];
  risk: RiskClass;
  /** The only domains it may open (exact host or a subdomain of it). Empty = refuses everything. */
  domains: readonly string[];
  /** The most sensitive data it may receive or return. */
  data: DataClass;
  timeoutMs: number;
  retry: { max: number; onlyTransient: true };
  /** Concurrent runs across Atlas. */
  concurrency: number;
  limits: Record<string, number>;
  /** Expected and hard-maximum spend per run, USD. Free tiers record $0 and fail closed when used up. */
  estimatedUsd: number;
  maxUsd: number;
  /** What a run must hand back before it counts as executed. */
  evidence: string[];
  /** Same request, same result, safe to retry. */
  idempotent: boolean;
  /** Env var that must be "on" for the tool to run at all; anything else is the emergency off. */
  enabledBy: string;
}

/** Benjaire and Khaneil's own sites, plus public marketplace pages for research. Changes need Khaneil's OK. */
export const PUBLIC_RESEARCH_DOMAINS = ["benjaire.com", "khaneilcampbell.com", "etsy.com", "gumroad.com", "creativemarket.com", "payhip.com"] as const;
/** Pages Atlas's own QA may open in a browser: Benjaire and Khaneil's sites only. */
export const QA_DOMAINS = ["benjaire.com", "khaneilcampbell.com"] as const;

export const EXECUTION_TOOLS: readonly ExecutionTool[] = [
  {
    id: "web.extract",
    version: "1",
    provider: "firecrawl",
    runsOn: "site",
    actions: ["scrape"],
    risk: 0,
    domains: PUBLIC_RESEARCH_DOMAINS,
    data: "public",
    timeoutMs: 30_000,
    retry: { max: 1, onlyTransient: true },
    concurrency: 2,
    // Firecrawl Free: 1,000 credits a month, 1 per markdown page, 10 scrapes a minute (checked 2026-12-18).
    limits: { pagesPerRun: 5, pagesPerMission: 10, creditsPerDay: 30, creditsPerMonth: 900, maxMarkdownChars: 40_000, perMinute: 8 },
    estimatedUsd: 0,
    maxUsd: 0,
    evidence: ["source URL and final URL", "HTTP status", "content hash (sha256)", "credits used", "time"],
    idempotent: true,
    enabledBy: "EXECUTION_FIRECRAWL",
  },
  {
    id: "browser.verify",
    version: "1",
    provider: "playwright",
    runsOn: "oracle-worker",
    actions: ["navigate", "read", "inspect", "screenshot", "verify"],
    risk: 0,
    domains: QA_DOMAINS,
    data: "public",
    timeoutMs: 90_000,
    retry: { max: 1, onlyTransient: true },
    concurrency: 1,
    limits: { pagesPerRun: 3, navigationsPerPage: 5, maxTextChars: 20_000, screenshotMaxBytes: 1_500_000, downloads: 0 },
    estimatedUsd: 0,
    maxUsd: 0,
    evidence: ["requested and final URL", "HTTP status", "page title", "checks passed and failed", "screenshot hash (sha256)", "blocked requests", "time"],
    idempotent: true,
    enabledBy: "EXECUTION_BROWSER",
  },
];

export const executionTool = (id: string) => EXECUTION_TOOLS.find((t) => t.id === id);

/** The registry entry and its execution contract together; null if either is missing (refuse, never guess). */
export function contractFor(id: string): { capability: Capability; tool: ExecutionTool } | null {
  const c = capability(id);
  const t = executionTool(id);
  return c && t ? { capability: c, tool: t } : null;
}

/** Whether a tool's switch is on. Anything but the exact word "on" is off. */
export const toolEnabled = (tool: ExecutionTool, env: Record<string, unknown>) => String(env[tool.enabledBy] ?? "").trim().toLowerCase() === "on";
