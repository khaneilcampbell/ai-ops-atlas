import { describe, expect, it } from "vitest";
import { unreadHeadline, unreadSources } from "./unread";

describe("unread sources banner", () => {
  it("splits each source from its reason and leaves out ones still loading", () => {
    expect(unreadSources(["Goals: Not in this check.", "Missions: loading", "Decisions: 404"])).toEqual([
      { name: "Goals", why: "Not in this check." },
      { name: "Decisions", why: "404" },
    ]);
  });
  it("names one source plainly and several in one sentence", () => {
    expect(unreadHeadline([])).toBe("");
    expect(unreadHeadline([{ name: "Missions", why: "x" }])).toBe("This page can't reach missions.");
    expect(unreadHeadline(unreadSources(["Goals: a", "Missions: b", "Decisions: c", "Approvals: d"]))).toBe("This page can't reach 4 sources: goals, missions, decisions and approvals.");
  });
});
