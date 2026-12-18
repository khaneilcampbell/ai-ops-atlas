// Renders report.html to the PDF with Chromium, twice: the first pass finds each section's page from
// the hidden [[id]] markers (pdftotext), build.py writes them into the contents, the second pass is final.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "Atlas-Agent-Intelligence-Architecture.pdf");
const footer = `<div style="width:100%;font-family:Inter,sans-serif;font-size:7px;color:#64748B;padding:0 0.55in;display:flex;justify-content:space-between"><span>ATLAS — Agent Intelligence &amp; Capability Architecture · assessed 2026-12-06</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;

async function render() {
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const page = await browser.newPage();
  await page.goto("file://" + join(here, "report.html"), { waitUntil: "networkidle" });
  await page.pdf({ path: out, preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: footer, tagged: true, outline: true });
  await browser.close();
}

function pagesOf() {
  const ids = JSON.parse(readFileSync(join(here, ".sections.json"), "utf8"));
  const n = Number(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [out]).toString())[1]);
  const found = {};
  for (let p = 1; p <= n; p++) {
    const text = execFileSync("pdftotext", ["-f", String(p), "-l", String(p), out, "-"]).toString();
    for (const id of ids) if (!(id in found) && text.includes(`[[${id}]]`)) found[id] = p;
  }
  return found;
}

await render();
writeFileSync(join(here, ".toc.json"), JSON.stringify(pagesOf()));
execFileSync("python3", [join(here, "build.py")], { stdio: "inherit", env: { ...process.env, FINAL: "1" } });
await render();
console.log("sections placed", Object.keys(JSON.parse(readFileSync(join(here, ".toc.json"), "utf8"))).length);
