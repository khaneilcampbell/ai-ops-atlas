import { describe, expect, it } from "vitest";
import { ROCKSTAR_TERMS } from "./initiative";
import { assertNeverPublishes, planDraftWrite, type MarketplaceDraftRecord } from "./listingDryRun";
import type { ListingPackage } from "./listingPackage";
import { TOWER_LIGHTS_DRAFT_ID, TOWER_LIGHTS_PACKAGE as PUBLISHED } from "./listingPackage.fixture";

// Tower Lights as its draft stood before Khaneil published it (2026-12-27), so draft rules stay tested.
const TL: ListingPackage = { ...PUBLISHED, status: "owner_review", ownerApproval: null, disclosure: { ...PUBLISHED.disclosure, creatorClassification: null } };


const BRANDS = { "Benjaire Etsy shop": ["Aire District"] };
const UNKNOWN_ETSY = { taxonomyId: null, whoMade: null, whenMade: null };
const DRAFT: MarketplaceDraftRecord = {
  listingId: TOWER_LIGHTS_DRAFT_ID, sku: "AD-MD-001", accountRef: "Benjaire Etsy shop", state: "draft",
  title: TL.title, priceCents: 499, tagCount: 13, imageCount: 4, fileCount: 0,
};
const edit = (patch: Partial<ListingPackage>): ListingPackage => ({ ...TL, ...patch });

describe("listing dry run", () => {
  it("Tower Lights as recorded: draft reused, ZIP already on it, nothing to write", () => {
    const plan = planDraftWrite(TL, [DRAFT], BRANDS, UNKNOWN_ETSY, [TL], ROCKSTAR_TERMS);
    expect(plan).toMatchObject({ outcome: "up_to_date", listingId: TOWER_LIGHTS_DRAFT_ID, calls: [], sent: false });
  });

  it("reuses draft 4649457509 and only plans the missing ZIP upload", () => {
    const noZip = edit({ files: TL.files.map((f) => (f.role === "buyer_file" ? { ...f, attachedToMarketplace: false } : f)) });
    const plan = planDraftWrite(noZip, [{ ...DRAFT, fileCount: 0 }], BRANDS, UNKNOWN_ETSY, [noZip], ROCKSTAR_TERMS);
    expect(plan.outcome).toBe("update_draft");
    expect(plan.listingId).toBe(TOWER_LIGHTS_DRAFT_ID);
    expect(plan.sent).toBe(false);
    expect(plan.calls).toEqual([
      {
        endpoint: "uploadListingFile", method: "POST", scope: "listings_w",
        path: `/v3/application/shops/{shop_id}/listings/${TOWER_LIGHTS_DRAFT_ID}/files`,
        body: { file: "AD-MD-001.zip", name: "AD-MD-001.zip", sha256: TL.files[0].sha256 },
      },
    ]);
    expect(plan.publishBlockers).toContain("Khaneil has not approved this revision");
  });

  it("plans nothing once the draft matches and the ZIP is attached", () => {
    const plan = planDraftWrite(TL, [DRAFT], BRANDS, UNKNOWN_ETSY);
    expect(plan.outcome).toBe("up_to_date");
    expect(plan.calls).toEqual([]);
  });

  it("a copy change patches only what changed on the same draft", () => {
    const plan = planDraftWrite(TL, [{ ...DRAFT, priceCents: 599 }], BRANDS, UNKNOWN_ETSY);
    expect(plan.calls[0]).toMatchObject({ endpoint: "updateListing", method: "PATCH", body: { price: 4.99 } });
    expect(plan.differences).toEqual(["price"]);
  });

  it("the same inputs always give the same plan and key", () => {
    expect(planDraftWrite(TL, [DRAFT], BRANDS, UNKNOWN_ETSY)).toEqual(planDraftWrite(TL, [DRAFT], BRANDS, UNKNOWN_ETSY));
    expect(planDraftWrite(TL, [DRAFT], BRANDS, UNKNOWN_ETSY).idempotencyKey).toBe("etsy:Benjaire Etsy shop:AD-MD-001:r1");
  });

  it("refuses a second marketplace listing for the same SKU instead of writing", () => {
    const plan = planDraftWrite(TL, [DRAFT, { ...DRAFT, listingId: "4649457599" }], BRANDS, UNKNOWN_ETSY);
    expect(plan.outcome).toBe("refused");
    expect(plan.calls).toEqual([]);
    expect(plan.refusals.join()).toMatch(/already has 2 listings for AD-MD-001/);
  });

  it("refuses a package whose listing id differs from the marketplace's", () => {
    const plan = planDraftWrite(edit({ listingId: "4649457599", evidence: [{ ...TL.evidence[0], ref: "edit/4649457599" }] }), [DRAFT], BRANDS, UNKNOWN_ETSY);
    expect(plan.refusals).toContain(`Package names listing 4649457599 but the marketplace has ${TOWER_LIGHTS_DRAFT_ID} for AD-MD-001`);
  });

  it("refuses a known package that already holds another listing for the SKU", () => {
    const other = edit({ listingId: "4649457599", evidence: [{ ...TL.evidence[0], ref: "edit/4649457599" }] });
    expect(planDraftWrite(TL, [DRAFT], BRANDS, UNKNOWN_ETSY, [other]).refusals.join()).toMatch(/Duplicate:/);
  });

  it("refuses another brand on this shop and an unknown account", () => {
    expect(planDraftWrite(edit({ brand: "Benjaire Flow" }), [DRAFT], BRANDS, UNKNOWN_ETSY).refusals).toContain("Benjaire Flow is not a brand of Benjaire Etsy shop");
    expect(planDraftWrite(edit({ accountRef: "Other shop" }), [], BRANDS, UNKNOWN_ETSY).refusals.join()).toMatch(/not on record/);
  });

  it("never touches a live listing, and never reuses a title from another product", () => {
    expect(planDraftWrite(TL, [{ ...DRAFT, state: "active" }], BRANDS, UNKNOWN_ETSY).refusals.join()).toMatch(/only touches drafts/);
    const other = { ...DRAFT, listingId: "4649457600", sku: "AD-MD-002" };
    expect(planDraftWrite(TL, [DRAFT, other], BRANDS, UNKNOWN_ETSY).refusals.join()).toMatch(/already uses this title/);
  });

  it("a new product needs Etsy's taxonomy, who made and when made before a create is planned", () => {
    const fresh = edit({ sku: "AD-MD-002", title: "Another wallpaper", listingId: null, status: "validated", evidence: [] });
    expect(planDraftWrite(fresh, [DRAFT], BRANDS, UNKNOWN_ETSY).refusals).toContain("Etsy needs taxonomyId, whoMade, whenMade to create a draft; not recorded yet");
    const plan = planDraftWrite(fresh, [DRAFT], BRANDS, { taxonomyId: 1, whoMade: "i_did", whenMade: "made_to_order" });
    expect(plan.outcome).toBe("create_draft");
    expect(plan.calls[0]).toMatchObject({ endpoint: "createDraftListing", body: { type: "download", should_auto_renew: false } });
    expect(plan.calls.every((c) => !("state" in c.body))).toBe(true);
  });

  it("a listing it cannot find in the marketplace record is checked first, not recreated", () => {
    expect(planDraftWrite(TL, [], BRANDS, UNKNOWN_ETSY).refusals).toContain(`Listing ${TOWER_LIGHTS_DRAFT_ID} is not in the marketplace record; check it before writing`);
  });

  it("refuses packages past the draft stage and broken packages", () => {
    const approved = edit({ status: "approved_to_publish", ownerApproval: { by: "Khaneil", at: "2026-12-28T00:00:00Z", revision: 1 } });
    expect(planDraftWrite(approved, [DRAFT], BRANDS, UNKNOWN_ETSY).outcome).toBe("refused");
    expect(planDraftWrite(edit({ title: "GTA skyline" }), [DRAFT], BRANDS, UNKNOWN_ETSY, [], ROCKSTAR_TERMS).refusals.join()).toMatch(/Package: blocked term/);
  });

  it("the guard throws on any planned call that sets state", () => {
    expect(() => assertNeverPublishes([{ endpoint: "updateListing", method: "PATCH", path: "/x", scope: "listings_w", body: { state: "active" } }])).toThrow(/never publishes/);
  });
});
