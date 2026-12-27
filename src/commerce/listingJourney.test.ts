import { describe, expect, it } from "vitest";
import { planDraftWrite } from "./listingDryRun";
import { listingJourney } from "./listingJourney";
import type { ListingPackage } from "./listingPackage";
import { ACCOUNT_BRANDS, TOWER_LIGHTS_ETSY_FIELDS, TOWER_LIGHTS_MARKETPLACE as LIVE, TOWER_LIGHTS_PACKAGE as PUBLISHED } from "./listingPackage.fixture";

// Tower Lights as its draft stood before Khaneil published it (2026-12-27).
const TL: ListingPackage = { ...PUBLISHED, status: "owner_review", ownerApproval: null, disclosure: { ...PUBLISHED.disclosure, creatorClassification: null }, promisedCodes: [{ code: "RETURN15", createdInMarketplace: null }] };
const TOWER_LIGHTS_MARKETPLACE = { ...LIVE, state: "draft" as const };

describe("listing journey card", () => {
  it("Tower Lights now: reused draft, nothing for Atlas, five left for Khaneil", () => {
    const j = listingJourney(TL, planDraftWrite(TL, [TOWER_LIGHTS_MARKETPLACE], ACCOUNT_BRANDS, TOWER_LIGHTS_ETSY_FIELDS));
    expect(j.answers.map((a) => a.big)).toEqual(["Reused 4649457509", "Nothing", "5 left"]);
    expect(j.steps).toEqual([
      { label: "Check the photos on the listing", who: "Khaneil" },
      { label: "Add your own unedited photo", who: "Khaneil" },
      { label: "Pick the creator classification in Etsy", who: "Khaneil" },
      { label: "Create RETURN15 in Etsy", who: "Khaneil" },
      { label: "Approve this revision, then publish yourself", who: "Khaneil" },
    ]);
  });

  it("Tower Lights published: live, nothing for Atlas, only the leftover fixes", () => {
    const j = listingJourney(PUBLISHED, planDraftWrite(PUBLISHED, [LIVE], ACCOUNT_BRANDS, TOWER_LIGHTS_ETSY_FIELDS));
    expect(j.answers.map((a) => a.big)).toEqual(["Live", "Nothing", "2 left"]);
    expect(j.calls).toEqual([]);
    // RETURN15 was created 2026-12-27 (promo 1547164496295), so it is no longer a step.
    expect(j.steps.map((s) => s.label)).toEqual(["Check the photos on the listing", "Add your own unedited photo"]);
  });

  it("a missing ZIP shows as Atlas's step, not sent", () => {
    const noZip = { ...TL, files: TL.files.map((f) => (f.role === "buyer_file" ? { ...f, attachedToMarketplace: false } : f)) };
    const j = listingJourney(noZip, planDraftWrite(noZip, [{ ...TOWER_LIGHTS_MARKETPLACE, fileCount: 0 }], ACCOUNT_BRANDS, TOWER_LIGHTS_ETSY_FIELDS));
    expect(j.answers[1].big).toBe("1 step, not sent");
    expect(j.steps[0]).toEqual({ label: "Upload AD-MD-001.zip (16.5 MB) to the draft", who: "Atlas, not sent" });
  });

  it("a refused plan says why and plans no step", () => {
    const j = listingJourney(TL, planDraftWrite(TL, [], ACCOUNT_BRANDS, TOWER_LIGHTS_ETSY_FIELDS));
    expect(j.answers[0]).toMatchObject({ big: "Refused", tone: "bad" });
    expect(j.calls).toEqual([]);
    expect(j.steps.every((s) => s.who === "Khaneil")).toBe(true);
  });
});
