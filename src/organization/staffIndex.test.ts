import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { STAFF } from "./staff";
import { STAFF_INDEX, staffIndexOf } from "./staffIndex";

const FILE = new URL("./staffIndex.data.ts", import.meta.url);

describe("STAFF_INDEX (catalog copy for the server)", () => {
  const fresh = staffIndexOf(catalog.agents, Object.keys(STAFF));

  it("matches the catalog", () => {
    if (process.env.UPDATE_STAFF_INDEX) {
      const src = readFileSync(FILE, "utf8");
      const body = Object.entries(fresh)
        .map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`)
        .join("\n");
      writeFileSync(FILE, src.replace(/= \{\n[\s\S]*\};\n$/, `= {\n${body}\n};\n`));
      return;
    }
    expect(STAFF_INDEX, "run UPDATE_STAFF_INDEX=1 npx vitest run src/organization/staffIndex.test.ts").toEqual(fresh);
  });

  it("copies every staff member", () => {
    expect(Object.keys(fresh).sort()).toEqual(Object.keys(STAFF).sort());
  });
});
