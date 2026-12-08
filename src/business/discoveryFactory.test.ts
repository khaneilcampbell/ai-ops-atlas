import { describe, expect, it } from "vitest";
import {
  approvedConcepts,
  briefFor,
  COMMERCIAL_CRITERIA,
  commercialScorecard,
  evidencedOpportunities,
  FACTORY_STAGES,
  factoryView,
  founderReview,
  researchEvidence,
  type ProductBrief,
} from "./discoveryFactory";
import { moveProduct, productFromBrief } from "./products";
import { observeKpi, objectiveById } from "./objectives";
import { PRODUCT_LAB_AGENT, scoreTotal } from "../reports/productLab";
import type { Actor } from "../tasks/types";
import type { ProductOpportunity } from "./types";

const KHANEIL: Actor = { kind: "person", id: "khaneil", name: "Khaneil" };
const AGENT: Actor = { kind: "agent", id: "benjaire-product-lab", name: "Leila Haddad" };
const AT = "2026-12-04T15:00:00.000Z";

const row = (idea: string, n: number) => {
  const r = { demand: n, gap: n, fit: n, margin: n, validate: n, synergy: n };
  return { idea, ...r, total: scoreTotal(r) };
};
const body = {
  agent: PRODUCT_LAB_AGENT,
  at: "2026-12-01T09:00:00.000Z",
  month: "2026-12",
  topic: "Travel tech",
  model: "test",
  status: "hypothesis" as const,
  evidence: ["Forum threads complain that travel chargers overheat"],
  top: { title: "Cool travel charger", pillar: "consumer_tech" as const, offer: "A 65 W travel charger that stays cool", risk: "Crowded category" },
  runners_up: [{ title: "Cable organiser", pillar: "lifestyle" as const, offer: "o", risk: "r" }, { title: "Desk mat", pillar: "lifestyle" as const, offer: "o", risk: "r" }],
  scorecard: [row("Cool travel charger", 4), row("Cable organiser", 3), row("Desk mat", 2)],
  sources: [{ label: "Forum", url: "https://example.com/thread" }],
  plan: ["w1", "w2", "w3", "w4"],
  metrics: ["signups"],
  change_since_last_month: "",
  notion_url: null,
};
const REPORT = { id: 7, at: body.at, body } as never;

function fromBrief(): ProductOpportunity {
  const r = productFromBrief(REPORT, [], KHANEIL, AT);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
function move(p: ProductOpportunity, to: ProductOpportunity["stage"], actor = KHANEIL, at = AT): ProductOpportunity {
  const r = moveProduct(p, to, actor, at);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
const brief = (): ProductBrief => briefFor({ researchReportId: 7 }, [REPORT])!;

describe("discovery factory stages", () => {
  it("lists the program's twelve stages, each with acceptance checks, on the existing lifecycle", () => {
    expect(FACTORY_STAGES.map((s) => s.label)).toEqual([
      "Opportunity discovered",
      "Research pending",
      "Research completed",
      "Commercial evaluation",
      "Product concept",
      "Founder review",
      "Approved for development",
      "Development",
      "Launch readiness",
      "Founder launch approval",
      "Published",
      "Performance review",
    ]);
    expect(FACTORY_STAGES.every((s) => s.checks.length > 0)).toBe(true);
  });

  it("a product from a brief has finished research and needs evaluating next", () => {
    const v = factoryView(fromBrief(), brief());
    expect(v.current?.id).toBe("research_completed");
    expect(v.next?.stage.id).toBe("commercial_evaluation");
    expect(v.next?.missing).toEqual(["Khaneil moved it to Evaluate", "Target customer named", "Competitors listed"]);
  });

  it("a hand-made product without a brief waits for research", () => {
    const p = { ...fromBrief(), researchReportId: undefined };
    expect(factoryView(p, null).current?.id).toBe("discovered");
  });

  it("stages pass in order: a later check met early doesn't skip an earlier stage", () => {
    const p = { ...fromBrief(), requirements: ["USB-C PD"], competitors: [] };
    const v = factoryView(p, brief());
    expect(v.stages.find((s) => s.stage.id === "product_concept")!.done).toBe(false);
  });

  it("reaches founder review once Khaneil evaluated it and the concept is complete", () => {
    let p = { ...fromBrief(), targetCustomer: "Frequent flyers", competitors: ["Anker"], requirements: ["65 W", "Thermal test"] };
    p = move(p, "evaluate");
    expect(founderReview(p, brief()).ready).toBe(true);
    p = move(p, "approve");
    expect(factoryView(p, brief()).current?.id).toBe("founder_review");
    expect(factoryView(move(p, "build"), brief()).current?.id).toBe("approved_for_development");
  });
});

describe("research evidence and scorecard", () => {
  it("shows what the brief holds and what its format lacks", () => {
    const e = researchEvidence(brief());
    expect(e.find((x) => x.label === "Retrieval dates")).toMatchObject({ present: true, detail: "Retrieved by the run on 2026-12-01" });
    expect(e.find((x) => x.label === "Contradictory evidence")!.present).toBe(false);
    expect(e.find((x) => x.label === "Confidence")!.detail).toBe("Hypothesis: not validated");
    expect(researchEvidence(null)).toHaveLength(1);
  });

  it("labels agent scores as estimates and leaves the rest unknown, never zero", () => {
    const card = commercialScorecard(fromBrief(), brief());
    expect(Object.keys(card)).toEqual([...COMMERCIAL_CRITERIA]);
    expect(card["Evidence of demand"]).toMatchObject({ kind: "estimate", text: "4 of 5" });
    expect(card["Supplier availability"].kind).toBe("unknown");
    expect(card["Product complexity"].kind).toBe("unknown");
    expect(commercialScorecard({ ...fromBrief(), mvpHours: 40 }, brief())["Time to commercialization"]).toMatchObject({ kind: "person", text: "40 hours to a first version" });
    for (const v of Object.values(commercialScorecard(fromBrief(), null))) expect(v.kind).toBe("unknown");
  });

  it("calls demand validated only when the brief is validated with evidence", () => {
    const validated = { ...brief(), status: "validated" as const };
    expect(commercialScorecard(fromBrief(), validated)["Evidence of demand"]).toMatchObject({ text: "4 of 5, validated" });
  });

  it("ignores a report that isn't a Product Lab brief", () => {
    expect(briefFor({ researchReportId: 7 }, [{ id: 7, at: AT, body: { agent: "other" } } as never])).toBeNull();
    expect(briefFor({ researchReportId: undefined }, [REPORT])).toBeNull();
  });
});

describe("objective measures from products", () => {
  it("counts researched opportunities Khaneil evaluated since activation (BJR-003)", () => {
    const evaluated = move({ ...fromBrief(), targetCustomer: "Flyers" }, "evaluate", KHANEIL, "2026-12-05T10:00:00Z");
    const test = { ...evaluated, provenance: "test" as const };
    const handMade = { ...evaluated, researchReportId: undefined };
    expect(evidencedOpportunities([evaluated, test, handMade, fromBrief()], "2026-12-04")).toHaveLength(1);
    expect(evidencedOpportunities([evaluated], "2026-12-06")).toHaveLength(0);
    const o = { ...objectiveById("BJR-003")!, status: "active" as const };
    expect(observeKpi(o, { sales: [], products: [evaluated] }, "2026-12-04", AT)).toMatchObject({ kind: "observed", value: 1 });
    expect(observeKpi(o, { sales: [] }, "2026-12-04", AT).kind).toBe("unknown");
  });

  it("counts concepts Khaneil approved for development (BJR-004), never an agent's", () => {
    let p = { ...fromBrief(), targetCustomer: "Flyers", requirements: ["65 W"] };
    p = move(move(p, "evaluate"), "approve");
    const built = move(p, "build");
    expect(approvedConcepts([built], null)).toHaveLength(1);
    expect(moveProduct(p, "build", AGENT, AT).ok).toBe(false);
    const o = { ...objectiveById("BJR-004")!, status: "active" as const };
    expect(observeKpi(o, { sales: [], products: [p] }, null, AT).kind).toBe("unknown");
  });
});
