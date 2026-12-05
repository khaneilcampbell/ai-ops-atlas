import { describe, expect, it } from "vitest";
import { DEFAULT_CITY_LIFE, PACE_STAY, readCityLife } from "./citySettings";
import { workAvailability } from "./engine";

describe("city life settings", () => {
  it("reads saved settings safely, falling back to the defaults", () => {
    expect(readCityLife(null)).toEqual(DEFAULT_CITY_LIFE);
    expect(readCityLife({ pace: "busy", calm: true })).toEqual({ pace: "busy", calm: true });
    expect(readCityLife({ pace: "warp", calm: "yes" })).toEqual(DEFAULT_CITY_LIFE);
    expect(PACE_STAY.relaxed).toBeGreaterThan(PACE_STAY.normal);
    expect(PACE_STAY.busy).toBeLessThan(PACE_STAY.normal);
  });
});

describe("readiness and work availability", () => {
  const stay = { kind: "stay" as const, t0: 0, t1: 10, at: "park", activity: "relaxing" as const, phase: null, note: "" };
  it("a Paused or Unconfigured agent takes no work; Failed is still called, with a note", () => {
    expect(workAvailability(stay, false, { status: "Paused", reason: "Paused in the Agent Registry." }).status).toBe("not_ready");
    expect(workAvailability(stay, false, { status: "Unconfigured", reason: "Not set up yet." }).status).toBe("not_ready");
    const failed = workAvailability(stay, false, { status: "Failed", reason: "Its latest observed run failed." });
    expect(failed.status).toBe("available");
    expect(failed.reason).toContain("Failed");
    expect(workAvailability(stay, false, { status: "Available", reason: "" }).status).toBe("available");
    expect(workAvailability(stay, true).status).toBe("paused");
  });
});
