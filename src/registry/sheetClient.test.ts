import { describe, expect, it } from "vitest";
import { stateOf } from "./sheetClient";

describe("what the Sheet tab shows from the site's answer", () => {
  const snapshot = { sentAt: "2026-12-04T05:00:58.000Z", receivedAt: "2026-12-04T05:01:00.000Z", tabs: [{ name: "Registry", header: ["name"], rows: [["A"]] }] };
  it("shows a stored copy", () => {
    expect(stateOf({ configured: true, snapshot })).toEqual({ state: "ready", snapshot });
  });
  it("says plainly when there's no copy yet, never sample rows", () => {
    expect(stateOf({ configured: true, snapshot: null }).state).toBe("empty");
    expect(stateOf({ configured: false, snapshot: null }).state).toBe("empty");
    expect(stateOf({ configured: true, snapshot: { sentAt: 1, tabs: "x" } }).state).toBe("empty");
    expect(stateOf(null).state).toBe("error");
  });
});
