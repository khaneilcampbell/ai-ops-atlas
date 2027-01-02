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
      "terraform_data", // Terraform's own bookkeeping, nothing in Oracle: it records the shape so a change replaces the VM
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
    // The image is built while the service starts; the crew image takes minutes on a Micro, past systemd's 90 s default.
    expect(read("host/atlas-runtime.service")).toMatch(/^TimeoutStartSec=infinity$/m);
  });

  it("builds every worker image with the commit and time it came from, so a heartbeat names the deployed build", () => {
    const service = read("host/atlas-runtime.service");
    expect(service).toMatch(/^ExecStartPre=\/bin\/sh \/opt\/atlas\/src\/ops\/oracle-runtime\/host\/prepare-image\.sh$/m);
    const prep = read("host/prepare-image.sh");
    expect(prep).toContain('export ATLAS_BUILD_COMMIT="$(git -C "$src" rev-parse HEAD)"');
    expect(prep).toContain('export ATLAS_BUILD_TIME="$(date -u +%Y%m%dT%H%MZ)"');
    // Always ends in the local build when no matching ready-made image is there.
    expect(prep.trim().split("\n").pop()).toBe("exec /usr/bin/docker compose -f compose.yaml build --pull");
    // The run-time identity is the VM's own clone, whichever image is used.
    expect(prep).toMatch(/> \/run\/atlas\/build\.env/);
    expect(compose).toMatch(/env_file: \[\/run\/atlas\/worker\.env, \/run\/atlas\/build\.env\]/);
    // The image is built from the same folder cloud-init cloned, which nothing pulls afterwards.
    expect(init).toMatch(/git clone --quiet \$ATLAS_REPO \/opt\/atlas\/src/);
    expect(init).not.toMatch(/git -C \/opt\/atlas\/src (pull|fetch)/);
    expect(compose.match(/ATLAS_BUILD_COMMIT: \$\{ATLAS_BUILD_COMMIT:-unknown\}/g)).toHaveLength(2);
    for (const file of ["Dockerfile", "Dockerfile.crew", "Dockerfile.browser"]) {
      const df = read(`worker/${file}`);
      expect(df).toMatch(/ARG ATLAS_BUILD_COMMIT=unknown\nARG ATLAS_BUILD_TIME=unknown\nENV ATLAS_BUILD_COMMIT=\$ATLAS_BUILD_COMMIT/);
      // Declared after the last COPY/RUN, so a new commit never reinstalls CrewAI on the Micro.
      expect(df.slice(df.indexOf("ARG ATLAS_BUILD_COMMIT"))).not.toMatch(/^(RUN|COPY) /m);
    }
  });

  it("moves between shapes by building the new VM before removing the old one", () => {
    const vm = main.match(/resource "oci_core_instance" "runtime" \{([\s\S]*?)\n\}/)[1];
    expect(vm).toMatch(/create_before_destroy = true/);
    expect(vm).toMatch(/replace_triggered_by\s+= \[terraform_data\.shape\]/);
    expect(main).toMatch(/resource "terraform_data" "shape" \{[\s\S]*?input = \{ shape = var\.shape, crew_runtime = var\.crew_runtime, rebuild = var\.rebuild \}/);
    // Old and new VM share the subnet for a moment, so their host names must differ for every build.
    expect(main).toMatch(/hostname_label = format\("runtime%02d", \(local\.is_micro \? 1 : 2\) \+ \(var\.crew_runtime \? 2 : 0\) \+ 4 \* var\.rebuild\)/);
    expect(vars).toMatch(/variable "rebuild" \{[\s\S]*?default\s+= 0[\s\S]*?var\.rebuild <= 20/);
    expect(vm).toMatch(/hostname_label\s+= local\.hostname_label/);
    // The image follows the shape (x86 for Micro, Arm for A1).
    expect(main).toMatch(/data "oci_core_images" "ubuntu" \{[\s\S]*?shape\s+= var\.shape/);
  });

  it("keeps CrewAI off unless the stack switches it on", () => {
    expect(vars).toMatch(/variable "crew_runtime" \{[\s\S]*?type\s+= bool[\s\S]*?default\s+= false/);
    expect(main).toMatch(/worker_dockerfile = var\.crew_runtime \? "ops\/oracle-runtime\/worker\/Dockerfile\.crew" : "ops\/oracle-runtime\/worker\/Dockerfile"/);
    expect(init).toMatch(/ATLAS_WORKER_DOCKERFILE=\$\{worker_dockerfile\}/);
    expect(init).toMatch(/ATLAS_CREW_RUNTIME=\$\{crew_runtime\}/);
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

  // ATLAS-RUNTIME-002 (Khaneil, 2026-12-30): ready-made images make a rebuild faster without trusting them blindly.
  it("uses a ready-made image only when its label matches this checkout's worker files, else builds locally", () => {
    const prep = read("host/prepare-image.sh");
    const wf = readFileSync(new URL("../../.github/workflows/worker-image.yml", import.meta.url), "utf8");
    // Both sides compute the tag with the same script, so they can't disagree.
    expect(prep).toContain('sh "$here/host/image-key.sh" "$src" "$dockerfile"');
    expect(wf).toContain("sh ops/oracle-runtime/host/image-key.sh . '${{ matrix.dockerfile }}'");
    expect(wf).toContain("--label org.atlas.worker-inputs='${{ steps.key.outputs.tag }}'");
    expect(prep).toMatch(/if \[ "\$label" = "\$tag" \]; then\n\s+docker tag "\$image:\$tag" atlas-runtime-worker:local/);
    // Every input of the two Dockerfiles is in the key and in the workflow's paths.
    const key = read("host/image-key.sh");
    for (const p of ["ops/oracle-runtime/worker", "ops/crew-runtime/requirements.txt", "ops/crew-runtime/atlas_crew"]) {
      expect(key).toContain(p);
      expect(wf).toContain(`- ${p}`);
    }
    for (const df of ["Dockerfile", "Dockerfile.crew"])
      for (const m of read(`worker/${df}`).matchAll(/^COPY (\S+)/gm)) expect(key.includes(m[1].replace(/\/$/, "")) || m[1].startsWith("ops/oracle-runtime/worker"), m[1]).toBe(true);
    // Main only, no Oracle key, only its own token with package write.
    expect(wf).toMatch(/if: github\.ref == 'refs\/heads\/main'/);
    expect(wf).not.toMatch(/OCI_|secrets\.(?!GITHUB_TOKEN)/);
    expect(wf).toMatch(/packages: write/);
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

  // ATLAS-AGENT-DEV-001 step 4: agent-built tools run only here, never in the worker that holds the runtime key.
  it("runs the tool sandbox with no network, no env file and small limits, only with the crew image", () => {
    const sb = compose.slice(compose.indexOf("\n  tool-sandbox:"), compose.indexOf("\n  # Browser checks"));
    expect(sb).toMatch(/profiles: \["tools"\]/);
    expect(sb).toMatch(/network_mode: none/);
    expect(sb).not.toMatch(/env_file|environment:|worker\.env|\/run\/atlas:/);
    expect(sb).toMatch(/read_only: true/);
    expect(sb).toMatch(/cap_drop: \[ALL\]/);
    expect(sb).toMatch(/no-new-privileges:true/);
    expect(sb).toMatch(/pids_limit: 32/);
    expect(sb).toMatch(/mem_limit: 192m/);
    expect(sb).toMatch(/\.\.\/\.\.\/tools:\/srv\/atlas\/tools:ro/);
    expect(sb).toMatch(/\.\.\/tool-sandbox:\/srv\/atlas\/ops\/tool-sandbox:ro/);
    expect(sb).not.toMatch(/build:/);
    expect(main).toMatch(/compose_profiles\s+= var\.crew_runtime \? "tools" : ""/);
    expect(init).toMatch(/COMPOSE_PROFILES=\$\{compose_profiles\}/);
  });
});
