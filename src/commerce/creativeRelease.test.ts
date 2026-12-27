import { describe, expect, it } from "vitest";
import { operationKey, releaseNextActions, routeFor, validateCreativeRelease, type CreativeReleasePackage, type ReleaseOperation } from "./creativeRelease";
import { AIRE_DISTRICT_RELEASE as REAL } from "./creativeRelease.fixture";
import { TOWER_LIGHTS_MARKETPLACE as LIVE } from "./listingPackage.fixture";

// The real release with the icon saved somewhere durable: the only gap in the real record.
const ICON_REF = "project files com-002/brand/etsy/Aire-District-Etsy-Icon.png";
const CLEAN: CreativeReleasePackage = { ...REAL, assets: REAL.assets.map((a) => (a.role === "shop_icon" ? { ...a, durableRef: ICON_REF } : a)) };
const ctx = { live: [LIVE] };

const op = (o: Partial<ReleaseOperation>): ReleaseOperation => ({ kind: "shop_banner_update", accountRef: "Benjaire Etsy shop", target: "shop", revision: 2, via: "supervised_ui", costCents: 0, state: "planned", assets: ["Aire-District-Etsy-Banner.png"], approval: null, evidence: [], detail: "", ...o });
const withOps = (...ops: ReleaseOperation[]): CreativeReleasePackage => ({ ...CLEAN, operations: [...CLEAN.operations, ...ops] });
const key = (o: ReleaseOperation) => operationKey(CLEAN.brand, CLEAN.shop, o);

describe("creative release package", () => {
  it("the real Aire District release: every operation is a receipt; only the icon lacks a durable reference", () => {
    expect(validateCreativeRelease(REAL, ctx)).toEqual(["Aire-District-Etsy-Icon.png: no durable reference; save the approved file to the Library or project files"]);
    expect(validateCreativeRelease(CLEAN, ctx)).toEqual([]);
    expect(releaseNextActions(REAL).every((a) => a.state === "observed" && a.next === "Done; receipt recorded")).toBe(true);
  });

  it("a receipt is never standing permission", () => {
    expect(REAL.operations.every((o) => o.approval?.standing === false)).toBe(true);
  });

  it("refuses the wrong shop and a brand the shop does not sell", () => {
    expect(validateCreativeRelease(withOps(op({ accountRef: "Other Etsy shop" })), ctx).join()).toContain("wrong shop (Other Etsy shop");
    expect(validateCreativeRelease({ ...CLEAN, brand: "Benjaire Flow" }, ctx)[0]).toBe("wrong shop: AireDistrict does not sell Benjaire Flow");
  });

  it("refuses a stale approval: other revision or other scope", () => {
    const o = op({ state: "approved" });
    const oldRev = { ...o, approval: { by: "Khaneil", at: "2026-12-28T10:00:00Z", revision: 1, scope: key({ ...o, revision: 1 }), standing: false as const } };
    expect(validateCreativeRelease(withOps(oldRev), ctx).join()).toContain("stale approval");
    const otherScope = { ...o, approval: { by: "Khaneil", at: "2026-12-28T10:00:00Z", revision: 2, scope: "anything in the shop", standing: false as const } };
    expect(validateCreativeRelease(withOps(otherScope), ctx).join()).toContain("stale approval");
    const right = { ...o, approval: { by: "Khaneil", at: "2026-12-28T10:00:00Z", revision: 2, scope: key(o), standing: false as const } };
    expect(validateCreativeRelease(withOps(right), ctx)).toEqual([]);
  });

  it("refuses missing references: no hash, unknown asset, receipt without evidence", () => {
    const noHash = { ...CLEAN, assets: CLEAN.assets.map((a) => ({ ...a, sha256: null })) };
    expect(validateCreativeRelease(noHash, ctx)).toHaveLength(2);
    expect(validateCreativeRelease(withOps(op({ assets: ["missing.png"] })), ctx).join()).toContain("asset missing.png is not in the package");
    expect(validateCreativeRelease(withOps(op({ state: "observed", evidence: [] })), ctx).join()).toContain("a receipt needs a marketplace record or screenshot");
  });

  it("refuses a banner under 1200x300 and a non-square icon", () => {
    const small = { ...CLEAN, assets: CLEAN.assets.map((a) => (a.role === "shop_banner" ? { ...a, width: 1100, height: 275 } : a)) };
    expect(validateCreativeRelease(small, ctx)).toEqual(["Aire-District-Etsy-Banner.png: banner 1100x275 is under Etsy's minimum 1200x300"]);
    const oblong = { ...CLEAN, assets: CLEAN.assets.map((a) => (a.role === "shop_icon" ? { ...a, height: 1000 } : a)) };
    expect(validateCreativeRelease(oblong, ctx)).toEqual(["Aire-District-Etsy-Icon.png: icon must be square and at least 500 px"]);
  });

  it("refuses a banner whose crop nobody checked", () => {
    const unchecked = { ...CLEAN, assets: CLEAN.assets.map((a) => (a.role === "shop_banner" ? { ...a, cropVerified: null } : a)) };
    expect(validateCreativeRelease(unchecked, ctx)).toEqual(["Aire-District-Etsy-Banner.png: Etsy's centered 4:1 crop not verified"]);
  });

  it("refuses a duplicate operation and re-running one already done", () => {
    const o = op({});
    expect(validateCreativeRelease(withOps(o, o), ctx).join()).toContain("duplicate operation");
    const again = op({ kind: "promo_create", revision: 1, assets: [] });
    expect(validateCreativeRelease(withOps(again), ctx).join()).toContain("duplicate operation");
    expect(validateCreativeRelease(withOps(op({})), { ...ctx, done: [key(op({}))] }).join()).toContain("already done; record the receipt");
  });

  it("names the missing connector and the manual fallback instead of assuming an API", () => {
    expect(routeFor("listing_draft_upsert")).toEqual({ via: "supervised_ui", missing: "Etsy Open API (listings_w) not connected", fallback: "Khaneil fills the listing editor from the package" });
    expect(routeFor("promo_create").missing).toBe("No official API verified for this; supervised or by hand only");
    expect(routeFor("listing_draft_upsert", ["etsy:listings_w"]).via).toBe("api");
    const viaApi = op({ via: "api", kind: "shop_banner_update" });
    expect(validateCreativeRelease(withOps(viaApi), ctx).join()).toContain("No official API verified for this; supervised or by hand only; fall back to: Khaneil uploads the banner");
  });

  it("refuses spending over the cost ceiling", () => {
    const fee = op({ kind: "listing_draft_upsert", target: "AD-CD-001", costCents: 20, assets: [] });
    expect(validateCreativeRelease(withOps(fee), ctx)).toEqual(["cost $0.20 is over the $0.00 ceiling"]);
    expect(validateCreativeRelease({ ...withOps(fee), costCeilingCents: 20 }, ctx)).toEqual([]);
  });

  it("refuses re-creating or re-publishing a listing that is already live", () => {
    const repub = op({ kind: "listing_publish", target: "AD-MD-001", revision: 2, assets: [] });
    expect(validateCreativeRelease(withOps(repub), ctx)).toEqual([`${key(repub)}: listing 4649457509 is already live; never re-create or re-publish it`]);
    const stillDraft = { live: [{ ...LIVE, state: "draft" as const }] };
    expect(validateCreativeRelease(withOps(repub), stillDraft)).toEqual([]);
  });

  it("next actions: planned waits on Khaneil, approved names the fallback while the API is not connected", () => {
    const o = op({ state: "approved" });
    const approved = { ...o, approval: { by: "Khaneil", at: "2026-12-28T10:00:00Z", revision: 2, scope: key(o), standing: false as const } };
    const acts = releaseNextActions(withOps(op({ kind: "promo_create", revision: 2, assets: [] }), approved)).slice(-2);
    expect(acts[0].next).toBe("Khaneil approves revision 2 of this operation");
    expect(acts[1].next).toContain("Khaneil uploads the banner");
  });
});
