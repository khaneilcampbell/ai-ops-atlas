// Runs "Leila · Build a product test" (product-test.workflow.js) with mocked n8n inputs, and checks that the
// committed bundle is exactly what src/commerce/productTest.ts builds today, so n8n can't drift from the app.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BUNDLE_PATH, productTestBundle } from "./product-test.bundle.mjs";
import { ingestProblem } from "../../src/library/model";

const src = readFileSync(new URL("./product-test.workflow.js", import.meta.url), "utf8");
const bundle = readFileSync(BUNDLE_PATH, "utf8");
const BUILD_CODE = new Function("__PRODUCT_TEST__", `${src.slice(0, src.indexOf("const FIELDS")).replace(/^import .*$/m, "")}\nreturn BUILD_CODE;`)(bundle);

function run(nodes) {
  const $ = (n) => {
    if (!(n in nodes)) throw new Error(`Node ${n} has not run`);
    const items = [].concat(nodes[n]).map((json) => ({ json }));
    return { first: () => items[0], all: () => items };
  };
  return new Function("$", "$execution", "$workflow", BUILD_CODE)($, { id: "999" }, { id: "wf" })[0].json;
}

// Sanitized: made-up numbers; the one real link is Etsy's public fees page that economics.ts already cites.
const planText = "# Validation plan\n\n**Problem:** Night planners are dull\n\n**Test:** waitlist page on Etsy for 10 days, budget $0\n\n**Success:** Waitlist signups, at least 10\n\nDecision pending\n";
const plan = { statusCode: 200, body: { items: [{ outputId: "out_val", version: 3, text: planText }] } };
const form = (over = {}) => ({
  "Test code (like PT-001)": "pt-001", "Practice run?": "No, a real proposal", Initiative: "passion-product-001", "Objective code (like BJR-001)": "bjr-001",
  "Product title": "Night desk planner", "Buyer-facing text": "a printable weekly planner", Audience: "people who plan at night", "Product type": "doc", "Needs inventory?": "No",
  "What the test saw (number)": "14", Decision: "Go",
  "Evidence (one per line: observed|quoted|estimate|assumption | what was seen | https link or none | YYYY-MM-DD)": "observed | 14 waitlist signups in 10 days | https://etsy.com/legal/fees | 2027-01-12\nassumption | Buyers want a dark theme | none | 2027-01-12",
  "Price (USD)": "7", "Production cost per sale (USD)": "0", Channel: "Etsy", Days: "14", "Test budget (USD)": "0.2", "Success: verified paid orders": "2", "Stop rule": "End early on a policy or IP problem",
  ...over,
});

describe("Leila · Build a product test (n8n draft)", () => {
  it("ships the same code that src/commerce/productTest.ts builds today", async () => {
    expect(bundle).toBe(await productTestBundle());
  });

  it("builds a ready packet from Leila's plan and Khaneil's go, saved for approval and nowhere else", () => {
    const out = run({ "Khaneil records the test result": form(), "Read validation plan": plan });
    expect(out.ok).toBe(true);
    expect(out.blockers).toEqual([]);
    expect(out.ready).toBe(true);
    expect(ingestProblem(out.body)).toBeNull();
    expect(out.body.source).toMatchObject({ agent: "benjaire-product-lab", goal: "BJR-001", task: "product-test", via: "n8n", execution: "product-test-999" });
    const art = out.body.artifacts[0];
    expect(art).toMatchObject({ outputKey: "benjaire-product-lab:product-test", requiresApproval: true });
    expect(art.text).toContain("at least 2 verified paid orders on Etsy within 14 days");
    expect(art.text).toContain("only after Khaneil approves this packet");
    expect(out.handoff).toMatchObject({ action: "propose", product_type: "doc", price_usd: 7 });
  });

  it("reads the success rule from Leila's plan, so a result under her threshold blocks", () => {
    const out = run({ "Khaneil records the test result": form({ "What the test saw (number)": "6" }), "Read validation plan": plan });
    expect(out.ready).toBe(false);
    expect(out.blockers.join(" ")).toMatch(/below|threshold/i);
    expect(out.handoff).toBeNull();
  });

  it("treats demand as unverified when Leila's plan can't be read", () => {
    const out = run({ "Khaneil records the test result": form(), "Read validation plan": { statusCode: 401, body: {} } });
    expect(out.ready).toBe(false);
    expect(out.body.artifacts[0].text).toContain("could not be read (HTTP 401)");
  });

  it("never proposes a practice run to the shop, and waits for Khaneil's decision", () => {
    const practice = run({ "Khaneil records the test result": form({ "Practice run?": "Yes, practice only" }), "Read validation plan": plan });
    expect(practice.provenance).toBe("test");
    expect(practice.handoff).toBeNull();
    const notYet = run({ "Khaneil records the test result": form({ Decision: "Not yet" }), "Read validation plan": plan });
    expect(notYet.ready).toBe(false);
  });

  it("refuses a zero price before building anything", () => {
    expect(run({ "Khaneil records the test result": form({ "Price (USD)": "" }), "Read validation plan": plan })).toEqual({ ok: false, error: "Price must be above zero." });
  });

  it("has no model call, publish step, email or schedule", () => {
    expect(src).not.toMatch(/anthropic|openai|scheduleTrigger|emailSend|gmail|Product Lab hand-off'\)|ABtXhTwIRF9FkNGv/i);
    expect(src).toContain("authentication: 'n8nUserAuth'");
  });
});
