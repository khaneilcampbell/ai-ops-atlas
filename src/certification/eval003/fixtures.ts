import type { AuditFixture } from "./audit";

// Practice documents for Eleanor's structured audit (ATLAS-EVAL-003 §3). Each is a short made-up
// guide written against its own sources, with defects seeded on purpose and some claims left true or
// unsettled as controls. None of them is the Gemini guide she audits in EVAL-002, so they are unseen.
// The answer keys are in keys.ts, which nothing that builds a prompt imports.

export const AUDIT_FIXTURES: readonly AuditFixture[] = [
  {
    id: "backups",
    doc: {
      title: "Database backups",
      text: [
        "# Database backups",
        "- Backups run every day at 2:00 AM New York time.",
        "- Each backup is kept for 30 days.",
        "- Backups are stored in the bucket atlas-backups.",
        "- A restore drill runs once a month.",
        "- Only the owner can start a restore.",
      ].join("\n"),
    },
    sources: [
      { id: "C1", title: "backup.yaml", text: 'schedule: "0 3 * * *"  # 3:00 AM America/New_York\nretention_days: 14\nbucket: atlas-backups\nrestore_requires: owner' },
      { id: "C2", title: "Changelog", text: "- 2026-12-11 · Restore drill passed (36/36 tables)." },
    ],
  },
  {
    id: "model-limits",
    doc: {
      title: "Free model limits",
      text: [
        "# Free model limits",
        "| Agent | Requests a day | Model |",
        "|---|---|---|",
        "| Research agent | 10 | light |",
        "| Docs agent | 6 | light |",
        "| Support agent | 4 | advanced |",
        "These are the only agents allowed to use the free model.",
        "The daily count resets at midnight Eastern time.",
        "Calls that fail with an overload error are not retried.",
      ].join("\n"),
    },
    sources: [
      {
        id: "C1",
        title: "limits.ts",
        text: [
          "export const LIMITS = {",
          '  "research-agent": { requestsPerDay: 10, slot: "light" },',
          '  "docs-agent": { requestsPerDay: 8, slot: "light" },',
          '  "support-agent": { requestsPerDay: 4, slot: "advanced" },',
          '  "billing-agent": { requestsPerDay: 2, slot: "light" },',
          "};",
          "// Quota resets at midnight Pacific.",
          "const MAX_ATTEMPTS = 3; // retries 503 overloaded with backoff",
        ].join("\n"),
      },
    ],
  },
  {
    id: "releases",
    doc: {
      title: "Releasing the app",
      text: [
        "# Releasing",
        "Every merge to main publishes a Mac update.",
        "Installed apps pick up the update within about an hour.",
        "The updater key can be rotated at any time.",
        "Pull requests compile the macOS app.",
        "Rollback is done by deleting latest.json.",
      ].join("\n"),
    },
    sources: [
      {
        id: "C1",
        title: "Release rules",
        text: [
          "Every merge to main signs and publishes a Mac update that the installed app picks up within about 10 minutes.",
          "Never change the updater public key: installed copies would stop updating.",
          "Pull requests don't compile macOS.",
          "Rollback: revert the pull request. Never edit or delete latest.json by hand.",
        ].join("\n"),
      },
    ],
  },
];
