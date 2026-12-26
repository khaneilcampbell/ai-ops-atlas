import { beforeEach, describe, expect, it, vi } from "vitest";

// The Mac app as the primary place to change Atlas data: each of Khaneil's own changes goes through
// the Rust shell (live_owner_act: Touch ID, then the website sync key) to the same owner route the
// web page uses. The page's fetch is never called here.
const invoke = vi.fn<(command: string, args?: Record<string, unknown>) => Promise<unknown>>();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (c: string, a?: Record<string, unknown>) => invoke(c, a) }));
vi.mock("../lib/env", () => ({ isTauri: () => true, isHostedWeb: () => false }));

const never = (() => {
  throw new Error("The page's fetch isn't used in the Mac app.");
}) as unknown as typeof fetch;
const acted = () => invoke.mock.calls.filter(([c]) => c === "live_owner_act").map(([, a]) => a as { path: string; body: unknown; reason: string });

beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation(async (c) => (c === "live_owner_act" ? { status: 200, body: {} } : { memory: [], settings: { level: 1 }, active: false, reason: "", by: null }));
});

describe("Khaneil's changes from the Mac app", () => {
  it("confirms a strategic goal and activates an objective", async () => {
    const { confirmGoal, canEditStrategy } = await import("../strategy/client");
    const { activate, canActivate } = await import("../business/objectiveClient");
    expect(canEditStrategy() && canActivate()).toBe(true);
    expect((await confirmGoal("LS-001", { target: "x" } as never, never)).ok).toBe(true);
    expect((await activate("BJR-003", { targetDate: "2027-03-01", budgetUsd: 25 }, never)).message).toBe("BJR-003 is active.");
    expect(acted().map((a) => a.path)).toEqual(["strategy/LS-001/confirm", "objectives/BJR-003/activate"]);
  });

  it("decides knowledge, searches organization memory and remembers nothing it shouldn't", async () => {
    const { decideIntake } = await import("../library/knowledgeReview");
    const { searchOrganization, canRemember } = await import("../intelligenceCore/knowledgeClient");
    const id = "0b9c8f4e-3d2a-4c1b-9e8f-7a6b5c4d3e2f";
    expect((await decideIntake(id, { approve: false, reason: "Old" }, never)).message).toBe("Rejected. No agent reads it now.");
    expect(acted()[0]).toMatchObject({ path: `memory/intake/${id}/decide`, reason: "reject a knowledge passage" });
    expect(await searchOrganization("price (2026)", never)).toEqual({ kind: "ok", items: [] });
    expect(invoke).toHaveBeenCalledWith("live_owner_read", { kind: "memory/search?q=price%20%282026%29&limit=15" });
    expect(canRemember()).toBe(true);
  });

  it("reads and sets the site-wide stop", async () => {
    const { siteStop } = await import("../operations/app");
    expect(siteStop.available()).toBe(true);
    expect(await siteStop.read()).toMatchObject({ active: false });
    expect(await siteStop.set(true, "Checking")).toBe("confirmed");
    expect(acted()[0]).toMatchObject({ path: "ops/control", body: { active: true, reason: "Checking" } });
    invoke.mockImplementation(async () => {
      throw "Touch ID didn't confirm it, so nothing was sent.";
    });
    expect(await siteStop.set(false, "")).toBe("not_reached");
  });
});
