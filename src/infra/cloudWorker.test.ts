import { describe, expect, it } from "vitest";
import { cloudWorkerView, fetchCloudWorker, uptimeText, type RuntimeStatus } from "./cloudWorker";

const NOW = Date.parse("2026-12-20T22:30:00Z");
const metrics = { cpu_pct: 0.13, load_1m: 0.05, uptime_s: 34_501, mem_used_mb: 324.34, mem_total_mb: 952.12, disk_used_gb: 9.43, disk_total_gb: 48.4, crew_runtime: 1 };
const status = (over: Partial<RuntimeStatus> = {}): RuntimeStatus => ({
  configured: true,
  workers: [{ workerId: "atlas-cloud-runtime-01", state: "running", version: "atlas-runtime-worker/1", concurrency: 1, lastHeartbeatAt: "2026-12-20T22:28:00Z", online: true, metrics }],
  jobs: { queued: 0, running: 0, reported24h: 1, failed24h: 0, expired24h: 0 },
  lastReportedAt: "2026-12-20T13:38:39Z",
  lastReport: { missionCode: "ATLAS-011", title: "Cloud readiness review", agentId: "benjaire-ops-monitor", at: "2026-12-20T13:38:39Z" },
  ...over,
});

describe("Cloud worker card", () => {
  it("answers the three questions from the worker's own heartbeat and the job queue", () => {
    const v = cloudWorkerView(status(), NOW);
    expect(v.health).toBe("running");
    expect(v.badge).toBe("Running");
    expect(v.answers.map((a) => a.answer)).toEqual(["Yes", "1 job in 24 h", "Always Free"]);
    expect(v.answers[0].detail).toBe("Heartbeat 2 min ago · up 9 h");
    expect(v.answers[1].detail).toBe("0 failed · 0 waiting");
    expect(v.answers[2].detail).toContain("crews on");
    expect(v.bars.map((b) => [b.label, b.text])).toEqual([
      ["Memory", "324 of 952 MB"],
      ["Disk", "9.4 of 48 GB"],
      ["CPU", "0.1% · load 0.05"],
    ]);
    expect(v.details.find((d) => d.label === "Last report")!.value).toBe("ATLAS-011 · Cloud readiness review · 9 h ago");
  });

  it("never shows a quiet worker as running, and says work isn't moved to the Macs", () => {
    const quiet = status({ workers: [{ ...status().workers[0], online: false, lastHeartbeatAt: "2026-12-20T21:00:00Z" }] });
    const v = cloudWorkerView(quiet, NOW);
    expect(v.health).toBe("quiet");
    expect(v.answers[0].answer).toBe("No");
    expect(v.answers[0].detail).toContain("nothing moves to your Macs");
  });

  it("tells a site with no worker yet apart from one with no runtime key", () => {
    expect(cloudWorkerView(status({ workers: [] }), NOW).health).toBe("none");
    const unset = cloudWorkerView(status({ workers: [], configured: false }), NOW);
    expect(unset.health).toBe("not-set-up");
    expect(unset.answers[0].detail).toContain("ATLAS_RUNTIME_TOKEN");
  });

  it("leaves out a vital the worker didn't report instead of guessing it", () => {
    const v = cloudWorkerView(status({ workers: [{ ...status().workers[0], metrics: { cpu_pct: 12 } }] }), NOW);
    expect(v.bars.map((b) => b.label)).toEqual(["CPU"]);
    expect(v.answers[0].detail).toBe("Heartbeat 2 min ago");
    expect(v.answers[2].detail).not.toContain("crews");
  });

  it("counts failed and expired jobs together and shows running ones", () => {
    const v = cloudWorkerView(status({ jobs: { queued: 2, running: 1, reported24h: 3, failed24h: 1, expired24h: 1 } }), NOW);
    expect(v.answers[1]).toMatchObject({ answer: "3 jobs in 24 h", detail: "2 failed · 2 waiting · 1 running" });
  });

  it("formats uptime", () => {
    expect(uptimeText(600)).toBe("10 min");
    expect(uptimeText(34_501)).toBe("9 h");
    expect(uptimeText(200_000)).toBe("2 d 7 h");
  });
});

describe("reading the worker's status", () => {
  it("reads the Mac app's answer through its sync key", async () => {
    const asked: unknown[] = [];
    const r = await fetchCloudWorker(fetch, true, async (cmd, args) => (asked.push([cmd, args]), status()));
    expect(asked).toEqual([["live_owner_read", { kind: "runtime" }]]);
    expect(r.state).toBe("ready");
  });

  it("says website sync is off on a Mac without it", async () => {
    expect((await fetchCloudWorker(fetch, true, async () => null)).state).toBe("off");
  });
});
