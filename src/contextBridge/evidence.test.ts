import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { advisorIdentity, scopeOf } from "./domains";
import { evidenceOf, FRESHNESS_MINUTES, freshnessOf } from "./evidence";
import { readRepoTexts } from "./repoTexts";
import { buildSnapshot } from "./snapshot";
import { runTool, SCHEMA_VERSION, TOOLS, type ToolResult } from "./tools";
import type { ContextSnapshot } from "./types";

const NOW = new Date("2026-12-17T12:00:00Z");
const snap = buildSnapshot(readRepoTexts({ read: (p) => readFileSync(p, "utf8"), list: (d) => readdirSync(d) }, "abc123"), {}, [], NOW);
const def = advisorIdentity();

describe("evidence labels", () => {
  it("falls back to the source's verification and keeps several labels side by side", () => {
    expect(evidenceOf({ verification: "repository" })).toEqual(["repository_configured"]);
    expect(evidenceOf({ verification: "production" })).toEqual(["production_recorded"]);
    expect(evidenceOf({ verification: "not_verified" })).toEqual(["unknown"]);
    expect(evidenceOf({ verification: "production", evidence: ["production_recorded", "self_reported"] })).toEqual(["production_recorded", "self_reported"]);
  });

  it("judges freshness from when the source observed the fact, against its own limit", () => {
    const tenMinAgo = new Date(NOW.getTime() - 10 * 60_000).toISOString();
    expect(freshnessOf({ readAt: NOW.toISOString(), observedAt: tenMinAgo, freshnessClass: "missions" }, NOW)).toEqual({ freshness: "stale", ageMinutes: 10, limitMinutes: FRESHNESS_MINUTES.missions });
    expect(freshnessOf({ readAt: tenMinAgo, freshnessClass: "workflows" }, NOW).freshness).toBe("current");
    expect(freshnessOf({ readAt: null }, NOW)).toMatchObject({ freshness: "unknown", ageMinutes: null });
    expect(freshnessOf({ readAt: "not a date" }, NOW).freshness).toBe("unknown");
  });
});

describe("response envelope 1.0", () => {
  it("wraps every answer with version, request id, status, coverage and per-source evidence", () => {
    const r = runTool("get_atlas_overview", {}, snap, def, NOW, "req-1") as ToolResult;
    expect(r).toMatchObject({ ok: true, schemaVersion: SCHEMA_VERSION, requestId: "req-1", tool: "get_atlas_overview", generatedAt: NOW.toISOString(), status: "ok" });
    expect(r.coverage.complete).toBe(true);
    expect(r.evidenceSources.length).toBeGreaterThan(0);
    for (const s of r.evidenceSources) {
      expect(s.evidence).toContain("repository_configured");
      expect(s.sourceType).toBe("repository");
      expect(s.retrievedAt).toBe(snap.generatedAt);
    }
  });

  it("marks an answer stale when a source is past its limit, with a warning, without relabeling it fresh", () => {
    const old: ContextSnapshot = { ...snap, sources: snap.sources.map((s) => ({ ...s, readAt: "2026-12-10T00:00:00Z" })) };
    const r = runTool("get_atlas_overview", {}, old, def, NOW) as ToolResult;
    expect(r.status).toBe("stale");
    expect(r.warnings.length).toBeGreaterThan(0);
    expect(r.evidenceSources.every((s) => s.freshness === "stale" && s.retrievedAt === "2026-12-10T00:00:00Z")).toBe(true);
  });

  it("gives refusals the same envelope with an explicit status", () => {
    const unknown = runTool("delete_everything", {}, snap, def, NOW, "req-2");
    expect(unknown).toMatchObject({ ok: false, schemaVersion: SCHEMA_VERSION, requestId: "req-2", status: "error", error: { code: "unknown_tool" } });
    const revoked = runTool("get_atlas_overview", {}, snap, advisorIdentity(undefined, true), NOW, "req-3");
    expect(revoked).toMatchObject({ ok: false, status: "unauthorized", requestId: "req-3" });
    const notLive = runTool("get_execution_summary", {}, snap, def, NOW, "req-4");
    expect(notLive).toMatchObject({ ok: false, status: "unavailable", requestId: "req-4", error: { code: "not_available" } });
  });

  it("makes a fresh request id per call when none is given", () => {
    const a = runTool("get_atlas_overview", {}, snap, def, NOW) as ToolResult;
    const b = runTool("get_atlas_overview", {}, snap, def, NOW) as ToolResult;
    expect(a.requestId).not.toBe(b.requestId);
  });
});

describe("scopes", () => {
  it("are read scopes named atlas.<domain>.read, with no write verb anywhere", () => {
    expect(scopeOf("overview")).toBe("atlas.overview.read");
    for (const t of TOOLS) expect(t.name).toMatch(/^(get|list|search)_/);
  });
});
