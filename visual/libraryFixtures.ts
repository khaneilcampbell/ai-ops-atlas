import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import type { IngestBody } from "../src/library/model";
import { exampleDeck, exampleDocument, exampleWorkbook } from "../src/library/officeFiles";

const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");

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
  // Agent work reports (docs/agent-work-report-standard.md): one on time, one late, so the coverage list shows both.
  const workReport = (agent: string, name: string, hoursAgo: number): LibrarySample => ({
    body: {
      source: src(agent, `dev-self-report-${agent}`, hoursAgo, { workflow: "agent-self-reports" }),
      artifacts: [{ id: `${agent}-work-report.pdf`, title: `${name} work report (PDF) (example)`, mime: "application/pdf", kind: "report", outputKey: `${agent}:work-report-pdf`, summary: "Example: 12 runs, 1 failed, success 92%. 2 suggestions, none applied.", base64: pdf() }],
    },
  });
  return [
    workReport("site-builder", "Nina Petrova", 5),
    workReport("soc-detection-lead", "Security lead", 40),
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
        artifacts: [{ id: "orders.xlsx", title: "Orders export (example)", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", summary: "Example workbook with two sheets.", base64: b64(exampleWorkbook([{ name: "Orders", rows: [["Order", "Product", "Qty", "Total"], ["1001", "Linen tote", 2, 48], ["1002", "Desk planner", 1, 22.5], ["1003", "Card set, 12", 3, 36]] }, { name: "Refunds", rows: [["Order", "Reason"], ["0998", "Damaged in transit"]] }])) }],
      },
    },
    // An execution bundle shaped like the live System Health Check: n8n sends each file with its own
    // execution id, and the run link (the same for all six) is what ties them together.
    ...healthBundle(at(0.5)),
    {
      body: {
        source: src("site-builder", "dev-n8n-exec-1640", 2, { workflow: "nina-website-reliability", runUrl: "https://example.app.n8n.cloud/workflow/devNinaWf/executions/1640" }),
        artifacts: [
          { id: "reliability.rpt", title: "Website reliability assessment (example).rpt", mime: "text/plain", summary: "Example structured-text report (.rpt): availability, findings and recommendations.", text: RPT_EXAMPLE },
          { id: "uptime.txt", title: "Uptime check notes (example)", mime: "text/plain", summary: "Example plain-text notes.", text: TXT_EXAMPLE },
        ],
      },
    },
    {
      body: {
        source: src("atlas-engineering-review", "dev-gh-run-501", 5, { via: "github-actions", workflow: "release-notes", runUrl: "https://github.com/example/atlas/actions/runs/501" }),
        artifacts: [
          { id: "review.docx", title: "Release review (example)", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", summary: "Example Word document.", base64: b64(exampleDocument([{ h: 1, text: "Release review" }, { p: "Development example. Three changes shipped; one needs a follow-up.", bold: true }, { h: 2, text: "Changes" }, { table: [["Change", "Risk", "Result"], ["Library viewers", "Low", "Shipped"], ["Updater copy", "Medium", "Follow-up"]] }, { h: 2, text: "Follow-ups" }, { p: "Check the updater text on the Mac app after the next build." }])) },
          { id: "review.pptx", title: "Q4 business review (example)", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", summary: "Example PowerPoint deck.", base64: b64(exampleDeck([{ title: "Q4 business review", bullets: ["Development example deck"], notes: "Open with the headline numbers." }, { title: "Results", bullets: ["Revenue up 18% on Q3", "Two new wholesale accounts", "Checkout fix shipped Dec 2"], notes: "Lead with the checkout fix, then the accounts." }, { title: "Pipeline", table: [["Stage", "Deals", "Value"], ["Qualified", "6", "$14,200"], ["Proposal", "3", "$9,800"], ["Won", "2", "$5,100"]] }, { title: "Next steps", bullets: ["Restart checkout emails", "Review ad caps in January"] }])) },
          { id: "deploy.log", title: "Deploy log (example).log", mime: "text/plain", summary: "Example build log.", text: "2026-12-04 12:00:01 INFO Build started\n2026-12-04 12:00:40 WARN Bundle over 500 KB: map3d\n2026-12-04 12:01:12 ERROR Upload failed (retrying)\n2026-12-04 12:01:20 INFO Upload done\n" },
          { id: "workflow.yaml", title: "Workflow config (example).yaml", mime: "application/x-yaml", summary: "Example YAML.", text: "# Example workflow\nname: release-notes\nstatus: active # published\nsteps:\n  - build\n  - publish\nretries: 3\n" },
          { id: "preview.html", title: "Status page (example).html", mime: "text/html", summary: "Example HTML, shown sandboxed.", text: "<h1 style=\"font-family:sans-serif;color:#294237\">Status: all good</h1><p>Example page.</p><script>document.body.innerHTML='script ran'</script><img src=\"https://example.com/track.png\" alt=\"\">" },
          { id: "badge.svg", title: "Status badge (example).svg", mime: "image/svg+xml", summary: "Example SVG, drawn as an image.", text: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="40" onload="alert(1)"><rect width="160" height="40" rx="8" fill="#294237"/><text x="80" y="26" font-size="16" text-anchor="middle" fill="#d0ad69" font-family="sans-serif">Atlas OK</text></svg>' },
        ],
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
// Titles and file names as the engine writes them since Dec 15, 2026 (engine.cjs intelligenceNames); keys unchanged.
const WORK_FILES = [["json", "application/json", "Data (JSON)", "Data"], ["pdf", "application/pdf", "Report (PDF)", "Report"], ["xlsx", XLSX, "Workbook (XLSX)", "Workbook"]] as const;

/** One agent's three work-report files, as the self-reports workflow's Library Entry sends them. */
function workReportBodies(agentId: string, agent: string, producedAt: string, run: string, read: (ext: string) => Buffer, has: (ext: string) => boolean = () => true): IngestBody[] {
  return WORK_FILES.filter(([ext]) => has(ext)).map(([ext, mime, label, part]) => ({
    source: { agent: agentId, execution: `${run}-agent-${agentId}-${ext}`, workflow: "agent-self-reports", task: "work-report", project: "ai-ops-atlas", building: "service:financial:financial-planning", producedAt, via: "n8n" },
    artifacts: [{ id: `${agent.replace(/[^A-Za-z0-9]+/g, "-")}-Intelligence-${part}.${ext}`, outputKey: `${agentId}:work-report-${ext}`, title: `${agent} \u2014 Intelligence ${label}`, mime, summary: "Development example of an Agent Intelligence Report.", base64: read(ext).toString("base64") }],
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
    // Older previews wrote `<agent id>-work-report.<ext>`; the engine now writes `<Agent-Name>-Intelligence-{Data,Report,Workbook}.<ext>`.
    const PART: Record<string, string> = { json: "Data", pdf: "Report", xlsx: "Workbook" };
    return readdirSync(dir).filter((f) => /-(work-report|Intelligence-Data)\.json$/.test(f)).flatMap((f) => {
      const old = f.endsWith("-work-report.json");
      const base = f.replace(/-(work-report|Intelligence-Data)\.json$/, "");
      const data = JSON.parse(readFileSync(join(dir, f), "utf8")) as { agent: string; agentId?: string; generatedAt: string };
      const id = old ? base : data.agentId || base;
      const path = (ext: string) => join(dir, old ? `${base}-work-report.${ext}` : `${base}-Intelligence-${PART[ext]}.${ext}`);
      return workReportBodies(id, data.agent, data.generatedAt, "dev-work-report", (ext) => readFileSync(path(ext)), (ext) => existsSync(path(ext))).map((body) => ({ body }));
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

const RPT_EXAMPLE = `WEBSITE RELIABILITY ASSESSMENT
==============================
Development example, not production data.

EXECUTIVE SUMMARY
The site answered 287 of 288 checks this week (99.7%). One slow page and one
missing security header were found. No outage.

KEY METRICS
| Metric | Value | Target |
| --- | --- | --- |
| Availability | 99.7% | 99.5% |
| Median response | 412 ms | 800 ms |
| Largest page | 1.8 MB | 2.0 MB |

FINDINGS
1. The /projects page took 3.1 s on mobile once (cold cache).
2. The Permissions-Policy header is missing.

RECOMMENDATIONS
1. Preload the hero image on /projects.
2. Add a Permissions-Policy header in the Pages _headers file.
`;

const TXT_EXAMPLE = Array.from({ length: 48 }, (_, i) => `${String(i * 30).padStart(4, "0")}s  GET / 200  ${380 + ((i * 37) % 90)} ms${i === 31 ? "  slow: cold cache" : ""}`).join("\n");

function healthBundle(producedAt: string): LibrarySample[] {
  const runUrl = "https://example.app.n8n.cloud/workflow/devHealthWf/executions/1625";
  const parts: { id: string; title: string; mime: string; text?: string; base64?: string; summary: string }[] = [
    { id: "run", title: "System Health Check run (example)", mime: "application/json", summary: "Example run record.", text: JSON.stringify({ example: true, executive_summary: "Example: 14 checks ran, 12 passed, 2 need attention. One fix was applied automatically.", status: "attention", checks: [{ name: "Pages deploy", status: "pass", ms: 820 }, { name: "D1 reachable", status: "pass", ms: 41 }, { name: "n8n schedule drift", status: "warn", ms: 1200 }, { name: "R2 read-back", status: "fail", ms: 0 }], applied: ["Restarted the stalled self-reports schedule"] }, null, 2) },
    { id: "report", title: "System Health Report (example)", mime: "application/pdf", summary: "Example PDF report.", base64: pdf() },
    { id: "issues", title: "System Health Issue Log (example)", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", summary: "Example issue log workbook.", base64: b64(exampleWorkbook([{ name: "Issues", rows: [["Check", "Severity", "Status", "Detail"], ["R2 read-back", "High", "Open", "Read-back returned no object"], ["n8n schedule drift", "Medium", "Fixed", "Self-reports restarted at 07:00"]] }])) },
    { id: "fixes", title: "Applied Fixes Summary (example)", mime: "text/markdown", summary: "Example of what was changed.", text: "# Applied fixes\n\n_Development example._\n\n| Fix | Result |\n| --- | --- |\n| Restarted self-reports schedule | Ran at 07:00 |\n\n```json\n{ \"restarted\": true }\n```\n" },
    { id: "recommendations", title: "Optimization Recommendations (example)", mime: "text/markdown", summary: "Example recommendations.", text: "# Optimization recommendations\n\n## Storage\n- Verify R2 read-back daily\n- Alert after two failed read-backs\n\n## Schedules\n1. Move the self-reports run off the hour\n2. Cap retries at 3\n\nSee [Cloudflare R2 docs](https://developers.cloudflare.com/r2/) and [this unsafe link](javascript:alert(1)).\n" },
    { id: "nextSteps", title: "Next Steps (Action Plan) (example)", mime: "text/markdown", summary: "Example action plan.", text: "# Next steps\n\n- [x] Restart the schedule\n- [ ] Check R2 read-back tomorrow\n- [ ] Review retry cap with Khaneil\n" },
  ];
  return parts.map((a) => ({
    body: {
      source: { agent: "atlas-health-monitor", execution: `dev-n8n-1625-${a.id}`, workflow: "atlas-system-health-check", task: "system-health-check", runUrl, producedAt, via: "n8n" },
      artifacts: [{ ...a, outputKey: `atlas-health-monitor:dev-system-health-${a.id}` }],
    },
  }));
}

/**
 * Made-up passages for Knowledge review (Intelligence Evolution Phase 2), sent through the real intake
 * route so the server screens them as it would an export. No real conversation is in here.
 */
export function knowledgeSamples(): { submit: unknown; decisions: [number, unknown][] } {
  const text = [
    "For the Etsy shop we should price the starter night-scene pack at $7 and test one listing first.",
    "Benjaire listing photos should lead with the night-scene shot, then the close-up, then the size guide. Questions go to example.buyer@example.com.",
    "The n8n daily quota is about 155 runs, so new agent schedules should be weekly unless they earn more.",
    "Keep every Etsy product in its own upload folder so listings, photos and files stay together.",
    "Raise the Benjaire Flow price to $49 before anyone has bought it.",
  ];
  const kinds = ["ai_recommendation", "historical", "assumption", "historical", "ai_recommendation"];
  return {
    submit: { source: { kind: "chatgpt_export", ref: "example export (made up for the preview)", capturedAt: "2026-12-01T12:00:00Z" }, candidates: text.map((t, i) => ({ text: t, epistemic: kinds[i] })) },
    decisions: [
      [3, { approve: true, subject: "One upload folder per Etsy product", agents: ["market-research", "atlas-executive"] }],
      [4, { approve: false, reason: "Too early to raise the price" }],
    ],
  };
}
