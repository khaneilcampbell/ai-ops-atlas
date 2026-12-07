import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import type { Agent } from "../catalog/types";
import { ALL_AGENTS_MONTHLY_CAP_USD, contractOf } from "./agentContracts";

// The daily budget watch (ops/feeds/budget-watch.workflow.js, an n8n workflow) can't read the catalog, so it
// carries a copy of every contract's monthly cap, who owns each automation, and each agent's name.
// UPDATE_BUDGET_CAPS=1 npx vitest run src/missions/budgetCaps.test.ts rewrites it; rebuild the n8n code after.
const FILE = new URL("../../ops/feeds/budget-caps.json", import.meta.url);

export function budgetCapsOf(agents: readonly Agent[]) {
  const caps: Record<string, number> = {};
  const owners: Record<string, string> = {};
  const names: Record<string, string> = {};
  for (const a of [...agents].sort((x, y) => x.id.localeCompare(y.id))) {
    const c = contractOf(a);
    if (c) {
      caps[a.id] = c.budget.monthlyCapUsd;
      names[a.id] = a.registry?.identity?.displayName ?? a.name;
    }
    else if (a.ownedBy) owners[a.id] = a.ownedBy; // its spend counts against its owner's cap
  }
  return { caps, owners, names, total: ALL_AGENTS_MONTHLY_CAP_USD };
}

describe("budget watch caps (copy for the n8n workflow)", () => {
  it("match the catalog mission contracts", () => {
    const fresh = budgetCapsOf(catalog.agents);
    if (process.env.UPDATE_BUDGET_CAPS) return writeFileSync(FILE, JSON.stringify(fresh, null, 2) + "\n");
    expect(JSON.parse(readFileSync(FILE, "utf8")), "run UPDATE_BUDGET_CAPS=1 npx vitest run src/missions/budgetCaps.test.ts").toEqual(fresh);
    expect(Object.values(fresh.caps).reduce((s, n) => s + n, 0)).toBeLessThanOrEqual(fresh.total);
  });
});
