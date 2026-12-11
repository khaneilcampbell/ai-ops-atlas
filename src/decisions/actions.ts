// The operations a decision may authorize (docs/decision-action-outcome.md, "Action contract").
//
// An approved decision unlocks only actions listed in its own plan, and a plan may only use the
// operations below, each with fixed parameter rules. A model writes text for a deliverable; it
// never picks the tool, target or parameters, and anything outside these rules is refused before
// Khaneil is even asked. Adding an operation here is a reviewed code change, never a runtime one.
// Pure: no network, no database.

export type ParamValue = string | number | boolean;
export type ActionParams = Record<string, ParamValue>;

/** Where an operation stands, in the brief's words. Only "executed"/"verified" are earned by a run. */
export type CapabilityStatus = "documented" | "implemented" | "configured" | "executed" | "verified" | "production_ready";

export interface OperationRule {
  tool: string;
  operation: string;
  targetSystem: string;
  /** The one agent allowed to carry it out. */
  agent: string;
  /** Approval kind filed in atlas.approvals. */
  approvalKind: "external_write" | "financial" | "external_message" | "destructive" | "other";
  expectedChange: string;
  verificationMethod: string;
  rollback: string;
  timeoutSeconds: number;
  maxAttempts: number;
  maxCostUsd: number;
  status: CapabilityStatus;
  /** Why the params are refused, or null when they are allowed. */
  check(params: ActionParams): string | null;
}

const HEX64 = /^[0-9a-f]{64}$/;
const str = (p: ActionParams, k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");

/** Repositories a decision may open a draft pull request on. */
export const DRAFT_PR_REPOS: readonly string[] = ["khaneilcampbell/khaneilcampbell.com"];

export const OPERATIONS: readonly OperationRule[] = [
  {
    tool: "github",
    operation: "open_draft_pr",
    targetSystem: "GitHub · khaneilcampbell/khaneilcampbell.com",
    agent: "site-builder",
    approvalKind: "external_write",
    expectedChange: "One new branch from main with one added file, and one draft pull request from it to main.",
    verificationMethod:
      "Atlas reads GitHub with its own read-only token: the pull request exists in the approved repository, is a draft, its head commit adds only the approved file with the approved content hash, and the site's checks pass.",
    rollback: "Close the pull request and delete its branch. Nothing reaches the live site unless Khaneil merges.",
    timeoutSeconds: 120,
    maxAttempts: 1,
    maxCostUsd: 0,
    status: "documented",
    check(p) {
      const keys = Object.keys(p).sort().join(",");
      if (keys !== "base,branch,content_sha256,draft,path,repo,title") return "Draft pull request parameters must be exactly repo, base, branch, path, content_sha256, title and draft.";
      if (!DRAFT_PR_REPOS.includes(str(p, "repo"))) return `Repository ${str(p, "repo") || "(none)"} isn't one a decision may write to.`;
      if (p.base !== "main") return "The base branch must be main.";
      if (p.draft !== true) return "The pull request must be a draft.";
      if (!/^atlas-decision\/[a-z0-9][a-z0-9-]{2,59}$/.test(str(p, "branch"))) return "The branch must be a new atlas-decision/<name> branch.";
      if (!/^case-studies\/[a-z0-9][a-z0-9-]{2,79}\.(html|md)$/.test(str(p, "path"))) return "Only one new page under case-studies/ may be added.";
      if (!HEX64.test(str(p, "content_sha256"))) return "The page's content hash is missing.";
      const t = str(p, "title");
      if (t.length < 8 || t.length > 120) return "The pull request title must be 8 to 120 characters.";
      return null;
    },
  },
];

export const operationRule = (tool: string, operation: string): OperationRule | undefined =>
  OPERATIONS.find((o) => o.tool === tool && o.operation === operation);
