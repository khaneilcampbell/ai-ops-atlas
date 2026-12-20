import { describe, expect, it } from "vitest";
import { ESSENTIAL_ROLES } from "../catalog/essentialRoles";
import { DEPARTMENT_IDS, parseCharterWording, parseRegistry, registryGaps } from "./foundation";

describe("strategic foundation inputs (migration 0016)", () => {
  it("uses the Team view's departments as the one department list", () => {
    expect([...DEPARTMENT_IDS]).toEqual(ESSENTIAL_ROLES.map((r) => r.id));
  });

  it("checks registry fields strictly", () => {
    expect(parseRegistry({})).toMatchObject({ ok: false });
    expect(parseRegistry({ owner: "x" })).toMatchObject({ ok: false });
    expect(parseRegistry({ reviewCadence: "daily" })).toMatchObject({ ok: false });
    expect(parseRegistry({ risks: [{ risk: "" }] })).toMatchObject({ ok: false });
    expect(parseRegistry({ rationale: "  a   reason ", reviewCadence: null })).toEqual({ ok: true, value: { rationale: "a reason", reviewCadence: null } });
  });

  it("checks charter wording against the charter's pillars", () => {
    expect(parseCharterWording({ mission: "m", pillarDetails: { "personal-freedom": "time" } })).toEqual({ ok: true, value: { mission: "m", pillarDetails: { "personal-freedom": "time" } } });
    expect(parseCharterWording({ mission: "m", pillarDetails: { other: "x" } })).toMatchObject({ ok: false });
    expect(parseCharterWording({ mission: "x".repeat(1001) })).toMatchObject({ ok: false });
  });

  it("names what a goal still needs instead of guessing it", () => {
    expect(registryGaps({ metric_unit: "count", target_value: "3" })).toEqual(["target date", "rationale", "responsible department", "review cadence"]);
  });
});
