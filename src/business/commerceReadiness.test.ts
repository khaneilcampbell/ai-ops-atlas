import { describe, expect, it } from "vitest";
import { COMMERCE_STEPS, commerceReadiness, needsReadiness, stepCheck, type AgentObservation } from "./commerceReadiness";
import { draftProduct, moveProduct, addListingVersion, approveListing } from "./products";
import type { Actor } from "../tasks/types";
import type { ProductOpportunity } from "./types";
import { readFileSync, readdirSync } from "node:fs";

const KHANEIL: Actor = { kind: "person", id: "khaneil", name: "Khaneil" };
const AT = "2026-12-04T15:00:00.000Z";
const ok = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
function built(): ProductOpportunity {
  let p = ok(draftProduct({ title: "Flow CRM Bridge", targetCustomer: "Small agencies", pricingHypothesis: "$49", provenance: "real", source: "Test" }, [], KHANEIL, AT));
  p = { ...p, requirements: ["Sync contacts"] };
  p = ok(moveProduct(ok(moveProduct(p, "evaluate", KHANEIL, AT)), "approve", KHANEIL, AT));
  return ok(moveProduct(p, "build", KHANEIL, AT));
}
const healthy = (id: string): AgentObservation => ({ name: id, state: "ok", detail: "" });

describe("commerce readiness", () => {
  it("fails the product checks until the listing is priced and approved", () => {
    const p = built();
    const r = commerceReadiness(p, healthy);
    expect(r.product.filter((c) => c.state === "fail").map((c) => c.label)).toEqual(["Listing priced", "Listing approved"]);
    const listed = ok(approveListing(ok(addListingVersion(p, "Syncs contacts", "49", "USD", KHANEIL, AT)), KHANEIL, AT));
    expect(commerceReadiness(listed, healthy).product.every((c) => c.state === "pass")).toBe(true);
  });

  it("never calls the lifecycle ready while refunds have no workflow", () => {
    const listed = ok(approveListing(ok(addListingVersion(built(), "d", "49", "USD", KHANEIL, AT)), KHANEIL, AT));
    const r = commerceReadiness(listed, healthy);
    expect(r.operations.find((c) => c.label === "Refund handling")).toMatchObject({ state: "unverified" });
    expect(r.ready).toBe(false);
    expect(r.passed).toBe(r.total - 1);
  });

  it("a step fails when any of its workflows fails or goes silent, and is unverified without a run", () => {
    const delivery = COMMERCE_STEPS.find((s) => s.label === "Order delivery")!;
    const obs = (state: "ok" | "failing" | "silent" | "unknown" | "not-running") => (id: string): AgentObservation => ({ name: id, state: id === "order-delivery" ? state : "ok", detail: "" });
    expect(stepCheck(delivery, obs("failing")).state).toBe("fail");
    expect(stepCheck(delivery, obs("silent")).state).toBe("fail");
    expect(stepCheck(delivery, obs("unknown")).state).toBe("unverified");
    expect(stepCheck(delivery, obs("not-running")).state).toBe("unverified");
    expect(stepCheck(delivery, () => null)).toMatchObject({ state: "unverified" });
  });

  it("only products on their way to launch need it", () => {
    expect(needsReadiness({ stage: "build" })).toBe(true);
    expect(needsReadiness({ stage: "research" })).toBe(false);
    expect(needsReadiness({ stage: "measure" })).toBe(false);
  });

  it("names only agents that are in the catalog and not retired", () => {
    const dir = new URL("../../catalog/", import.meta.url);
    const text = readdirSync(dir).filter((f) => f.endsWith(".yaml")).map((f) => readFileSync(new URL(f, dir), "utf8")).join("\n");
    for (const id of new Set(COMMERCE_STEPS.flatMap((s) => s.agents))) {
      const at = text.indexOf(`  - id: ${id}\n`);
      expect(at, id).toBeGreaterThan(-1);
      const block = text.slice(at, text.indexOf("\n  - id: ", at + 5));
      expect(block, id).not.toMatch(/\n {4}status: retired/);
    }
  });
});
