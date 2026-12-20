import { describe, expect, it } from "vitest";
import { proposedFields } from "./records";

describe("proposedFields", () => {
  it("lists a fact change's fields", () => {
    expect(proposedFields({ payload: { fields: { status: "done", note: null }, baseVersion: 3 } })).toEqual([["status", "done"], ["note", null]]);
  });
  it("returns null for approvals whose payload is not a field change (Task Center crash, Dec 13)", () => {
    expect(proposedFields({ payload: { decision: { code: "DEC-001", version: 1 } } })).toBeNull();
    expect(proposedFields({ payload: { mission: { id: "m1" } } })).toBeNull();
    expect(proposedFields({ payload: null })).toBeNull();
    expect(proposedFields({ payload: { fields: null } })).toBeNull();
  });
});
