import { describe, expect, it } from "vitest";
import { ROCKSTAR_TERMS } from "./initiative";
import { duplicateListings, listingIdempotencyKey, publishBlockers, validateListingPackage, type ListingPackage } from "./listingPackage";
import { TOWER_LIGHTS_DRAFT_ID, TOWER_LIGHTS_PACKAGE as PUBLISHED } from "./listingPackage.fixture";

// Tower Lights as its draft stood before Khaneil published it (2026-12-27), so draft rules stay tested.
const TL: ListingPackage = { ...PUBLISHED, status: "owner_review", ownerApproval: null, disclosure: { ...PUBLISHED.disclosure, creatorClassification: null }, promisedCodes: [{ code: "RETURN15", createdInMarketplace: null }] };


const edit = (patch: Partial<ListingPackage>): ListingPackage => ({ ...TL, ...patch });

describe("listing package contract", () => {
  it("the real Tower Lights draft is well formed and passes the brand's blocked terms", () => {
    expect(validateListingPackage(TL, ROCKSTAR_TERMS)).toEqual([]);
    expect(TL.title.length).toBeLessThanOrEqual(140);
    expect(TL.tags).toHaveLength(13);
  });

  it("says exactly what still blocks publishing Tower Lights", () => {
    expect(publishBlockers(TL)).toEqual([
      "No listing photo confirmed attached",
      "No unedited photo taken by the seller",
      "Creator classification not chosen in the listing editor",
      "Code RETURN15 is promised but not confirmed in the marketplace",
      "Khaneil has not approved this revision",
    ]);
  });

  it("a buyer file not on the draft blocks publishing", () => {
    const off = edit({ files: TL.files.map((f) => (f.role === "buyer_file" ? { ...f, attachedToMarketplace: false } : f)) });
    expect(publishBlockers(off)[0]).toBe("Buyer files not attached to the listing: AD-MD-001.zip");
  });

  it("clears every blocker only when each one is recorded", () => {
    const done = edit({
      files: [
        ...TL.files.map((f) => ({ ...f, attachedToMarketplace: true })),
        { name: "desk-photo.jpg", role: "listing_image" as const, mime: "image/jpeg", bytes: 1, sha256: null, attachedToMarketplace: true, ownerTaken: true },
      ],
      disclosure: { ...TL.disclosure, creatorClassification: "I designed it, with AI assistance" },
      promisedCodes: [{ code: "RETURN15", createdInMarketplace: true }],
      ownerApproval: { by: "Khaneil", at: "2026-12-28T00:00:00Z", revision: 1 },
      status: "approved_to_publish",
    });
    expect(validateListingPackage(done)).toEqual([]);
    expect(publishBlockers(done)).toEqual([]);
  });

  it("an approval binds one revision: a copy change needs approval again", () => {
    const changed = edit({ revision: 2, ownerApproval: { by: "Khaneil", at: "2026-12-28T00:00:00Z", revision: 1 } });
    expect(validateListingPackage(changed)).toContain("owner approval is for another revision; approve again");
    expect(publishBlockers(changed)).toContain("Khaneil has not approved this revision");
  });

  it("refuses publish states without Khaneil's approval", () => {
    expect(validateListingPackage(edit({ status: "published" }))).toContain("status published needs Khaneil's approval of this revision");
  });

  it("refuses Etsy rule breaks", () => {
    const bad = edit({ title: "x".repeat(141), tags: [...TL.tags, "one too many"], priceCents: 10 });
    const errs = validateListingPackage(bad);
    expect(errs).toContain("title must be 1 to 140 characters");
    expect(errs).toContain("at most 13 tags");
    expect(errs).toContain("price must be whole cents and at least $0.20");
    expect(validateListingPackage(edit({ tags: ["this tag is far too long"] }))[0]).toMatch(/up to 20/);
    expect(validateListingPackage(edit({ tags: ["desk setup", "Desk Setup"] }))).toContain('tag "Desk Setup" is repeated');
  });

  it("refuses blocked marks in copy and undisclosed AI help", () => {
    expect(validateListingPackage(edit({ title: "GTA night city wallpaper" }), ROCKSTAR_TERMS).join()).toMatch(/blocked term/);
    expect(validateListingPackage(edit({ disclosure: { ...TL.disclosure, statedInDescription: false } }))).toContain("AI assistance must be stated in the description");
  });

  it("never accepts a credential, email or id number as the account reference", () => {
    for (const ref of ["khaneil@example.com", "token abc", "shop 12345678"]) {
      expect(validateListingPackage(edit({ accountRef: ref }))).toContain("account reference must be a plain label, never an email, id number or credential");
    }
  });

  it("buyer files must be hashed, and a listing id needs a marketplace record", () => {
    const unhashed = edit({ files: TL.files.map((f) => (f.role === "buyer_file" ? { ...f, sha256: null } : f)) });
    expect(validateListingPackage(unhashed)).toContain("AD-MD-001.zip: a buyer file must be hashed");
    expect(validateListingPackage(edit({ evidence: [] }))).toContain("a listing id needs a marketplace record as evidence");
    expect(validateListingPackage(edit({ listingId: null }))).toContain("status owner_review needs the marketplace listing id");
  });

  it("a failure is recorded only on a failed package", () => {
    expect(validateListingPackage(edit({ status: "failed" }))).toContain("a failed package must say why");
    const failure = { code: "etsy_422", message: "taxonomy_id missing", at: "2026-12-28T00:00:00Z" };
    expect(validateListingPackage(edit({ status: "failed", failure }))).toEqual([]);
    expect(validateListingPackage(edit({ failure }))).toContain("only a failed package carries a failure");
  });

  it("same SKU, account and revision give the same key, so a retry never makes a second draft", () => {
    expect(listingIdempotencyKey(TL)).toBe("etsy:Benjaire Etsy shop:AD-MD-001:r1");
    expect(listingIdempotencyKey({ ...TL })).toBe(listingIdempotencyKey(TL));
    expect(listingIdempotencyKey(edit({ revision: 2 }))).not.toBe(listingIdempotencyKey(TL));
  });

  it("flags a second listing for the same product, so the existing draft is reused", () => {
    expect(duplicateListings([TL, edit({ revision: 2 })])).toEqual([]);
    expect(duplicateListings([TL, edit({ listingId: "4649457599" })])).toEqual([
      `etsy:Benjaire Etsy shop:AD-MD-001 has 2 listings (${TOWER_LIGHTS_DRAFT_ID}, 4649457599); keep one`,
    ]);
    expect(duplicateListings([TL, edit({ sku: "AD-MD-002", listingId: "4649457599" })])).toEqual([]);
  });
});
