import { describe, expect, it } from "vitest";
import { limitTiles, PLAN_LIMITS, type ServiceLimitsAnswer } from "./serviceLimits";
import type { CapStatus } from "../finance/caps";
import { SPEND_CAPS } from "../finance/caps";

const answer = (over: Partial<ServiceLimitsAnswer> = {}): ServiceLimitsAnswer => ({
  readAt: "2026-12-31T02:30:00Z",
  gemini: [
    { model: "gemini-3.8-flash", used: 20, limit: 20, verified: true },
    { model: "gemini-3.5-flash-lite", used: 3, limit: 1000, verified: false },
  ],
  geminiResetsAt: "2026-12-31T08:00:00Z",
  n8n: { used: 1020, limit: PLAN_LIMITS.n8nMonthlyExecutions, estimate: true, detail: "~34 a day (last 7 days)" },
  oracle: { used: 324, limit: 952, detail: "disk 11.5 / 50.9 GB" },
  cloudflare: { used: null, limit: PLAN_LIMITS.workersMonthlyRequests, note: "The site's Cloudflare token needs Account Analytics Read" },
  github: { used: 120, limit: 5000 },
  database: { used: 24, limit: 500 },
  ...over,
});

const claude: CapStatus = { cap: SPEND_CAPS.find((c) => c.id === "anthropic-org")!, limitUsd: 60, spentUsd: 6, exact: false, share: 0.1, state: "ok" };

describe("service limit tiles", () => {
  it("puts the tool nearest its limit first and unread ones last", () => {
    const t = limitTiles(answer(), claude);
    expect(t[0]).toMatchObject({ id: "gemini", title: "Gemini 3.8 Flash", tone: "over", center: "100%", figure: "20 / 20 today", source: "live" });
    expect(t.slice(-2).map((x) => x.id).sort()).toEqual(["cloudflare", "resend"]);
    expect(t.every((x, i, a) => i === 0 || (a[i - 1].share ?? -1) >= (x.share ?? -1))).toBe(true);
  });

  it("marks the n8n projection as an estimate, not a count", () => {
    const n = limitTiles(answer(), claude).find((x) => x.id === "n8n")!;
    expect(n).toMatchObject({ source: "estimate", tone: "good", figure: "~1,020 / 2,500 a month", sub: "~34 a day (last 7 days)" });
  });

  it("never guesses a figure it can't read: it says why", () => {
    const cf = limitTiles(answer(), claude).find((x) => x.id === "cloudflare")!;
    expect(cf).toMatchObject({ share: null, center: "?", source: "unread", sub: "The site's Cloudflare token needs Account Analytics Read" });
    const none = limitTiles(null, null);
    expect(none.every((x) => x.share === null && x.source === "unread")).toBe(true);
    expect(none.find((x) => x.id === "oracle")!.sub).toBe("The site's limits couldn't be read");
  });

  it("turns amber at 80% and red at the limit", () => {
    const t = (used: number) => limitTiles(answer({ database: { used, limit: 500 } }), claude).find((x) => x.id === "database")!.tone;
    expect([t(100), t(400), t(500)]).toEqual(["good", "near", "over"]);
  });

  it("takes Claude from the Spend caps organization cap, marked as a lower bound", () => {
    const c = limitTiles(answer(), claude).find((x) => x.id === "claude")!;
    expect(c).toMatchObject({ figure: "$6.00 / $60 a month", sub: "at least, from calls Atlas logs", tone: "good" });
    expect(limitTiles(answer(), null).find((x) => x.id === "claude")!.source).toBe("unread");
  });
});
