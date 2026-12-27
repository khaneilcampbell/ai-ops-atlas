import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import type { Watch, WatchState } from "../alerts/alerts";
import { buildingAssets } from "./operations";
import { landmarkInstances } from "./instances";
import { feedHealth } from "./feedHealth";

const agent = (id: string) => catalog.agents.find((a) => a.id === id)!;
const watch = (id: string, state: WatchState, at: string | null = "2026-11-12T07:00:00Z"): Watch => ({
  agent: agent(id), state, detail: `${state} detail`, key: null, since: null,
  last: at ? { at, result: state === "failing" ? "failure" : "success", label: "Daily schedule check · ok", source: "agent-feed" } : null,
});

describe("building feed health", () => {
  it("is green only when every operating agent reported on time", () => {
    expect(feedHealth(["benjaire-flow-missed-runs"], [watch("benjaire-flow-missed-runs", "ok")])).toMatchObject({ health: "good", summary: "Live · Benjaire Ops · Missed Run Check reporting on time" });
  });

  it("is red when the latest report failed", () => {
    expect(feedHealth(["benjaire-flow-missed-runs"], [watch("benjaire-flow-missed-runs", "failing")])).toMatchObject({ health: "bad", summary: "Failing · Benjaire Ops · Missed Run Check: failing detail" });
  });

  it("is not verified, with the reason, when stale, empty or unread", () => {
    expect(feedHealth(["benjaire-flow-missed-runs"], [watch("benjaire-flow-missed-runs", "silent")])).toMatchObject({ health: "unknown", state: "stale", summary: "Not verified · Benjaire Ops · Missed Run Check: silent detail" });
    expect(feedHealth(["benjaire-flow-missed-runs"], [watch("benjaire-flow-missed-runs", "no-reports", null)])).toMatchObject({ health: "unknown", state: "none" });
    expect(feedHealth(["benjaire-flow-missed-runs"], [watch("benjaire-flow-missed-runs", "no-source", null)])).toMatchObject({ health: "unknown", state: "unavailable" });
  });

  it("ignores other agents and returns null when none of the building's agents is watched", () => {
    expect(feedHealth(["benjaire-flow-missed-runs"], [watch("benjaire-flow-digest", "ok")])).toBeNull();
    expect(feedHealth([], [])).toBeNull();
  });

  it("leaves the Data Intelligence Center with no feed agent after Dataset Census retired, so it shows no live health", () => {
    const l = landmarkInstances().find((x) => x.id === "financial:residence")!;
    const assets = buildingAssets(l, catalog);
    // Atlas Data Inventory and Agent Self-Reports report to sheets, not the feed. Dataset Census keeps its seat
    // in workspace.yaml (every agent is seated somewhere) but, retired, is no longer listed or watched.
    const ids = [...assets.agents, ...assets.automations].map((a) => a.id).sort();
    expect(ids).toEqual(["agent-self-reports", "atlas-data-inventory"]);
    expect(ids.filter((id) => agent(id).alerts)).toEqual([]);
    expect(feedHealth(ids, [])).toBeNull();
  });
});
