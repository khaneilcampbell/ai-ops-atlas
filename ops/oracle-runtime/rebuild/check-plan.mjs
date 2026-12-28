// Checks the Terraform plan of an Oracle worker rebuild before it is applied (.github/workflows/oracle-rebuild.yml).
// A rebuild may only replace the worker VM (new one first), replace the terraform_data marker that triggers it, and
// update the VM's own access policy, which names the VM. Anything else in the plan stops the rebuild before Apply.
// Usage: node check-plan.mjs plan.json   (the plan in `terraform show -json` form, from Resource Manager)
import { readFileSync } from "node:fs";

/** What a rebuild may do to each resource. Every other resource must be left as it is. */
export const ALLOWED = {
  "oci_core_instance.runtime": ["create", "delete"],
  "terraform_data.shape": ["create", "delete"],
  "oci_identity_policy.runtime": ["update"],
};

const same = (a, b) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

/** Returns { ok, problems, changes } for a parsed plan. */
export function checkPlan(plan) {
  const problems = [];
  const changes = [];
  const rows = Array.isArray(plan?.resource_changes) ? plan.resource_changes : null;
  if (!rows) return { ok: false, problems: ["The plan has no resource_changes list."], changes };
  for (const r of rows) {
    const actions = r?.change?.actions ?? [];
    if (actions.every((a) => a === "no-op" || a === "read")) continue;
    changes.push(`${r.address}: ${actions.join("+")}`);
    const allowed = ALLOWED[r.address];
    if (!allowed || !same(actions, allowed)) problems.push(`${r.address} would ${actions.join(" and ")}; a rebuild may not.`);
  }
  const vm = rows.find((r) => r?.address === "oci_core_instance.runtime");
  if (!vm || !same(vm.change?.actions ?? [], ALLOWED["oci_core_instance.runtime"])) problems.push("The plan does not replace the worker VM, so this would not be a rebuild.");
  // create_before_destroy: the new VM must start before the old one is removed.
  if (vm && (vm.change?.actions ?? [])[0] !== "create") problems.push("The plan would remove the old VM before the new one exists.");
  return { ok: problems.length === 0, problems, changes };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = checkPlan(JSON.parse(readFileSync(process.argv[2], "utf8")));
  for (const c of result.changes) console.log(`change: ${c}`);
  for (const p of result.problems) console.error(`refused: ${p}`);
  process.exit(result.ok ? 0 : 1);
}
