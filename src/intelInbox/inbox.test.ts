import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compileSchema, dryRun, validateInbox } from "./index";

// The real inbox against the real schema: every packet committed to docs/intel/inbox/ must pass.
const root = join(__dirname, "../..");
const inbox = join(root, "docs/intel/inbox");
const schemaPath = join(root, "docs/intel/handoff.schema.json");
const packets = existsSync(inbox) ? readdirSync(inbox).filter((f) => f.endsWith(".json")) : [];

describe("docs/intel/inbox", () => {
  it("has a schema whenever it has packets", () => {
    if (packets.length) expect(existsSync(schemaPath)).toBe(true);
  });

  it.runIf(existsSync(schemaPath) && packets.length > 0)("every packet validates, and the dry run writes nothing", () => {
    const validate = compileSchema(JSON.parse(readFileSync(schemaPath, "utf8")));
    const files = packets.map((f) => ({ name: `docs/intel/inbox/${f}`, raw: readFileSync(join(inbox, f), "utf8") }));
    const reports = validateInbox(files, validate, (p) => existsSync(join(root, p)));
    for (const r of reports) expect({ name: r.name, errors: r.problems.filter((p) => p.severity === "error") }).toEqual({ name: r.name, errors: [] });
    for (const plan of dryRun(reports)) expect(["ready", "waiting"]).toContain(plan.state);
  });
});
