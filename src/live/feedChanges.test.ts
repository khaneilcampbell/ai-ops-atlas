import { describe, expect, it } from "vitest";
import { ENTITY_KINDS } from "../entities/types";
import type { LiveEvent } from "./apply";
import { changedKinds } from "./feed";

const ev = (kind: string, body: unknown, id = 1): LiveEvent => ({ id, at: "2026-12-09T08:00:00Z", source: "atlas", kind, repo: null, body });

describe("live feed change notices (AGDC-001 step 4)", () => {
  it("reads the site's entity_changed kinds, dropping unknown ones", () => {
    expect(changedKinds([ev("entity_changed", { kinds: ["mission", "task", "bogus", 7] })], false, false).sort()).toEqual(["mission", "task"]);
  });

  it("counts finished GitHub runs and agent runs as runs, not queued ones or pushes", () => {
    expect(changedKinds([ev("agent_run", { status: "ok" }), ev("workflow_run", { run: { status: "queued" } }), ev("push", {})], false, false)).toEqual(["run"]);
    expect(changedKinds([ev("workflow_run", { run: { status: "queued" } })], false, false)).toEqual([]);
    expect(changedKinds([ev("workflow_run", { run: { status: "completed" } })], false, false)).toEqual(["run"]);
  });

  it("a gap makes everything stale; the first read after loading is history and announces nothing", () => {
    expect(changedKinds([], true, false)).toEqual([...ENTITY_KINDS]);
    expect(changedKinds([ev("entity_changed", { kinds: ["goal"] })], true, true)).toEqual([]);
  });
});
