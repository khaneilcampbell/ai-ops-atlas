import { describe, expect, it } from "vitest";
import { requestReadyMade, takeReadyMade } from "./readyMadeRequest";

describe("ready-made request", () => {
  it("hands the pick to the form once", () => {
    requestReadyMade("PASSION-001");
    expect(takeReadyMade()).toBe("PASSION-001");
    expect(takeReadyMade()).toBeNull();
  });
  it("keeps only the latest pick", () => {
    requestReadyMade("A");
    requestReadyMade("B");
    expect(takeReadyMade()).toBe("B");
  });
});
