import { describe, expect, it } from "vitest";
import { classify } from "./taxonomy";
import { groupBundles } from "./bundles";
import { SMART_COLLECTIONS } from "./collections";
import { extractInsights } from "./insights";
import { lineDiff } from "./diff";
import { exampleWorkbook, readWorkbook } from "./officeFiles";
import type { OutputSummary } from "./model";

// Phase 7: the Library stays quick at the sizes it promises (5,000 outputs, 256 KB text previews,
// 4,000-line diffs, 5,000-row sheets). Generous limits so slow CI machines don't flake.
const time = async (f: () => unknown) => {
  const t = performance.now();
  await f();
  return performance.now() - t;
};

const outputs = (n: number): OutputSummary[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `out_${i.toString(16).padStart(20, "0")}`,
    outputKey: `agent-${i % 40}:report-${i}`,
    versions: 1,
    updatedAt: "2026-12-04T12:00:00Z",
    latest: { version: 1, title: ["System Health Report", "Next Steps (Action Plan)", "Weekly market brief", "Deploy log.log", "Orders export"][i % 5] + ` ${i}`, format: "text", mime: "text/plain", size: 100, summary: null, agent: `agent-${i % 40}`, task: null, workflow: "wf", execution: `n8n-${i}`, runUrl: `https://x.app.n8n.cloud/workflow/w/executions/${Math.floor(i / 6)}`, project: null, building: null, via: "n8n", sourceUrl: null, checksum: null, storage: "saved", storageError: null, storageAttempts: 1, verifiedAt: null, approval: "not_required", producedAt: "2026-12-04T12:00:00Z", createdAt: "2026-12-04T12:00:00Z", sample: false },
  })) as OutputSummary[];

describe("Library performance at its limits", () => {
  it("classifies, bundles and matches 5,000 outputs quickly", async () => {
    const list = outputs(5000);
    expect(await time(() => list.forEach((o) => classify({ title: o.latest.title, mime: o.latest.mime, format: o.latest.format, outputKey: o.outputKey })))).toBeLessThan(500);
    expect(await time(() => groupBundles(list))).toBeLessThan(500);
    expect(await time(() => SMART_COLLECTIONS.forEach((c) => list.forEach((o) => c.match({ ...o.latest, outputKey: o.outputKey }))))).toBeLessThan(1000);
  });

  it("reads a 256 KB report and diffs 4,000 lines without stalling", async () => {
    const md = Array.from({ length: 8000 }, (_, i) => (i % 50 === 0 ? `## Issues ${i}` : `- Check ${i} failed with a long explanation line`)).join("\n").slice(0, 256 * 1024);
    expect(await time(() => extractInsights(md))).toBeLessThan(1500);
    const a = Array.from({ length: 4000 }, (_, i) => `line ${i}`).join("\n");
    const b = a.replace("line 2000", "changed").replace("line 10\n", "");
    expect(await time(() => expect(lineDiff(a, b)).not.toBeNull())).toBeLessThan(2000);
  });

  it("reads a 5,000-row workbook", async () => {
    const wb = exampleWorkbook([{ name: "Big", rows: [["A", "B", "C"], ...Array.from({ length: 5000 }, (_, i) => [`r${i}`, i, i * 2])] }]);
    let rows = 0;
    expect(await time(async () => (rows = (await readWorkbook(wb)).sheets[0].rows.length))).toBeLessThan(3000);
    expect(rows).toBe(5000);
  });
});
