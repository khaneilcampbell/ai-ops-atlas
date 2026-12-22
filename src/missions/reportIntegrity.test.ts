import { describe, expect, it } from "vitest";
import { deliverableSections, noGoCandidates, noGoContradictions } from "./reportIntegrity";
import { DELIVERABLES } from "./templates";

const heads = (keys: string[]) => keys.map((key) => ({ key, label: DELIVERABLES[key]?.label ?? key }));

describe("deliverableSections", () => {
  const keys = ["unit-economics", "break-even-analysis"];

  it("splits a report along headings that name each deliverable, keeping shared inputs on top", () => {
    const report = [
      "Sources: Etsy fees [S1].",
      "",
      `## ${DELIVERABLES["unit-economics"].label}`,
      "Workflow pack: price $19.00, net $16.00 a sale.",
      "",
      "## Break-even analysis",
      "Workflow pack breaks even at 1 sale ($0.20 start-up).",
    ].join("\n");
    const s = deliverableSections(report, heads(keys))!;
    expect(Object.keys(s).sort()).toEqual([...keys].sort());
    expect(s["unit-economics"]).toContain("net $16.00");
    expect(s["unit-economics"]).not.toContain("breaks even");
    expect(s["break-even-analysis"]).toContain("breaks even");
    expect(s["break-even-analysis"]).toContain("Etsy fees [S1]");
    expect(s["unit-economics"]).not.toEqual(s["break-even-analysis"]);
  });

  it("accepts key-style and colon headings", () => {
    const report = "[unit-economics]\nNet $16.00 a sale on a $19.00 price.\nBreak-even analysis:\nOne sale covers the $0.20 listing fee.";
    expect(deliverableSections(report, heads(keys))).not.toBeNull();
  });

  it("files nothing split when any promised deliverable has no section of its own (ATLAS-008's costing)", () => {
    const atlas008 = "Computed by Atlas from the inputs below (code, not the model):\nNiche automation workflow template pack (Etsy): price $19.00, net $16.00 a sale. Break-even 1 sale.";
    expect(deliverableSections(atlas008, heads(keys))).toBeNull();
    expect(deliverableSections("## Unit economics\nNet $16.00 a sale on a $19.00 price.", heads(keys))).toBeNull();
  });

  it("refuses an empty section and a single deliverable", () => {
    expect(deliverableSections("## Product pricing and unit economics\n\n## Break-even analysis\nOne sale covers the listing fee.", heads(keys))).toBeNull();
    expect(deliverableSections("## Break-even analysis\nOne sale covers it.", heads(["break-even-analysis"]))).toBeNull();
  });
});

describe("noGoContradictions", () => {
  // ATLAS-008, Dec 18: Andre's ranking, then Claire's final recommendation (real wording, shortened).
  const ranking = {
    task_key: "viability",
    agent_id: "benjaire-ops-monitor",
    summary: "Recommendation: no unconditional go. I rank the candidates 1) workflow pack: conditional GO, 2) creator media kit: NO-GO for now, 3) stream overlays: NO-GO.",
  };

  it("reads the NO-GO candidates", () => {
    expect(noGoCandidates(ranking.summary)).toEqual(["creator media kit", "stream overlays"]);
  });

  it("flags ATLAS-008's final pick of the media kit", () => {
    const claire = "Recommendation: run one test of the creator media-kit template (upstream price $12), only if Khaneil approves each step.";
    const out = noGoContradictions(claire, [ranking]);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain("creator media kit");
    expect(out[0]).toContain("viability");
  });

  it("reads the final ATLAS-008 ranking's comma style, and passes Claire's pick, which agrees with it", () => {
    // The last viability version (Dec 18 13:22) moved the media kit to first; Claire followed it.
    const final = { task_key: "viability", agent_id: "benjaire-ops-monitor", summary: "My ranking: (1) creator media-kit template, conditional go; (2) generic stream overlay pack, conditional go, second place; (3) automation workflow template pack on Etsy at $19, no-go for now." };
    expect(noGoCandidates(final.summary)).toEqual(["automation workflow template pack on etsy at 19"]);
    expect(noGoContradictions("Recommendation: run one test of the creator media-kit template (upstream price $12).", [final])).toEqual([]);
    expect(noGoContradictions("Recommendation: list the automation workflow pack at $19.", [final])).toHaveLength(1);
  });

  it("passes a pick that agrees with the ranking", () => {
    expect(noGoContradictions("Recommendation: test the $19 niche automation workflow pack on Etsy.", [ranking])).toEqual([]);
  });

  it("passes an override that says why", () => {
    const why = "Recommendation: test the creator media kit despite Andre's NO-GO, because it needs no new assets and costs $0.20.";
    expect(noGoContradictions(why, [ranking])).toEqual([]);
  });

  it("ignores candidates mentioned outside the recommendation", () => {
    expect(noGoContradictions("The creator media kit was ruled out earlier. Recommendation: test the workflow pack.", [ranking])).toEqual([]);
  });
});
