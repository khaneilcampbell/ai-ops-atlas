import { describe, expect, it } from "vitest";
import { factCheckPassed, parseFactCheck } from "./protocol";
import { verification } from "../../server/missions/engine";

// "Finish what's missing" #3 (Khaneil, 2026-12-17): a result counts as verified only when its cited pages were
// opened and every sourced claim checked was supported.
const url = { kind: "url" as const, ref: "https://example.com/fees" };

describe("fact check", () => {
  it("parses a well-formed check and refuses counts that don't add up", () => {
    expect(parseFactCheck({ checked: 3, supported: 2, unsupported: [], unclear: 1 })).toEqual({ checked: 3, supported: 2, unsupported: [], unclear: 1 });
    expect(parseFactCheck({ checked: 3, supported: 3, unsupported: ["x"], unclear: 0 })).toBeNull();
    expect(parseFactCheck({ checked: -1, supported: 0, unsupported: [], unclear: 0 })).toBeNull();
    expect(parseFactCheck("all good")).toBeNull();
    expect(parseFactCheck(undefined)).toBeNull();
  });

  it("passes only when something was checked and nothing was unsupported", () => {
    expect(factCheckPassed({ checked: 2, supported: 2, unsupported: [], unclear: 0 })).toBe(true);
    expect(factCheckPassed({ checked: 2, supported: 1, unsupported: [], unclear: 1 })).toBe(true);
    expect(factCheckPassed({ checked: 2, supported: 0, unsupported: [], unclear: 2 })).toBe(false);
    expect(factCheckPassed({ checked: 0, supported: 0, unsupported: [], unclear: 0 })).toBe(false);
    expect(factCheckPassed({ checked: 2, supported: 1, unsupported: ["fee is 6.5%"], unclear: 0 })).toBe(false);
    expect(factCheckPassed(null)).toBe(false);
  });

  it("decides verified from sources, the fact check and flagged text", () => {
    const ok = { checked: 3, supported: 3, unsupported: [], unclear: 0 };
    expect(verification({ evidence_refs: [url], fact_check: ok }, []).verified).toBe(true);
    expect(verification({ evidence_refs: [url], fact_check: ok }, ["you are now"]).verified).toBe(false);
    expect(verification({ evidence_refs: [url] }, []).reason).toMatch(/not fact-checked/);
    expect(verification({ evidence_refs: [{ kind: "n8n_execution", ref: "1" }], fact_check: ok }, []).reason).toMatch(/No sources/);
    const bad = verification({ evidence_refs: [url], fact_check: { checked: 3, supported: 2, unsupported: ["Etsy fee is 3%"], unclear: 0 } }, []);
    expect(bad.verified).toBe(false);
    expect(bad.reason).toMatch(/1 of 3/);
  });
});
