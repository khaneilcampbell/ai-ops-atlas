import { describe, expect, it } from "vitest";
import { buildBriefing, parseSiteBrief, type SiteBrief } from "./briefing";
import { needsYouList } from "./needsYouList";
import type { Source, TodayInputs } from "./today";
import type { MissionView } from "../missions/types";
import type { DecisionView } from "../decisions/types";
import type { StoredGoalRow, StoredMeasurementRow } from "../strategy/stored";
import { fetchSiteBrief } from "../missions/client";

const NOW = new Date("2026-12-25T12:00:00Z");
const ok = <T,>(rows: T[]): Source<T> => ({ ok: true, rows });
const off = { ok: false as const, why: "Only on the web page" };

const goal = (o: Partial<StoredGoalRow> = {}): StoredGoalRow =>
  ({ id: "g1", code: "LS-001", title: "Career goal", description: null, status: "active", target_date: null, target_value: null, baseline_value: null, budget_limit_usd: null, owner_confirmed_at: null, archived_at: null, version: 1, ...o }) as StoredGoalRow;
const mission = (o: Partial<MissionView>): MissionView =>
  ({ id: "m1", code: "ATLAS-002", title: "Mission", state: "RUNNING", goalId: "g1", goalCode: "LS-001", deadline: null, stateReason: null, tasks: [], progress: { done: 1, total: 3, blocked: 0, awaitingApproval: 0 }, updatedAt: "2026-12-25T09:00:00Z", completedAt: null, ...o }) as MissionView;
const decision = (o: Partial<DecisionView>): DecisionView =>
  ({ id: "d1", code: "DEC-001", title: "Case-study page", state: "awaiting_approval", stateLabel: "Awaiting approval", goalId: "g1", createdAt: "2026-12-24T10:00:00Z", updatedAt: "2026-12-24T10:00:00Z", ...o }) as DecisionView;
const measure = (o: Partial<StoredMeasurementRow> = {}): StoredMeasurementRow => ({ goal_code: "LS-001", value: 12, unit: "USD", measured_at: "2026-12-25T08:00:00Z", source: "Stripe", evidence_url: null, origin: "n8n", owner_verified_at: null, ...o });

const base = (o: Partial<TodayInputs> = {}): TodayInputs => ({ now: NOW, goals: ok([goal()]), measurements: ok([]), approvals: ok([]), missions: ok([]), decisions: ok([]), reruns: [], attention: [], ...o });
const site = (o: Partial<SiteBrief> = {}): SiteBrief => ({
  window: { from: "2026-12-24T12:00:00Z", to: "2026-12-25T12:00:00Z", hours: 24 },
  missionsCompleted: [],
  deliverables: { verified: 0, unverified: 0 },
  reviews: { passed: 0, failed: 0 },
  revenue: { payments: 0, netUsd: 0 },
  runs: { total: 10, failed: 0 },
  failed: [],
  workersOnline: true,
  risks: [],
  ...o,
});
const section = (b: ReturnType<typeof buildBriefing>, id: string) => b.sections.find((s) => s.id === id)!;

describe("executive briefing (UX-005A)", () => {
  it("has the six questions in order and says plainly when nothing happened", () => {
    const b = buildBriefing(base(), { lastReview: null, site: site() });
    expect(b.sections.map((s) => s.id)).toEqual(["since", "done", "failed", "decide", "working", "next"]);
    expect(b.firstReview).toBe(true);
    expect(b.since).toBe("2026-12-24T12:00:00.000Z");
    expect(section(b, "since").title).toBe("In the last 24 hours");
    expect(section(b, "since").empty).toBe("Nothing changed");
    expect(section(b, "decide").empty).toBe("Nothing waits for you");
    expect(b.headline).toBe("Nothing needs you · 0 verified results");
  });

  it("only lists what changed after the last review", () => {
    const b = buildBriefing(
      base({ missions: ok([mission({ id: "a", code: "ATLAS-010", updatedAt: "2026-12-25T10:00:00Z" }), mission({ id: "b", code: "ATLAS-011", updatedAt: "2026-12-20T10:00:00Z" })]) }),
      { lastReview: "2026-12-25T06:00:00Z", site: site() },
    );
    expect(section(b, "since").title).toBe("Since your last review");
    expect(section(b, "since").lines.map((l) => l.title)).toEqual(["ATLAS-010 · Mission"]);
    // Both running missions are still being worked on, whatever the window.
    expect(section(b, "working").lines).toHaveLength(2);
    expect(section(b, "working").lines.every((l) => l.truth === "incomplete")).toBe(true);
  });

  it("counts a completed mission as verified only when Khaneil accepted it", () => {
    const missions = ok([
      mission({ id: "a", code: "ATLAS-012", state: "COMPLETED", completedAt: "2026-12-25T07:00:00Z", updatedAt: "2026-12-25T07:00:00Z" }),
      mission({ id: "b", code: "ATLAS-014", state: "COMPLETED", completedAt: "2026-12-25T08:00:00Z", updatedAt: "2026-12-25T08:00:00Z" }),
    ]);
    const b = buildBriefing(base({ missions }), { lastReview: null, site: site({ missionsCompleted: [{ code: "ATLAS-012", title: "Cloud check" }] }) });
    const done = section(b, "done").lines;
    expect(done.find((l) => l.title.startsWith("ATLAS-012"))?.truth).toBe("verified");
    expect(done.find((l) => l.title.startsWith("ATLAS-014"))?.truth).toBe("incomplete");
    expect(section(b, "since").lines.find((l) => l.title.startsWith("ATLAS-012"))?.truth).toBe("verified");
    expect(b.headline).toContain("1 verified result");
  });

  it("marks a measurement verified only when Khaneil verified it", () => {
    const b = buildBriefing(base({ measurements: ok([measure(), measure({ goal_code: "LS-002", owner_verified_at: "2026-12-25T09:00:00Z" })]) }), { lastReview: null, site: site() });
    expect(section(b, "since").lines.map((l) => l.truth).sort()).toEqual(["recorded", "verified"]);
    expect(section(b, "done").lines.map((l) => l.title)).toEqual(["LS-002 · 12 USD"]);
  });

  it("uses the Needs you list itself, so the count matches the header", () => {
    const i = base({ decisions: ok([decision({})]), missions: ok([mission({ id: "r", state: "REVIEW" })]) });
    const b = buildBriefing(i, { lastReview: null, site: site() });
    const list = needsYouList(i);
    expect(b.needsCount).toBe(list.items.length);
    expect(section(b, "decide").lines.map((l) => l.id)).toEqual(list.items.map((n) => `decide:${n.id}`));
    expect(b.headline.startsWith("2 things need you")).toBe(true);
  });

  it("lists failures once: a blocked mission the brief also reports isn't repeated", () => {
    const b = buildBriefing(base({ missions: ok([mission({ id: "x", code: "ATLAS-016", state: "BLOCKED", stateReason: "No module" })]) }), {
      lastReview: null,
      site: site({ failed: [{ code: "ATLAS-016", state: "BLOCKED", state_reason: "No module" }, { code: "ATLAS-009", state: "FAILED", state_reason: null }], runs: { total: 40, failed: 3 }, workersOnline: false }),
    });
    const titles = section(b, "failed").lines.map((l) => l.title);
    expect(titles.filter((t) => t.includes("ATLAS-016"))).toHaveLength(1);
    expect(titles).toContain("ATLAS-009");
    expect(titles).toContain("3 agent runs failed");
    expect(titles).toContain("No cloud worker online");
  });

  it("marks the next step as Atlas's suggestion, never a result", () => {
    const b = buildBriefing(base(), { lastReview: null, site: site() });
    const next = section(b, "next").lines;
    expect(next).toHaveLength(1);
    expect(next[0].truth).toBe("suggested");
    expect(next[0].title).toMatch(/^Plan: /);
  });

  it("says unknown instead of nothing when a source can't be read", () => {
    const b = buildBriefing(base({ missions: off, approvals: off }), { lastReview: null, site: null, siteWhy: "Sync key missing" });
    expect(section(b, "since").empty).toBe("Unknown: missions not reached");
    expect(section(b, "done").empty).toMatch(/^Unknown/);
    expect(section(b, "decide").empty).toMatch(/^Unknown/);
    expect(b.sources.find((s) => s.name === "Daily brief")).toEqual({ name: "Daily brief", ok: false, note: "Sync key missing" });
    expect(b.sources.find((s) => s.name === "Missions")?.ok).toBe(false);
    expect(b.headline).toMatch(/^Can't tell yet what needs you/);
  });

  it("never reaches past now with a review time in the future", () => {
    const b = buildBriefing(base(), { lastReview: "2027-01-01T00:00:00Z", site: site() });
    expect(b.since).toBe(NOW.toISOString());
  });
});

describe("reading the site's daily brief", () => {
  const answer = {
    window: { from: "2026-12-24T12:00:00Z", to: "2026-12-25T12:00:00Z", hours: 24 },
    results: {
      missionsCompleted: { value: [{ code: "ATLAS-012", title: "Cloud check" }], source: "x" },
      deliverables: { value: { verified: 2, unverified: 1 }, source: "x" },
      reviews: { value: null, source: "x" },
      revenue: { value: { payments: 0, netUsd: 0 }, source: "x" },
      cloud: { value: { jobs: {}, workers: [{ online: false }, { online: true }] }, source: "x" },
    },
    activity: { runs: { value: { total: 5, failed: 1, recordedCostUsd: 0.2 }, source: "x" } },
    attention: { failed: { value: [], source: "x" }, risks: ["one", 2] },
  };

  it("keeps a part the site couldn't read as unknown, not zero", () => {
    const b = parseSiteBrief(answer)!;
    expect(b.reviews).toBeNull();
    expect(b.deliverables).toEqual({ verified: 2, unverified: 1 });
    expect(b.workersOnline).toBe(true);
    expect(b.risks).toEqual(["one"]);
    expect(parseSiteBrief({ nope: 1 })).toBeNull();
    expect(parseSiteBrief(null)).toBeNull();
  });

  it("reads it on the Mac with the sync key (read only) and on the web through Access", async () => {
    const asked: unknown[] = [];
    const ask = async (command: string, args?: Record<string, unknown>) => (asked.push([command, args]), answer);
    const mac = await fetchSiteBrief(fetch, true, ask);
    expect(mac.state).toBe("ready");
    expect(JSON.stringify(asked)).toContain("missions/brief");
    const web = await fetchSiteBrief(async () => new Response(JSON.stringify({ message: "Not configured" }), { status: 503 }), false);
    expect(web.state).toBe("error");
  });
});
