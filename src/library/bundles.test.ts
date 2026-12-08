import { describe, expect, it } from "vitest";
import { bundleKeyOf, groupBundles, runOf } from "./bundles";
import type { OutputSummary, OutputVersion } from "./model";

const v = (over: Partial<OutputVersion>): OutputVersion =>
  ({ version: 1, title: "t", format: "text", mime: "text/plain", size: 1, summary: null, agent: "atlas-health-monitor", task: null, workflow: null, execution: "x", runUrl: null, project: null, building: null, via: "n8n", sourceUrl: null, checksum: null, storage: "saved", storageError: null, storageAttempts: 1, verifiedAt: null, approval: "not_required", producedAt: "2026-12-04T12:15:10.582Z", createdAt: "2026-12-04T12:15:10.582Z", sample: false, ...over }) as OutputVersion;
const o = (id: string, over: Partial<OutputVersion>): OutputSummary => ({ id, outputKey: id, latest: v(over), versions: 1, updatedAt: "2026-12-04T12:15:10.582Z" });
const RUN = "https://khaneil.app.n8n.cloud/workflow/dNjG5zzqCdRsxTbM/executions/1625";

describe("Execution bundles", () => {
  it("reads the run from an n8n or GitHub run link, else the execution id", () => {
    expect(runOf({ runUrl: RUN, execution: "n8n-1625-report" })?.key).toBe("n8n:dNjG5zzqCdRsxTbM:1625");
    expect(runOf({ runUrl: "https://github.com/khaneilcampbell/ai-ops-atlas/actions/runs/123", execution: "a" })?.key).toBe("gh:123");
    expect(runOf({ runUrl: "https://github.com/khaneilcampbell/ai-ops-atlas/actions", execution: "dev-1" })?.key).toBe("exec:dev-1");
  });

  it("groups one agent's files from one run, keeps order, and leaves everything else single", () => {
    const list = [
      o("a", { runUrl: RUN, execution: "n8n-1625-run", approval: "awaiting", task: "system-health-check" }),
      o("lonely", { execution: "n8n-9" }),
      o("b", { runUrl: RUN, execution: "n8n-1625-report" }),
      // Same run, different agent (self-reports write every agent's files in one run): its own bundle.
      o("c", { runUrl: RUN, execution: "n8n-1625-x", agent: "site-builder" }),
    ];
    const entries = groupBundles(list);
    expect(entries.map((e) => (e.kind === "single" ? e.output.id : e.outputs.map((m) => m.id).join("+")))).toEqual(["a+b", "lonely", "c"]);
    const b = entries[0];
    expect(b.kind === "bundle" && b.awaiting).toBe(1);
    expect(b.kind === "bundle" && b.runLabel).toBe("n8n execution 1625");
    expect(b.kind === "bundle" && b.task).toBe("system-health-check");
  });

  it("never groups by time or title alone", () => {
    const list = [o("a", { execution: "e1", title: "Report" }), o("b", { execution: "e2", title: "Report" })];
    expect(groupBundles(list).every((e) => e.kind === "single")).toBe(true);
    expect(bundleKeyOf(v({ execution: "" }))).toBeNull();
  });
});

describe("Renditions and duplicates", () => {
  it("links outputs whose key differs only by a format suffix", async () => {
    const { renditionFamily, renditionsOf } = await import("./bundles");
    expect(renditionFamily("nina-report-pdf")).toBe("nina-report");
    expect(renditionFamily("nina-report")).toBeNull();
    const list = [o("nina-report-pdf", {}), o("nina-report-xlsx", {}), o("nina-reporting-pdf", {}), o("other", {})];
    expect(renditionsOf(list[0], list).map((x) => x.id)).toEqual(["nina-report-xlsx"]);
    expect(renditionsOf(list[3], list)).toEqual([]);
  });

  it("names the earlier version with the same checksum", async () => {
    const { duplicateOf } = await import("./bundles");
    const h = [{ version: 1, checksum: "aa" }, { version: 2, checksum: "bb" }, { version: 3, checksum: "aa" }];
    expect(duplicateOf(h[2], h)).toBe(1);
    expect(duplicateOf(h[1], h)).toBeNull();
    expect(duplicateOf({ version: 4, checksum: null }, h)).toBeNull();
  });
});
