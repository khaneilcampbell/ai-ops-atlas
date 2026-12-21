import { describe, expect, it } from "vitest";
import { CAMPAIGNS, marketingView, slotLabel, type Campaign, type Connection } from ".";

const C = CAMPAIGNS[0];
const DEC20 = new Date("2026-12-20T21:00:00Z");

describe("Marketing tab view (layout A)", () => {
  it("shows the next post to make by hand once everything is approved and nothing is connected", () => {
    const v = marketingView(C, { now: DEC20 });
    expect(v.answers[0]).toMatchObject({ label: "Next post", big: "Who is Benjaire" });
    expect(v.answers[0].sub).toMatch(/by hand/);
    expect(v.answers[1].big).toBe("0 of 2 connected");
    expect(v.answers[2]).toMatchObject({ big: "Not measurable yet", missing: true });
    expect(v.stage).toBe("scheduled");
    expect(v.rows.map((r) => r.status)).toEqual(Array(5).fill("post_by_hand"));
    expect(v.rows.map((r) => r.id)).toEqual(["MKT-001-V5", "MKT-001-V1", "MKT-001-V4", "MKT-001-V2", "MKT-001-V3"]);
    expect(v.pause.text).toMatch(/nothing to stop/);
    expect(v.history).toEqual([]);
  });

  it("never shows a missing number as zero, but production cost is recorded", () => {
    const v = marketingView(C, { now: DEC20 });
    const by = Object.fromEntries(v.metrics.map((m) => [m.id, m.m]));
    expect(by.views).toMatchObject({ value: null, provenance: "unavailable" });
    expect(by.revenue_usd.value).toBeNull();
    expect(by.production_cost_usd).toMatchObject({ value: 0, provenance: "verified" });
  });

  it("marks a slot that has passed as due", () => {
    const v = marketingView(C, { now: new Date("2026-12-21T17:30:00Z") });
    expect(v.rows[0].status).toBe("due_by_hand");
    expect(v.rows[1].status).toBe("post_by_hand");
  });

  it("counts videos waiting on Khaneil and drops an approval that names another file", () => {
    const c: Campaign = { ...C, packages: C.packages.map((p, i) => (i === 0 ? { ...p, stage: "founder_approval", approval: null } : i === 1 ? { ...p, sha256: "f".repeat(64) } : p)) };
    const v = marketingView(c, { now: DEC20 });
    expect(v.answers[0]).toMatchObject({ label: "Waiting on you", big: "1 video to approve" });
    expect(v.rows.find((r) => r.id === C.packages[1].id)?.status).toBe("in_progress");
  });

  it("posts on schedule only when every platform is connected, and YouTube stays off", () => {
    const live = (platform: "instagram" | "tiktok"): Connection => ({ platform, account: "@benjaire", accountType: "BUSINESS", scopes: [], tokenExpiresAt: "2027-02-01T00:00:00Z", tokenRef: `MKT_${platform}` });
    const v = marketingView(C, { now: DEC20, connections: [live("instagram"), live("tiktok")] });
    expect(v.answers[1].big).toBe("2 of 2 connected");
    expect(v.rows[0].status).toBe("will_post");
    expect(v.pause.text).toMatch(/stops every scheduled/);
    expect(v.accounts.find((a) => a.platform === "youtube")?.state).toBe("off");
    const one = marketingView(C, { now: DEC20, connections: [live("instagram")] });
    expect(one.rows[0].status).toBe("post_by_hand");
  });

  it("shows slot times in New York", () => {
    expect(slotLabel("2026-12-23T19:00-05:00")).toMatch(/Dec 23.*7:00\s?PM/);
  });
});
