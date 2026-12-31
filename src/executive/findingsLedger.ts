import { parseExecFinding, type ExecFinding } from "./yusufProfile";

// Yusuf's findings ledger (self-repair plan step 1, Khaneil picked "Draft PRs and record clean-ups",
// 2026-12-31). Find -> Sort -> Fix -> Prove: each finished assessment's finding lines are the only input,
// so the ledger is read from the records Atlas already keeps (the step's completion report) and adds no
// second copy. A finding is "open" while the newest finished assessment still reports it and "cleared"
// once a later finished assessment no longer does; that later run is the proof. A failed run looked at
// nothing, so it never clears a finding.

/** Where a finding goes next. Only "cleanup" and "engineering" may ever run without Khaneil. */
export type Lane = "cleanup" | "engineering" | "settings" | "decision" | "unsorted";

/** The four record clean-ups Khaneil allowed without asking (card, 2026-12-31 03:28Z). */
export const CLEANUP_PLAYBOOKS = {
  "stale-incidents": "Close engineering incidents whose check has passed on main since",
  "closed-mission-steps": "Close open steps left on missions that already finished",
  "stuck-reservations": "Release model-call reservations that never closed",
  "replaced-tasks": "Close tasks that a newer task replaced",
} as const;
export type Playbook = keyof typeof CLEANUP_PLAYBOOKS;

interface Route {
  lane: Exclude<Lane, "unsorted">;
  playbook?: Playbook;
}

/** Each gap id server/runtime/executiveAssessment.ts can report, and its lane. A test keeps the two lists equal. */
export const GAP_LANES: Readonly<Record<string, Route>> = {
  "G-incidents": { lane: "cleanup", playbook: "stale-incidents" },
  "G-orphan-steps": { lane: "cleanup", playbook: "closed-mission-steps" },
  "G-reservations": { lane: "cleanup", playbook: "stuck-reservations" },
  "G-failed-steps": { lane: "engineering" },
  "G-jobs-failing": { lane: "engineering" },
  "G-ci-red": { lane: "engineering" },
  "G-n8n-failing": { lane: "engineering" },
  "G-n8n-silent": { lane: "engineering" },
  "G-ai-failures": { lane: "engineering" },
  "G-sources-unread": { lane: "engineering" },
  "G-worker-silent": { lane: "settings" },
  "G-eng-remediation-off": { lane: "settings" },
  "G-integrations": { lane: "settings" },
  "G-stop": { lane: "settings" },
  "G-approved-idle": { lane: "decision" },
  "G-approvals": { lane: "decision" },
  "G-goals-unowned": { lane: "decision" },
  "G-stale-prs": { lane: "decision" },
};

/** The lane for one finding. A line that says it needs Khaneil never lands in an automatic lane. */
export function sortFinding(f: ExecFinding): { lane: Lane; playbook: Playbook | null } {
  const route = GAP_LANES[f.id];
  if (!route) return { lane: "unsorted", playbook: null };
  if (f.needsKhaneil !== false && (route.lane === "cleanup" || route.lane === "engineering")) return { lane: "decision", playbook: null };
  return { lane: route.lane, playbook: route.playbook ?? null };
}

export interface AssessmentRun {
  missionCode: string;
  finishedAt: string | null;
  failed: boolean;
  /** The worker's finding lines, as the completion report holds them. */
  findings: string[];
}

export interface LedgerEntry {
  id: string;
  latest: ExecFinding;
  lane: Lane;
  playbook: Playbook | null;
  status: "open" | "cleared";
  firstSeen: { missionCode: string; at: string | null };
  lastSeen: { missionCode: string; at: string | null };
  /** How many finished assessments reported it. */
  timesSeen: number;
  /** For a cleared finding, the first later run that no longer reported it. */
  clearedBy: { missionCode: string; at: string | null } | null;
}

const at = (r: AssessmentRun) => (r.finishedAt ? Date.parse(r.finishedAt) : Number.NaN);

/** The ledger from every finished assessment, oldest first in, open findings first out. */
export function findingsLedger(runs: readonly AssessmentRun[]): LedgerEntry[] {
  const done = runs.filter((r) => !r.failed && Number.isFinite(at(r))).sort((a, b) => at(a) - at(b));
  const byId = new Map<string, LedgerEntry>();
  for (const run of done) {
    const here = { missionCode: run.missionCode, at: run.finishedAt };
    const seen = new Set<string>();
    for (const line of run.findings) {
      const f = parseExecFinding(line);
      // A line that can't be read has no id to follow from run to run; it stays on the profile as text.
      if (!f.id || seen.has(f.id)) continue;
      seen.add(f.id);
      const prev = byId.get(f.id);
      const sorted = sortFinding(f);
      byId.set(f.id, {
        id: f.id,
        latest: f,
        ...sorted,
        status: "open",
        firstSeen: prev && prev.status === "open" ? prev.firstSeen : here,
        lastSeen: here,
        timesSeen: (prev?.timesSeen ?? 0) + 1,
        clearedBy: null,
      });
    }
    for (const e of byId.values()) {
      if (e.status === "open" && !seen.has(e.id)) {
        e.status = "cleared";
        e.clearedBy = here;
      }
    }
  }
  const rank = { high: 0, medium: 1, low: 2 } as const;
  return [...byId.values()].sort(
    (a, b) =>
      (a.status === "open" ? 0 : 1) - (b.status === "open" ? 0 : 1) ||
      (a.latest.severity ? rank[a.latest.severity] : 3) - (b.latest.severity ? rank[b.latest.severity] : 3) ||
      a.id.localeCompare(b.id),
  );
}
