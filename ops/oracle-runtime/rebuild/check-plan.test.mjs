import { describe, expect, it } from "vitest";
import { checkPlan } from "./check-plan.mjs";

const row = (address, actions, extra = {}) => ({ address, change: { actions }, ...extra });
const rebuild = [
  row("terraform_data.shape", ["delete", "create"]),
  row("oci_core_instance.runtime", ["create", "delete"], { action_reason: "replace_by_triggers" }),
  row("oci_identity_policy.runtime", ["update"]),
  row("oci_core_vcn.atlas", ["no-op"]),
  row("data.oci_core_images.ubuntu", ["read"]),
];

describe("Oracle rebuild plan check", () => {
  it("lets a plain rebuild through: new VM first, its marker and its own policy", () => {
    const r = checkPlan({ resource_changes: rebuild });
    expect(r).toMatchObject({ ok: true, problems: [] });
    expect(r.changes).toHaveLength(3);
  });

  it("refuses a plan that touches anything else, even an update", () => {
    for (const extra of [row("oci_core_vcn.atlas", ["update"]), row("oci_vault_secret.runtime_token", ["delete", "create"]), row("oci_budget_budget.atlas", ["delete"])]) {
      const r = checkPlan({ resource_changes: [...rebuild.filter((x) => x.address !== extra.address), extra] });
      expect(r.ok).toBe(false);
      expect(r.problems.join(" ")).toContain(extra.address);
    }
  });

  it("refuses when the VM would go first or would not be replaced", () => {
    const swap = (vm) => checkPlan({ resource_changes: rebuild.map((x) => (x.address === "oci_core_instance.runtime" ? vm : x)) });
    expect(swap(row("oci_core_instance.runtime", ["delete", "create"])).problems.join(" ")).toMatch(/before the new one/);
    expect(swap(row("oci_core_instance.runtime", ["update"])).ok).toBe(false);
    expect(checkPlan({ resource_changes: rebuild.filter((x) => x.address !== "oci_core_instance.runtime") }).problems.join(" ")).toMatch(/not replace the worker VM/);
  });

  it("refuses a plan it can't read", () => {
    expect(checkPlan({}).ok).toBe(false);
    expect(checkPlan(null).ok).toBe(false);
  });
});
