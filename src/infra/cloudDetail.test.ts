import { describe, expect, it } from "vitest";
import { CLOUD_AGENTS, CLOUD_AGENT_IDS } from "./cloudAgents";
import { MISSION_COORDINATOR } from "../missions/types";
import { cloudChart, cloudDispatcher, cloudPage, jobAi, span, type RuntimeDetail, type RuntimeWithDetail } from "./cloudDetail";

const NOW = Date.parse("2026-12-21T04:00:00Z");
const hours = (cpu: (i: number) => number | null): NonNullable<RuntimeDetail["history"]> =>
  Array.from({ length: 24 }, (_, i) => {
    const c = cpu(i);
    return { hour: new Date(NOW - (23 - i) * 3_600_000).toISOString(), beats: c == null ? 0 : 12, cpuAvg: c, cpuMax: c == null ? null : c * 2, memPct: c == null ? null : 35 };
  });

const detail = (over: Partial<RuntimeDetail> = {}): RuntimeDetail => ({
  history: hours((i) => (i === 3 ? null : 0.6)),
  idle: { days: 0.2, cpuP95: 0.9, memP95: 35.4 },
  jobs: [
    { id: "j1", state: "reported", agentId: "benjaire-ops-monitor", work: "operations.cloud_review", missionCode: "ATLAS-011", title: "Cloud review", workerId: "atlas-cloud-runtime-01", createdAt: "2026-12-19T13:38:10Z", claimedAt: "2026-12-19T13:38:38Z", finishedAt: "2026-12-19T13:38:39.4Z", error: null, memUsedMb: 316 },
  ],
  agents: [{ agentId: "benjaire-ops-monitor", at: "2026-12-19T13:38:39Z", state: "reported" }],
  spend: { monthUsd: 0, byAgent: {} },
  stop: { active: false },
  ...over,
});

const status = (d?: RuntimeDetail): RuntimeWithDetail => ({
  configured: true,
  workers: [{ workerId: "atlas-cloud-runtime-01", state: "running", version: "atlas-runtime-worker/1", concurrency: 1, lastHeartbeatAt: new Date(NOW - 60_000).toISOString(), online: true, metrics: { cpu_pct: 0.4, mem_used_mb: 331, mem_total_mb: 952, disk_used_gb: 11.4, disk_total_gb: 50.9, uptime_s: 17_000, crew_runtime: 1 } }],
  jobs: { queued: 0, running: 0, reported24h: 0, failed24h: 0, expired24h: 0 },
  lastReportedAt: "2026-12-19T13:38:39Z",
  lastReport: null,
  detail: d,
});

const NAMES: Record<string, string> = { "atlas-health-monitor": "Priya Raman", "benjaire-ops-monitor": "Andre Thompson", "repo-intelligence": "Samuel Asante", "benjaire-product-lab": "Leila Haddad", "soc-detection-lead": "Connor Walsh", "agent-operations-lead": "Yusuf Demir" };
const nameOf = (id: string) => NAMES[id] ?? id;

describe("cloud agents", () => {
  it("lists the agents whose work runs on the worker, from the mission templates", () => {
    expect(CLOUD_AGENTS.map((a) => [a.agentId, a.work, a.role])).toEqual(
      expect.arrayContaining([
        ["benjaire-ops-monitor", "operations.cloud_review", "Lead"],
        ["benjaire-product-lab", "research.product_intelligence", "Lead"],
        ["benjaire-ops-monitor", "operations.crew_health", "Lead"],
        ["repo-intelligence", "engineering.repo_health", "Lead"],
        ["soc-detection-lead", "operations.crew_health", "Crew member"],
        // ATLAS-EXEC-001: Leila's Firecrawl evidence and Priya's sandboxed browser check, both $0 and no AI.
        ["benjaire-product-lab", "research.public_extract", "Lead"],
        ["atlas-health-monitor", "qa.browser_verify", "Lead"],
        // ATLAS-EXEC-002: Yusuf's read-only executive assessment, one Claude Haiku call (Khaneil's card 2026-12-30).
        ["agent-operations-lead", "operations.executive_assessment", "Lead"],
      ]),
    );
    // 8 kinds of agent work, plus the Oracle infrastructure check for every named agent (Khaneil, 2027-01-02).
    const checks = CLOUD_AGENTS.filter((a) => a.work === "operations.runtime_check");
    expect(checks).toHaveLength(18);
    expect(checks.every((a) => a.modelCalls === 0 && a.providers.length === 0 && a.role === "Lead")).toBe(true);
    expect(CLOUD_AGENTS.filter((a) => a.work !== "operations.runtime_check")).toHaveLength(8);
    expect(CLOUD_AGENT_IDS).toHaveLength(18);
    expect(new Set(CLOUD_AGENT_IDS)).toEqual(new Set(checks.map((a) => a.agentId)));
    expect(CLOUD_AGENTS.find((a) => a.work === "operations.executive_assessment")).toMatchObject({ label: "Executive assessment of production gaps", missions: ["EXEC-ASSESS-001"], modelCalls: 2, providers: ["anthropic", "gemini"] }); // Claude first, Gemini free backup (Khaneil, 2026-12-30)
    expect(CLOUD_AGENTS.find((a) => a.work === "qa.browser_verify")).toMatchObject({ missions: ["EXEC-001"], modelCalls: 0 });
    expect(CLOUD_AGENTS.find((a) => a.work === "engineering.repo_health")).toMatchObject({ label: "Repository health report", missions: ["ENG-REPO-001"], modelCalls: 1, providers: ["anthropic"] });
    expect(CLOUD_AGENTS.find((a) => a.work === "operations.cloud_review")).toMatchObject({ modelCalls: 0 });
  });
});

describe("cloud page", () => {
  it("answers the four questions from the records", () => {
    const p = cloudPage(status(detail()), nameOf, NOW);
    expect(p.answers.map((a) => [a.question, a.answer])).toEqual([
      ["Is it running?", "Yes"],
      ["Is it doing work?", "0 jobs in 24 h"],
      ["Is it still free?", "Yes, $0"],
      ["AI spend on cloud jobs", "$0.00"],
    ]);
    expect(p.answers[1].detail).toBe("Last: ATLAS-011, Andre Thompson, Dec 19");
    // Samuel's $0.25 Claude share plus Yusuf's $10 (Khaneil, 2026-12-30 2:07 PM ET: "update claude to 10 dollars a month"),
    // plus Andre's $0.40, Leila's $0.50 and Connor's $0.10 since the crews ask Claude first (Khaneil's card 2026-12-30).
    expect(p.answers[3].detail).toContain("paid shares $11.25 a month");
  });

  it("shows one row per agent with its newest job, crew members inside their lead's job, and the AI each uses", () => {
    const rows = cloudPage(status(detail()), nameOf, NOW).agents;
    expect(rows.map((r) => r.agentId).slice(0, 6)).toEqual(["benjaire-ops-monitor", "benjaire-product-lab", "atlas-health-monitor", "repo-intelligence", "agent-operations-lead", "soc-detection-lead"]);
    // Every other named agent has only the no-AI Oracle check (Khaneil, 2027-01-02).
    expect(rows).toHaveLength(18);
    expect(rows.find((r) => r.agentId === "site-builder")).toMatchObject({ work: "Oracle infrastructure check report", lastRun: "not run yet", ai: "None", role: "Lead" });
    expect(rows[0]).toMatchObject({ work: "Operational readiness review · Operational health, security review and action plan", lastRun: "Dec 19 · reported", ai: "Claude, Gemini free tier", role: "Lead" });
    expect(rows[1]).toMatchObject({ lastRun: "not run yet", ai: "Claude, Gemini free tier" });
    expect(rows[1]!.work).toContain("Public web evidence");
    expect(rows[2]).toMatchObject({ work: "Browser verification of the product page", lastRun: "not run yet", ai: "None" });
    expect(rows[3]).toMatchObject({ lastRun: "not run yet", ai: "Claude" });
    expect(rows[4]).toMatchObject({ work: "Executive assessment of production gaps", lastRun: "not run yet", ai: "Claude, Gemini free tier", role: "Lead" });
    expect(rows[5]).toMatchObject({ lastRun: "inside Andre's job", ai: "Claude, Gemini free tier", role: "Crew member" });
  });

  it("times each job from its own record", () => {
    const [j] = cloudPage(status(detail()), nameOf, NOW).jobs;
    expect(j).toMatchObject({ mission: "ATLAS-011", stateLabel: "Reported", tone: "good", waited: "28 s", ran: "1.4 s", memory: "316 MB", report: true });
  });

  it("shows a job the site deferred for a free limit as Deferred, not Cancelled or Failed", () => {
    const base = detail().jobs[0]!;
    const jobs = [
      { ...base, id: "d1", state: "cancelled", error: "Deferred: Andre Thompson has 3 of 10 free Gemini requests left today. Atlas sends the task again after 2026-12-31T08:00:00.000Z." },
      { ...base, id: "c1", state: "cancelled", error: "The mission was cancelled." },
    ];
    const rows = cloudPage(status(detail({ jobs })), nameOf, NOW).jobs;
    expect(rows.map((r) => [r.stateLabel, r.tone])).toEqual([["Deferred", "wait"], ["Cancelled", "bad"]]);
    expect(cloudDispatcher(detail({ jobs }), NOW).stats.find((s) => s.label.startsWith("failed"))?.value).toBe("0");
  });

  it("never turns a record it couldn't read into zero", () => {
    const p = cloudPage(status(detail({ spend: null, stop: null })), nameOf, NOW);
    expect(p.answers[3].answer).toBe("Not recorded");
    expect(p.safety.find((s) => s.label === "Emergency stop")!.value).toBe("Couldn't be read");
    const none = cloudPage(status(undefined), nameOf, NOW);
    expect(none.jobsNote).toBe("The site didn't send the job list.");
    expect(none.chart.empty).toBe("The site didn't send the worker's history.");
  });

  it("reads the shape from the worker's own memory, and the stop from the record", () => {
    const p = cloudPage(status(detail({ stop: { active: true } })), nameOf, NOW);
    expect(p.machine.find((m) => m.label === "Shape")!.value).toContain("E2.1.Micro");
    expect(p.machine.find((m) => m.label === "Crews")!.value).toBe("On");
    expect(p.safety[0]!.value).toMatch(/^On/);
  });
});

describe("Yusuf as the worker's dispatcher (layout B, 2026-12-28)", () => {
  const j = (id: string, state: string, hoursAgo: number) => ({ ...detail().jobs[0]!, id, state, createdAt: new Date(NOW - hoursAgo * 3_600_000).toISOString() });

  // Since ATLAS-EXEC-002 (2026-12-30) Yusuf also runs his own read-only assessment here, so he is listed with
  // the agents too; dispatching itself still makes no model calls.
  it("is the mission coordinator; dispatching makes no model calls, and his own assessment is listed with the agents", () => {
    const p = cloudPage(status(detail()), nameOf, NOW);
    expect(p.dispatcher.agentId).toBe(MISSION_COORDINATOR);
    expect(CLOUD_AGENT_IDS).toContain(MISSION_COORDINATOR);
    expect(p.dispatcher.note).toMatch(/handing out work makes no model calls/);
    expect(p.dispatcher.note).toMatch(/executive assessment/);
  });

  it("counts sent, waiting, failed and the last send from the job records only", () => {
    const d = cloudDispatcher(detail({ jobs: [j("a", "queued", 1), j("b", "failed", 30), j("c", "expired", 100), j("d", "failed", 200), j("e", "reported", 5)] }), NOW);
    expect(Object.fromEntries(d.stats.map((s) => [s.label, s.value]))).toEqual({ "sent, last 24 h": "2", waiting: "1", "failed, last 7 days": "2", "since last sent": expect.stringMatching(/1 ?h|hour/) });
    expect(d.stats.find((s) => s.label.startsWith("failed"))?.tone).toBe("bad");
    expect(d.note).toContain("newest 5 jobs");
  });

  it("says so when the site sent no records, and shows no made-up counts", () => {
    expect(cloudDispatcher(undefined, NOW)).toMatchObject({ stats: [] });
    expect(cloudDispatcher(detail({ jobs: [] }), NOW).stats.find((s) => s.label === "since last sent")?.value).toBe("none yet");
  });
});

describe("cloud chart", () => {
  it("leaves an hour without a heartbeat as a gap, not 0%", () => {
    const c = cloudChart(detail());
    expect(c.bars).toHaveLength(24);
    expect(c.bars[3]!.height).toBeNull();
    expect(c.bars[4]!.height).toBeGreaterThan(0);
    expect(c.empty).toBeNull();
  });

  it("says when the history isn't kept yet", () => {
    expect(cloudChart(detail({ history: null, idle: null })).empty).toMatch(/0026/);
  });

  it("flags Oracle's idle risk only over a full 7 days with every measure under 20%", () => {
    expect(cloudChart(detail()).idleRisk).toBe(false);
    expect(cloudChart(detail()).idle).toContain("Memory is above it");
    expect(cloudChart(detail({ idle: { days: 7, cpuP95: 3, memP95: 12 } })).idleRisk).toBe(true);
    expect(cloudChart(detail({ idle: { days: 6.5, cpuP95: 3, memP95: 12 } })).idleRisk).toBe(false);
  });
});

describe("span", () => {
  it("reads seconds, minutes and hours", () => {
    expect(span("2026-12-21T00:00:00Z", "2026-12-21T00:00:01.4Z")).toBe("1.4 s");
    expect(span("2026-12-21T00:00:00Z", "2026-12-21T00:04:00Z")).toBe("4 min");
    expect(span("2026-12-21T00:00:00Z", "2026-12-21T02:05:00Z")).toBe("2 h 5 min");
    expect(span(null, "2026-12-21T00:00:00Z")).toBe("—");
  });
});

describe("cloud jobs: AI used (ATLAS-CTRL-001 Phase 2)", () => {
  it("names the models and the setting revision, and says when the log wasn't read", () => {
    expect(jobAi(null)).toBe("Not recorded");
    expect(jobAi(undefined)).toBe("Not recorded");
    expect(jobAi({ calls: 0, models: [], configRev: null })).toBe("No model");
    expect(jobAi({ calls: 2, models: ["gemini-2.5-flash"], configRev: 3 })).toBe("gemini-2.5-flash · 2 calls · setting rev 3");
    expect(jobAi({ calls: 1, models: ["gemini-2.5-flash-lite"], configRev: 0 })).toBe("gemini-2.5-flash-lite · 1 call · default setting");
    expect(jobAi({ calls: 1, models: ["claude-haiku"], configRev: null })).toBe("claude-haiku · 1 call · setting not recorded");
  });
});
