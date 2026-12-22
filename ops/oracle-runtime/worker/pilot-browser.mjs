// EXEC-001 pilot (ATLAS-EXEC-001): runs the worker's real browser job once, outside the queue, in an
// ephemeral cloud runner (GitHub Actions, .github/workflows/execution-pilot.yml) while the Oracle VM has no
// capacity. Same code, same guard, same sandbox; writes the evidence to ./exec-pilot/. Never on a personal computer.
import { mkdirSync, writeFileSync } from "node:fs";
import { browserVerify } from "./jobs/browser-verify.mjs";

const out = process.argv[2] ?? "exec-pilot";
mkdirSync(out, { recursive: true });
const ctx = {
  tool: { id: "browser.verify", version: "1", domains: ["benjaire.com", "khaneilcampbell.com"], limits: { pagesPerRun: 3, maxTextChars: 20_000 }, timeoutMs: 90_000 },
  targets: ["https://benjaire.com/", "https://khaneilcampbell.com/"],
  expectText: "Benjaire",
};
const meta = { workerId: `github-actions-${process.env.GITHUB_RUN_ID ?? "local"}`, executionId: `gha-${process.env.GITHUB_RUN_ID ?? "local"}-${process.env.GITHUB_RUN_ATTEMPT ?? "1"}`, startedAt: new Date().toISOString(), missionCode: "EXEC-001" };
const r = await browserVerify(ctx, meta);
writeFileSync(`${out}/report.md`, r.markdown);
if (r.screenshot) writeFileSync(`${out}/screenshot.jpg`, Buffer.from(r.screenshot.base64, "base64"));
writeFileSync(`${out}/result.json`, JSON.stringify({ meta, summary: r.summary, findings: r.findings, pages: r.pages, blocked: r.blocked, screenshot: r.screenshot ? { sha256: r.screenshot.sha256, bytes: r.screenshot.bytes, of: r.screenshot.of } : null, runner: { os: process.platform, arch: process.arch, node: process.version } }, null, 2));
console.log(r.summary);
