import { describe, expect, it } from "vitest";
import { requestStrategyGoal, takeRequestedGoal, takeRequestedPage } from "../views/strategy/openPage";
import { clearLibraryRequest, libraryRequestedDocument, requestLibraryDocument } from "../library/client";

// ATLAS-UX-004B: a search result opens the page that owns the record, at that record.
describe("search result targets", () => {
  it("opens Compass on Objectives and lands on the one goal, once", () => {
    requestStrategyGoal("BJR-002");
    expect(takeRequestedPage()).toBe("Objectives");
    expect(takeRequestedGoal("LS-001")).toBe(false);
    expect(takeRequestedGoal("BJR-002")).toBe(true);
    expect(takeRequestedGoal("BJR-002")).toBe(false);
  });

  it("asks the Library page for one document without opening the map's drawer", () => {
    const before = libraryRequestedDocument().n;
    requestLibraryDocument("not-an-output-id");
    expect(libraryRequestedDocument().n).toBe(before);
    requestLibraryDocument("out_0123456789abcdef0123");
    expect(libraryRequestedDocument()).toEqual({ id: "out_0123456789abcdef0123", n: before + 1 });
    clearLibraryRequest();
    expect(libraryRequestedDocument().id).toBe("");
  });
});
