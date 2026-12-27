import { describe, expect, it } from "vitest";
import { planDraftWrite } from "./listingDryRun";
import { listingJourney } from "./listingJourney";
import { ACCOUNT_BRANDS, TOWER_LIGHTS_ETSY_FIELDS, TOWER_LIGHTS_MARKETPLACE, TOWER_LIGHTS_PACKAGE as TL } from "./listingPackage.fixture";

describe("listing journey card", () => {
  it("Tower Lights: reused draft, one step not sent, six left, steps in order", () => {
    const j = listingJourney(TL, planDraftWrite(TL, [TOWER_LIGHTS_MARKETPLACE], ACCOUNT_BRANDS, TOWER_LIGHTS_ETSY_FIELDS));
    expect(j.answers.map((a) => a.big)).toEqual(["Reused 4649457509", "1 step, not sent", "6 left"]);
    expect(j.steps).toEqual([
      { label: "Upload AD-MD-001.zip (16.5 MB) to the draft", who: "Atlas, not sent" },
      { label: "Check the photos on the draft", who: "Khaneil" },
      { label: "Add your own unedited photo", who: "Khaneil" },
      { label: "Pick the creator classification in Etsy", who: "Khaneil" },
      { label: "Create RETURN15 in Etsy", who: "Khaneil" },
      { label: "Approve this revision, then publish yourself", who: "Khaneil" },
    ]);
  });

  it("a refused plan says why and plans no step", () => {
    const j = listingJourney(TL, planDraftWrite(TL, [], ACCOUNT_BRANDS, TOWER_LIGHTS_ETSY_FIELDS));
    expect(j.answers[0]).toMatchObject({ big: "Refused", tone: "bad" });
    expect(j.calls).toEqual([]);
    expect(j.steps.every((s) => s.who === "Khaneil")).toBe(true);
  });
});
