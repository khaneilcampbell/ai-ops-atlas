import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Guards the Oracle stack's promises: Always Free only, nothing reachable from the internet, no key values
// in the repo, least-privilege access. Never loosen these to get green (CLAUDE.md, AGDC-001 permissions).
const dir = new URL("./", import.meta.url);
const read = (p) => readFileSync(new URL(p, dir), "utf8");
const main = read("stack/main.tf");
const vars = read("stack/variables.tf");
const init = read("stack/cloud-init.yaml");
const compose = read("compose.yaml");
const all = [main, vars, init, compose, read("host/fetch-secrets.sh"), read("host/atlas-runtime.service")].join("\n");

const resources = [...main.matchAll(/^resource "([a-z_]+)"/gm)].map((m) => m[1]);

describe("Oracle runtime stack", () => {
  it("creates only resource types on Oracle's Always Free list", () => {
    const free = new Set([
      "oci_identity_compartment", "oci_core_vcn", "oci_core_internet_gateway", "oci_core_route_table", "oci_core_security_list",
      "oci_core_subnet", "oci_core_network_security_group", "oci_core_network_security_group_security_rule", "oci_bastion_bastion",
      "oci_kms_vault", "oci_kms_key", "oci_vault_secret", "oci_objectstorage_bucket", "oci_core_instance", "oci_identity_policy",
      "oci_budget_budget", "oci_budget_alert_rule",
    ]);
    expect(resources.filter((r) => !free.has(r))).toEqual([]);
    expect(main).not.toMatch(/oci_core_nat_gateway|oci_load_balancer|oci_core_volume"|oci_database/);
  });

  it("uses one VM on an Always Free shape only, inside 2 OCPUs, 12 GB and 200 GB", () => {
    expect(resources.filter((r) => r === "oci_core_instance")).toHaveLength(1);
    expect(main).toMatch(/shape\s+= var\.shape/);
    expect(vars).toMatch(/contains\(\["VM\.Standard\.E2\.1\.Micro", "VM\.Standard\.A1\.Flex"\], var\.shape\)/);
    const shapes = new Set([...`${main}\n${vars}`.matchAll(/VM\.Standard\.[A-Za-z0-9.]*[A-Za-z0-9]/g)].map((m) => m[0]));
    expect([...shapes].sort()).toEqual(["VM.Standard.A1.Flex", "VM.Standard.E2.1.Micro"]);
    expect(vars).toMatch(/var\.ocpus <= 2/);
    expect(vars).toMatch(/var\.memory_gb <= 12/);
    expect(vars).toMatch(/var\.boot_volume_gb <= 200/);
    expect(main).toMatch(/vault_type\s+= "DEFAULT"/);
  });

  it("sizes the 1 GB Micro VM down: one job, a small container and swap", () => {
    expect(main).toMatch(/worker_concurrency = local\.is_micro \? 1 :/);
    expect(main).toMatch(/worker_mem_limit\s+= local\.is_micro \? "640m" : "4g"/);
    expect(main).toMatch(/for_each = local\.is_micro \? \[\] : \[1\]/); // no shape_config on the fixed Micro shape
    expect(init).toMatch(/ATLAS_WORKER_MEM_LIMIT=\$\{worker_mem_limit\}/);
    expect(init).toMatch(/mkswap \/swapfile/);
    expect(compose).toMatch(/mem_limit: \$\{ATLAS_WORKER_MEM_LIMIT:-4g\}/);
    expect(read("host/atlas-runtime.service")).toMatch(/EnvironmentFile=-\/etc\/atlas\/runtime\.conf/);
  });

  it("opens no port to the internet; SSH only from the Bastion subnet", () => {
    const ingress = [...main.matchAll(/(ingress_security_rules \{[\s\S]*?\n {2}\}|direction\s+= "INGRESS"[\s\S]*?\n\})/g)].map((m) => m[0]);
    expect(ingress.length).toBeGreaterThan(0);
    for (const rule of ingress) {
      expect(rule).toMatch(/source\s+= "10\.20\.9\.0\/24"/);
      expect(rule).not.toMatch(/0\.0\.0\.0\/0/);
    }
    expect(main).toMatch(/prohibit_public_ip_on_vnic = true/); // bastion subnet
    expect(compose).not.toMatch(/^\s*ports:/m);
    expect(compose).not.toMatch(/docker\.sock/);
  });

  it("keeps the backup bucket private and off atlas-key, so no service grant is needed", () => {
    const bucket = main.match(/resource "oci_objectstorage_bucket" "backups" \{([\s\S]*?)\n\}/)[1];
    expect(bucket).toMatch(/access_type\s+= "NoPublicAccess"/);
    expect(bucket).not.toMatch(/kms_key_id/);
    expect(main).not.toMatch(/Allow service/);
  });

  it("grants the VM access to its own secret, key and bucket only", () => {
    const statements = main.match(/statements = \[([\s\S]*?)\n {2}\]/)[1].split("\n").filter((l) => l.includes("Allow"));
    expect(statements).toHaveLength(3);
    for (const s of statements) {
      expect(s).toContain("request.principal.id = '${oci_core_instance.runtime.id}'");
      expect(s).not.toMatch(/manage all-resources|in tenancy|instance-family|virtual-network-family|usage-budgets|users|groups|policies/);
    }
  });

  it("guards the $0 budget and keeps every key value out of the repo", () => {
    expect(main).toMatch(/resource "oci_budget_alert_rule"[\s\S]*threshold\s+= 1\b/);
    expect(main).toMatch(/ignore_changes = \[secret_content\]/);
    expect(read("host/fetch-secrets.sh")).toContain("replace-me-in-the-oracle-console");
    expect(all).not.toMatch(/BEGIN (RSA |OPENSSH )?PRIVATE KEY|sk-ant-|ghp_[A-Za-z0-9]{20}/);
  });

  it("starts at two jobs at a time at most", () => {
    expect(vars).toMatch(/var\.worker_concurrency <= 2/);
  });
});
