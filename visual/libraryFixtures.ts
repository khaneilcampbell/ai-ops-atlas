import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import type { IngestBody } from "../src/library/model";

// Development examples for the Output Library preview (library.preview.config.ts) and its
// screenshot check. They go through the real ingest code but are marked as examples, and the
// drawer labels them; the hosted site never returns example records.

export const LIBRARY_DEV_TOKEN = "dev-preview-token-not-a-secret-0000000000";

/** A real PNG (a small gold-on-green badge), built here so no binary sits in the repository. */
function png(w = 48, h = 32): string {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows: number[] = [];
  for (let y = 0; y < h; y++) {
    rows.push(0);
    for (let x = 0; x < w; x++) {
      const ring = Math.hypot(x - w / 2, y - h / 2) < h / 3;
      rows.push(...(ring ? [208, 173, 105] : [41, 66, 55]));
    }
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.from(rows))), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}

/** A minimal one-page PDF that says what it is. */
function pdf(): string {
  const text = "BT /F1 18 Tf 60 720 Td (Development example: Weekly operations summary) Tj ET";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1").toString("base64");
}

export interface LibrarySample {
  body: IngestBody;
  /** Store it while the preview bucket refuses writes, to show a missing deliverable. */
  failStorage?: boolean;
}

export function librarySamples(now: number): LibrarySample[] {
  const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000).toISOString();
  const src = (agent: string, execution: string, hoursAgo: number, extra: Partial<IngestBody["source"]> = {}): IngestBody["source"] => ({ agent, execution, producedAt: at(hoursAgo), via: "n8n", ...extra });
  return [
    {
      body: {
        source: src("github-opportunity-scout", "dev-scout-run-1", 170, { via: "github-actions", workflow: "opportunity-scout", runUrl: "https://github.com/khaneilcampbell/ai-ops-atlas/actions" }),
        artifacts: [{ id: "report.json", title: "Opportunity Scout report (example)", mime: "application/json", kind: "report", outputKey: "github-opportunity-scout:report", summary: "Example: three service ideas ranked by days to first dollar.", text: JSON.stringify({ example: true, ideas: [{ title: "Website care plan", days_to_first_dollar: 14 }] }, null, 2) }],
      },
    },
    {
      body: {
        source: src("github-opportunity-scout", "dev-scout-run-2", 3, { via: "github-actions", workflow: "opportunity-scout", runUrl: "https://github.com/khaneilcampbell/ai-ops-atlas/actions" }),
        artifacts: [{ id: "report.json", title: "Opportunity Scout report (example)", mime: "application/json", kind: "report", outputKey: "github-opportunity-scout:report", summary: "Example: four ideas; the top one reuses the Inquiry Manager.", text: JSON.stringify({ example: true, ideas: [{ title: "Inquiry triage for agencies", days_to_first_dollar: 10 }, { title: "Website care plan", days_to_first_dollar: 14 }] }, null, 2) }],
      },
    },
    {
      body: {
        source: src("benjaire-product-lab", "dev-n8n-exec-501", 6, { workflow: "product-lab-weekly", task: "task_dev_example_1" }),
        artifacts: [
          { id: "brief.md", title: "Product research brief (example)", mime: "text/markdown", requiresApproval: true, summary: "Example brief: two candidate products for the shop, awaiting your approval.", text: "# Product research brief\n\n_Development example._\n\n## Candidates\n- **Linen tote**: low cost, steady search demand\n- **Desk planner**: seasonal peak in January\n\n<script>alert('this stays text')</script>\n" },
          { id: "scores.csv", title: "Candidate scores (example)", mime: "text/csv", requiresApproval: true, summary: "Example scores behind the brief.", text: "product,demand,margin,score\nLinen tote,72,0.41,8.1\nDesk planner,64,0.38,7.4\n\"Card set, 12\",40,0.52,6.2\n" },
          { id: "cover.png", title: "Brief cover image (example)", mime: "image/png", base64: png() },
        ],
      },
    },
    {
      body: {
        source: src("atlas-health-monitor", "dev-health-run-88", 26, { via: "github-actions", workflow: "atlas-health" }),
        artifacts: [{ id: "summary.pdf", title: "Weekly operations summary (example)", mime: "application/pdf", summary: "Example PDF deliverable.", base64: pdf() }],
      },
    },
    {
      body: {
        source: src("commerce-operations-manager", "dev-n8n-exec-733", 50, { workflow: "commerce-orders-export" }),
        artifacts: [{ id: "orders.xlsx", title: "Orders export (example)", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", summary: "Example spreadsheet: downloads, no in-browser preview.", base64: Buffer.from("PK example bytes, not a real workbook").toString("base64") }],
      },
    },
    {
      failStorage: true,
      body: {
        source: src("site-builder", "dev-n8n-exec-902", 1, { workflow: "homepage-copy", task: "task_dev_example_2" }),
        artifacts: [{ id: "hero.txt", title: "Homepage hero copy (example)", mime: "text/plain", requiresApproval: true, summary: "Example of a deliverable whose file couldn't be saved.", text: "Atlas keeps your work in one place." }],
      },
    },
  ];
}

// --- Agent work reports (the Work report tab in an agent's panel) ---

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const WORK_FILES = [["json", "application/json", "data for Atlas"], ["pdf", "application/pdf", "PDF"], ["xlsx", XLSX, "Excel workbook"]] as const;

/** One agent's three work-report files, as the self-reports workflow's Library Entry sends them. */
function workReportBodies(agentId: string, agent: string, producedAt: string, run: string, read: (ext: string) => Buffer, has: (ext: string) => boolean = () => true): IngestBody[] {
  return WORK_FILES.filter(([ext]) => has(ext)).map(([ext, mime, label]) => ({
    source: { agent: agentId, execution: `${run}-agent-${agentId}-${ext}`, workflow: "agent-self-reports", task: "work-report", project: "ai-ops-atlas", building: "service:financial:financial-planning", producedAt, via: "n8n" },
    artifacts: [{ id: `${agentId}-work-report.${ext}`, outputKey: `${agentId}:work-report-${ext}`, title: `${agent} work report (${label})`, mime, summary: "Development example of an agent work report.", base64: read(ext).toString("base64") }],
  }));
}

/**
 * Work reports for the preview. LIBRARY_PREVIEW_WORK_REPORTS=<folder> loads every
 * `<agent>-work-report.{json,pdf,xlsx}` the engine wrote there (the PDF and workbook are optional);
 * otherwise the engine's made-up agents are filed under Nina Petrova's id (site-builder), two days running,
 * so the tab and its date list have something to show.
 */
export function workReportSamples(now: number, dir = process.env.LIBRARY_PREVIEW_WORK_REPORTS): LibrarySample[] {
  if (dir) {
    return readdirSync(dir).filter((f) => f.endsWith("-work-report.json")).flatMap((f) => {
      const id = f.replace(/-work-report\.json$/, "");
      const data = JSON.parse(readFileSync(join(dir, f), "utf8")) as { agent: string; generatedAt: string };
      return workReportBodies(id, data.agent, data.generatedAt, "dev-work-report", (ext) => readFileSync(join(dir, `${id}-work-report.${ext}`)), (ext) => existsSync(join(dir, `${id}-work-report.${ext}`))).map((body) => ({ body }));
    });
  }
  const require = createRequire(import.meta.url);
  const E = require("../ops/self-reports/engine.cjs");
  const { synthetic } = require("../ops/self-reports/fixtures/synthetic.cjs");
  return [2, 1].flatMap((daysAgo) => {
    const { agents, ctx } = synthetic();
    const subject = agents.find((a: { id: string }) => a.id === "flaky-builder");
    const cycle = E.buildCycle(agents, ctx);
    const files = (E.agentFiles(cycle) as { agentId: string; format: string; base64: string }[]).filter((f) => f.agentId === subject.id);
    const bytes = (ext: string) => {
      const f = files.find((x) => x.format === (ext === "json" ? "data" : ext === "pdf" ? "pdf" : "spreadsheet"))!;
      if (ext !== "json") return Buffer.from(f.base64, "base64");
      const d = JSON.parse(Buffer.from(f.base64, "base64").toString("utf8"));
      return Buffer.from(JSON.stringify({ ...d, agentId: "site-builder", note: "Development example: made-up runs from the self-reports test fixture." }));
    };
    return workReportBodies("site-builder", subject.name, new Date(now - daysAgo * 86_400_000).toISOString(), `dev-work-report-${daysAgo}`, bytes).map((body) => ({ body }));
  });
}
