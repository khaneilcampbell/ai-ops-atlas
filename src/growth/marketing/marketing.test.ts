import { describe, expect, it } from "vitest";
import { catalog } from "../../catalog";
import type { Actor } from "../../tasks/types";
import {
  AIRE_DISTRICT, BRAND, BRANDS, CAMPAIGNS, MARKETING_ROLES, MARKETING_TEAM, PAUSE_OFF, PLATFORMS, advance, canPublish, connectionState, contentProblems, extraScopes,
  memoryAccess, notConnected, postMetrics, setPause, summarize, total, unavailable, verified, estimate,
  type CampaignPackage, type Connection, type ContentPackage, type PublishInput,
} from ".";

const KHANEIL: Actor = { kind: "person", id: "khaneil", name: "Khaneil" };
const CLAIRE: Actor = { kind: "agent", id: "benjaire-inquiry-manager", name: "Claire Dubois" };
const AT = "2026-12-20T18:00:00Z";
const NOW = new Date(AT);
const SHA = "a".repeat(64);

const inReview = (over: Partial<ContentPackage> = {}): ContentPackage => ({
  id: "P1", stage: "quality_review", sha256: SHA, qa: { sha256: SHA, passed: true, checks: {}, at: AT }, approval: null, ...over,
});

function approved(): ContentPackage {
  const a = advance(inReview(), "founder_approval", KHANEIL, AT);
  if (!a.ok) throw new Error(a.reason);
  const b = advance(a.pkg, "scheduled", KHANEIL, AT);
  if (!b.ok) throw new Error(b.reason);
  return b.pkg;
}

const connected = (platform: "instagram" | "tiktok", over: Partial<Connection> = {}): Connection => ({
  platform, account: "@benjaire", accountType: "BUSINESS", scopes: [...PLATFORMS[platform].scopes], tokenExpiresAt: "2027-02-01T00:00:00Z", tokenRef: `${platform}-token`, ...over,
});

const input = (over: Partial<PublishInput> = {}): PublishInput => ({
  pkg: approved(), platform: "instagram", connection: connected("instagram"), pause: PAUSE_OFF, emergencyStop: false,
  media: { width: 1080, height: 1920, codec: "h264", durationS: 20, bytes: 5_000_000 }, history: [], now: NOW, ...over,
});

describe("content lifecycle", () => {
  it("runs Idea to Performance review in order", () => {
    let p: ContentPackage = { id: "P", stage: "idea", sha256: null, qa: null, approval: null };
    for (const to of ["research", "production"] as const) {
      const m = advance(p, to, CLAIRE, AT); expect(m.ok).toBe(true); if (m.ok) p = m.pkg;
    }
    p = { ...p, sha256: SHA, qa: { sha256: SHA, passed: true, checks: {}, at: AT } };
    for (const [to, who] of [["quality_review", CLAIRE], ["founder_approval", CLAIRE], ["scheduled", KHANEIL], ["published", CLAIRE], ["performance_review", CLAIRE]] as const) {
      const m = advance(p, to, who, AT); expect(m).toMatchObject({ ok: true }); if (m.ok) p = m.pkg;
    }
    expect(p.stage).toBe("performance_review");
  });

  it("refuses skipping stages", () => {
    expect(advance({ id: "P", stage: "idea", sha256: null, qa: null, approval: null }, "published", KHANEIL, AT).ok).toBe(false);
  });

  it("needs a passed quality review of the same file before approval", () => {
    expect(advance(inReview({ qa: { sha256: SHA, passed: false, checks: {}, at: AT } }), "founder_approval", CLAIRE, AT).ok).toBe(false);
    expect(advance(inReview({ qa: { sha256: "b".repeat(64), passed: true, checks: {}, at: AT } }), "founder_approval", CLAIRE, AT).ok).toBe(false);
  });

  it("only Khaneil approves, and the approval names the file", () => {
    const a = advance(inReview(), "founder_approval", CLAIRE, AT);
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    const byAgent = advance(a.pkg, "scheduled", CLAIRE, AT);
    expect(byAgent).toMatchObject({ ok: false, reason: expect.stringContaining("only Khaneil") });
    const ok = advance(a.pkg, "scheduled", KHANEIL, AT);
    expect(ok).toMatchObject({ ok: true, pkg: { approval: { sha256: SHA, by: "Khaneil" } } });
  });

  it("sending work back for changes clears the approval and the review", () => {
    const back = advance(approved(), "founder_approval", KHANEIL, AT);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    const changes = advance(back.pkg, "production", KHANEIL, AT);
    expect(changes).toMatchObject({ ok: true, pkg: { approval: null, qa: null, stage: "production" } });
  });
});

describe("publish gate", () => {
  it("publishes an approved file to a connected Instagram account", () => {
    expect(canPublish(input())).toEqual({ mode: "publish", reasons: [] });
  });

  it("TikTok without the audit only uploads a draft", () => {
    expect(canPublish(input({ platform: "tiktok", connection: connected("tiktok") })).mode).toBe("draft");
    expect(canPublish(input({ platform: "tiktok", connection: connected("tiktok", { audited: true }) })).mode).toBe("publish");
  });

  it("falls back to the manual package when no account is connected", () => {
    expect(canPublish(input({ connection: notConnected("instagram") }))).toMatchObject({ mode: "manual", reasons: [expect.stringContaining("not connected")] });
    expect(canPublish(input({ platform: "youtube", connection: notConnected("youtube") })).mode).toBe("manual");
  });

  it("the pause and the emergency stop block everything", () => {
    const pause = setPause(KHANEIL, true, AT, "Holiday");
    expect(pause.ok).toBe(true);
    if (pause.ok) expect(canPublish(input({ pause: pause.pause }))).toMatchObject({ mode: "blocked", reasons: ["Publishing is paused: Holiday"] });
    expect(canPublish(input({ emergencyStop: true })).mode).toBe("blocked");
  });

  it("only Khaneil changes the pause", () => {
    expect(setPause(CLAIRE, false, AT, "x")).toMatchObject({ ok: false });
  });

  it("never posts the same file twice to a platform", () => {
    const history = [{ packageId: "P1", platform: "instagram" as const, sha256: SHA, state: "published" as const, at: AT, url: null, error: null }];
    expect(canPublish(input({ history })).mode).toBe("blocked");
    // A failed attempt is not a post, and another platform is fine.
    expect(canPublish(input({ history: [{ ...history[0], state: "failed" }] })).mode).toBe("publish");
    expect(canPublish(input({ history, platform: "tiktok", connection: connected("tiktok") })).mode).toBe("draft");
  });

  it("blocks an unapproved file and a re-render after approval", () => {
    expect(canPublish(input({ pkg: { ...approved(), approval: null } })).mode).toBe("blocked");
    expect(canPublish(input({ pkg: { ...approved(), sha256: "c".repeat(64) } })).mode).toBe("blocked");
  });

  it("checks the media against the platform", () => {
    expect(canPublish(input({ media: { width: 1920, height: 1080, codec: "h264", durationS: 20, bytes: 1 } })).reasons).toContain("Video must be 9:16.");
    expect(canPublish(input({ media: { width: 1080, height: 1920, codec: "hevc", durationS: 1, bytes: 1 } })).reasons).toHaveLength(2);
  });

  it("refuses a connection holding more permission than publishing needs", () => {
    const c = connected("instagram", { scopes: [...PLATFORMS.instagram.scopes, "instagram_business_manage_messages"] });
    expect(extraScopes(c)).toEqual(["instagram_business_manage_messages"]);
    expect(canPublish(input({ connection: c })).mode).toBe("manual");
  });

  it("watches token expiry", () => {
    expect(connectionState(connected("instagram", { tokenExpiresAt: "2026-12-24T00:00:00Z" }), NOW)).toBe("expiring");
    expect(connectionState(connected("instagram", { tokenExpiresAt: "2026-12-19T00:00:00Z" }), NOW)).toBe("expired");
    expect(connectionState(connected("instagram", { disconnectedAt: AT }), NOW)).toBe("disconnected");
    expect(connectionState(notConnected("tiktok"), NOW)).toBe("not_connected");
  });
});

describe("marketing team", () => {
  const ids = new Set(catalog.agents.filter((a) => a.status !== "retired").map((a) => a.id));
  it("covers all seven responsibilities once, with existing agents only", () => {
    expect(MARKETING_TEAM.map((r) => r.role).sort()).toEqual([...MARKETING_ROLES].sort());
    for (const r of MARKETING_TEAM) if (r.agent) expect(ids.has(r.agent), r.agent).toBe(true);
  });
  it("adds no permission: memory access is what the agent already holds", () => {
    expect(memoryAccess("benjaire-product-lab")).toContain("memory.retrieve");
    expect(memoryAccess(null)).toEqual([]);
    for (const r of MARKETING_TEAM) expect(r.limits.length).toBeGreaterThan(0);
  });
});

describe("brand profile and campaign MKT-001", () => {
  it("every product and claim names a source; no social handle is invented", () => {
    for (const c of BRAND.claims) expect(c.source).not.toBe("");
    for (const p of BRAND.products) expect(p.source).not.toBe("");
    expect(BRAND.channels).toEqual([]);
  });

  it("catches banned and internal wording", () => {
    expect(contentProblems("The best inquiry tool, follow for follow")).toHaveLength(2);
    expect(contentProblems("Built inside Atlas with an api key")).toHaveLength(2);
    expect(contentProblems("Benjaire Flow, the inquiry system for service firms.")).toEqual([]);
  });

  it("MKT-001: five packages approved by Khaneil and scheduled, $0 budget, nothing published", () => {
    const c = CAMPAIGNS.find((x) => x.id === "MKT-001")!;
    expect(summarize(c)).toMatchObject({ packages: 5, waitingOnFounder: 0, published: 0, budgetUsd: 0, spendUsd: 0, byStage: { scheduled: 5 } });
    const ids = c.packages.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(c.packages.map((p) => p.sha256)).size).toBe(5);
    for (const p of c.packages as CampaignPackage[]) {
      expect(p.qa?.passed && p.qa.sha256 === p.sha256).toBe(true);
      expect(p.approval).toMatchObject({ sha256: p.sha256, by: "Khaneil" });
      expect(p.durationS).toBeGreaterThanOrEqual(3);
      expect(contentProblems(`${p.title} ${p.hook} ${p.cta}`)).toEqual([]);
      expect(Date.parse(p.slot) >= Date.parse(`${c.start}T00:00-05:00`) && Date.parse(p.slot) <= Date.parse(`${c.end}T23:59-05:00`)).toBe(true);
    }
  });

  it("MKT-001 goes out by hand while no account is connected, and only the approved files", () => {
    for (const p of CAMPAIGNS[0].packages) {
      expect(canPublish(input({ pkg: p, connection: notConnected("instagram") })).mode).toBe("manual");
      expect(canPublish(input({ pkg: { ...p, approval: null } })).mode).toBe("blocked");
      expect(canPublish(input({ pkg: { ...p, sha256: "f".repeat(64) } })).mode).toBe("blocked");
    }
  });
});

describe("Aire District (ATLAS-COM-002)", () => {
  it("is a proposed brand of Benjaire LLC with no accounts, domain or live product", () => {
    expect(BRANDS.map((b) => b.name)).toEqual(["Benjaire", "Aire District"]);
    expect(AIRE_DISTRICT).toMatchObject({ parent: "Benjaire LLC", legalName: "Benjaire LLC", status: "proposed", channels: [] });
    expect(AIRE_DISTRICT.products.every((p) => p.status !== "on_sale" && p.url === null)).toBe(true);
    expect(AIRE_DISTRICT.colors.map((c) => c.hex)).toEqual(["#0B0D12", "#7950F2", "#B8BEC9", "#00D9FF"]);
    for (const c of AIRE_DISTRICT.claims) expect(contentProblems(c.text)).toEqual([]);
    for (const r of BRAND.restrictions) expect(AIRE_DISTRICT.restrictions).toContain(r);
    // NS-001 is recorded once (Benjaire) until Khaneil decides where it sells: no second copy here.
    expect(AIRE_DISTRICT.products.some((p) => p.id === "ns-001")).toBe(false);
  });

  it("AD-001: 14 QA-passed files; V001 and V003 approved (bound to each file), 12 clips waiting on Khaneil", () => {
    const c = CAMPAIGNS.find((x) => x.id === "AD-001")!;
    expect(c.brand).toBe("Aire District");
    expect(CAMPAIGNS[0].id).toBe("MKT-001");
    expect(summarize(c)).toMatchObject({ packages: 14, waitingOnFounder: 12, published: 0, budgetUsd: 0, spendUsd: 0, byStage: { scheduled: 2, founder_approval: 12 } });
    expect(new Set(c.packages.map((p) => p.sha256)).size).toBe(14);
    // V002, V004 and V005 were replaced by the before/after clips V006-V008: no stale package stays.
    expect(c.packages.some((p) => ["AD-V002", "AD-V004", "AD-V005"].includes(p.id))).toBe(false);
    // Four posts a week: no two packages share a day.
    expect(new Set(c.packages.map((p) => p.slot?.slice(0, 10))).size).toBe(14);
    for (const p of c.packages as CampaignPackage[]) {
      expect(p.qa?.passed && p.qa.sha256 === p.sha256).toBe(true);
      expect(p.aiAssisted).toBe(true);
      expect(p.durationS >= 10 && p.durationS <= 30).toBe(true);
      expect(contentProblems(`${p.title} ${p.hook} ${p.cta}`)).toEqual([]);
      if (p.stage === "scheduled") {
        expect(p.approval).toMatchObject({ sha256: p.sha256, by: "Khaneil" });
        // No account is connected, so the only path is Khaneil posting by hand from the package.
        expect(canPublish(input({ pkg: p, connection: notConnected("tiktok") })).mode).toBe("manual");
      } else {
        expect(p.stage).toBe("founder_approval");
        expect(p.approval).toBeNull();
        expect(canPublish(input({ pkg: p, connection: notConnected("tiktok") })).mode).toBe("blocked");
        // Approval is Khaneil's alone and binds the exact file.
        expect(advance(p, "scheduled", CLAIRE, AT).ok).toBe(false);
        const ok = advance(p, "scheduled", KHANEIL, AT);
        expect(ok.ok && ok.pkg.approval?.sha256).toBe(p.sha256);
      }
    }
  });

});

describe("measurements", () => {
  it("never shows a missing number as zero", () => {
    const m = postMetrics({ platform: "instagram", connected: false, costUsd: 0 });
    expect(m.views).toMatchObject({ value: null, provenance: "unavailable" });
    expect(m.revenue_usd.value).toBeNull();
    expect(m.production_cost_usd).toMatchObject({ value: 0, provenance: "verified" });
  });

  it("marks a partial total as an estimate", () => {
    expect(total([verified(10, "a"), unavailable("b")])).toMatchObject({ value: 10, provenance: "estimate" });
    expect(total([verified(10, "a"), verified(5, "b")])).toMatchObject({ value: 15, provenance: "verified" });
    expect(total([unavailable("x")]).value).toBeNull();
    expect(() => estimate(1, " ")).toThrow();
  });
});
