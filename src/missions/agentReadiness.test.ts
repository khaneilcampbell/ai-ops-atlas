import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rosterFromFiles } from "../../server/executive/roster";
import { agentReadiness, mayTakeWork } from "./agentReadiness";
import { DEPARTMENTS } from "./departments";

const dir = join(__dirname, "../../catalog");
const ROSTER = rosterFromFiles(
  Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".yaml")).map((f) => [f, readFileSync(join(dir, f), "utf8")])),
);
const of = (id: string) => {
  const a = ROSTER.find((x) => x.id === id);
  return agentReadiness({ catalogStatus: a?.status, trigger: a?.trigger }).status;
};

describe("agent readiness (spec 1D)", () => {
  it("puts registry facts first, then live evidence, then the catalog's resting words", () => {
    expect(agentReadiness({}).status).toBe("Unconfigured");
    expect(agentReadiness({ catalogStatus: "retired" }).status).toBe("Unconfigured");
    expect(agentReadiness({ catalogStatus: "paused", trigger: "Planned: not built yet" }).status).toBe("Unconfigured");
    expect(agentReadiness({ catalogStatus: "paused", trigger: "Daily" }).status).toBe("Paused");
    // A paused agent stays Paused even if a run was seen.
    expect(agentReadiness({ catalogStatus: "paused", observed: "working" }).status).toBe("Paused");
    expect(agentReadiness({ catalogStatus: "active", missionTasksInFlight: 1 }).status).toBe("Running");
    expect(agentReadiness({ catalogStatus: "idle", observed: "working" }).status).toBe("Running");
    expect(agentReadiness({ catalogStatus: "active", observed: "failed" }).status).toBe("Failed");
    expect(agentReadiness({ catalogStatus: "active", observed: "stale" }).status).toBe("Degraded");
    expect(agentReadiness({ catalogStatus: "idle" }).status).toBe("Idle");
    expect(agentReadiness({ catalogStatus: "active", trigger: "On request, through pull requests" }).status).toBe("On request");
    // "…, or manual" after a schedule is still a scheduled agent.
    expect(agentReadiness({ catalogStatus: "active", trigger: "Every 4 hours, or manual" }).status).toBe("Available");
    // An active entry is published, so "draft" words in its trigger don't make it Unconfigured.
    expect(agentReadiness({ catalogStatus: "active", trigger: "Published; the draft was retired" }).status).toBe("Available");
  });

  it("only Paused and Unconfigured agents are refused work", () => {
    expect(["Available", "Running", "Idle", "On request", "Degraded", "Failed"].every((s) => mayTakeWork(s as never))).toBe(true);
    expect(mayTakeWork("Paused")).toBe(false);
    expect(mayTakeWork("Unconfigured")).toBe(false);
  });

  it("reads the catalog on main: Nadia works through her automations, the Benjaire pilot leads can take work", () => {
    expect(of("market-research")).toBe("On request"); // switched on 2026-12-06, works through her automations
    expect(of("atlas-executive")).toBe("Available"); // active since Khaneil kept its workflows on (2026-12-05)
    expect(of("benjaire-product-lab")).toBe("Available");
    expect(of("trade-desk")).toBe("Idle");
    expect(of("career-studio-lead")).toBe("On request");
    // Every department lead the planner can route to is assignable today.
    for (const d of DEPARTMENTS) for (const l of d.leads) expect(mayTakeWork(of(l.agentId)), `${d.name}: ${l.agentId}`).toBe(true);
  });
});
