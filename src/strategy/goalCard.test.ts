import { describe, expect, it } from "vitest";
import { goalCard, missionLine, type CardMission } from "./goalCard";
import { missionStateLabel } from "../missions/types";
import { requestGoalMission, takeGoalMission } from "../missions/readyMadeRequest";

const m = (o: Partial<CardMission>): CardMission => ({
  id: "m1", code: "ATLAS-015", title: "Release review", state: "RUNNING", goalId: "g1", createdAt: "2026-12-21T00:00:00Z",
  progress: { done: 1, total: 4, blocked: 0, awaitingApproval: 0 }, budgetUsd: 3, spentUsd: 0.4, mode: "live", ...o,
}) as CardMission;

describe("Compass goal card (UX-003A design A)", () => {
  it("never calls a completed mission a success without a successful receipt", () => {
    const done = m({ state: "COMPLETED" });
    expect(missionLine(done, { state: "ready", outcome: "successful", reason: null }).word).toBe("Verified successful");
    expect(missionLine(done, { state: "ready", outcome: "unverified", reason: "2 deliverables unverified" })).toMatchObject({ word: "Completed", detail: "not verified: 2 deliverables unverified" });
    expect(missionLine(done, { state: "error" }).detail).toContain("receipt not read");
    expect(missionLine(done).word).toBe("Completed");
  });

  it("calls an accepted dry run 'Dry run finished', never Completed or a success (ATLAS-017)", () => {
    const dry = m({ state: "COMPLETED", mode: "dry_run" });
    expect(missionLine(dry, { state: "ready", outcome: "successful", reason: null })).toMatchObject({ word: "Dry run finished", detail: "nothing real ran" });
    expect(missionLine(dry).word).toBe("Dry run finished");
    expect(missionStateLabel("COMPLETED", "dry_run")).toBe("Dry run finished");
    expect(missionStateLabel("COMPLETED", "live")).toBe("Completed");
    expect(missionStateLabel("RUNNING", "dry_run")).toBe("Running");
    // A dry run counts neither as proven nor as completed on the goal card.
    const card = goalCard("g1", [dry]);
    expect(card.proven.headline).toBe("Nothing proven yet");
  });

  it("uses the operating words for every state", () => {
    const words = (["DRAFT", "PLANNING", "AWAITING_APPROVAL", "APPROVED", "RUNNING", "REVIEW", "BLOCKED", "PAUSED", "FAILED", "CANCELLED"] as const).map((state) => missionLine(m({ state })).word);
    expect(words).toEqual(["Proposed", "Proposed", "Awaiting approval", "Ready", "Running", "Awaiting approval", "Blocked", "Blocked", "Failed", "Cancelled"]);
    expect(missionLine(m({ progress: { done: 1, total: 4, blocked: 1, awaitingApproval: 0 } })).word).toBe("Blocked");
    expect(missionLine(m({ progress: { done: 1, total: 4, blocked: 0, awaitingApproval: 1 } })).word).toBe("Awaiting approval");
    expect(missionLine(m({})).detail).toBe("step 2 of 4 · $0.40 of $3");
    expect(missionLine(m({ mode: "dry_run" })).detail).toBe("step 2 of 4 · dry run");
  });

  it("lists only this goal's missions and sums what is moving and what is proven", () => {
    const ms = [
      m({ id: "a", code: "ATLAS-017", createdAt: "2026-12-23T00:00:00Z" }),
      m({ id: "b", code: "ATLAS-018", state: "AWAITING_APPROVAL", createdAt: "2026-12-24T00:00:00Z" }),
      m({ id: "c", code: "ATLAS-015", state: "COMPLETED" }),
      m({ id: "d", code: "ATLAS-016", goalId: null }),
      m({ id: "e", code: "ATLAS-014", state: "CANCELLED", createdAt: "2026-12-20T00:00:00Z" }),
    ];
    const c = goalCard("g1", ms, { c: { state: "ready", outcome: "successful", reason: null } });
    expect(c.lines.map((l) => l.code)).toEqual(["ATLAS-018", "ATLAS-017", "ATLAS-015", "ATLAS-014"]);
    expect(c.work).toEqual({ headline: "1 running · 1 waiting for you", detail: "4 missions, 2 open" });
    expect(c.proven).toEqual({ headline: "1 verified successful", detail: "ATLAS-015 receipt checked" });
    expect(c.needReceipts).toEqual(["c"]);
    expect(goalCard("g1", ms).proven.headline).toBe("Checking receipts");
    expect(goalCard("g1", ms, { c: { state: "ready", outcome: "unverified", reason: "x" } }).proven.headline).toBe("None verified yet");
  });

  it("says no missions yet for an empty goal and shows a dash, not zero, when missions weren't read", () => {
    expect(goalCard("g2", [m({})]).work.headline).toBe("No missions yet");
    expect(goalCard(null, [m({})]).lines).toEqual([]);
    const off = goalCard("g1", null);
    expect(off.work.headline).toBe("–");
    expect(off.proven.headline).toBe("–");
  });

  it("hands a goal to the New mission form once", () => {
    requestGoalMission("LS-004");
    expect(takeGoalMission()).toBe("LS-004");
    expect(takeGoalMission()).toBeNull();
  });
});
