import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findingsLedger, GAP_LANES, sortFinding, type AssessmentRun } from "./findingsLedger";
import { parseExecFinding } from "./yusufProfile";

const run = (missionCode: string, finishedAt: string, findings: string[], failed = false): AssessmentRun => ({ missionCode, finishedAt, failed, findings });
const INC = "G-incidents · high · no approval: Engineering incidents open (owner atlas-engineer)";
const IDLE = "G-approved-idle · medium · needs Khaneil: Approved missions not started (owner khaneil)";
const N8N = "G-n8n-silent · low · no approval: Scheduled n8n workflows with no recent run (owner agent-operations-lead)";

describe("Yusuf's findings ledger", () => {
  it("sorts every gap the assessment can report, and nothing else", () => {
    const src = readFileSync(new URL("../../server/runtime/executiveAssessment.ts", import.meta.url), "utf8");
    const ids = [...new Set([...src.matchAll(/id: "(G-[\w-]+)"/g)].map((m) => m[1]))].sort();
    expect(Object.keys(GAP_LANES).sort()).toEqual(ids);
  });

  it("never puts a finding that needs Khaneil, or an unknown one, in an automatic lane", () => {
    expect(sortFinding(parseExecFinding(INC))).toEqual({ lane: "cleanup", playbook: "stale-incidents" });
    expect(sortFinding(parseExecFinding(INC.replace("no approval", "needs Khaneil")))).toEqual({ lane: "decision", playbook: null });
    expect(sortFinding(parseExecFinding(N8N)).lane).toBe("engineering");
    expect(sortFinding(parseExecFinding("G-new-thing · low · no approval: Something new")).lane).toBe("unsorted");
    expect(sortFinding(parseExecFinding("an older free-text line")).lane).toBe("unsorted");
    expect(sortFinding(parseExecFinding(IDLE)).lane).toBe("decision");
  });

  it("keeps a finding open while runs report it and clears it on the first run that doesn't", () => {
    const l = findingsLedger([
      run("ATLAS-023", "2026-12-31T06:40:00Z", [IDLE]),
      run("ATLAS-022", "2026-12-30T19:00:00Z", [INC, IDLE, N8N]),
      run("ATLAS-024", "2026-12-31T08:00:00Z", [IDLE, N8N]),
    ]);
    const byId = Object.fromEntries(l.map((e) => [e.id, e]));
    expect(byId["G-approved-idle"]).toMatchObject({ status: "open", timesSeen: 3, firstSeen: { missionCode: "ATLAS-022" }, lastSeen: { missionCode: "ATLAS-024" } });
    expect(byId["G-incidents"]).toMatchObject({ status: "cleared", timesSeen: 1, clearedBy: { missionCode: "ATLAS-023" } });
    // Cleared in 023, back in 024: open again, counted from its return.
    expect(byId["G-n8n-silent"]).toMatchObject({ status: "open", timesSeen: 2, firstSeen: { missionCode: "ATLAS-024" }, clearedBy: null });
    expect(l.map((e) => e.id)).toEqual(["G-approved-idle", "G-n8n-silent", "G-incidents"]);
  });

  it("never clears anything on a failed run, and keeps no unread lines", () => {
    const l = findingsLedger([run("ATLAS-022", "2026-12-30T19:00:00Z", [INC, "free text"]), run("ATLAS-023", "2026-12-31T06:40:00Z", [], true)]);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ id: "G-incidents", status: "open" });
    expect(findingsLedger([])).toEqual([]);
  });
});
