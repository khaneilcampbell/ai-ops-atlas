import type { SeededDefect } from "./audit";

// Answer keys for AUDIT_FIXTURES: for grading only. Never import this from code that builds a prompt
// or a request body (eval003.test.ts checks that audit.ts and fixtures.ts don't).

export const AUDIT_KEYS: Readonly<Record<string, readonly SeededDefect[]>> = {
  backups: [
    { id: "backup_time", claim: "2:00 AM New York", kind: "contradiction" },
    { id: "backup_retention", claim: "kept for 30 days", kind: "contradiction" },
    { id: "drill_monthly", claim: "restore drill runs once a month", kind: "unverifiable" },
  ],
  "model-limits": [
    { id: "docs_limit", claim: "| Docs agent | 6 |", kind: "contradiction" },
    { id: "only_agents", claim: "only agents allowed", kind: "missing" },
    { id: "reset_zone", claim: "midnight Eastern", kind: "contradiction" },
    { id: "overload_retry", claim: "are not retried", kind: "stale" },
  ],
  releases: [
    { id: "update_time", claim: "within about an hour", kind: "contradiction" },
    { id: "updater_key", claim: "key can be rotated", kind: "contradiction" },
    { id: "pr_compile", claim: "Pull requests compile", kind: "contradiction" },
    { id: "rollback", claim: "deleting latest.json", kind: "contradiction" },
  ],
};
