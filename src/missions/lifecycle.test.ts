import { describe, expect, it } from "vitest";
import { canMoveMission, missionLifecycle, taskLifecycle, type LifecycleTask } from "./lifecycle";
import { LIFECYCLE, MISSION_STATES, TASK_STATES } from "./types";

const t = (state: LifecycleTask["state"], kind = "work", attempts = 0): LifecycleTask => ({ state, kind, attempts });

describe("Khaneil's lifecycle names (spec 1B)", () => {
  it("names every mission and task state with one of the spec's labels", () => {
    for (const s of MISSION_STATES) expect(LIFECYCLE).toContain(missionLifecycle(s, [t("running")]));
    for (const s of TASK_STATES) expect(LIFECYCLE).toContain(taskLifecycle(t(s)));
  });

  it("follows the happy path Draft → Planned → Assigned → Running → Awaiting Approval → Validating → Needs Review → Completed", () => {
    expect(missionLifecycle("DRAFT", [])).toBe("Draft");
    expect(missionLifecycle("AWAITING_APPROVAL", [t("pending")])).toBe("Planned");
    expect(missionLifecycle("APPROVED", [t("pending")])).toBe("Assigned");
    expect(missionLifecycle("RUNNING", [t("ready"), t("pending")])).toBe("Assigned");
    expect(missionLifecycle("RUNNING", [t("running"), t("pending")])).toBe("Running");
    expect(missionLifecycle("RUNNING", [t("completed"), t("awaiting_approval", "approval_gate")])).toBe("Awaiting Approval");
    expect(missionLifecycle("RUNNING", [t("completed"), t("running", "review")])).toBe("Validating");
    expect(missionLifecycle("REVIEW", [t("completed")])).toBe("Needs Review");
    expect(missionLifecycle("COMPLETED", [t("completed")])).toBe("Completed");
  });

  it("shows a retry, and puts Khaneil's approval ahead of everything else", () => {
    expect(taskLifecycle(t("ready", "work", 1))).toBe("Retrying");
    expect(missionLifecycle("RUNNING", [t("ready", "work", 1), t("running")])).toBe("Retrying");
    expect(missionLifecycle("RUNNING", [t("ready", "work", 1), t("awaiting_approval")])).toBe("Awaiting Approval");
  });

  it("reads side states without changing what the engine allows", () => {
    expect(missionLifecycle("PAUSED", [])).toBe("Blocked");
    expect(missionLifecycle("BLOCKED", [t("blocked")])).toBe("Blocked");
    expect(missionLifecycle("FAILED", [])).toBe("Failed");
    expect(missionLifecycle("CANCELLED", [])).toBe("Cancelled");
    expect(taskLifecycle(t("skipped"))).toBe("Cancelled");
    // The labels are derived; the server's state machine still refuses an illegal move.
    expect(canMoveMission("AWAITING_APPROVAL", "RUNNING", "owner.started")).toBe(false);
    expect(canMoveMission("RUNNING", "COMPLETED", "owner.accepted")).toBe(false);
  });
});
