import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";

const require = createRequire(import.meta.url);
const E = require("./engine.cjs");
const { synthetic, NOW } = require("./fixtures/synthetic.cjs");

const cycleOf = (over, opts) => {
  const { agents, ctx } = synthetic(over);
  return E.buildCycle(agents, ctx, opts);
};
const rowOf = (c, id) => c.agents.find((r) => r.agent_id === id);
// The detailed per-agent pages still print in the cycle PDF (buildPdf); each agent's own file is the Intelligence Report.
const cyclePdfOf = (c, id) => E.buildPdf(E.agentCycle(c, rowOf(c, id))).bytes.toString("latin1");
const recsOf = (c, id) => c.recs.filter((r) => r.agent_id === id).map((r) => r.rule);

describe("every agent gets a report", () => {
  it("one row per catalog agent, including idle, unlinked and unreadable ones", () => {
    const { agents } = synthetic();
    const c = cycleOf();
    expect(c.agents.map((r) => r.agent_id)).toEqual(agents.map((a) => a.id));
    for (const r of c.agents) for (const k of ["catalog_status", "live_state", "data_state", "runs_seen", "last_run", "budget", "stale_flags", "memory_service"]) expect(String(r[k]).length, `${r.agent_id}.${k}`).toBeGreaterThan(0);
  });
  it("works with no agents and no runs at all", () => {
    const c = cycleOf((agents) => ({ agents: [] }));
    expect(c.counts).toMatchObject({ agents: 0, runs: 0, recs: 0, successRate: null });
    expect(E.buildPdf(c).pages).toBeGreaterThan(0);
    expect(E.buildXlsx(E.workbookSheets(c)).length).toBeGreaterThan(0);
  });
});

describe("metrics", () => {
  it("counts runs, success rate over finished runs, median and longest", () => {
    const c = cycleOf();
    const s = rowOf(c, "steady-scheduler");
    expect(s).toMatchObject({ runs_total: 8, succeeded: 8, failed: 0, success_rate: "100%", scheduled_runs: 8, manual_runs: 0, longest_duration: "15 min", live_state: "Scheduled" });
    expect(s.median_duration).toBe("44 s");
    expect(s.schedules_et).toBe("Steady report: 07:00");
    const f = rowOf(c, "flaky-builder");
    expect(f).toMatchObject({ runs_total: 4, succeeded: 2, failed: 2, success_rate: "50%", event_runs: 2, scheduled_runs: 2 });
    expect(f.last_failure).toMatch(/^23 Nov, 9:00 AM · GitHub build\.yml$/);
    expect(f.schedules_et).toContain("04:00"); // 09:00 UTC cron in New York
  });
  it("a running run is neither a success nor a failure", () => {
    const c = cycleOf((agents, ctx) => { ctx.execs.get("wfManual01").push({ startedAt: new Date(NOW - 60000).toISOString(), status: "running", mode: "manual" }); });
    const g = rowOf(c, "hand-runner");
    expect(g).toMatchObject({ runs_total: 7, succeeded: 6, failed: 0, other: 1, success_rate: "100%" });
  });
  it("names the busiest hours in New York time", () => {
    expect(rowOf(cycleOf(), "steady-scheduler").busiest_hours_et).toBe("7 AM (8)");
  });
});

describe("missing, unconnected and stale data are never zero", () => {
  const c = cycleOf();
  it("no workflow linked is 'No data', with blank numbers", () => {
    const r = rowOf(c, "on-request");
    expect(r).toMatchObject({ data_state: "No data", runs_seen: E.NO_DATA, runs_total: "", succeeded: "", failed: "", success_rate: "No data", last_run: "No data" });
  });
  it("an unreadable source is 'Not connected', with blank numbers", () => {
    const r = rowOf(c, "unreachable");
    expect(r).toMatchObject({ data_state: "Not connected", live_state: "Not connected", runs_total: "", failed: "", last_failure: "Not connected" });
    expect(r.runs_seen).toContain("HTTP 401");
  });
  it("read with nothing in the window is '0 runs', and flagged as unproven", () => {
    const r = rowOf(c, "quiet-watcher");
    expect(r).toMatchObject({ data_state: "Read", runs_total: 0, success_rate: "No runs in the window" });
    expect(r.stale_flags).toContain("health unknown, not proven");
    expect(r.stale_flags).toContain("no failures seen does not mean healthy");
  });
  it("Atlas memory not connected says so instead of 0", () => {
    expect(rowOf(c, "steady-scheduler")).toMatchObject({ atlas_runs: "Not connected", atlas_memory_items: "Not connected" });
  });
  it("Atlas memory connected shows counts across the agent and what it owns", () => {
    const d = cycleOf((agents, ctx) => { ctx.atlas = { connected: true, note: "Connected", by: new Map([["hand-runner", { runs: 2, memoryItems: 1 }], ["hand-runner-sync", { runs: 3, memoryItems: 0 }]]) }; });
    expect(rowOf(d, "hand-runner")).toMatchObject({ atlas_runs: 5, atlas_memory_items: 1, memory_service: "Connected" });
    expect(recsOf(d, "steady-scheduler")).toContain("memory-empty");
    expect(recsOf(d, "hand-runner")).not.toContain("memory-empty");
  });
  it("budget the catalog does not state is 'Not documented'", () => {
    expect(rowOf(c, "flaky-builder").budget).toBe("Not documented");
    expect(rowOf(c, "steady-scheduler").budget).toBe("$5 a month cap");
  });
  it("a last run over a week old is a stale warning", () => {
    const d = cycleOf((agents, ctx) => { ctx.execs.set("wfSteady01", [{ startedAt: new Date(NOW - 9 * 86400000).toISOString(), stoppedAt: new Date(NOW - 9 * 86400000 + 5000).toISOString(), status: "success", mode: "trigger" }]); });
    expect(rowOf(d, "steady-scheduler").stale_flags).toMatch(/over 7 days ago/);
    expect(recsOf(d, "steady-scheduler")).toContain("active-but-quiet");
  });
  it("a GitHub list cut at one page says so instead of claiming 30 days", () => {
    const d = cycleOf((agents, ctx) => { ctx.ghTotal = new Map([["demo/app/build.yml", 240]]); });
    const r = rowOf(d, "flaky-builder");
    expect(r.window).toContain("newest runs only: build.yml (newest 4 of 240)");
    expect(r.stale_flags).toContain("less than 30 days");
    expect(d.sources.find((s) => s.source === "GitHub Actions").note).toContain("1 cut short");
  });
  it("each source states its window, retention and availability", () => {
    const by = Object.fromEntries(c.sources.map((s) => [s.source, s]));
    expect(by["n8n executions"]).toMatchObject({ coverage: "16 Nov 2026 to 23 Nov 2026", availability: "Partly available (1 of 5 not read)" });
    expect(by["n8n executions"].retention).toMatch(/About 7 days/);
    expect(by["GitHub Actions"]).toMatchObject({ coverage: "24 Oct 2026 to 23 Nov 2026", availability: "Available" });
    expect(by["Atlas records (memory service)"]).toMatchObject({ availability: "Not connected", coverage: "None" });
    for (const s of c.sources) expect(s.collected_at).toBe(new Date(NOW).toISOString());
  });
});

describe("recommendation rules", () => {
  const c = cycleOf();
  it("fires exactly the rule each synthetic agent is built for", () => {
    expect(recsOf(c, "steady-scheduler")).toEqual(["dependency-failing", "slow-run", "catalog-behind"]);
    expect(recsOf(c, "flaky-builder")).toEqual(["failed-runs"]);
    expect(recsOf(c, "quiet-watcher")).toEqual(["successes-not-kept", "active-but-quiet", "outputs-undocumented"]);
    expect(recsOf(c, "on-request")).toEqual(["no-workflow"]);
    expect(recsOf(c, "unreachable")).toEqual(["source-unavailable", "no-team"]);
    expect(recsOf(c, "draft-keeper")).toEqual(["drafts-as-operational"]);
    expect(recsOf(c, "hand-runner")).toEqual(["mostly-manual"]);
  });
  it("every recommendation cites its rule, condition and evidence, and is only a suggestion", () => {
    const ids = new Set(E.RULES.map((r) => r.id));
    for (const r of c.recs) {
      expect(ids.has(r.rule)).toBe(true);
      expect(r.condition).toBe(E.RULES.find((x) => x.id === r.rule).condition);
      expect(r.evidence.length).toBeGreaterThan(5);
      expect(r.review_status).toBe(E.REVIEW_STATUS);
      expect(["High", "Medium", "Low"]).toContain(r.priority);
    }
  });
  it("failures are high priority when the latest run failed", () => {
    expect(c.recs.find((r) => r.rule === "failed-runs").priority).toBe("High");
  });
  it("an idle agent with no runs is not told to fix its trigger", () => {
    const d = cycleOf((agents) => { agents.find((a) => a.id === "quiet-watcher").status = "idle"; });
    expect(recsOf(d, "quiet-watcher")).toEqual(["successes-not-kept", "outputs-undocumented"]);
  });
});

describe("report times", () => {
  it("never puts two agents in one slot, and the most-run agent picks first", () => {
    const { agents, ctx } = synthetic();
    const c = E.buildCycle(agents.map((a) => ({ ...a, slot: "" })), ctx, { pick: true });
    const times = c.schedule.map((s) => s.reports_at_et);
    expect(new Set(times).size).toBe(times.length);
    expect(c.conflicts).toEqual([]);
    for (const t of times) expect(t).toMatch(/^(0[7-9]|1\d|2[01]):[03]0$/);
  });
  it("keeps clear of an agent's runs and schedules", () => {
    const busy = E.busyOf([], [9 * 60], "America/New_York");
    const r = E.pickSlots([{ id: "a", busy }]);
    expect(E.scoreSlot(Number(r.a.slot.slice(0, 2)) * 60 + Number(r.a.slot.slice(3)), busy)).toBe(0);
  });
  it("more agents than slots: the rest get no slot rather than a clash", () => {
    const many = Array.from({ length: 32 }, (_, i) => ({ id: `a${String(i).padStart(2, "0")}`, busy: [] }));
    const r = E.pickSlots(many);
    const given = Object.values(r).filter((x) => x.slot);
    expect(given.length).toBe(30);
    expect(new Set(given.map((x) => x.slot)).size).toBe(30);
    expect(Object.values(r).filter((x) => !x.slot)[0].reason).toMatch(/No free slot/);
  });
  it("reports shared slots as conflicts", () => {
    expect(E.slotConflicts({ a: "09:00", b: "09:00", c: "10:00" })).toEqual(["09:00: a, b"]);
  });
  it("the repo schedule has one agent per slot", () => {
    const text = readFileSync(new URL("../../catalog/workspace/self-reports.yaml", import.meta.url), "utf8");
    const slots = Object.fromEntries([...text.matchAll(/^ {4}([a-z0-9-]+): "(\d\d:\d\d)"$/gm)].map((m) => [m[1], m[2]]));
    expect(Object.keys(slots).length).toBeGreaterThan(10);
    expect(E.slotConflicts(slots)).toEqual([]);
  });
  it("reads cron and n8n schedule rules in New York time, across DST", () => {
    expect(E.cronTimes("30 13 * * 1-5", "UTC", "America/New_York")).toEqual([8 * 60 + 30]);
    expect(E.cronTimes("0 */6 * * *", "local", "America/New_York")).toEqual([0, 360, 720, 1080]);
    expect(E.cronTimes("0 0 9 * * *", "local", "America/New_York", true)).toEqual([540]);
    expect(E.n8nSchedules({ nodes: [{ type: "n8n-nodes-base.scheduleTrigger", parameters: { rule: { interval: [{ field: "hours", hoursInterval: 12, triggerAtMinute: 5 }] } } }] }, "America/New_York")).toEqual([5, 725]);
    expect(E.fmtLocal("2026-07-01T13:00:00Z", "America/New_York")).toBe("1 Jul, 9:00 AM");
    expect(E.fmtLocal("2026-12-01T13:00:00Z", "America/New_York")).toBe("1 Dec, 8:00 AM");
  });
});

describe("PDF", () => {
  const c = cycleOf(undefined, { failures: ["Excel workbook: upload failed (HTTP 500)"] });
  const pdf = E.buildPdf(c);
  const text = pdf.bytes.toString("latin1");
  it("is a well-formed PDF with an xref that points at its objects", () => {
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    const xref = Number(text.match(/startxref\n(\d+)/)[1]);
    expect(text.slice(xref, xref + 4)).toBe("xref");
    const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    offsets.forEach((o, i) => expect(text.slice(o).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });
  it("has the summary, every agent, the sources page and the failure note", () => {
    for (const s of ["Executive summary", "Report schedule", "Sources and retention", "Not completed this cycle", ...c.agents.map((a) => a.agent)]) expect(text).toContain(s);
  });
});

describe("Excel workbook", () => {
  const c = cycleOf();
  const files = unzipSync(new Uint8Array(E.buildXlsx(E.workbookSheets(c))));
  const xml = (n) => strFromU8(files[n]);
  it("has its sheets in order", () => {
    expect([...xml("xl/workbook.xml").matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1])).toEqual(["Overview", "Agent Reports", "Workflow Recommendations", "Workflows", "Organization", "Daily Runs", "Atlas Database", "Autonomy", "Figures", "Source Health", "KPIs", "Layers", "Sources"]);
    for (let i = 1; i <= 13; i++) expect(files[`xl/worksheets/sheet${i}.xml`]).toBeTruthy();
    expect(xml("[Content_Types].xml")).toContain("spreadsheetml.sheet.main+xml");
  });
  it("one Agent Reports row per agent and one recommendation row per suggestion", () => {
    expect((xml("xl/worksheets/sheet2.xml").match(/<row /g) || []).length).toBe(c.agents.length + 1);
    expect((xml("xl/worksheets/sheet3.xml").match(/<row /g) || []).length).toBe(c.recs.length + 1);
    expect(xml("xl/worksheets/sheet3.xml")).toContain("Review status");
    expect(xml("xl/worksheets/sheet13.xml")).toContain("Coverage window");
    expect(xml("xl/worksheets/sheet12.xml")).toContain("Actual commercial outcomes");
    expect(xml("xl/worksheets/sheet9.xml")).toContain("How it is worked out");
    expect(xml("xl/worksheets/sheet10.xml")).toContain("Evidence links");
    expect(xml("xl/worksheets/sheet11.xml")).toContain("Overall");
  });
  it("leaves unknown numbers blank instead of writing 0", () => {
    const sheet = xml("xl/worksheets/sheet2.xml");
    const row = sheet.split("<row ").find((r) => r.includes("Drew Lake"));
    expect(row).not.toMatch(/<v>0<\/v>/);
  });
  it("escapes text safely", () => {
    const d = cycleOf((agents) => { agents[0].name = 'A & B <"x">'; });
    const s = strFromU8(unzipSync(new Uint8Array(E.buildXlsx(E.workbookSheets(d))))["xl/worksheets/sheet2.xml"]);
    expect(s).toContain("A &amp; B &lt;&quot;x&quot;&gt;");
  });
  it("zip CRCs match", () => {
    expect(E.crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
  });
});

describe("safety", () => {
  it("the engine makes no network calls and holds no keys", () => {
    const src = readFileSync(new URL("./engine.cjs", import.meta.url), "utf8");
    expect(src).not.toMatch(/fetch\(|httpRequest|require\(|import /);
    expect(src).not.toMatch(/Bearer |api[_-]?key\s*[:=]|sk-[A-Za-z0-9]/i);
  });
  it("predictable Library files, one key each", () => {
    expect(E.FILES.pdf.fileName).toBe("atlas-agent-self-reports.pdf");
    expect(E.FILES.workbook.fileName).toBe("atlas-agent-self-reports.xlsx");
    expect(new Set(Object.values(E.FILES).map((f) => f.outputKey)).size).toBe(3);
  });
});

describe("a PDF, an Excel workbook and data per agent for the Knowledge & Research Center", () => {
  const c = cycleOf();
  const all = E.agentFiles(c);
  const files = all.filter((f) => f.format !== "data");
  it("every agent gets exactly a PDF, a workbook and a data file, under its own id and keys", () => {
    expect(all).toHaveLength(c.agents.length * 3);
    for (const row of c.agents) expect(all.filter((f) => f.agentId === row.agent_id).map((f) => f.outputKey)).toEqual(["pdf", "xlsx", "json"].map((x) => `${row.agent_id}:work-report-${x}`));
    expect(new Set(all.map((f) => f.outputKey)).size).toBe(all.length);
    for (const row of c.agents) {
      const mine = files.filter((f) => f.agentId === row.agent_id);
      expect(mine.map((f) => f.format)).toEqual(["pdf", "spreadsheet"]);
    }
    expect(new Set(files.map((f) => f.outputKey)).size).toBe(files.length);
    for (const f of files) expect(f.ok).toBe(true);
    expect(E.LIBRARY_BUILDING).toBe("service:financial:financial-planning");
  });
  it("both files carry the agent's own data; no runs says 'No data in window' in both", () => {
    for (const f of files) {
      const row = rowOf(c, f.agentId);
      const bytes = Buffer.from(f.base64, "base64");
      const text = f.format === "pdf" ? bytes.toString("latin1") : Object.values(unzipSync(new Uint8Array(bytes))).map((b) => strFromU8(b)).join("\n");
      if (f.format === "pdf") {
        expect(text.startsWith("%PDF-1.4")).toBe(true);
        expect(text).toContain(`(${row.agent}) Tj`);
        expect(text).toContain("(AGENT INTELLIGENCE REPORT) Tj");
      } else {
        const sheet = strFromU8(unzipSync(new Uint8Array(bytes))["xl/worksheets/sheet1.xml"]);
        expect(sheet).toContain(row.agent);
        expect(sheet).toContain("Runs in window");
      }
      expect(f.noData).toBe(!(Number(row.runs_total) > 0));
      if (f.noData) expect(text).toContain("No data in window");
      else expect(text).not.toContain("No data in window");
    }
  });
  it("the data file is the same report for the Work report tab, without the picture", () => {
    for (const f of all.filter((x) => x.format === "data")) {
      const row = rowOf(c, f.agentId);
      expect(f).toMatchObject({ ok: true, mime: "application/json", fileName: E.intelligenceNames(row.agent).json.fileName, title: `${row.agent} \u2014 Intelligence Data (JSON)` });
      const d = JSON.parse(Buffer.from(f.base64, "base64").toString("utf8"));
      expect(d).toMatchObject({ schema: E.REPORT_SCHEMA, agentId: row.agent_id, agent: row.agent, stamp: c.stamp, row, producer: E.PRODUCER, repository: E.REPOSITORY, type: E.REPORT_TYPE });
      for (const k of ["profile", "summary", "alignment", "kpis", "accomplishments", "impact", "knowledge", "collaboration", "risks", "actions", "evidence", "appendix"]) expect(d, k).toHaveProperty(k);
      expect(d.recs.map((r) => r.rule)).toEqual(c.recs.filter((r) => r.agent_id === row.agent_id).map((r) => r.rule));
      const { intelligence, ...detail } = c.details[row.agent_id];
      expect(intelligence).toBeTruthy();
      expect(d.detail).toEqual(JSON.parse(JSON.stringify(detail)));
      expect(JSON.stringify(d)).not.toMatch(/portrait|\/9j\//);
      expect(d.sources.map((x) => x.source)).toContain("Atlas records (memory service)");
      if (f.noData) expect(d.note).toMatch(/^No data in window/);
    }
    expect(E.REPORT_SCHEMA).toBe("atlas.intelligence-report/3");
  });
  it("says why there is no data instead of showing 0", () => {
    expect(files.find((f) => f.agentId === "on-request").summary).toMatch(/^No data in window: no workflow is linked/);
    expect(files.find((f) => f.agentId === "unreachable").summary).toMatch(/^No data in window: its run source could not be read/);
    expect(files.find((f) => f.agentId === "flaky-builder").summary).toMatch(/^4 runs, 2 failed/);
  });
});

describe("workbook styling", () => {
  it("colours values by what they say, never guessing", () => {
    expect(E.toneOf("priority", "High")).toBe("bad");
    expect(E.toneOf("failed", 2)).toBe("bad");
    expect(E.toneOf("failed", 0)).toBe("good");
    expect(E.toneOf("success_rate", "98%")).toBe("good");
    expect(E.toneOf("success_rate", "50%")).toBe("bad");
    expect(E.toneOf("success_rate", "Not connected")).toBe("none");
    expect(E.toneOf("failed", "")).toBe(null);
    expect(E.toneOf("role", "Builder")).toBe(null);
  });
  it("has bold coloured headers, borders and tab colours", () => {
    const zip = unzipSync(new Uint8Array(E.buildXlsx(E.workbookSheets(cycleOf()))));
    const styles = strFromU8(zip["xl/styles.xml"]);
    expect(styles).toContain('<b/><sz val="11"/><color rgb="FFFFFFFF"/>');
    expect(styles).toContain('style="thin"');
    expect(strFromU8(zip["xl/worksheets/sheet1.xml"])).toContain('<tabColor rgb="FF0F3D2E"/>');
    const sheet = strFromU8(zip["xl/worksheets/sheet3.xml"]);
    expect(sheet).toMatch(/<c r="C\d+" t="inlineStr" s="5"><is><t xml:space="preserve">High</);
  });
});

describe("team, organization and how the work flows (Khaneil, 2026-12-04)", () => {
  const c = cycleOf();
  const d = (id) => c.details[id];
  it("names each agent's team, lead and teammates from the teams file", () => {
    expect(d("steady-scheduler").org).toMatchObject({ team: "Demo Command", lead: "Avery Stone", isLead: true, members: ["Drew Lake"] });
    expect(d("quiet-watcher").org).toMatchObject({ team: "Demo Engineering", lead: "Blake Fern", isLead: false });
    expect(rowOf(c, "unreachable").team).toBe("No team");
  });
  it("lists what an agent depends on and who relies on it, marking cross-team links", () => {
    const o = d("steady-scheduler").org;
    expect(o.dependsOn).toEqual([expect.objectContaining({ id: "flaky-builder", owner: "Blake Fern", team: "Demo Engineering", crossTeam: true, failing: true })]);
    expect(o.dependents.map((x) => [x.name, x.owner, x.crossTeam])).toEqual([["Drew Lake", "Drew Lake", false], ["Demo Record Sync", "Gray Holt", true]]);
  });
  it("never guesses a dependency's health: unread, unlinked and no runs are said as such", () => {
    const one = cycleOf((agents) => ({ agents: agents.filter((a) => a.id === "steady-scheduler") }));
    expect(one.details["steady-scheduler"].org.dependsOn[0].health).toBe("Not read this cycle");
    expect(d("on-request").org.dependsOn[0].health).toMatch(/^8 runs, 0 failed/);
    const locked = cycleOf((agents) => { agents.find((a) => a.id === "on-request").deps = ["unreachable", "quiet-watcher"]; });
    expect(locked.details["on-request"].org.dependsOn.map((x) => x.health)).toEqual(["Not connected", "No runs in the window"]);
  });
  it("says the team is not read when the teams file could not be read, and fires no team rule", () => {
    const blind = cycleOf((agents, ctx) => { ctx.teams = []; });
    expect(blind.details["steady-scheduler"].org.team).toBe("Team not read");
    expect(blind.recs.some((r) => r.rule === "no-team")).toBe(false);
    expect(blind.sources.find((s) => s.source === "Teams and links").availability).toBe("Not connected");
  });
  it("breaks runs down per workflow and leaves unread workflows without numbers", () => {
    expect(d("hand-runner").workflows).toEqual([expect.objectContaining({ name: "Manual sync", source: "n8n", state: "Published", runs: 6, bad: 0, rate: "100%" })]);
    expect(d("unreachable").workflows).toEqual([expect.objectContaining({ state: "Not connected (HTTP 401)", read: false })]);
    expect(d("unreachable").workflows[0].runs).toBeUndefined();
    const rows = E.workflowRows(c);
    expect(rows.find((r) => r.agent === "Emery Vale")).toMatchObject({ runs_total: "", failed: "", success_rate: "Not connected", last_run: "Unknown" });
  });
  it("charts count only runs that were read, by day and by hour in New York", () => {
    const s = d("steady-scheduler");
    expect(s.days).toHaveLength(E.CHART_DAYS);
    expect(s.days.reduce((n, v) => n + v.ok + v.bad + v.other, 0)).toBe(8);
    expect(s.hours[7]).toBe(8);
    const daily = E.dailyRows(c);
    expect(daily.find((r) => r.agent === "Emery Vale").d0).toBe("");
    expect(daily.find((r) => r.agent === "Avery Stone").failed_14).toBe(0);
  });
  it("organization rows say who works with whom", () => {
    const r = E.orgRows(c).find((x) => x.agent === "Avery Stone");
    expect(r).toMatchObject({ team: "Demo Command", is_lead: "Yes", cross_team: 2 });
    expect(r.depends_on).toContain("Blake Fern (Blake Fern, Demo Engineering, Latest run failed");
  });
});

describe("new improvement rules", () => {
  it("warns about a failing dependency with its owner and team", () => {
    const r = cycleOf().recs.find((x) => x.agent_id === "steady-scheduler" && x.rule === "dependency-failing");
    expect(r.suggested_change).toMatch(/Blake Fern \(owned by Blake Fern, Demo Engineering\)/);
    expect(r.evidence).toMatch(/cross-team/);
  });
  it("asks for proof when others rely on an agent whose successes cannot be seen", () => {
    const c = cycleOf((agents, ctx) => { agents.find((a) => a.id === "on-request").deps = ctx.catalog.find((e) => e.id === "on-request").deps = ["quiet-watcher"]; });
    expect(recsOf(c, "quiet-watcher")).toContain("relied-on-unproven");
    expect(c.recs.find((r) => r.rule === "relied-on-unproven").suggested_change).toMatch(/^1 catalog entry depends on its work \(Drew Lake\)/);
  });
  it("flags a model with no spend cap, and a catalog last_run behind the real runs", () => {
    const c = cycleOf((agents) => { agents.find((a) => a.id === "steady-scheduler").budget = ""; });
    expect(recsOf(c, "steady-scheduler")).toEqual(expect.arrayContaining(["model-without-cap", "catalog-behind"]));
    expect(c.recs.find((r) => r.rule === "catalog-behind").suggested_change).toMatch(/23 Nov 2026/);
  });
  it("every rule is listed in the docs table", () => {
    const doc = readFileSync(new URL("../../docs/agent-self-reports.md", import.meta.url), "utf8");
    for (const r of E.RULES) expect(doc, r.id).toContain("| " + r.id + " |");
  });
});

describe("skills run inside their lead's own work", () => {
  const c = cycleOf();
  it("lists the skill as the lead's own, never as someone relying on it", () => {
    const o = c.details["flaky-builder"].org;
    expect(o.skills).toEqual(["Demo Lint Step"]);
    expect(o.dependents.map((d) => d.name)).not.toContain("Demo Lint Step");
    expect(c.details["steady-scheduler"].org.skills).toEqual([]);
  });
  it("the PDF and workbook show it", () => {
    const pdf = Buffer.from(E.agentFiles(c).find((f) => f.agentId === "flaky-builder" && f.format === "pdf").base64, "base64").toString("latin1");
    expect(pdf).toContain("Demo Lint Step");
    expect(cyclePdfOf(c, "flaky-builder")).toContain("Its skills \\(run inside its own runs\\): Demo Lint Step");
    expect(E.orgRows(c).find((r) => r.agent === "Blake Fern").skills).toBe("Demo Lint Step");
  });
});

describe("work report PDF with picture, diagrams and charts", () => {
  const c = cycleOf();
  const files = E.agentFiles(c);
  const pdfOf = (id) => Buffer.from(files.find((f) => f.agentId === id && f.format === "pdf").base64, "base64").toString("latin1");
  it("reads a JPEG's size", () => {
    const jpg = readFileSync(new URL("./portraits/site-builder.jpg", import.meta.url));
    expect(E.jpegInfo(jpg)).toEqual({ w: 192, h: 192, comps: 3 });
    expect(E.jpegInfo(Buffer.from("not a jpeg"))).toBeNull();
  });
  it("embeds the agent's picture once, clipped to a circle", () => {
    const pdf = pdfOf("steady-scheduler");
    expect((pdf.match(/\/Subtype \/Image/g) || []).length).toBe(1);
    expect(pdf).toMatch(/\/Filter \/DCTDecode/);
    expect(pdf).toMatch(/ W n [\d.]+ 0 0 [\d.]+ [\d.]+ [\d.]+ cm \/Im1 Do/);
  });
  it("draws initials when there is no picture, and still makes a valid file", () => {
    const pdf = pdfOf("on-request");
    expect(pdf).not.toMatch(/\/Subtype \/Image/);
    expect(pdf).toContain("(DL) Tj");
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
  });
  it("has the new sections, and says why a chart is empty instead of drawing zeros", () => {
    const pdf = cyclePdfOf(c, "on-request");
    for (const s of ["Role and mission", "Where it sits in the Atlas organization", "How its work flows", "Works with", "Activity charts", "No data: no workflow linked"]) expect(pdf).toContain(s);
    expect(cyclePdfOf(c, "unreachable")).toContain("Not connected: runs unknown");
    expect(cyclePdfOf(c, "unreachable")).toContain("No team lists this agent yet");
  });
  it("the cycle PDF has an organization overview with a page per agent", () => {
    const pdf = E.buildPdf(c);
    expect(pdf.bytes.toString("latin1")).toContain("The Atlas organization");
    expect(pdf.pages).toBeGreaterThanOrEqual(c.agents.length + 1);
    expect((pdf.bytes.toString("latin1").match(/\/Subtype \/Image/g) || []).length).toBe(2);
  });
});

describe("dependencies outside the catalog", () => {
  it("lists a runner or a token apart, with no owner or health invented", () => {
    const c = cycleOf((agents) => { agents.find((a) => a.id === "on-request").deps = ["steady-scheduler", "Python 3 on the runner"]; });
    const o = c.details["on-request"].org;
    expect(o.dependsOn.map((x) => x.id)).toEqual(["steady-scheduler"]);
    expect(o.needs).toEqual(["Python 3 on the runner"]);
    expect(E.orgRows(c).find((r) => r.agent === "Drew Lake").also_needs).toBe("Python 3 on the runner");
  });
});

describe("Atlas database and agent memory in each report", () => {
  const rec = (o) => ({ runs: 0, succeeded: 0, failed: 0, running: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, memoryItems: 0, memoryVerified: 0, memoryToCheck: 0, memoryProcedures: 0, memoryLessons: 0, feedback: 0, feedbackPassed: 0, lastRunAt: null, lastFailureAt: null, memoryUpdatedAt: null, ...o });
  const connected = () => cycleOf((agents, ctx) => {
    ctx.atlas = { connected: true, note: "Connected", windowDays: 30, by: new Map([
      ["steady-scheduler", rec({ runs: 8, succeeded: 8, inputTokens: 1000, outputTokens: 200, costUsd: 0.12, memoryItems: 9, memoryVerified: 2, memoryToCheck: 7, memoryProcedures: 1, memoryLessons: 3, feedback: 4, feedbackPassed: 3, lastRunAt: "2026-12-01T12:00:00.000Z", memoryUpdatedAt: "2026-12-03T10:00:00.000Z" })],
      ["hand-runner-sync", rec({ runs: 2, failed: 1, memoryItems: 1, memoryToCheck: 1, lastRunAt: "2026-12-02T18:00:00.000Z" })],
    ]) };
  });
  it("keeps not connected as unknown, never zero", () => {
    const db = cycleOf().details["steady-scheduler"].database;
    expect(db).toEqual({ connected: false, note: "Not connected yet: the report key is not set up", windowDays: null });
    expect(E.databaseRows(cycleOf()).find((r) => r.agent === "Ari Moss" || r.recorded_for)).not.toHaveProperty("runs");
  });
  it("adds the agent's memory counts and the automations it owns", () => {
    const c = connected();
    const db = c.details["steady-scheduler"].database;
    expect(db).toMatchObject({ connected: true, runs: 8, memoryItems: 9, memoryVerified: 2, memoryToCheck: 7, memoryProcedures: 1, memoryLessons: 3, memoryUpdatedAt: "2026-12-03T10:00:00.000Z" });
    const hand = c.details["hand-runner"].database;
    expect(hand.entries.map((e) => e.name)).toEqual(["Demo Record Sync"]);
    expect(hand).toMatchObject({ runs: 2, failed: 1, memoryToCheck: 1 });
    expect(c.details["on-request"].database).toMatchObject({ connected: true, entries: [] });
  });
  it("prints a database section in the PDF and a sheet in the workbook", () => {
    const c = connected();
    const pdf = cyclePdfOf(c, "steady-scheduler");
    expect(pdf).toContain("Atlas database and agent memory \\(last 30 days\\)");
    expect(pdf).toContain("Reviews of its runs: 3 of 4 passed");
    expect(pdf).toContain("Source: Supabase Postgres");
    expect(pdf).toMatch(/\/Subtype \/Link \/Rect \[[\d. ]+\] \/Border \[0 0 0\] \/A << \/S \/URI \/URI \(https:\/\/supabase\.com\/dashboard\/project\/\w+\) >>/);
    expect(pdf).toMatch(/\/Annots \[\d+ 0 R\]/);
    expect(pdf).not.toContain("ANNOTS");
    const rows = E.databaseRows(c);
    expect(rows.find((r) => r.recorded_for === "Demo Record Sync")).toMatchObject({ runs: 2, to_check: 1 });
    expect(E.workbookSheets(c).map((s) => s.name)).toEqual(expect.arrayContaining(["Atlas Database", "Autonomy"]));
  });
});

describe("autonomy: level, limits and evidence for the next level", () => {
  it("reads the level and its limits from the catalog", () => {
    const au = cycleOf().details["steady-scheduler"].autonomy;
    expect(au).toMatchObject({ level: 2, label: "Approval required", next: 3, nextLabel: "Limited autonomous execution", killSwitch: "Unpublish wfSteady01 in n8n", caps: "1 report a day" });
    expect(au.checks.find((k) => k.id === "kill-switch").state).toBe("Met");
    expect(au.checks.find((k) => k.id === "records").state).toBe("Unknown");
    expect(au.verdict).toMatch(/not enough evidence for level 3 yet/);
  });
  it("marks failures and missing limits as not met, with the evidence", () => {
    const au = cycleOf().details["flaky-builder"].autonomy;
    expect(au.level).toBe(1);
    const by = Object.fromEntries(au.checks.map((k) => [k.id, k]));
    expect(by.success).toMatchObject({ state: "Not met", evidence: "50% succeeded" });
    expect(by.runs.state).toBe("Not met");
    expect(by["kill-switch"].state).toBe("Not met");
  });
  it("never guesses an undocumented level, and never says met without evidence", () => {
    const au = cycleOf().details["on-request"].autonomy;
    expect(au).toMatchObject({ level: null, label: "Not documented", next: null, verdict: "Autonomy level not documented in the catalog" });
    expect(au.checks.find((k) => k.id === "runs").state).toBe("Unknown");
  });
  it("supports considering the next level only when every check is met, and leaves the decision to Khaneil", () => {
    const au = E.autonomyOf({ autonomy: 1, killSwitch: "Unpublish it", caps: "5 a day" }, { readable: true, linked: true, runs: 20, successRate: 100, lastStatus: "succeeded", notKept: [], database: { connected: true, runs: 20, windowDays: 30, feedback: 0 }, team: "Demo Command" });
    expect(au.met).toBe(au.checks.length);
    expect(au.verdict).toBe("Evidence supports considering level 2 (Approval required). Khaneil decides.");
    expect(au.level).toBe(1);
  });
  it("lists each check in the workbook and the PDF", () => {
    const c = cycleOf();
    expect(E.autonomyRows(c).filter((r) => r.agent === "Blake Fern").length).toBe(8);
    expect(cyclePdfOf(c, "steady-scheduler")).toContain("Autonomy: level 2, Approval required");
  });
});

describe("runs for the Atlas database", () => {
  it("files each run under the catalog entry that links its workflow, keyed by source and run id", () => {
    const { agents, ctx } = synthetic();
    const hand = agents.find((a) => a.id === "hand-runner");
    hand.owned[0].n8n = ["wfManual01"];
    const runs = E.mirrorRunsOf(agents, ctx).flat();
    expect(runs.filter((r) => r.workflowId === "wfManual01").every((r) => r.catalogId === "hand-runner-sync")).toBe(true);
    expect(runs.filter((r) => r.catalogId === "steady-scheduler")).toHaveLength(8);
    const gh = runs.filter((r) => r.source === "github");
    expect(gh.map((r) => r.status)).toEqual(["failed", "succeeded", "failed", "succeeded"]);
    expect(gh[0]).toMatchObject({ catalogId: "flaky-builder", workflowId: "demo/app/build.yml" });
    expect(runs.every((r) => typeof r.externalId === "string" && r.finishedAt)).toBe(true);
    for (let i = 1; i < runs.length; i++) expect(Date.parse(runs[i - 1].startedAt)).toBeGreaterThanOrEqual(Date.parse(runs[i].startedAt));
  });
  it("leaves out runs with no id or an unknown status, keeps running ones open, and splits into batches", () => {
    const { agents, ctx } = synthetic();
    const many = Array.from({ length: E.MIRROR_BATCH + 5 }, (_, i) => ({ id: "x" + i, startedAt: new Date(NOW - i * 60000).toISOString(), stoppedAt: null, status: i === 0 ? "running" : "success", mode: "trigger" }));
    ctx.execs.set("wfSteady01", [...many, { startedAt: new Date(NOW).toISOString(), status: "success" }, { id: "odd", startedAt: new Date(NOW).toISOString(), status: "unknown" }]);
    const batches = E.mirrorRunsOf(agents.filter((a) => a.id === "steady-scheduler"), ctx);
    expect(batches.map((b) => b.length)).toEqual([E.MIRROR_BATCH, 5]);
    expect(batches[0][0]).toMatchObject({ externalId: "x0", status: "running", finishedAt: null });
    expect(batches.flat().some((r) => r.externalId === "odd")).toBe(false);
  });
});

describe("workforce intelligence: source health, figures, KPIs", () => {
  const det = (c, id) => c.details[id];
  it("counts busy GitHub workflows in full from GitHub's own totals, and says so", () => {
    const c = cycleOf((agents, ctx) => { ctx.ghTotal = new Map([["demo/app/build.yml", 250]]); ctx.ghCount = new Map([["demo/app/build.yml", { success: 200, failure: 40 }]]); });
    const row = c.agents.find((r) => r.agent_id === "flaky-builder");
    expect(row).toMatchObject({ runs_total: 250, succeeded: 200, failed: 40, success_rate: "83%" });
    expect(row.stale_flags).not.toMatch(/cut at one page/);
    const gh = det(c, "flaky-builder").health.find((h) => h.source === "GitHub Actions");
    expect(gh).toMatchObject({ status: "available" });
    expect(gh.diagnostic).toMatch(/exact/);
    expect(gh.evidence[0].url).toBe("https://github.com/demo/app/actions/workflows/build.yml");
    // Without the counts the page is all it has: partly available and flagged.
    const cut = cycleOf((agents, ctx) => { ctx.ghTotal = new Map([["demo/app/build.yml", 250]]); });
    expect(cut.agents.find((r) => r.agent_id === "flaky-builder")).toMatchObject({ runs_total: 4 });
    expect(det(cut, "flaky-builder").health.find((h) => h.source === "GitHub Actions").status).toBe("partial");
  });
  it("tells a refused database key (unauthorized) from one that is not reachable, and never reads either as zero", () => {
    const refused = cycleOf((agents, ctx) => { ctx.atlas = { connected: false, note: "Not connected (HTTP 403): wrong key", by: new Map() }; });
    const m = Object.fromEntries(det(refused, "steady-scheduler").metrics.map((x) => [x.id, x]));
    expect(m["tasks-assigned"]).toMatchObject({ value: null, status: "unauthorized", statusLabel: "Unauthorized" });
    expect(m["execution-cost"].value).toBeNull();
    expect(det(refused, "steady-scheduler").health.find((h) => h.source === "Atlas database").status).toBe("unauthorized");
    const down = cycleOf();
    expect(det(down, "steady-scheduler").metrics.find((x) => x.id === "tasks-assigned").status).toBe("unavailable");
  });
  it("reads work figures from the database once recorded, with method, window and source on each", () => {
    const c = cycleOf((agents, ctx) => { ctx.atlas = { connected: true, note: "Connected", windowDays: 30, workRecorded: true, by: new Map([["steady-scheduler", { runs: 2, succeeded: 2, costUsd: 0.25, tasksAssigned: 4, tasksCompleted: 3, tasksBlocked: 1, goalTasks: 2, goalRuns: 1, deliverables: 2, deliverablesVerified: 1, approvalsPending: 1 }]]) }; });
    const m = Object.fromEntries(det(c, "steady-scheduler").metrics.map((x) => [x.id, x]));
    expect(m["tasks-assigned"]).toMatchObject({ value: 4, unit: "tasks", source: "Atlas database", window: "Last 30 days", status: "available" });
    expect(m["completion-rate"].value).toBe(75);
    expect(m["goal-contributions"].value).toBe(3);
    expect(m["verified-deliverables"].value).toBe(1);
    expect(m["pending-approvals"].value).toBe(1);
    expect(m["execution-cost"]).toMatchObject({ value: 0.25, unit: "USD" });
    expect(m["open-blockers"].value).toBe(1);
    expect(m["hours-saved"]).toMatchObject({ value: null, status: "not-documented" });
    for (const x of Object.values(m)) for (const k of ["label", "unit", "method", "window", "source", "status"]) expect(x[k], x.id + " " + k).toBeTruthy();
    // Connected, but the mission tables are not there yet: not recorded, not zero.
    const early = cycleOf((agents, ctx) => { ctx.atlas = { connected: true, note: "Connected", windowDays: 30, workRecorded: false, by: new Map() }; });
    expect(det(early, "steady-scheduler").metrics.find((x) => x.id === "tasks-assigned")).toMatchObject({ value: null, status: "not-recorded" });
  });
  it("judges a KPI only from evidence, and gives an overall score only when every KPI is judged", () => {
    const kpis = [{ name: "Runs succeed", kind: "reliability", target: "At least 95% of runs succeed", targetValue: "95" }, { name: "Reviewed before merge", kind: "quality", target: "100%" }];
    const c = cycleOf((agents) => { agents.find((a) => a.id === "steady-scheduler").kpis = kpis; agents.find((a) => a.id === "flaky-builder").kpis = [kpis[0]]; agents.find((a) => a.id === "quiet-watcher").kpis = [kpis[0]]; });
    const s = det(c, "steady-scheduler").evaluation;
    expect(s.kpis[0]).toMatchObject({ state: "Met", sample: 8 });
    expect(s.kpis[1]).toMatchObject({ state: "Not scored" });
    expect(s.score).toBeNull();
    expect(s.verdict).toMatch(/1 of 2 KPIs could be judged/);
    expect(det(c, "flaky-builder").evaluation).toMatchObject({ score: null });
    expect(det(c, "flaky-builder").evaluation.kpis[0].state).toBe("Not enough evidence");
    expect(det(c, "quiet-watcher").evaluation.kpis[0].state).toBe("Not enough evidence");
    const only = cycleOf((agents) => { agents.find((a) => a.id === "steady-scheduler").kpis = [kpis[0]]; });
    expect(det(only, "steady-scheduler").evaluation.score).toBe(100);
    expect(E.rateTarget({ target: "Green on every pull request" })).toBeNull();
    expect(E.rateTarget({ target: "At least 90% of runs succeed" })).toBe(90);
  });
  it("judges a KPI with a measure from the database figure, and never guesses without one", () => {
    const kpis = [
      { name: "Analyses verified", kind: "quality", target: "At least 1", targetValue: "1", measure: "verified_deliverables" },
      { name: "Goal contributions", kind: "impact", target: "At least 5", targetValue: "5", measure: "goal_contributions" },
      { name: "No target", kind: "quality", target: "Some", measure: "reviews_passed" },
      { name: "Bad measure", kind: "quality", target: "x", targetValue: "1", measure: "sales" },
    ];
    const db = { runs: 2, succeeded: 2, deliverables: 2, deliverablesVerified: 1, goalTasks: 2, goalRuns: 1, feedback: 0, feedbackPassed: 0 };
    const c = cycleOf((agents, ctx) => { agents.find((a) => a.id === "steady-scheduler").kpis = kpis; ctx.atlas = { connected: true, note: "Connected", windowDays: 30, workRecorded: true, by: new Map([["steady-scheduler", db]]) }; });
    const k = det(c, "steady-scheduler").evaluation.kpis;
    expect(k[0]).toMatchObject({ state: "Met", sample: 1 });
    expect(k[0].evidence).toMatch(/Verified deliverables: 1 in 30 days/);
    expect(k[1]).toMatchObject({ state: "Not met", sample: 3 });
    expect(k[2].state).toBe("Not scored");
    expect(k[3].state).toBe("Not scored");
    // Database down: not enough evidence, never 0 against the target.
    expect(det(cycleOf((agents) => { agents.find((a) => a.id === "steady-scheduler").kpis = [kpis[0]]; }), "steady-scheduler").evaluation.kpis[0].state).toBe("Not enough evidence");
    // Connected but mission tables not recorded yet.
    const early = cycleOf((agents, ctx) => { agents.find((a) => a.id === "steady-scheduler").kpis = [kpis[0]]; ctx.atlas = { connected: true, note: "Connected", windowDays: 30, workRecorded: false, by: new Map() }; });
    expect(det(early, "steady-scheduler").evaluation.kpis[0]).toMatchObject({ state: "Not enough evidence" });
  });
  it("reads the seven layers separately, each with a status, method and source", () => {
    const c = cycleOf();
    const L = det(c, "steady-scheduler").layers;
    expect(L.map((l) => l.id)).toEqual(E.LAYERS);
    for (const l of L) for (const k of ["label", "status", "statusLabel", "value", "method", "source"]) expect(l[k], l.id + " " + k).toBeTruthy();
    const by = Object.fromEntries(L.map((l) => [l.id, l]));
    expect(by.execution).toMatchObject({ status: "available", value: "100% of 8 finished runs succeeded" });
    expect(by.data_completeness.status).toBe("partial");
    expect(by.deliverable_quality.status).toBe("unavailable");
    expect(by.commercial_outcomes.status).toBe("unavailable");
    expect(by.commercial_outcomes.value).not.toMatch(/\b0\b/);
    // A connected database with recorded work fills the deliverable and impact layers; outcomes still wait for a ledger.
    const kpis = [{ name: "Analyses verified", kind: "quality", target: "At least 1", targetValue: "1", measure: "verified_deliverables" }, { name: "Risks", kind: "quality", target: "Register" }];
    const full = cycleOf((agents, ctx) => { agents.find((a) => a.id === "steady-scheduler").kpis = kpis; ctx.atlas = { connected: true, note: "Connected", windowDays: 30, workRecorded: true, by: new Map([["steady-scheduler", { runs: 2, succeeded: 2, tasksCompleted: 3, goalTasks: 2, goalRuns: 1, deliverables: 2, deliverablesVerified: 1, feedback: 1, feedbackPassed: 1 }]]) }; });
    const f = Object.fromEntries(det(full, "steady-scheduler").layers.map((l) => [l.id, l]));
    expect(f.deliverable_quality).toMatchObject({ status: "available", value: "1 of 2 deliverables verified; 1 of 1 review passed" });
    expect(f.organizational_impact.value).toBe("3 goal contributions, 3 mission tasks completed, 0 verified memory items");
    expect(f.kpi_evidence).toMatchObject({ status: "partial", evidence: "Risks" });
    expect(f.commercial_outcomes.status).toBe("not-recorded");
    expect(det(full, "on-request").layers.find((l) => l.id === "execution").status).toBe("not-applicable");
    expect(E.layerRows(full).filter((r) => r.agent === "Avery Stone")).toHaveLength(7);
  });
  it("completeness, a report id, and a briefing made only of figures in the report", () => {
    const c = cycleOf();
    const d = det(c, "unreachable");
    expect(d.completeness).toMatchObject({ pct: 0, of: 2 });
    expect(det(c, "steady-scheduler").completeness.pct).toBe(50);
    expect(det(c, "on-request").completeness.of).toBe(1);
    expect(det(c, "steady-scheduler").reportId).toMatch(/^WR-steady-scheduler-\d{12}$/);
    const b = det(c, "steady-scheduler").briefing.join(" ");
    expect(b).toMatch(/ran 8 times, 100% of finished runs succeeded \(n8n,/);
    expect(b).toMatch(/cost: not read, because the Atlas database could not be reached/);
    expect(det(c, "unreachable").briefing.join(" ")).toMatch(/Data gaps: n8n executions unavailable/);
    expect(det(c, "on-request").briefing[0]).toMatch(/no workflow linked/);
  });
});

describe("workforce intelligence in the files", () => {
  it("the agent PDF opens with the briefing, figures, sources and the report id; the workbook lists every figure", () => {
    const c = cycleOf();
    const pdf = cyclePdfOf(c, "steady-scheduler");
    for (const t of ["Briefing \\(built only from the figures below, no AI\\)", "Executive figures", "Data sources this cycle", "Report WR-steady-scheduler-"]) expect(pdf).toContain(t);
    expect(E.figureRows(c).length).toBe(c.agents.length * 11);
    expect(E.healthRows(c).filter((r) => r.agent === "Emery Vale").map((r) => r.status_label)).toEqual(["Unavailable", "Unavailable", "Available"]);
    expect(E.kpiRows(c)[0]).toMatchObject({ kpi: "None in its catalog entry" });
  });
});

describe("Agent Intelligence Report (Khaneil, 2026-12-15)", () => {
  const rec = (o) => ({ runs: 0, succeeded: 0, failed: 0, running: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, memoryItems: 0, memoryVerified: 0, memoryToCheck: 0, memoryProcedures: 0, memoryLessons: 0, feedback: 0, feedbackPassed: 0, lastRunAt: null, lastFailureAt: null, memoryUpdatedAt: null, ...o });
  const del = (o) => ({ mission: "ATLAS-001", missionState: "running", key: "copy", version: 1, format: "md", verified: true, createdAt: "2026-11-22T12:00:00.000Z", goalArea: "atlas", goalPriority: "high", goalStatus: "active", ...o });
  const withWork = () => cycleOf((agents, ctx) => {
    ctx.atlas = { connected: true, note: "Connected", windowDays: 30, workRecorded: true, by: new Map([
      ["steady-scheduler", rec({ runs: 8, succeeded: 8, recentDeliverables: [del({}), del({ key: "plan", verified: false }), del({ mission: "ATLAS-002", key: "spec" })] })],
    ]) };
  });
  const intelOf = (c, id) => c.details[id].intelligence;
  const fileOf = (c, id, format) => E.agentFiles(c).find((f) => f.agentId === id && f.format === format);

  it("renames the three files and keeps their output keys, so Library ids and versions carry on", () => {
    const n = E.intelligenceNames("Connor Walsh");
    expect(n.pdf).toEqual({ title: "Connor Walsh — Intelligence Report (PDF)", fileName: "Connor-Walsh-Intelligence-Report.pdf" });
    expect(n.xlsx).toEqual({ title: "Connor Walsh — Intelligence Workbook (XLSX)", fileName: "Connor-Walsh-Intelligence-Workbook.xlsx" });
    expect(n.json).toEqual({ title: "Connor Walsh — Intelligence Data (JSON)", fileName: "Connor-Walsh-Intelligence-Data.json" });
    const c = cycleOf();
    for (const f of E.agentFiles(c)) {
      expect(f.outputKey).toMatch(new RegExp(`^${f.agentId}:work-report-(pdf|xlsx|json)$`));
      expect(f).toMatchObject({ category: "reports", department: "Atlas Data Intelligence Center", template: "agent-intelligence", confidentiality: "internal" });
      expect(f.tags).toEqual(expect.arrayContaining(["agent-intelligence", f.agentId, "work-report"]));
      expect(f.tags.length).toBeLessThanOrEqual(20);
      for (const t of f.tags) expect(t.length).toBeLessThanOrEqual(40);
      expect(f.description).toMatch(/Agent Intelligence Report for .+ Produced by the Atlas Data Intelligence Center, filed in the Atlas Intelligence Library\.$/);
    }
  });

  it("never invents revenue, competency scores or mission progress", () => {
    const c = withWork();
    for (const row of c.agents) {
      const I = intelOf(c, row.agent_id);
      const sales = I.impact.business.find((k) => k.label === "Verified sales");
      expect(sales).toMatchObject({ value: "Unavailable", basis: "unavailable" });
      expect(I.impact.business.find((k) => /hours saved/.test(k.label)).basis).toBe("unavailable");
      expect(I.knowledge.statements.find((s) => /Competency/.test(s.text)).basis).toBe("unavailable");
      // Mission progress is tasks completed over tasks assigned, read from the database; never a guess.
      expect(I.alignment.progress.basis).toBe("verified");
      expect(I.alignment.progress.text).toMatch(/^Mission progress: (no mission tasks assigned|\d+ of \d+ assigned mission tasks? completed)/);
      for (const k of I.kpis) if (k.basis === "unavailable") expect(k.value).toBeNull();
      for (const a of I.actions) expect(a.basis).toBe("recommendation");
    }
  });

  it("mission progress is unavailable without the database and counted from tasks with it", () => {
    expect(intelOf(cycleOf(), "steady-scheduler").alignment.progress.basis).toBe("unavailable");
    const c = cycleOf((agents, ctx) => { ctx.atlas = { connected: true, note: "Connected", windowDays: 30, workRecorded: true, by: new Map([["steady-scheduler", rec({ tasksAssigned: 4, tasksCompleted: 3, tasksBlocked: 1 })]]) }; });
    expect(intelOf(c, "steady-scheduler").alignment.progress).toMatchObject({ basis: "verified", text: expect.stringMatching(/3 of 4 assigned mission tasks completed \(75%\), 1 blocked/) });
  });

  it("verified sales come from the Stripe ledger only: missing or empty is unavailable, rows are counted", () => {
    const sales = (commerce) => {
      const c = cycleOf((agents, ctx) => { ctx.atlas = { connected: true, note: "Connected", windowDays: 30, workRecorded: true, commerce, by: new Map([["steady-scheduler", rec({ runs: 2, succeeded: 2 })]]) }; });
      return { kpi: intelOf(c, "steady-scheduler").impact.business.find((k) => k.label === "Verified sales"), layer: c.details["steady-scheduler"].layers.find((l) => l.id === "commercial_outcomes") };
    };
    for (const commerce of [null, { ledger: true, rowsEver: 0, liveOrders: 0, netCents: 0, currencies: [], lastPaidOn: null, windowDays: 30 }]) {
      const s = sales(commerce);
      expect(s.kpi).toMatchObject({ value: "Unavailable", basis: "unavailable" });
      expect(s.layer.status).toBe("not-recorded");
      expect(s.layer.value).not.toMatch(/\b0\b/);
    }
    const s = sales({ ledger: true, rowsEver: 3, liveOrders: 2, netCents: 1400, currencies: ["usd"], lastPaidOn: "2026-12-14", windowDays: 30 });
    expect(s.kpi.basis).toBe("verified");
    expect(String(s.kpi.value)).toMatch(/^2\b/);
    expect(s.layer).toMatchObject({ status: "available", value: expect.stringMatching(/^2 verified paid orders \(USD 14\.00 net; last paid 2026-12-14/) });
  });

  it("a successful run is execution, a verified deliverable is an outcome", () => {
    const c = withWork();
    const I = intelOf(c, "steady-scheduler");
    const run = I.contributions.find((x) => x.kind === "execution");
    expect(run.value).toMatch(/not a mission outcome or a business result/);
    const dels = I.contributions.filter((x) => x.kind === "deliverable");
    expect(dels.map((x) => x.basis)).toEqual(["verified", "reported", "verified"]);
    for (const x of dels) for (const q of ["what", "objective", "value", "learned", "evidence", "next"]) expect(x[q], q).toBeTruthy();
    expect(I.alignment.missions).toEqual(["ATLAS-001", "ATLAS-002"]);
    // Without the database, nothing is claimed as delivered.
    expect(intelOf(cycleOf(), "steady-scheduler").contributions.filter((x) => x.kind === "deliverable")).toEqual([]);
  });

  it("the PDF has the ten standard sections, bookmarks and the operational appendix", () => {
    const c = cycleOf();
    const pdf = Buffer.from(fileOf(c, "steady-scheduler", "pdf").base64, "base64").toString("latin1");
    for (const [, title] of E.SECTIONS) expect(pdf, title).toContain(`(${title}) Tj`);
    expect(E.SECTIONS).toHaveLength(10);
    expect(pdf).toContain("Operational appendix");
    expect(pdf).toMatch(/\/Type \/Outlines \/First \d+ 0 R \/Last \d+ 0 R \/Count 11/);
    expect(pdf).toContain("/PageMode /UseOutlines");
    expect(pdf).toContain("(ATLAS DATA INTELLIGENCE CENTER) Tj");
    expect(pdf).toContain("Atlas Data Intelligence Center \xb7 Filed in the Atlas Intelligence Library \xb7 No AI wrote this report");
    expect(E.winAnsi("Connor Walsh — report")).toBe("Connor Walsh \x97 report");
  });

  it("the workbook has the nine sheets, live formulas, filters, color rules and only meaningful charts", () => {
    const c = withWork();
    const sheets = E.intelligenceSheets(E.agentCycle(c, rowOf(c, "steady-scheduler")));
    expect(sheets.map((s) => s.name)).toEqual(["Overview", "Strategic Alignment", "Mission Performance", "KPIs", "Deliverables", "Business Impact", "Agent Intelligence", "Risks and Actions", "Evidence and Sources"]);
    const zip = unzipSync(new Uint8Array(Buffer.from(fileOf(c, "steady-scheduler", "spreadsheet").base64, "base64")));
    const xml = (n) => strFromU8(zip[`xl/worksheets/sheet${n}.xml`]);
    expect(xml(1)).toContain("<f>COUNTIF('KPIs'!D5:D200,&quot;Verified&quot;)</f>");
    expect(xml(4)).toMatch(/<pane [^>]*ySplit="4"[^>]*state="frozen"/);
    expect(xml(4)).toContain("<autoFilter ref=");
    expect(xml(4)).toContain("<conditionalFormatting");
    expect(strFromU8(zip["xl/workbook.xml"])).toContain('fullCalcOnLoad="1"');
    // Steady scheduler is an execution role with runs on several days: one run chart. Two missions would chart only for outcome roles.
    expect(Object.keys(zip).filter((k) => /^xl\/charts\/chart\d+\.xml$/.test(k))).toHaveLength(sheets[2].chart ? 1 : 0);
    expect(sheets[4].rows.map((r) => r.basis)).toEqual(["Verified", "Reported, not verified", "Verified"]);
    expect(JSON.stringify(sheets)).not.toMatch(/Grow the site|Site refresh/);
  });
});
