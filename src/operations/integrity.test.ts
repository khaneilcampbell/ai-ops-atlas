import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import type { N8nSnapshot } from "../n8n/types";
import { buildRegistry } from "../registry/registry";
import { operationsBriefing } from "./briefing";
import { operationalSnapshot } from "./canonical";
import { integrityFindings } from "./integrity";
import { deriveEvents, type DeriveInputs } from "./derive";
import { admitEvent } from "./events";
import { ingest } from "./incidents";
import { emptyOps } from "./store";

const NOW = Date.parse("2026-12-05T12:00:00Z");
const iso = (ago: number) => new Date(NOW - ago).toISOString();
const H = 3_600_000;

// A fake n8n read: Price Watch on (as live), Agent Factory switched off, one unknown workflow on.
const n8n: N8nSnapshot = {
  state: "ok", instance: "https://khancam15.app.n8n.cloud", fetchedAt: iso(60_000), window: 250,
  workflows: [
    { id: "cXim3QOlgozbm4VW", name: "Nadia · Tech accessories price watch", active: true, runs: [{ id: "1613", status: "success", mode: "manual", startedAt: iso(26 * H), stoppedAt: iso(26 * H) }], failures24h: 0, schedules: [{ label: "Mon 8am", cron: "0 8 * * 1" }] },
    { id: "FTCanpGAYPIr3OGe", name: "Agent Factory", active: false, runs: [], failures24h: 0 },
    { id: "IAtPkKS8fhFFsRWP", name: "Atlas · Engineering Dispatch", active: true, runs: [], failures24h: 0 },
    { id: "uNF4qBQDwVb37ygb", name: "Atlas · Executive Dispatch", active: true, runs: [], failures24h: 0 },
    { id: "ZZunknown", name: "Something new", active: true, runs: [{ id: "9", status: "success", mode: "trigger", startedAt: iso(2 * H), stoppedAt: iso(2 * H) }], failures24h: 0 },
  ],
};
const intel = { runs: [], n8n, observedAt: iso(0) };
const entries = buildRegistry(catalog, {}, intel);
const snapshot = operationalSnapshot({ catalog, entries, n8n, now: NOW });
const findings = integrityFindings({ catalog, n8n, snapshot, now: NOW });
const keys = findings.map((f) => f.key);
// The same read with Nadia paused, as she was until 2026-12-06.
const pausedCatalog = { ...catalog, agents: catalog.agents.map((a) => (a.id === "market-research" ? { ...a, status: "paused" as const } : a)) };
const pausedSnapshot = operationalSnapshot({ catalog: pausedCatalog, entries: buildRegistry(pausedCatalog, {}, intel), n8n, now: NOW });
const pausedFindings = integrityFindings({ catalog: pausedCatalog, n8n, snapshot: pausedSnapshot, now: NOW });
const pausedKeys = pausedFindings.map((f) => f.key);

describe("integrity checks", () => {
  it("finds catalog drift both ways and running workflows Atlas does not list", () => {
    expect(keys).toContain("catalog-drift:atlas-agent-factory");
    expect(keys).toContain("not-in-catalog:ZZunknown");
    // Price Watch was corrected in the catalog, so it is no longer drift.
    expect(keys).not.toContain("catalog-drift:tech-accessories-price-watch");
  });

  it("does not call an agent paused on purpose drift when the catalog says its workflows stay published", () => {
    // Khaneil, 2026-12-06: the Engineering and Executive dispatch workflows stay on while the agents are held.
    for (const id of ["atlas-engineer", "atlas-qa", "atlas-executive"]) expect(keys).not.toContain(`catalog-drift:${id}`);
  });

  it("flags a live automation whose owner is inactive, and not once the owner is on", () => {
    // Nadia Ferreira was switched on 2026-12-06, so the real catalog no longer raises it.
    expect(keys).not.toContain("owner-inactive:tech-accessories-price-watch");
    expect(pausedKeys).toContain("owner-inactive:tech-accessories-price-watch");
  });

  it("treats hand runs as no proof for a weekly schedule", () => {
    const pw = snapshot.entries.find((e) => e.id === "tech-accessories-price-watch")!;
    expect(pw.state).toBe("unknown");
    expect(pw.reason).toMatch(/hand-started/);
  });

  it("reports how far back the n8n read reaches when it is under a week", () => {
    expect(findings.find((f) => f.key === "evidence-window:n8n")?.title).toMatch(/1\.1 days/);
  });

  it("never repeats a finding and never trips the count invariant", () => {
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).not.toContain("metric-consistency:verified");
    expect(integrityFindings({ catalog, n8n, snapshot, now: NOW }).map((f) => f.key)).toEqual(keys);
  });
});

describe("Yusuf's operational briefing", () => {
  const b = operationsBriefing(snapshot, findings, catalog);

  it("answers the three Journey questions from the snapshot, citing counts", () => {
    expect(b.author).toBe("agent-operations-lead");
    expect(b.answers.running).toMatch(new RegExp(`of ${snapshot.population.agents} AI agents`));
    expect(["good", "warn", "bad", "unknown"]).toContain(b.answers.health.tone);
  });

  it("keeps consequential recommendations behind Khaneil's approval", () => {
    expect(b.recommendations.some((r) => r.ref === "tech-accessories-price-watch")).toBe(false);
    const move = operationsBriefing(pausedSnapshot, pausedFindings, pausedCatalog).recommendations.find((r) => r.ref === "tech-accessories-price-watch");
    expect(move?.needsApproval).toBe(true);
    expect(move?.text).toMatch(/Tech Accessories Price Watch is live but its owner Nadia Ferreira is inactive. Suggest moving it to Leila Haddad/);
    const publish = b.recommendations.find((r) => /New Agent Proposals/.test(r.text));
    expect(publish?.needsApproval).toBe(true);
  });

  it("says health is unknown, not good, when there is no evidence at all", () => {
    const empty = operationalSnapshot({ catalog, entries: buildRegistry(catalog, {}, null), n8n: null, now: NOW });
    expect(operationsBriefing(empty, [], catalog).answers.health.tone).toBe("unknown");
  });
});

describe("routing findings into operations incidents", () => {
  const base: DeriveInputs = { now: NOW, catalog, tasks: [], runs: [], ledgers: [], watches: [], feedLive: true, signals: null, n8n, repos: {}, goals: [], evaluations: [], audit: [], integrity: findings };

  it("turns actionable findings into admissible events, once each, and leaves info and failed runs out", () => {
    const events = deriveEvents(base).events.filter((e) => e.type === "integrity.finding");
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) expect(admitEvent(e)).toMatchObject({ ok: true });
    expect(events.map((e) => e.correlationId)).toContain("integrity:catalog-drift:atlas-agent-factory");
    expect(events.some((e) => /evidence-window|failed-run|source-freshness/.test(e.dedupKey))).toBe(false);
  });

  it("keeps a recurring finding as one incident across rounds (no notification fatigue)", () => {
    const events = deriveEvents(base).events.filter((e) => e.type === "integrity.finding");
    const first = ingest(emptyOps(), events, NOW);
    const second = ingest(first.file, deriveEvents(base).events.filter((e) => e.type === "integrity.finding"), NOW + 60_000);
    expect(second.created).toHaveLength(0);
    expect(second.file.incidents.length).toBe(first.file.incidents.length);
  });

  it("does not raise n8n drift incidents when n8n was not read this round", () => {
    const events = deriveEvents({ ...base, n8n: null }).events.filter((e) => e.type === "integrity.finding");
    expect(events.some((e) => e.dedupKey.includes("catalog-drift"))).toBe(false);
  });
});
